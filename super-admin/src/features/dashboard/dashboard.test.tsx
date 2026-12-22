import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it } from 'vitest';
import dashboard from './index';
import { bucketLabel } from './DashboardPage';
import { presetRange } from './period';

interface Call {
  path: string;
  query: URLSearchParams;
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

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  calls.push({ path, query: url.searchParams });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/platform/dashboard/summary') {
    return json({ range, activeCompanies: 42, regions: 5, paidStcs: 82640, pvStcs: 60000, batteryStcs: 22640, estimatedStcs: 12034, capturedCents: 3305600, refundsCents: 4200, netReceiptsCents: 3301400, failedPayments: 7, needInvestigation: 2 });
  }
  if (path === '/platform/dashboard/paid-units-series') {
    return json({ range, interval: 'day', points: [{ date: '2026-12-01', paidUnits: 219, pvUnits: 65, batteryUnits: 154, estimatedUnits: 120 }] });
  }
  if (path === '/platform/dashboard/companies-by-plan') return json({ total: 3, items: [{ planId: 'p-1', planName: 'Growth', companies: 2 }, { planId: null, planName: 'No plan', companies: 1 }] });
  if (path === '/platform/dashboard/jobs-by-status') {
    return json({ items: [{ state: 'assigned', label: 'Assigned', count: 14 }, { state: 'rework', label: 'Rework', count: 3 }] });
  }
  if (path === '/platform/dashboard/company-activity') {
    return json({ items: [{ companyId: 'c-1', tradingName: 'Bayline Solar', state: 'VIC', code: 'AU-042', planName: 'Growth', validUntil: '2027-06-30', paidStcs: 219, serviceFeesCents: 8760, estimatedStcs: 0, displayStatus: 'active', lastActivityAt: '2026-12-17T03:12:00Z' }] });
  }
  if (path === '/platform/companies/plan-options') return json({ on: '2026-12-19', items: [{ planId: 'p-1', planCode: 'GROWTH', planName: 'Growth' }] });
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const routes = [...dashboard.routes, { path: '/companies/:id', element: createElement('h1', null, 'Company') }, { path: '/transactions', element: createElement('h1', null, 'Transactions') }];
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  calls.length = 0;
  permissions = ['platform.dashboard.read', 'platform.payments.read', 'platform.companies.read', 'platform.reports.read'];
});

describe('S02 platform overview', () => {
  it('shows KPIs with the estimate kept apart and links failures to the attention queue', async () => {
    renderAt('/dashboard');
    expect(await screen.findByRole('heading', { name: 'Platform overview' })).toBeInTheDocument();
    expect(await screen.findByText('82,640')).toBeInTheDocument();
    expect(screen.getByText('Across 5 states')).toBeInTheDocument();
    expect(screen.getByText('A$33,014')).toBeInTheDocument();
    expect(screen.getByText(/Estimated STCs \(not billed\): 12,034/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Failed payments/ }).getAttribute('href')).toMatch(/^\/transactions\?status=failed&from=/);
    expect(screen.getByRole('link', { name: /Active companies/ })).toHaveAttribute('href', '/companies?status=active');
    expect(screen.getByRole('link', { name: /Net receipts/ }).getAttribute('href')).toMatch(/^\/reports\?period=custom&from=/);
    expect(screen.getByText(/performance across all Australian companies\./)).toBeInTheDocument();
    expect(await screen.findByText('Bayline Solar')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All companies' })).toHaveAttribute('href', '/companies');
    expect(screen.getByRole('columnheader', { name: 'Valid until' })).toBeInTheDocument();
    expect(screen.getByText('Rework')).toBeInTheDocument();
    const query = calls.find((c) => c.path === '/platform/dashboard/summary')!.query;
    expect(query.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
  });

  it('passes the job type filter to every aggregate', async () => {
    renderAt('/dashboard?jobType=PVB');
    await screen.findByText('82,640');
    for (const part of ['summary', 'paid-units-series', 'companies-by-plan', 'jobs-by-status', 'company-activity']) {
      expect(calls.find((c) => c.path === `/platform/dashboard/${part}`)!.query.get('jobType')).toBe('PVB');
    }
  });

  it('keeps KPIs plain without access to their targets and opens companies from activity', async () => {
    permissions = ['platform.dashboard.read', 'platform.companies.read'];
    const router = renderAt('/dashboard');
    expect(await screen.findByText('2 need investigation')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Failed payments/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add company' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByText('Bayline Solar'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/companies/c-1'));
  });

  it('computes presets and chart labels', () => {
    expect(presetRange('month', '2026-12-19')).toEqual({ from: '2026-12-01', to: '2026-12-19' });
    expect(presetRange('last_month', '2026-12-19')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(presetRange('financial_year', '2026-03-10')).toEqual({ from: '2025-07-01', to: '2026-03-10' });
    expect(presetRange('week', '2026-12-19')).toEqual({ from: '2026-12-14', to: '2026-12-19' });
    expect(bucketLabel('2026-11-01', 'month')).toBe('Nov 2026');
  });
});
