import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import reports from './index';
import { validateBaseline } from './PilotMeasuresPanel';
import { readSort } from './ReportsPage';
import type { PilotBaseline } from './api';

vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => action(),
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}
const calls: Call[] = [];
let permissions: string[] = [];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = () => ({
  user: { id: 'u-ava', email: 'ava@example.test', firstName: 'Ava', lastName: 'Cooper', initials: 'AC', mobile: null, mfaEnabled: true },
  surface: 'platform',
  company: null,
  membership: null,
  platformRole: { code: 'platform_owner', name: 'Owner' },
  permissions: permissions.map((code) => ({ code, scope: 'platform' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

const range = { from: '2026-12-01', to: '2026-12-19', timeZone: 'Australia/Melbourne' };

const proposed: PilotBaseline = {
  id: 'b-1',
  measure: 'paid_units',
  measureLabel: 'Paid units',
  dimension: null,
  companyId: null,
  companyName: null,
  periodStart: '2026-11-01',
  periodEnd: '2026-11-30',
  value: '1250.0000',
  unit: 'units',
  sampleSize: 40,
  source: 'S19 export for November',
  note: null,
  status: 'proposed',
  recordedBy: { id: 'u-rory', name: 'Rory Bell' },
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  createdAt: '2026-12-01T00:00:00Z',
  rowVersion: 1,
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  calls.push({ method: request.method, path, query: url.searchParams, body: text ? JSON.parse(text) : undefined });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/platform/reports/summary') {
    return json({ range, activeCompanies: 42, regions: 5, paidStcs: 82640, pvStcs: 60000, batteryStcs: 22640, estimatedStcs: 12034, capturedCents: 3305600, refundsCents: 4200, netReceiptsCents: 3301400, failedPayments: 7, needInvestigation: 2, basis: 'transaction', openDiscrepancies: 3, taxCents: null, taxPolicy: 'to_be_confirmed' });
  }
  if (path === '/platform/reports/paid-units/daily') return json({ range, interval: 'day', points: [{ date: '2026-12-01', paidUnits: 219, pvUnits: 65, batteryUnits: 154, estimatedUnits: 0 }] });
  if (path === '/platform/reports/companies') {
    return json({ items: [{ companyId: 'c-1', tradingName: 'Bayline Solar', state: 'VIC', code: 'AU-042', planName: 'Growth', validUntil: '2027-06-30', paidStcs: 219, serviceFeesCents: 8760, estimatedStcs: 120, displayStatus: 'expiring', lastActivityAt: null }], page: 1, pageSize: 10, total: 1 });
  }
  if (path === '/platform/reports/rate-versions') {
    return json({ range, items: [{ planVersionId: 'v-1', planId: 'p-1', label: 'Growth • v3', pvRateCents: 40, batteryRateCents: 35, creditUnitPriceCents: 38, paidUnits: 219, capturedCents: 8760, refundsCents: 800, netCents: 7960 }] });
  }
  if (path === '/platform/reports/pilot-measures') {
    return json({
      range,
      items: [
        { measure: 'paid_units', label: 'Paid units', unit: 'units', baseline: null, current: 82640, currentSampleSize: 380, currentSource: 'Billing events settled in the range (S19 Paid STCs).', proposedCount: 1 },
        { measure: 'first_pass_approval_rate', label: 'First-pass approval rate', unit: 'percent', baseline: null, current: null, currentSampleSize: null, currentSource: 'Company operations reports (C27).', proposedCount: 0 },
      ],
    });
  }
  if (path === '/platform/reports/pilot-baselines') return json({ items: request.method === 'GET' ? [proposed] : [] });
  if (path === '/platform/reports/pilot-baselines/b-1/approve') return json({ ...proposed, status: 'approved' });
  if (path === '/platform/companies/plan-options') return json({ on: '2026-12-19', items: [{ planId: 'p-1', planCode: 'GROWTH', planName: 'Growth' }] });
  if (path === '/platform/companies') return json({ items: [], total: 0 });
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const routes = [...reports.routes, { path: '/companies/:id', element: createElement('h1', null, 'Company') }, { path: '/transactions', element: createElement('h1', null, 'Transactions') }];
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  calls.length = 0;
  permissions = ['platform.reports.read', 'platform.payments.read', 'platform.companies.read', 'platform.readiness.manage', 'platform.readiness.approve'];
});

describe('S19 platform reports', () => {
  it('shows KPIs, reconciliation, company breakdown and rate versions', async () => {
    renderAt('/reports');
    expect(await screen.findByRole('heading', { name: 'Platform reports' })).toBeInTheDocument();
    expect(await screen.findByText('82,640')).toBeInTheDocument();
    expect(screen.getByText('Not shown until the tax treatment is confirmed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Resolve in Transactions' })).toHaveAttribute('href', '/transactions?tab=attention');
    expect(await screen.findByRole('link', { name: 'Bayline Solar' })).toHaveAttribute('href', '/companies/c-1');
    expect(screen.getByText('Expiring')).toBeInTheDocument();
    expect(await screen.findByText('Growth • v3')).toBeInTheDocument();
    expect(screen.getByText('−A$8.00')).toBeInTheDocument();
  });

  it('passes basis and sort to the API through the URL', async () => {
    renderAt('/reports?basis=installation&sort=paidUnits:desc');
    await screen.findByText('82,640');
    expect(calls.find((c) => c.path === '/platform/reports/summary')!.query.get('basis')).toBe('installation');
    expect(calls.find((c) => c.path === '/platform/reports/companies')!.query.get('sort')).toBe('paidUnits:desc');
    expect(screen.getByRole('heading', { name: 'Paid STCs by installation date' })).toBeInTheDocument();
  });

  it('shows pilot measures and lets a second person approve a proposed baseline', async () => {
    renderAt('/reports');
    expect(await screen.findByText('S19 export for November')).toBeInTheDocument();
    expect(screen.getByText('Not available here')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/b-1/approve'))).toBe(true));
    expect(calls.find((c) => c.path.endsWith('/b-1/approve'))!.body).toEqual({ rowVersion: 1 });
  });

  it('hides baseline actions without readiness permissions', async () => {
    permissions = ['platform.reports.read'];
    renderAt('/reports');
    expect(await screen.findByText('S19 export for November')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Record baseline/ })).not.toBeInTheDocument();
  });

  it('validates sorts and baselines', () => {
    expect(readSort('serviceFees:asc')).toEqual({ column: 'serviceFees', direction: 'asc' });
    expect(readSort('bogus:up')).toEqual({ column: 'code', direction: 'desc' });
    const blank = { measure: 'returns_by_reason', dimension: '', periodStart: '2026-12-10', periodEnd: '2026-12-01', value: null, unit: 'count', sampleSize: null, source: 'x', note: '' };
    expect(validateBaseline(blank, '2026-12-19')).toEqual({
      dimension: 'Enter the return reason this baseline counts.',
      periodEnd: 'The end date must be on or after the start date.',
      value: 'Enter the baseline value.',
      source: 'Describe where the figure comes from.',
    });
    expect(validateBaseline({ ...blank, measure: 'paid_units', periodStart: '2026-11-01', periodEnd: '2026-12-20', value: 10, source: 'Export' }, '2026-12-19')).toEqual({
      periodEnd: 'A baseline period must have ended.',
    });
  });
});
