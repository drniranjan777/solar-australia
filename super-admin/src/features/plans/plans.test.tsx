import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import plans from './index';
import type { PlanCard, PlanDetail, PlanFormOptions, PlanVersionDetail, PlanVersionImpact } from './api';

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

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = {
  user: { id: 'u-self', email: 'ava@example.test', firstName: 'Ava', lastName: 'Cooper', initials: 'AC', mobile: null, mfaEnabled: true },
  surface: 'platform',
  company: null,
  membership: null,
  platformRole: { code: 'platform_owner', name: 'Platform owner' },
  permissions: ['platform.plans.manage'].map((code) => ({ code, scope: 'platform' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
};

function card(overrides: Partial<PlanCard>): PlanCard {
  return {
    id: 'p-growth',
    code: 'growth',
    name: 'Growth',
    description: null,
    status: 'active',
    sortOrder: 20,
    companiesCount: 27,
    pricing: 'active',
    activeVersion: {
      id: 'v-3',
      versionNo: 3,
      name: 'Growth',
      status: 'active',
      pvRateCents: 40,
      batteryRateCents: 40,
      userLimit: 25,
      eligibleJobTypes: ['PV', 'PVB'],
      billingCycle: 'annual',
      includedUnits: 0,
      effectiveFrom: '2026-07-01',
      effectiveTo: null,
    },
    draftVersionId: 'v-4',
    scheduledVersion: null,
    rowVersion: 1,
    ...overrides,
  };
}

const cards: PlanCard[] = [
  card({ id: 'p-starter', code: 'starter', name: 'Starter', companiesCount: 4, draftVersionId: null, activeVersion: { ...card({}).activeVersion!, id: 'v-s1', pvRateCents: 50, batteryRateCents: 50, userLimit: 5, eligibleJobTypes: ['PV'], billingCycle: 'monthly' } }),
  card({}),
  card({ id: 'p-trial', code: 'trial', name: 'Trial', status: 'draft', companiesCount: 0, pricing: 'pending', activeVersion: null, draftVersionId: 'v-t1' }),
];

const draft: PlanVersionDetail = {
  id: 'v-4',
  planId: 'p-growth',
  planName: 'Growth',
  planStatus: 'active',
  versionNo: 4,
  status: 'draft',
  editable: true,
  name: 'Growth',
  basedOnVersionId: 'v-3',
  basedOnVersionNo: 3,
  billingCycle: 'annual',
  validityMonths: 12,
  userLimit: 25,
  includedUnits: 0,
  overageAllowed: true,
  billingTrigger: 'first_approved_export',
  priceCents: 0,
  pvRateCents: 40,
  batteryRateCents: 40,
  enteredUnit: 'cents',
  creditUnitPriceCents: null,
  creditExpiryMonths: null,
  currency: 'AUD',
  features: [],
  eligibleJobTypes: ['PV', 'PVB'],
  effectiveFrom: '2027-01-01',
  effectiveTo: null,
  changeNote: null,
  createdBy: { id: 'u-self', name: 'Ava Cooper' },
  updatedBy: { id: 'u-self', name: 'Ava Cooper' },
  publishedBy: null,
  publishedAt: null,
  activatedAt: null,
  archivedAt: null,
  cancelledBy: null,
  cancelledAt: null,
  cancelReason: null,
  createdAt: '2026-12-10T00:00:00Z',
  updatedAt: '2026-12-10T00:00:00Z',
  rowVersion: 2,
};

const detail: PlanDetail = {
  ...cards[1]!,
  versions: [
    { id: 'v-4', versionNo: 4, name: 'Growth', status: 'draft', effectiveFrom: '2027-01-01', effectiveTo: null, pvRateCents: 40, batteryRateCents: 40, updatedBy: { id: 'u-self', name: 'Ava Cooper' }, updatedAt: '2026-12-10T00:00:00Z' },
    { id: 'v-3', versionNo: 3, name: 'Growth', status: 'active', effectiveFrom: '2026-07-01', effectiveTo: null, pvRateCents: 40, batteryRateCents: 40, updatedBy: { id: 'u-2', name: 'Rory Bell' }, updatedAt: '2026-06-10T00:00:00Z' },
  ],
};

const options: PlanFormOptions = {
  validityMonths: [1, 3, 6, 12, 24],
  billingCycles: [
    { value: 'monthly', label: 'Monthly', enabled: true, disabledReason: null },
    { value: 'annual', label: 'Annual', enabled: true, disabledReason: null },
  ],
  billingEvents: [{ value: 'first_approved_export', label: 'First approved export', enabled: true, disabledReason: null }],
  billingTriggerDecision: { gate: 'billing_trigger_alternatives', approved: false, itemReference: null, itemStatus: null },
  jobTypes: [
    { value: 'PV', label: 'Solar PV', enabled: true, disabledReason: null },
    { value: 'PVB', label: 'Solar PV + battery', enabled: true, disabledReason: null },
    { value: 'BAT', label: 'Battery only', enabled: false, disabledReason: 'Outside the pilot' },
  ],
  featureFlags: [{ code: 'prepaid_credits', label: 'Prepaid STC credits', description: null }],
  feePreviewSample: { pvUnits: 65, batteryUnits: 154 },
  includedUnitsAllocation: 'pv_first',
  today: '2026-12-19',
  timezone: 'Australia/Melbourne',
};

const impact: PlanVersionImpact = {
  count: 1,
  companies: [{ id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', state: 'VIC', validUntil: '2027-06-30', seatsUsed: 18, seatLimitOverride: null, exceedsUserLimit: false }],
  currency: 'AUD',
  existingPayments: 'unchanged',
  seatWarnings: 0,
  overlaps: [],
  issues: [],
  draftStatus: 'ready',
  today: '2026-12-19',
};

let current: PlanVersionDetail = draft;

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' || request.method === 'DELETE' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me);
  if (path === '/platform/plans' && request.method === 'GET') return json({ items: cards });
  if (path === '/platform/plans/options') return json(options);
  if (path === '/platform/plans/p-growth') return json(detail);
  if (path === '/platform/plans/p-growth/versions' && request.method === 'GET') return json({ planId: 'p-growth', planName: 'Growth', items: detail.versions });
  if (path === '/platform/plans/p-starter/versions') return json({ planId: 'p-starter', planName: 'Starter', items: [] });
  if (path === '/platform/plans/p-growth/versions/v-4' && request.method === 'GET') return json(current);
  if (path === '/platform/plans/p-growth/versions/v-4' && request.method === 'PATCH') {
    const { rowVersion, ...rest } = body as { rowVersion: number };
    current = { ...current, ...rest, rowVersion: rowVersion + 1 };
    return json(current);
  }
  if (path === '/platform/plans/p-growth/versions/v-4/impact') return json(impact);
  if (path === '/platform/plans/p-growth/versions/v-4/schedule') {
    current = { ...current, status: 'scheduled', editable: false, changeNote: (body as { changeNote: string }).changeNote };
    return json(current);
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter(plans.routes, { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  calls.length = 0;
  current = draft;
});

describe('S05 Plans & pricing', () => {
  it('shows plan cards from the API, selects the plan with most companies and lists its price history', async () => {
    renderAt('/plans');
    expect(await screen.findByRole('heading', { name: 'Plans & pricing' })).toBeInTheDocument();
    const growth = await screen.findByLabelText('Growth plan');
    expect(within(growth).getByText('27 companies')).toBeInTheDocument();
    expect(within(growth).getByText('40¢')).toBeInTheDocument();
    expect(within(growth).getByText('PV + PVB')).toBeInTheDocument();
    const trial = screen.getByLabelText('Trial plan');
    expect(within(trial).getByText('To be confirmed')).toBeInTheDocument();
    expect(within(trial).getByText('Pending')).toBeInTheDocument();
    expect(await screen.findByText('Growth • v4')).toBeInTheDocument();
    expect(screen.getByText('Rory Bell')).toBeInTheDocument();
  });

  it('switches the price history when another card is selected', async () => {
    const router = renderAt('/plans');
    await userEvent.click(await screen.findByLabelText('Starter plan'));
    await waitFor(() => expect(router.state.location.search).toBe('?planId=p-starter'));
    expect(await screen.findByText('No price versions yet.')).toBeInTheDocument();
  });
});

describe('S06 Set the STC fee', () => {
  it('shows the open draft with the fee preview for the sample quantities', async () => {
    renderAt('/plans/p-growth/fee');
    expect(await screen.findByText('Growth / Draft version 4 / AUD')).toBeInTheDocument();
    expect(await screen.findByText('A$87.60')).toBeInTheDocument();
    expect(screen.getByText('65 PV × 40¢')).toBeInTheDocument();
    expect(screen.getByText('154 battery × 40¢')).toBeInTheDocument();
    expect(screen.getByLabelText(/Battery only/)).toBeDisabled();
  });

  it('rejects fractional cents and autosaves valid rates on blur', async () => {
    renderAt('/plans/p-growth/fee');
    const pv = await screen.findByLabelText(/PV rate in cents/);
    await userEvent.clear(pv);
    await userEvent.type(pv, '40.5');
    await userEvent.tab();
    expect(await screen.findByText(/Enter a whole number of cents/)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)?.body).not.toHaveProperty('pvRateCents');

    await userEvent.clear(pv);
    await userEvent.type(pv, '45');
    await userEvent.tab();
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toMatchObject({ pvRateCents: 45, batteryRateCents: 40 }));
    expect(await screen.findByText('Draft saved')).toBeInTheDocument();
    expect(screen.getByText('A$90.85')).toBeInTheDocument();
  });

  it('schedules the draft with a change note', async () => {
    const router = renderAt('/plans/p-growth/fee');
    await screen.findByText('Growth / Draft version 4 / AUD');
    await waitFor(() => expect(screen.getByText('Ready to schedule')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /Schedule rate/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Schedule Growth version 4' });
    expect(within(dialog).getByText('Bayline Solar')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /Schedule rate/ }));
    expect(await within(dialog).findByText('Enter a change note.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Change note/), 'Rates held for 2027.');
    await userEvent.click(within(dialog).getByRole('button', { name: /Schedule rate/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/plans'));
    const call = calls.find((c) => c.path.endsWith('/schedule'));
    expect(call?.body).toMatchObject({ changeNote: 'Rates held for 2027.' });
  });
});
