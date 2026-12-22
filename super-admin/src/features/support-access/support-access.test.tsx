import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import supportAccess from './index';
import type { ScopedResource, SupportRequestDetail, SupportRequestOptions, SupportRequestSummary } from './api';
import { pillValue } from './labels';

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
const state = { status: 'active' as SupportRequestDetail['status'], resourceDenied: false, jobInvalid: false };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = {
  user: { id: 'u-self', email: 'ava@example.test', firstName: 'Ava', lastName: 'Cooper', initials: 'AC', mobile: null, mfaEnabled: true },
  surface: 'platform',
  company: null,
  membership: null,
  platformRole: { code: 'platform_support', name: 'Platform support' },
  permissions: ['platform.companies.read', 'platform.support.request', 'platform.support.access'].map((code) => ({ code, scope: 'platform' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
};

const options: SupportRequestOptions = {
  durations: [15, 30, 60].map((minutes) => ({ minutes, label: `${minutes} minutes` })),
  maxDurationMinutes: 60,
  requestLapseHours: 24,
  scopes: [
    { value: 'upload_event', label: 'One upload event', requiresJob: true },
    { value: 'delivery_log', label: 'Delivery log', requiresJob: false },
    { value: 'user_access', label: 'User access check', requiresJob: false },
  ],
  companies: [
    { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar' },
    { id: 'c-2', code: 'AU-041', tradingName: 'Bayside Energy' },
  ],
};

function summary(overrides: Partial<SupportRequestSummary> = {}): SupportRequestSummary {
  return {
    id: 'g-1',
    reference: 'SUP-081',
    company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar' },
    scopeType: 'upload_event',
    scopeLabel: 'Upload event',
    job: { id: 'j-1', number: 'SL-1048' },
    durationMinutes: 30,
    status: 'pending',
    requestedBy: { id: 'u-self', name: 'Ava Cooper' },
    createdAt: '2026-12-17T22:58:00Z',
    requestExpiresAt: '2026-12-18T22:58:00Z',
    startsAt: null,
    expiresAt: null,
    ...overrides,
  };
}

function detail(): SupportRequestDetail {
  const active = state.status === 'active';
  return {
    ...summary({ status: state.status, startsAt: active ? '2026-12-18T03:12:00Z' : null, expiresAt: active ? '2099-12-18T03:42:00Z' : null }),
    purpose: 'Investigate a stalled upload for SL-1048',
    uploadRef: null,
    downloadAllowed: false,
    approverLabel: 'Company Admin',
    decidedBy: active ? { id: 'u-nina', name: 'Nina Patel' } : null,
    decidedAt: active ? '2026-12-18T03:12:00Z' : null,
    decisionNote: null,
    withdrawnAt: null,
    revokedAt: null,
    revokedReason: null,
    endedAt: null,
    endReason: null,
    canOpen: active,
    accessLog: [
      {
        id: 'e-1',
        occurredAt: '2026-12-18T03:15:00Z',
        actorName: 'Ava Cooper',
        action: 'resource_viewed',
        objectType: 'upload_event',
        objectId: '7f3c2a91-0000-4000-8000-000000000000',
        result: 'allowed',
        denialCode: null,
      },
    ],
    rowVersion: 2,
  };
}

const resource: ScopedResource = {
  grantId: 'g-1',
  reference: 'SUP-081',
  scopeType: 'upload_event',
  title: 'Upload event',
  expiresAt: '2099-12-18T03:42:00Z',
  fields: [
    { label: 'Job', value: 'SL-1048' },
    { label: 'Checksum', value: 'Mismatch' },
  ],
  table: null,
  downloadsAllowed: false,
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me);
  if (path === '/platform/support-access/options') return json(options);
  if (path === '/platform/support-access/companies/c-1/summary') {
    return json({ companyId: 'c-1', approverRoles: ['Company Admin', 'Operations Manager'], approverLabel: 'Company Admin or Operations Manager', approverCount: 2, current: summary(), requestLapseHours: 24 });
  }
  if (path === '/platform/support-access/requests' && request.method === 'GET') {
    const items = [summary(), summary({ id: 'g-0', reference: 'SUP-079', company: options.companies[1]!, scopeType: 'delivery_log', scopeLabel: 'Delivery log', job: null, status: 'lapsed', durationMinutes: 15 })];
    const companyId = url.searchParams.get('companyId');
    const filtered = companyId ? items.filter((i) => i.company.id === companyId) : items;
    return json({ items: filtered, page: 1, pageSize: 10, total: filtered.length });
  }
  if (path === '/platform/support-access/requests' && request.method === 'POST') {
    if (state.jobInvalid) {
      return json({ statusCode: 422, code: 'VALIDATION_FAILED', message: 'Check the highlighted fields.', fieldErrors: { jobRef: ['No job with this number in Bayline Solar.'] }, requestId: 'r-v' }, 422);
    }
    return json({ ...detail(), id: 'g-new', reference: body.ticket, status: 'pending' }, 201);
  }
  if (path === '/platform/support-access/requests/g-1') return json(detail());
  if (path === '/platform/support-access/requests/g-1/resource') {
    if (state.resourceDenied) return json({ statusCode: 403, code: 'GRANT_NOT_ACTIVE', message: 'This support access has ended.', requestId: 'r-d' }, 403);
    return json(resource);
  }
  if (path === '/platform/support-access/requests/g-1/end') {
    state.status = 'ended';
    return json(detail());
  }
  if (path === '/platform/support-access/requests/g-1/withdraw') {
    state.status = 'withdrawn';
    return json(detail());
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...supportAccess.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const lastCall = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  state.status = 'active';
  state.resourceDenied = false;
  state.jobInvalid = false;
});

describe('Support access feature', () => {
  it('registers the nav entry and routes with platform.support.request', () => {
    expect(supportAccess.nav?.[0]).toMatchObject({ group: 'Operations', order: 160, label: 'Support access', to: '/support-access', permission: 'platform.support.request' });
    expect(supportAccess.routes.map((r) => r.path)).toEqual(['/support-access', '/support-access/:requestId']);
    expect(pillValue('lapsed')).toBe('not_answered');
    expect(pillValue('ended')).toBe('revoked');
  });

  it('S20 lists recent requests with status pills and filters by company from the URL', async () => {
    renderAt('/support-access');
    const table = await screen.findByRole('table', { name: 'Recent support requests' });
    await within(table).findByText('SUP-081');
    expect(within(table).getByText('Upload event • SL-1048')).toBeInTheDocument();
    expect(within(table).getByText('Not answered')).toBeInTheDocument();
    expect(within(table).getByText('Pending')).toBeInTheDocument();
    expect(screen.getByText('Disabled')).toBeInTheDocument();
  });

  it('S20 requests company approval, shows a job field error and navigates to the request on success', async () => {
    state.jobInvalid = true;
    const router = renderAt('/support-access?companyId=c-1');
    await screen.findByRole('table', { name: 'Recent support requests' });
    // Current access for the company comes from its pending request.
    expect(await screen.findByText('Pending • SUP-081')).toBeInTheDocument();
    // The approver comes from the company's roles holding support.approve, not a fixed label.
    expect(screen.getByText('Company Admin or Operations Manager')).toBeInTheDocument();
    expect(screen.getByText('After 24 hours')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Ticket/), 'sup-090');
    const scope = screen.getByRole('combobox', { name: /Scope/ });
    await waitFor(() => expect(within(scope).getByRole('option', { name: 'One upload event' })).toBeInTheDocument());
    await userEvent.selectOptions(scope, 'upload_event');
    await userEvent.type(screen.getByLabelText(/^Reason/), 'Investigate a stalled upload');
    await userEvent.click(screen.getByRole('button', { name: 'Request company approval' }));
    expect(await screen.findByText('Enter the job number from the ticket.')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Job reference/), 'SL-9999');
    await userEvent.click(screen.getByRole('button', { name: 'Request company approval' }));
    expect(await screen.findByText('No job with this number in Bayline Solar.')).toBeInTheDocument();
    expect(lastCall('POST', '/platform/support-access/requests')?.body).toEqual({
      companyId: 'c-1',
      ticket: 'SUP-090',
      scopeType: 'upload_event',
      jobRef: 'SL-9999',
      durationMinutes: 30,
      reason: 'Investigate a stalled upload',
    });

    state.jobInvalid = false;
    await userEvent.click(screen.getByRole('button', { name: 'Request company approval' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/support-access/g-new'));
  });

  it('S20-A opens the scoped record, shows the access log and ends access with a reason', async () => {
    renderAt('/support-access/g-1');
    expect(await screen.findByRole('heading', { name: 'Support request' })).toBeInTheDocument();
    expect(screen.getByText(/SUP-081 \/ Bayline Solar \/ Access active until/)).toBeInTheDocument();
    expect(screen.getByText('Temporary access active')).toBeInTheDocument();
    const log = screen.getByRole('table', { name: 'Access log' });
    expect(within(log).getByText('Viewed upload event')).toBeInTheDocument();
    expect(within(log).getByText('Allowed')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Open scoped view' }));
    expect(await screen.findByRole('heading', { name: 'Scoped record' })).toBeInTheDocument();
    expect(screen.getByText('Mismatch')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'End access now' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.type(within(dialog).getByRole('textbox'), 'Issue resolved');
    await userEvent.click(within(dialog).getByRole('button', { name: 'End access now' }));
    await waitFor(() => expect(lastCall('POST', '/platform/support-access/requests/g-1/end')?.body).toEqual({ reason: 'Issue resolved' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Scoped record' })).not.toBeInTheDocument());
    expect(await screen.findByText(/SUP-081 \/ Bayline Solar \/ Revoked/)).toBeInTheDocument();
  });

  it('S20-A shows the server denial when the grant is no longer active', async () => {
    state.resourceDenied = true;
    renderAt('/support-access/g-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Open scoped view' }));
    expect(await screen.findByText('This support access has ended.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Scoped record' })).not.toBeInTheDocument();
  });
});
