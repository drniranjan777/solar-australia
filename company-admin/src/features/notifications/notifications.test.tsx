import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it } from 'vitest';
import notifications from './index';
import type { NotificationItem } from './api';
import { actionPill, groupByDay } from './labels';

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

const calls: Call[] = [];
const state = { permissions: ['settings.read'] as string[], supportEmail: 'support@example.test' as string | null, readAll: false };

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

const now = new Date();
const yesterday = new Date(now.getTime() - 26 * 3600_000);

function note(overrides: Partial<NotificationItem>): NotificationItem {
  return {
    id: 'n-1',
    type: 'support.request_received',
    category: 'support',
    title: 'Support access request • SUP-081',
    body: 'One upload event for SL-1048 • 30 minutes',
    severity: 'warning',
    icon: 'shield',
    reference: 'SUP-081',
    link: '/support/g-1',
    entityType: 'support_grant',
    entityId: 'g-1',
    jobId: null,
    requiresAction: 'approval',
    actionState: 'review',
    readAt: null,
    resolvedAt: null,
    createdAt: now.toISOString(),
    ...overrides,
  };
}

const items = [
  note({}),
  note({ id: 'n-2', type: 'evidence.flagged', category: 'job', title: 'Location exception', body: 'SL-1041', severity: 'critical', icon: 'map-pin', link: '/jobs/j-1/photos/a-1', requiresAction: 'response', actionState: 'flagged', reference: 'SL-1041', readAt: now.toISOString() }),
  note({ id: 'n-3', type: 'document.uploaded', category: 'job', title: 'Safety certificate uploaded', body: 'SL-1046', severity: 'success', icon: 'file-text', link: null, requiresAction: 'none', actionState: 'received', reference: 'SL-1046', createdAt: yesterday.toISOString(), readAt: yesterday.toISOString() }),
];

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  calls.push({ method: request.method, path, query: url.searchParams, body: text ? JSON.parse(text) : undefined });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/notifications/unread-count') return json(state.readAll ? { count: 0, total: 3, byCategory: {} } : { count: 1, total: 3, byCategory: { support: 1 } });
  if (path === '/notifications' && request.method === 'GET') {
    const category = url.searchParams.get('category');
    const filtered = category ? items.filter((i) => i.category === category) : items;
    const list = state.readAll ? filtered.map((i) => ({ ...i, readAt: i.readAt ?? now.toISOString() })) : filtered;
    return json({ items: list, page: 1, pageSize: 30, total: list.length, unreadCount: list.filter((i) => !i.readAt).length });
  }
  if (path === '/notifications/read-all') {
    state.readAll = true;
    return new Response(null, { status: 204 });
  }
  if (/^\/notifications\/[^/]+\/read$/.test(path)) return new Response(null, { status: 204 });
  if (path === '/company/platform-contact') return json({ supportEmail: state.supportEmail, platformName: 'Solara', companyName: 'Bayline Solar' });
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...notifications.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  calls.length = 0;
  state.permissions = ['settings.read'];
  state.supportEmail = 'support@example.test';
  state.readAll = false;
});

describe('C29 Notifications', () => {
  it('registers /notifications for any member', () => {
    expect(notifications.routes.map((r) => r.path)).toEqual(['/notifications']);
    expect(notifications.routes[0]!.handle).toEqual({ title: 'Notifications' });
  });

  it('maps action states to icon + text pills', () => {
    expect(actionPill({ actionState: 'review', requiresAction: 'approval' })).toMatchObject({ tone: 'y', label: 'Review' });
    expect(actionPill({ actionState: 'review', requiresAction: 'response' })).toMatchObject({ tone: 'b', label: 'Review' });
    expect(actionPill({ actionState: 'resolved', requiresAction: 'none' })).toMatchObject({ tone: 'n', label: 'Done' });
    expect(actionPill({ actionState: 'none', requiresAction: 'none' })).toBeNull();
  });

  it('groups items by day in the company time zone', () => {
    const groups = groupByDay(items, 'Australia/Melbourne', now);
    expect(groups.map((g) => g.label)[0]).toBe('Today');
    expect(groups.at(-1)!.items.at(-1)!.id).toBe('n-3');
  });

  it('shows day groups, unread markers, pills and the model request alert', async () => {
    renderAt('/notifications');
    expect(await screen.findByRole('heading', { name: 'Notifications', level: 1 })).toBeInTheDocument();
    const today = await screen.findByRole('list', { name: 'Notifications, Today' });
    expect(within(today).getByText('Support access request • SUP-081')).toBeInTheDocument();
    expect(within(today).getByText('Unread:')).toBeInTheDocument();
    expect(within(today).getByText('Flagged')).toBeInTheDocument();
    expect(screen.getByText('Received')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Preferences/ })).toHaveAttribute('href', '/settings#notifications');
    const mail = await screen.findByRole('link', { name: 'Email the platform operator' });
    expect(mail.getAttribute('href')).toBe(`mailto:support@example.test?subject=${encodeURIComponent('Model request – Bayline Solar')}`);
    expect(screen.getByRole('tab', { name: /Support/ })).toHaveTextContent('1');
  });

  it('filters by tab through ?category', async () => {
    const user = userEvent.setup();
    const router = renderAt('/notifications');
    await user.click(await screen.findByRole('tab', { name: /Job alerts/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?category=job'));
    await waitFor(() => expect(calls.some((c) => c.path === '/notifications' && c.query.get('category') === 'job')).toBe(true));
    await waitFor(() => expect(screen.queryByText('Support access request • SUP-081')).not.toBeInTheDocument());
  });

  it('marks an item read and opens its link', async () => {
    const user = userEvent.setup();
    const router = renderAt('/notifications');
    await user.click(await screen.findByRole('button', { name: /SUP-081\s*One upload event/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/support/g-1'));
    expect(calls.some((c) => c.method === 'POST' && c.path === '/notifications/n-1/read')).toBe(true);
  });

  it('marks everything read', async () => {
    const user = userEvent.setup();
    renderAt('/notifications');
    await user.click(await screen.findByRole('button', { name: /Mark all as read/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/notifications/read-all')).toBe(true));
    expect(await screen.findByText('Notifications marked as read')).toBeInTheDocument();
  });

  it('hides Preferences without settings.read and the alert without a support address', async () => {
    state.permissions = [];
    state.supportEmail = null;
    renderAt('/notifications');
    await screen.findByRole('list', { name: 'Notifications, Today' });
    await waitFor(() => expect(calls.some((c) => c.path === '/company/platform-contact')).toBe(true));
    expect(screen.queryByRole('link', { name: /Preferences/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Model not listed?')).not.toBeInTheDocument();
  });
});
