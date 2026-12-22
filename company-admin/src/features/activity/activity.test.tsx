import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider, todayIso } from '@solara/ui';
import { beforeEach, describe, expect, it } from 'vitest';
import activity from './index';
import type { ActivityItem } from './api';
import { periodRange, subjectHref } from './labels';

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
}

const calls: Call[] = [];
const state = { permissions: ['activity.read', 'activity.export', 'team.read'] as string[] };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = () => ({
  user: { id: 'u1', email: 'nina@example.test', firstName: 'Nina', lastName: 'Patel', initials: 'NP', mobile: null, mfaEnabled: true },
  surface: 'company',
  company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active', restricted: false, legalName: 'Bayline Solar Pty Ltd', timezone: 'Australia/Melbourne', subscriptionEndedOn: null },
  membership: { id: 'm1', jobTitle: 'Administrator', roles: [] },
  platformRole: null,
  permissions: state.permissions.map((code) => ({ code, scope: 'company' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

const row: ActivityItem = {
  id: 'e-1',
  seq: 10,
  occurredAt: new Date().toISOString(),
  actorKind: 'company_user',
  actorDisplay: 'Leo Chen',
  actorUserId: 'u-leo',
  companyId: 'c-1',
  companyCode: 'AU-042',
  companyName: 'Bayline Solar',
  module: 'field_capture',
  action: 'evidence.captured',
  actionLabel: 'Captured battery label',
  entityType: 'evidence_asset',
  entityId: 'a-5',
  reference: 'Module 05',
  result: 'saved',
  reason: null,
  source: 'field_app',
  correlationId: null,
  hasChanges: false,
  jobId: 'j-1',
  jobNumber: 'SL-1048',
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  calls.push({ method: request.method, path, query: url.searchParams });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/activity') return json({ items: [row], page: 1, pageSize: 25, total: 1, timezone: 'Australia/Melbourne' });
  if (path === '/activity/export') return new Response('a,b\n', { status: 200, headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="activity.csv"' } });
  if (path === '/team/members') return json({ items: [{ id: 'm-leo', userId: 'u-leo', fullName: 'Leo Chen' }], page: 1, pageSize: 100, total: 1 });
  if (path === '/activity/location-access') {
    return json({
      items: [
        {
          id: 'l-1',
          occurredAt: '2026-12-17T03:00:00Z',
          companyId: 'c-1',
          companyCode: 'AU-042',
          companyName: 'Bayline Solar',
          actorType: 'support',
          actorDisplay: 'Ava Cooper',
          actorUserId: 'u-ava',
          subjectType: 'evidence_asset',
          subjectId: 'a-5',
          itemCount: 1,
          dataKinds: ['coordinates', 'distance'],
          purpose: 'support_investigation',
          source: 'web',
          endpoint: null,
          jobId: 'j-1',
          jobNumber: 'SL-1048',
          supportGrantId: 'g-1',
          correlationId: null,
        },
      ],
      page: 1,
      pageSize: 25,
      total: 1,
      timezone: 'Australia/Melbourne',
    });
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...activity.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const lastActivityQuery = () => calls.filter((c) => c.path === '/activity').at(-1)!.query;

beforeEach(() => {
  calls.length = 0;
  state.permissions = ['activity.read', 'activity.export', 'team.read'];
  if (!URL.createObjectURL) Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
});

describe('C30 Activity', () => {
  it('registers /activity behind activity.read', () => {
    expect(activity.routes[0]).toMatchObject({ path: '/activity', handle: { title: 'Activity', permission: 'activity.read' } });
    expect(subjectHref({ entityType: 'evidence_asset', entityId: 'a-5', jobId: 'j-1' })).toBe('/jobs/j-1/photos/a-5');
    expect(subjectHref({ entityType: 'support_grant', entityId: 'g-1', jobId: null })).toBe('/support/g-1');
    expect(periodRange('all', 'Australia/Melbourne')).toEqual({});
  });

  it('shows today’s events by default with the job column and result pill', async () => {
    renderAt('/activity');
    const table = await screen.findByRole('table', { name: 'Event history' });
    expect(await within(table).findByText('Captured battery label')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'SL-1048' })).toHaveAttribute('href', '/jobs/j-1');
    expect(within(table).getByText('Saved')).toBeInTheDocument();
    const today = todayIso('Australia/Melbourne');
    expect(lastActivityQuery().get('from')).toBe(today);
    expect(lastActivityQuery().get('to')).toBe(today);
  });

  it('filters by event type and team through the URL', async () => {
    const user = userEvent.setup();
    const router = renderAt('/activity');
    await screen.findByText('Captured battery label');
    await user.click(screen.getByRole('button', { name: /^Event type:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Field capture' }));
    await waitFor(() => expect(lastActivityQuery().get('eventType')).toBe('field_capture'));
    await waitFor(() => expect(calls.some((c) => c.path === '/team/members')).toBe(true));
    await user.click(screen.getByRole('button', { name: /^Team:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Leo Chen' }));
    await waitFor(() => expect(lastActivityQuery().get('actorId')).toBe('u-leo'));
    expect(router.state.location.search).toContain('actorId=u-leo');
  });

  it('opens deep links for one job on all dates', async () => {
    renderAt('/activity?jobId=j-1');
    expect(await screen.findByText('Showing events for SL-1048.')).toBeInTheDocument();
    expect(lastActivityQuery().get('jobId')).toBe('j-1');
    expect(lastActivityQuery().get('from')).toBeNull();
  });

  it('exports with the same filters', async () => {
    const user = userEvent.setup();
    renderAt('/activity?eventType=billing');
    await screen.findByText('Captured battery label');
    await user.click(screen.getByRole('button', { name: /Export CSV/ }));
    await waitFor(() => expect(calls.some((c) => c.path === '/activity/export')).toBe(true));
    const query = calls.find((c) => c.path === '/activity/export')!.query;
    expect(query.get('eventType')).toBe('billing');
    expect(query.get('page')).toBeNull();
  });

  it('hides export without activity.export and shows the location access log', async () => {
    state.permissions = ['activity.read'];
    const user = userEvent.setup();
    renderAt('/activity');
    await screen.findByText('Captured battery label');
    expect(screen.queryByRole('button', { name: /Export CSV/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Team:/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Location access' }));
    const table = await screen.findByRole('table', { name: 'Location data access' });
    expect(await within(table).findByText('Ava Cooper')).toBeInTheDocument();
    expect(within(table).getByText('Solara support (approved access)')).toBeInTheDocument();
    expect(within(table).getByText('Coordinates')).toBeInTheDocument();
  });
});
