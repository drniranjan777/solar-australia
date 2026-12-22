import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it } from 'vitest';
import activity from './index';
import type { AuditEventDetail, AuditEventItem, AuditEventPage, LocationAccessPage } from './api';
import { periodPhrase, periodRange, referenceHref } from './labels';

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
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
  permissions: ['platform.audit.read', 'platform.ledger.read', 'platform.companies.read'].map((code) => ({ code, scope: 'platform' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
};

const event: AuditEventItem = {
  id: 'e-1',
  seq: 1042,
  occurredAt: '2026-12-17T03:12:00Z',
  actorKind: 'platform_user',
  actorDisplay: 'Ava Cooper',
  actorUserId: 'u-self',
  companyId: 'c-1',
  companyCode: 'AU-042',
  companyName: 'Bayline Solar',
  module: 'ledger',
  action: 'ledger.adjustment_approved',
  actionLabel: 'Approved credit request',
  entityType: 'credit_adjustment',
  entityId: 'adj-1',
  reference: 'CS-1799',
  result: 'approved',
  reason: 'Goodwill',
  source: 'super_admin_web',
  correlationId: 'corr-1',
  hasChanges: true,
};

const page: AuditEventPage = {
  items: [event, { ...event, id: 'e-2', seq: 1043, actorKind: 'provider', actorDisplay: 'Payment service', actionLabel: 'Webhook failed', reference: null, entityId: null, entityType: 'payment', result: 'failed' }],
  page: 1,
  pageSize: 25,
  total: 2,
  timezone: 'Australia/Melbourne',
  failedDeliveries: [{ id: 'm-1', reference: 'MSG-921', channel: 'sms', failedAt: '2026-12-17T02:00:00Z', companyName: 'Bayline Solar' }],
  failedDeliveriesTotal: 3,
};

const detail: AuditEventDetail = {
  ...event,
  changes: [
    { field: 'balance', previous: '100', new: '160', hidden: false },
    { field: 'apiKey', previous: null, new: null, hidden: true },
  ],
  changesWithheld: false,
  summary: 'Approved credit request',
  requestId: 'req-9',
  ip: '10.0.0.1',
  supportGrantId: null,
  relatedCount: 3,
  integrity: { status: 'verified', hashMatches: true, linkMatches: true, hash: 'abc', prevHash: 'def' },
  providerEvent: null,
  message: null,
  timezone: 'Australia/Melbourne',
};

const locationPage: LocationAccessPage = {
  items: [
    {
      id: 'l-1',
      occurredAt: '2026-12-17T01:00:00Z',
      companyId: 'c-1',
      companyCode: 'AU-042',
      companyName: 'Bayline Solar',
      actorType: 'user',
      actorDisplay: 'Nina Patel',
      actorUserId: 'u-9',
      subjectType: 'evidence_asset',
      subjectId: 'a-1',
      itemCount: 1,
      dataKinds: ['coordinates', 'distance'],
      purpose: 'evidence_review',
      source: 'company_admin_web',
      endpoint: 'GET /jobs/:jobId/evidence/:assetId',
      jobId: 'j-1',
      jobNumber: 'SL-1048',
      supportGrantId: null,
      correlationId: 'corr-2',
    },
  ],
  page: 1,
  pageSize: 25,
  total: 1,
  timezone: 'Australia/Melbourne',
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  calls.push({ method: request.method, path, query: url.searchParams });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me);
  if (path === '/platform/audit-events') return json(page);
  if (path === '/platform/audit-events/integrity') {
    return json({ status: 'verified', entries: 1043, lastSeq: 1043, firstBrokenSeq: null, firstBrokenEventId: null, checkedAt: '2026-12-17T03:20:00Z' });
  }
  if (path === '/platform/audit-events/e-1') return json(detail);
  if (path === '/platform/location-access') return json(locationPage);
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'This event does not exist or is outside your access.', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter(activity.routes, { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const last = (path: string) => calls.filter((c) => c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
});

describe('S18 Activity log', () => {
  it('registers the nav entry and routes with platform.audit.read', () => {
    expect(activity.nav?.[0]).toMatchObject({ group: 'Operations', order: 140, label: 'Activity', to: '/activity', permission: 'platform.audit.read' });
    expect(activity.routes.map((r) => r.path)).toEqual(['/activity', '/activity/:eventId']);
  });

  it('lists today’s events with results, reference links and the delivery alert', async () => {
    renderAt('/activity');
    expect(await screen.findByRole('heading', { name: 'Activity log' })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Event history' });
    expect(await within(table).findByText('Approved credit request')).toBeInTheDocument();
    expect(within(table).getByText('Approved')).toBeInTheDocument();
    expect(within(table).getByText('Failed')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'CS-1799' })).toHaveAttribute('href', '/ledger/adjustments/adj-1');
    expect(screen.getByText('Delivery failed • MSG-921')).toBeInTheDocument();
    expect(screen.getByText(/retrying the SMS/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '+2 more failed deliveries' })).toHaveAttribute('href', '/notifications?tab=messages&status=failed');
    const query = last('/platform/audit-events')!.query;
    expect(query.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(query.get('from')).toBe(query.get('to'));
    // No Delivery settings without platform.communications.manage.
    expect(screen.queryByRole('link', { name: 'Delivery settings' })).not.toBeInTheDocument();
  });

  it('filters by module and passes URL-only filters through', async () => {
    const user = userEvent.setup();
    renderAt('/activity?correlationId=corr-1');
    await screen.findByRole('table', { name: 'Event history' });
    expect(last('/platform/audit-events')!.query.get('correlationId')).toBe('corr-1');
    expect(last('/platform/audit-events')!.query.get('from')).toBeNull();
    expect(screen.getByText(/Showing events of one request/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Module: All modules' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Usage ledger' }));
    await waitFor(() => expect(last('/platform/audit-events')!.query.get('module')).toBe('ledger'));
  });

  it('verifies the hash chain on request', async () => {
    const user = userEvent.setup();
    renderAt('/activity');
    await screen.findByRole('table', { name: 'Event history' });
    await user.click(screen.getByRole('button', { name: 'Verify integrity' }));
    expect(await screen.findByText('Tamper check passed')).toBeInTheDocument();
    expect(screen.getByText(/All 1,043 entries match the hash chain/)).toBeInTheDocument();
  });

  it('shows the location access log in its own view', async () => {
    const user = userEvent.setup();
    renderAt('/activity');
    await screen.findByRole('table', { name: 'Event history' });
    await user.click(screen.getByRole('tab', { name: 'Location access' }));
    const table = await screen.findByRole('table', { name: 'Location data access' });
    expect(await within(table).findByText('Nina Patel')).toBeInTheDocument();
    expect(within(table).getByText('Coordinates')).toBeInTheDocument();
    expect(within(table).getByText('SL-1048')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Location data: All location data' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Map' }));
    await waitFor(() => expect(last('/platform/location-access')!.query.get('dataKind')).toBe('map'));
  });
});

