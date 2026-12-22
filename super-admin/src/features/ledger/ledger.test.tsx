import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ledger from './index';
import { validateAdjustment } from './AdjustCreditsPage';
import { entryHref } from './LedgerPage';
import type { CreditAdjustmentDetail, LedgerEntryItem, LedgerSummary } from './api';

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
let permissions = ['platform.ledger.read', 'platform.ledger.adjust', 'platform.ledger.approve'];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = () => ({
  user: { id: 'u-rory', email: 'rory@example.test', firstName: 'Rory', lastName: 'Bell', initials: 'RB', mobile: null, mfaEnabled: true },
  surface: 'platform',
  company: null,
  membership: null,
  platformRole: { code: 'platform_finance', name: 'Finance' },
  permissions: permissions.map((code) => ({ code, scope: 'platform' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

const bayline = { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active' };

const summary: LedgerSummary = { paidUnits: 82640, reservedUnits: 1308, reservedJobCount: 16, reversedUnits: 1600, availableCredits: 9460, estimatedUnits: 12034, from: '2026-12-01', to: '2026-12-31', company: null };

const rows: LedgerEntryItem[] = [
  { rowType: 'payment', id: 'pay-1', reference: 'TX-3519', occurredAt: '2026-12-17T03:12:00Z', company: bayline, eventType: 'export_paid', eventLabel: 'Export paid', units: 219, amountCents: 8760, status: 'paid', statusLabel: 'Paid', target: { type: 'payment', id: 'pay-1' }, jobNumber: 'SL-1048' },
  { rowType: 'refund', id: 'ref-1', reference: 'RF-2001', occurredAt: '2026-12-16T03:12:00Z', company: bayline, eventType: 'reversal', eventLabel: 'Reversal', units: -120, amountCents: -4200, status: 'refunded', statusLabel: 'Refunded', target: { type: 'payment', id: 'pay-1' }, jobNumber: 'SL-1048' },
  { rowType: 'adjustment', id: 'adj-1', reference: 'CS-1834', occurredAt: '2026-12-17T02:05:00Z', company: bayline, eventType: 'credit_adjustment', eventLabel: 'Credit adjustment', units: 20, amountCents: null, status: 'awaiting_approval', statusLabel: 'Awaiting approval', target: { type: 'adjustment', id: 'adj-1' }, jobNumber: null },
];

function adjustment(overrides: Partial<CreditAdjustmentDetail> = {}): CreditAdjustmentDetail {
  return {
    id: 'adj-1',
    reference: 'CS-1834',
    company: bayline,
    direction: 'add',
    units: 20,
    reasonCode: null,
    reason: 'Duplicate reservation released after reconciliation',
    status: 'pending',
    displayStatus: 'awaiting_approval',
    statusLabel: 'Awaiting approval',
    requestedBy: { id: 'u-ava', name: 'Ava Cooper' },
    requestedAt: '2026-12-17T02:05:00Z',
    secondReviewer: { id: 'u-rory', name: 'Rory Bell' },
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    withdrawnAt: null,
    availableBefore: null,
    availableAfter: null,
    currentAvailableUnits: 80,
    projectedAvailableUnits: 100,
    ledgerEntry: null,
    viewer: { isRequester: false, isReviewer: true, canApprove: true, canReject: true, canWithdraw: false },
    rowVersion: 1,
    ...overrides,
  };
}

let adjustmentState = adjustment();

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/platform/ledger/summary') return json(summary);
  if (path === '/platform/ledger/entries') {
    const type = url.searchParams.get('eventType');
    const items = type ? rows.filter((r) => r.eventType === type) : rows;
    return json({ items, page: 1, pageSize: 20, total: items.length });
  }
  if (path === '/platform/ledger/companies') return json({ items: [bayline] });
  if (path === '/platform/companies/c-1/credits') return json({ company: bayline, availableUnits: 80, reservedUnits: 0, usedUnits: 140, estimatedUnits: 1204, pendingAdjustments: [] });
  if (path === '/platform/credit-adjustments/reviewers') return json({ items: [{ id: 'u-ava', name: 'Ava Cooper', title: 'Administrator' }] });
  if (path === '/platform/companies/c-1/credit-adjustments') {
    return json({ id: 'adj-2', reference: (body as { reference: string }).reference, status: 'awaiting_approval', secondReviewer: { id: 'u-ava', name: 'Ava Cooper' } }, 201);
  }
  if (path === '/platform/credit-adjustments/adj-1') return json(adjustmentState);
  if (path === '/platform/credit-adjustments/adj-1/approve') {
    adjustmentState = adjustment({
      status: 'approved',
      displayStatus: 'approved',
      statusLabel: 'Approved',
      decidedBy: { id: 'u-rory', name: 'Rory Bell' },
      decidedAt: '2026-12-18T00:00:00Z',
      availableBefore: 80,
      availableAfter: 100,
      currentAvailableUnits: 100,
      projectedAvailableUnits: 120,
      ledgerEntry: { id: 'le-1', reference: 'LE-000412' },
      viewer: { isRequester: false, isReviewer: true, canApprove: false, canReject: false, canWithdraw: false },
      rowVersion: 2,
    });
    return json(adjustmentState);
  }
  if (path === '/platform/credit-adjustments/adj-1/reject') return json(adjustment({ status: 'rejected', displayStatus: 'rejected', statusLabel: 'Rejected' }));
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const routes = [...ledger.routes, { path: '/activity', element: createElement('h1', null, 'Activity') }, { path: '/transactions/:id', element: createElement('h1', null, 'Transaction') }];
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  calls.length = 0;
  permissions = ['platform.ledger.read', 'platform.ledger.adjust', 'platform.ledger.approve'];
  adjustmentState = adjustment();
});

describe('S14 STC usage ledger', () => {
  it('shows KPIs, estimated units and signed rows with status pills', async () => {
    renderAt('/ledger');
    expect(await screen.findByRole('heading', { name: 'STC usage ledger' })).toBeInTheDocument();
    expect(await screen.findByText('82,640')).toBeInTheDocument();
    expect(screen.getByText('Across 16 jobs')).toBeInTheDocument();
    expect(screen.getByText('12,034')).toBeInTheDocument();
    expect(await screen.findByText('TX-3519')).toBeInTheDocument();
    expect(screen.getByText('A$87.60')).toBeInTheDocument();
    expect(screen.getByText('−A$42.00')).toBeInTheDocument();
    expect(screen.getByText('−120')).toBeInTheDocument();
    expect(screen.getByText('+20')).toBeInTheDocument();
    expect(screen.getByText('Awaiting approval')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Adjust credits/ })).toHaveAttribute('href', '/ledger/adjust');
    const query = calls.find((c) => c.path === '/platform/ledger/entries')!.query;
    expect(query.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
  });

  it('filters by event type through the URL and opens adjustments from rows', async () => {
    const router = renderAt('/ledger?eventType=credit_adjustment');
    await screen.findByText('CS-1834');
    expect(screen.queryByText('TX-3519')).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('CS-1834'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/ledger/adjustments/adj-1'));
  });

  it('hides "Adjust credits" without the adjust permission', async () => {
    permissions = ['platform.ledger.read'];
    renderAt('/ledger');
    await screen.findByText('TX-3519');
    expect(screen.queryByRole('link', { name: /Adjust credits/ })).not.toBeInTheDocument();
  });

  it('routes rows to their targets', () => {
    expect(entryHref(rows[0]!)).toBe('/transactions/pay-1');
    expect(entryHref(rows[2]!)).toBe('/ledger/adjustments/adj-1');
    expect(entryHref({ target: null })).toBeNull();
  });
});

describe('S14-A credit adjustment review', () => {
  it('lets the named reviewer approve and shows the posted ledger entry', async () => {
    renderAt('/ledger/adjustments/adj-1');
    expect(await screen.findByText('CS-1834 / Bayline Solar / Awaiting approval')).toBeInTheDocument();
    expect(screen.getByText('Second review required')).toBeInTheDocument();
    expect(screen.getByText('100 units')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Approve adjustment/ }));
    expect(await screen.findByText('LE-000412')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve adjustment/ })).not.toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith('/approve'))?.body).toEqual({ rowVersion: 1 });
  });

  it('requires a decision note to reject', async () => {
    renderAt('/ledger/adjustments/adj-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    expect(await screen.findByText('Enter a decision note to reject.')).toBeInTheDocument();
    expect(calls.some((c) => c.path.endsWith('/reject'))).toBe(false);
    await userEvent.type(screen.getByLabelText(/Decision note/), 'Not supported by the case.');
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/reject'))?.body).toEqual({ rowVersion: 1, note: 'Not supported by the case.' }));
  });

  it('shows the requester a withdraw button and no decision controls', async () => {
    adjustmentState = adjustment({ viewer: { isRequester: true, isReviewer: false, canApprove: false, canReject: false, canWithdraw: true } });
    renderAt('/ledger/adjustments/adj-1');
    expect(await screen.findByRole('button', { name: /Withdraw request/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve adjustment/ })).not.toBeInTheDocument();
  });
});

