import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it } from 'vitest';
import support from './index';
import type { CompanySupportRequestDetail } from './api';
import { durationLabel, statusLabel } from './labels';

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

const calls: Call[] = [];
const state = { status: 'pending' as CompanySupportRequestDetail['status'], grantFails: false };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = () => ({
  user: { id: 'u1', email: 'nina@example.test', firstName: 'Nina', lastName: 'Patel', initials: 'NP', mobile: null, mfaEnabled: true },
  surface: 'company',
  company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active', restricted: false, legalName: 'Bayline Solar Pty Ltd', timezone: 'Australia/Melbourne', subscriptionEndedOn: null },
  membership: { id: 'm1', jobTitle: 'Administrator', roles: [] },
  platformRole: null,
  permissions: [{ code: 'support.approve', scope: 'company' }],
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

function detail(): CompanySupportRequestDetail {
  const granted = state.status === 'granted';
  return {
    id: '11111111-1111-4111-8111-111111111111',
    number: 'SUP-081',
    status: state.status,
    expiredBeforeDecision: false,
    requesterLabel: 'Platform support',
    scopeLabel: 'One upload event',
    job: { id: 'j-1', number: 'SL-1048' },
    durationMinutes: 30,
    createdAt: '2026-12-17T22:58:00Z',
    requestExpiresAt: '2099-12-18T22:58:00Z',
    grantedUntil: granted ? '2099-12-18T03:45:00Z' : null,
    reasonLabel: 'Upload error investigation',
    reasonDetail: 'Investigate a stalled upload for SL-1048',
    requesterName: 'Ava Cooper',
    evidenceDownloadAllowed: false,
    decidedBy: granted ? { id: 'u1', name: 'Nina Patel' } : null,
    decidedAt: granted ? '2026-12-18T03:15:00Z' : null,
    priorRequest: { number: 'SUP-070', purpose: 'Invoice check', durationMinutes: 20, result: 'Revoked' },
    accessLog: granted
      ? [{ id: 'e-1', occurredAt: '2026-12-18T03:20:00Z', actorName: 'Ava Cooper', action: 'download_attempt', objectType: 'upload_event', objectId: null, result: 'denied', denialCode: 'DOWNLOAD_DENIED' }]
      : [],
  };
}

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  calls.push({ method: request.method, path, query: url.searchParams, body: text ? JSON.parse(text) : undefined });
  const id = '11111111-1111-4111-8111-111111111111';
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/support-requests') {
    const { accessLog: _a, reasonLabel: _r, reasonDetail: _d, requesterName: _n, evidenceDownloadAllowed: _e, decidedBy: _b, decidedAt: _t, priorRequest: _p, ...summary } = detail();
    return json({ items: [summary, { ...summary, id: 'x-2', number: 'SUP-070', status: 'revoked', job: null, scopeLabel: 'Invoice check' }], page: 1, pageSize: 20, total: 2 });
  }
  if (path === `/support-requests/${id}`) return json(detail());
  if (path === `/support-requests/${id}/grant`) {
    if (state.grantFails) return json({ statusCode: 409, code: 'REQUEST_EXPIRED', message: 'This request expired before a decision.', requestId: 'r-1' }, 409);
    state.status = 'granted';
    return json({ id, number: 'SUP-081', status: 'granted', grantedUntil: '2099-12-18T03:45:00Z', jobId: 'j-1' });
  }
  if (path === `/support-requests/${id}/decline`) {
    state.status = 'declined';
    return json({ id, number: 'SUP-081', status: 'declined', grantedUntil: null, jobId: 'j-1' });
  }
  if (path === `/support-requests/${id}/revoke`) {
    state.status = 'revoked';
    return json({ id, number: 'SUP-081', status: 'revoked', grantedUntil: null, jobId: 'j-1' });
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...support.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const DETAIL = '/support/11111111-1111-4111-8111-111111111111';
const last = (method: string, suffix: string) => calls.filter((c) => c.method === method && c.path.endsWith(suffix)).at(-1);

beforeEach(() => {
  calls.length = 0;
  state.status = 'pending';
  state.grantFails = false;
});

describe('C51 Support request', () => {
  it('registers the list and detail behind support.approve', () => {
    expect(support.routes.map((r) => r.path)).toEqual(['/support', '/support/:requestId']);
    expect(support.routes.every((r) => (r.handle as { permission: string }).permission === 'support.approve')).toBe(true);
    expect(durationLabel(30)).toBe('30 minutes');
    expect(durationLabel(60)).toBe('1 hour');
    expect(statusLabel({ status: 'pending', grantedUntil: null, expiredBeforeDecision: false }, 'Australia/Melbourne')).toBe('Awaiting company approval');
  });

  it('lists requests with status pills and links', async () => {
    renderAt('/support');
    const table = await screen.findByRole('table', { name: 'Support requests' });
    expect(await within(table).findByText('SUP-081')).toBeInTheDocument();
    expect(within(table).getByText('Pending')).toBeInTheDocument();
    expect(within(table).getByText('Revoked')).toBeInTheDocument();
  });

  it('shows the requested scope and grants access, then opens the job activity', async () => {
    const user = userEvent.setup();
    const router = renderAt(DETAIL);
    expect(await screen.findByText('SUP-081 / Bayline Solar / Awaiting company approval')).toBeInTheDocument();
    expect(screen.getByText('Upload error investigation')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'SL-1048' })).toHaveAttribute('href', '/jobs/j-1');
    expect(screen.getByText('Denied')).toBeInTheDocument();
    expect(screen.getByText('SUP-070')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Grant access/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1/activity'));
    expect(last('POST', '/grant')).toBeTruthy();
  });

  it('declines with an optional reason and returns to notifications', async () => {
    const user = userEvent.setup();
    const router = renderAt(DETAIL);
    await user.click(await screen.findByRole('button', { name: /^Decline$/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Decline support request' });
    await user.type(within(dialog).getByLabelText(/Reason/), 'Not needed any more');
    await user.click(within(dialog).getByRole('button', { name: 'Decline request' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/notifications'));
    expect(last('POST', '/decline')!.body).toEqual({ reason: 'Not needed any more' });
  });

  it('shows the active grant with the access log and revokes it early', async () => {
    state.status = 'granted';
    const user = userEvent.setup();
    renderAt(DETAIL);
    expect(await screen.findByText('Access active')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Grant access/ })).not.toBeInTheDocument();
    const log = screen.getByRole('table', { name: 'Access log' });
    expect(within(log).getByText('Download attempt')).toBeInTheDocument();
    expect(within(log).getByText('Denied (downloads disabled)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Revoke access now/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Revoke support access' });
    await user.click(within(dialog).getByRole('button', { name: 'Revoke access' }));
    await waitFor(() => expect(last('POST', '/revoke')).toBeTruthy());
    expect(last('POST', '/revoke')!.body).toEqual({});
    expect(await screen.findByText('Access revoked')).toBeInTheDocument();
  });

  it('explains a failed grant', async () => {
    state.grantFails = true;
    const user = userEvent.setup();
    renderAt(DETAIL);
    await user.click(await screen.findByRole('button', { name: /Grant access/ }));
    expect(await screen.findByText('The decision wasn’t saved')).toBeInTheDocument();
  });
});
