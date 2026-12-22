import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import companies from './index';
import type { CompanyDetail, CompanyListItem, CompanyPage, CompanyUsage, PlanOptionList, SuspensionImpact } from './api';
import { defaultValidUntil, isValidAbn } from './labels';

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
const state = { duplicateOnce: false, permissions: ['platform.companies.read', 'platform.companies.manage', 'platform.support.request'] };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = () => ({
  user: { id: 'u-self', email: 'ava@example.test', firstName: 'Ava', lastName: 'Cooper', initials: 'AC', mobile: null, mfaEnabled: true },
  surface: 'platform',
  company: null,
  membership: null,
  platformRole: { code: 'platform_owner', name: 'Platform owner' },
  permissions: state.permissions.map((code) => ({ code, scope: 'platform' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

function listItem(overrides: Partial<CompanyListItem>): CompanyListItem {
  return {
    id: 'c-1',
    companyId: 'c-1',
    code: 'AU-042',
    legalName: 'Bayline Solar Pty Ltd',
    tradingName: 'Bayline Solar',
    abnLast3: '581',
    state: 'VIC',
    status: 'active',
    displayStatus: 'active',
    lifecycleStatus: 'active',
    statusChangedAt: '2026-01-01T00:00:00Z',
    plan: { id: 'p-1', name: 'Growth' },
    validFrom: '2026-01-01',
    validUntil: '2027-06-30',
    daysToExpiry: 193,
    paidStcsMtd: 1284,
    serviceFeesMtdCents: 89880,
    primaryAdmin: { name: 'Nina Patel', email: 'nina@bayline.test' },
    ...overrides,
  };
}

const page: CompanyPage = {
  items: [listItem({}), listItem({ id: 'c-2', companyId: 'c-2', code: 'AU-041', tradingName: 'Bayside Energy', state: 'NSW', status: 'suspended', displayStatus: 'suspended', lifecycleStatus: 'suspended' })],
  page: 1,
  pageSize: 25,
  total: 2,
  activeCount: 1,
  companyCount: 2,
  renewalWarningDays: 30,
};

const detail: CompanyDetail = {
  id: 'c-1',
  code: 'AU-042',
  legalName: 'Bayline Solar Pty Ltd',
  tradingName: 'Bayline Solar',
  abn: '51824753556',
  state: 'VIC',
  timezone: 'Australia/Melbourne',
  status: 'active',
  lifecycleStatus: 'active',
  statusChangedAt: '2026-01-01T00:00:00Z',
  validFrom: '2026-01-01',
  validUntil: '2027-06-30',
  daysToExpiry: 193,
  renewalWarningDays: 30,
  primaryAdmin: { userId: 'u-nina', membershipId: 'm-nina', fullName: 'Nina Patel', email: 'nina@bayline.test', activated: true, invitation: null },
  subscription: { id: 's-1', planId: 'p-1', planName: 'Growth', planVersionId: 'pv-1', status: 'active', validFrom: '2026-01-01', validUntil: '2027-06-30', seatLimit: 25 },
  suspension: null,
  archivedAt: null,
  activatedAt: '2026-01-02T00:00:00Z',
  createdAt: '2025-12-20T00:00:00Z',
  lifecycle: { openJobs: 3, pendingPayments: 0, canArchive: false, archiveBlockedReason: 'Close 3 open jobs first.' },
  rowVersion: 4,
};

const usage: CompanyUsage = {
  month: '2026-12',
  paidStcs: 1284,
  serviceFeesCents: 89880,
  usageRate: { pvCents: 70, batteryCents: 70 },
  activeSeats: 18,
  userLimit: 25,
  estimatedUnbilledStcs: 312,
  estimatedJobs: 9,
};

const plans: PlanOptionList = {
  on: '2026-12-19',
  items: [
    {
      planId: 'p-1',
      planCode: 'GROWTH',
      planName: 'Growth',
      versionId: 'pv-1',
      versionNo: 1,
      validityMonths: 12,
      userLimit: 25,
      billingCycle: 'per_use',
      billingTrigger: 'first_approved_export',
      billingTriggerLabel: 'First approved export',
      priceCents: 0,
      pvRateCents: 70,
      batteryRateCents: 70,
      eligibleJobTypes: ['PV', 'PVB'],
      includedUnits: 0,
    },
    {
      planId: 'p-2',
      planCode: 'SCALE',
      planName: 'Scale',
      versionId: 'pv-2',
      versionNo: 1,
      validityMonths: 12,
      userLimit: 60,
      billingCycle: 'per_use',
      billingTrigger: 'first_approved_export',
      billingTriggerLabel: 'First approved export',
      priceCents: 0,
      pvRateCents: 60,
      batteryRateCents: 60,
      eligibleJobTypes: ['PV', 'PVB'],
      includedUnits: 0,
    },
  ],
};

const impact: SuspensionImpact = {
  activeUsers: 18,
  openJobs: 12,
  unsyncedDevices: 2,
  recoveryContact: { id: 'u-nina', name: 'Nina Patel', email: 'nina@bayline.test' },
  currentStatus: 'active',
  suspendedAt: null,
  tradingName: 'Bayline Solar',
  code: 'AU-042',
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/platform/companies' && request.method === 'GET') return json(page);
  if (path === '/platform/companies/plan-options') return json(plans);
  if (path === '/platform/companies' && request.method === 'POST') {
    if (state.duplicateOnce && !body.confirmDuplicate) {
      return json({ statusCode: 409, code: 'POSSIBLE_DUPLICATE', message: 'Harbour Energy Pty Ltd already exists as AU-017.', requestId: 'req-d' }, 409);
    }
    return json({ id: 'c-new', code: 'AU-043', status: 'invited', tradingName: body.tradingName, invitationSentTo: body.admin.email, invitationExpiresAt: '2026-12-26T00:00:00Z' }, 201);
  }
  if (path === '/platform/companies/c-1' && request.method === 'GET') return json(detail);
  if (path === '/platform/companies/c-1' && request.method === 'PATCH') return json({ id: 'c-1', tradingName: 'Bayline Solar', rowVersion: 5 });
  if (path === '/platform/companies/c-1/usage') return json(usage);
  if (path === '/platform/companies/c-1/status-history') {
    return json({
      items: [
        {
          id: 'h-1',
          fromStatus: 'invited',
          toStatus: 'active',
          reasonCode: null,
          reason: 'Administrator activated',
          internalNote: null,
          reviewOn: null,
          sessionsRevoked: false,
          effectiveAt: '2026-01-02T00:00:00Z',
          actorType: 'system',
          actorName: null,
        },
      ],
    });
  }
  if (path === '/platform/companies/c-1/suspension-impact') return json(impact);
  if (path === '/platform/companies/c-1/suspend') return json({ id: 'c-1', status: 'suspended', lifecycleStatus: 'suspended', tradingName: 'Bayline Solar', sessionsRevoked: 0 });
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...companies.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const lastCall = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  state.duplicateOnce = false;
  state.permissions = ['platform.companies.read', 'platform.companies.manage', 'platform.support.request'];
});

describe('labels', () => {
  it('checks ABNs with the ATO checksum and computes the default Valid until', () => {
    expect(isValidAbn('51 824 753 556')).toBe(true);
    expect(isValidAbn('51824753557')).toBe(false);
    expect(defaultValidUntil('2026-12-19', 12)).toBe('2027-12-18');
    expect(defaultValidUntil('2026-01-31', 1)).toBe('2026-02-27');
  });
});

describe('Companies feature', () => {
  it('registers nav and routes with platform permissions', () => {
    expect(companies.nav?.[0]).toMatchObject({ group: 'Overview', order: 20, label: 'Companies', to: '/companies', permission: 'platform.companies.read' });
    expect(companies.routes.map((r) => [r.path, (r.handle as { permission: string }).permission])).toEqual([
      ['/companies', 'platform.companies.read'],
      ['/companies/new', 'platform.companies.manage'],
      ['/companies/:companyId', 'platform.companies.read'],
      ['/companies/:companyId/suspend', 'platform.companies.manage'],
    ]);
  });

  it('S03 lists companies from the API with status pills, the active count and filters in the URL', async () => {
    const router = renderAt('/companies');
    const table = await screen.findByRole('table', { name: 'Company directory' });
    await within(table).findByText('Bayline Solar');
    expect(within(table).getByText('Victoria • AU-042')).toBeInTheDocument();
    expect(within(table).getAllByText('A$898.80')).toHaveLength(2);
    expect(within(table).getByText('Suspended')).toBeInTheDocument();
    expect(screen.getByText('1 active')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Status: All statuses' }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /Suspended/ }));
    await waitFor(() => expect(router.state.location.search).toContain('status=suspended'));
    await waitFor(() => expect(lastCall('GET', '/platform/companies')?.query.get('status')).toBe('suspended'));
  });

  it('S04 shows usage with Estimated (not billed) and asks for a reason when the plan changes', async () => {
    renderAt('/companies/c-1');
    expect(await screen.findByRole('heading', { name: 'Bayline Solar' })).toBeInTheDocument();
    expect(screen.getByText(/AU-042 \/ Victoria \/ Active since 1 January 2026/)).toBeInTheDocument();
    expect(await screen.findByText('312 STCs • 9 jobs')).toBeInTheDocument();
    expect(screen.getByText('Estimated (not billed)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open ledger/ })).toHaveAttribute('href', '/ledger?companyId=c-1');

    const plan = screen.getByLabelText('Subscription');
    await waitFor(() => expect(within(plan).getByRole('option', { name: 'Scale' })).toBeInTheDocument());
    await userEvent.selectOptions(plan, 'p-2');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reason for this change' });
    await userEvent.selectOptions(within(dialog).getByLabelText(/Reason/), 'plan_change');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(lastCall('PATCH', '/platform/companies/c-1')).toBeDefined());
    expect(lastCall('PATCH', '/platform/companies/c-1')?.body).toMatchObject({
      rowVersion: 4,
      subscription: { planId: 'p-2', validFrom: '2026-01-01', validUntil: '2027-06-30' },
      reason: { code: 'plan_change' },
    });
  });

  it('S22 creates the company, handles a possible duplicate and invites the administrator', async () => {
    state.duplicateOnce = true;
    const router = renderAt('/companies/new');
    await screen.findByRole('heading', { name: 'Add a company' });
    await userEvent.type(screen.getByLabelText(/Legal name/), 'Harbour Energy Pty Ltd');
    await userEvent.type(screen.getByLabelText(/Trading name/), 'Harbour Energy');
    await userEvent.selectOptions(screen.getByLabelText(/^State/), 'QLD');
    await userEvent.type(screen.getByLabelText(/Administrator/), 'Priya Shah');
    await userEvent.type(screen.getByLabelText(/Work email/), 'priya@harbour.test');
    const plan = screen.getByRole('combobox', { name: /^Subscription/ });
    await waitFor(() => expect(within(plan).getByRole('option', { name: 'Growth' })).toBeInTheDocument());
    await userEvent.selectOptions(plan, 'p-1');
    expect(screen.getByLabelText(/Company time zone/)).toHaveValue('Australia/Brisbane');
    // Plan preview reads the plan's billing trigger and labels job types as designed.
    expect(screen.getByText('First approved export')).toBeInTheDocument();
    expect(screen.getByText('PV and PV + battery')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Create and invite' }));
    expect(await screen.findByText('Harbour Energy Pty Ltd already exists as AU-017.')).toBeInTheDocument();
    const first = lastCall('POST', '/platform/companies')?.body as Record<string, unknown>;
    expect(first).toMatchObject({ legalName: 'Harbour Energy Pty Ltd', state: 'QLD', timezone: 'Australia/Brisbane', planId: 'p-1', reasonCode: 'new_company', admin: { fullName: 'Priya Shah', email: 'priya@harbour.test' } });
    expect(first.validFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(first.validUntil).toBe(defaultValidUntil(first.validFrom as string, 12));

    await userEvent.click(screen.getByRole('button', { name: 'Create anyway' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/companies/c-new'));
    expect(lastCall('POST', '/platform/companies')?.body).toMatchObject({ confirmDuplicate: true });
  });

  it('S23 shows the impact and suspends with a reason and review date', async () => {
    const router = renderAt('/companies/c-1/suspend');
    expect(await screen.findByText('18 active users')).toBeInTheDocument();
    expect(screen.getByText('Nina Patel')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm suspension' }));
    expect(await screen.findByText('Choose a reason.')).toBeInTheDocument();
    expect(lastCall('POST', '/platform/companies/c-1/suspend')).toBeUndefined();

    await userEvent.selectOptions(screen.getByLabelText(/^Reason/), 'security_incident');
    expect(screen.getByLabelText(/Sign out all company users now/)).toBeChecked();
    await userEvent.type(screen.getByLabelText(/Internal note/), 'Compromised admin token');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm suspension' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/companies'));
    expect(lastCall('POST', '/platform/companies/c-1/suspend')?.body).toEqual({ reason: 'security_incident', note: 'Compromised admin token', revokeSessions: true });
  });
});