describe('S25 adjust company credits', () => {
  it('validates the form like the API', () => {
    const base = { companyId: 'c-1', units: 20, reference: 'CS-1834', reason: 'Duplicate reservation released', secondReviewerId: 'u-ava', direction: 'add' as const };
    expect(validateAdjustment(base, 80)).toEqual({});
    expect(validateAdjustment({ ...base, direction: 'remove', units: 81 }, 80)).toEqual({ units: 'Cannot remove more than 80 available units.' });
    expect(Object.keys(validateAdjustment({ ...base, companyId: null, units: 0, reference: 'case', reason: 'short', secondReviewerId: '' }, null)).sort()).toEqual([
      'companyId',
      'reason',
      'reference',
      'secondReviewerId',
      'units',
    ]);
  });

  it('shows the balance after approval and sends the request with an idempotency key', async () => {
    const router = renderAt('/companies/c-1/credits/adjust');
    expect(await screen.findByRole('heading', { name: 'Adjust company credits' })).toBeInTheDocument();
    expect(await screen.findByText('80 units')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/STC units/), '20');
    expect(screen.getByText('+20 units')).toBeInTheDocument();
    expect(screen.getByText('100 units')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Reference/), 'cs-1834');
    await userEvent.type(screen.getByLabelText(/^Reason/), 'Duplicate reservation released after reconciliation');
    await userEvent.selectOptions(screen.getByLabelText(/Second reviewer/), 'u-ava');
    await userEvent.click(screen.getByRole('button', { name: /Request approval/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/activity'));
    expect(router.state.location.search).toBe('?ref=CS-1834');
    const call = calls.find((c) => c.path === '/platform/companies/c-1/credit-adjustments');
    expect(call?.body).toEqual({ direction: 'add', units: 20, reference: 'CS-1834', reason: 'Duplicate reservation released after reconciliation', secondReviewerId: 'u-ava' });
    expect(within(document.body).queryByText('No second reviewer available')).not.toBeInTheDocument();
  });
});