describe('S18-A Activity event', () => {
  it('shows changes with hidden secrets, details and the chain status', async () => {
    renderAt('/activity/e-1');
    expect(await screen.findAllByText('Changed (hidden)')).toHaveLength(2);
    const changes = screen.getByRole('table', { name: 'Changes' });
    expect(within(changes).getByText('balance')).toBeInTheDocument();
    expect(within(changes).getByText('160')).toBeInTheDocument();
    expect(screen.getByText('Platform user')).toBeInTheDocument();
    expect(screen.getByText('Super Admin web')).toBeInTheDocument();
    expect(screen.getByText('Usage ledger')).toBeInTheDocument();
    expect(screen.getByText('Verified • entry 1042')).toBeInTheDocument();
    expect(screen.getByText('17 Dec 2026, 03:12 UTC')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View related events (3)' })).toHaveAttribute('href', '/activity?correlationId=corr-1');
  });

  it('shows the 404 copy for unknown events', async () => {
    renderAt('/activity/e-missing');
    expect(await screen.findByText('This event does not exist or is outside your access.')).toBeInTheDocument();
  });
});

describe('activity helpers', () => {
  it('computes periods in the platform time zone', () => {
    const now = new Date('2026-12-17T14:30:00Z'); // 18 Dec 01:30 AEDT
    expect(periodRange('today', 'Australia/Melbourne', now)).toEqual({ from: '2026-12-18', to: '2026-12-18' });
    expect(periodRange('last7', 'Australia/Melbourne', now)).toEqual({ from: '2026-12-12', to: '2026-12-18' });
    expect(periodRange('month', 'Australia/Melbourne', now)).toEqual({ from: '2026-12-01', to: '2026-12-18' });
    expect(periodPhrase('2026-12-17', '2026-12-17')).toBe(' for 17 December');
  });

  it('links references only when the user may open the target', () => {
    expect(referenceHref({ entityType: 'credit_adjustment', entityId: 'a', reference: 'CS-1', companyId: null }, () => false)).toBeNull();
    expect(referenceHref({ entityType: 'company', entityId: 'c', reference: 'AU-1', companyId: 'c' }, () => true)).toBe('/companies/c');
  });
});
