import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import notifications from './index';
import type { MessageLogItem, NotificationItem } from './api';

vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => action(),
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any;
}
const calls: Call[] = [];
const state = { permissions: ['platform.communications.manage', 'platform.audit.read'], read: false };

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

const note = (): NotificationItem => ({
  id: 'n-1',
  type: 'delivery.failed',
  category: 'delivery',
  title: 'SMS delivery failed',
  body: 'Bayline Solar',
  severity: 'critical',
  icon: null,
  reference: 'MSG-921',
  link: null,
  entityType: 'message_delivery',
  entityId: 'm-1',
  jobId: null,
  requiresAction: 'none',
  actionState: 'retry',
  readAt: state.read ? '2026-12-18T03:00:00Z' : null,
  resolvedAt: null,
  createdAt: '2026-12-18T02:14:00Z',
});

const message = (overrides: Partial<MessageLogItem> = {}): MessageLogItem => ({
  id: 'm-1',
  reference: 'MSG-921',
  queuedAt: '2026-12-18T02:00:00Z',
  subject: 'SMS reminder',
  templateKey: 'signature_reminder',
  triggerName: 'Signature reminder',
  companyId: 'c-1',
  companyName: 'Bayline Solar',
  channel: 'sms',
  recipientType: 'customer',
  recipientMasked: '+61 4•• ••• 821',
  attempts: 5,
  maxAttempts: 5,
  status: 'failed',
  lastErrorCode: 'SMS_PROVIDER_UNAVAILABLE',
  lastError: 'The SMS provider could not be reached.',
  nextAttemptAt: null,
  sentAt: null,
  failedAt: '2026-12-18T02:10:00Z',
  isTest: false,
  carriesSigningLink: true,
  manualRetryCount: 0,
  canRetry: true,
  ...overrides,
});

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/platform/notifications') return json({ items: [note()], page: 1, pageSize: 20, total: 1, unreadCount: state.read ? 0 : 1 });
  if (path === '/platform/notifications/unread-count') return json({ count: state.read ? 0 : 1, total: state.read ? 0 : 1, byCategory: state.read ? {} : { delivery: 1 } });
  if (path === '/platform/notifications/n-1/read' || path === '/platform/notifications/read-all') {
    state.read = true;
    return new Response(null, { status: 204 });
  }
  if (path === '/platform/notification-messages') {
    const items = [message(), message({ id: 'm-2', reference: 'MSG-918', channel: 'email', status: 'delivered', canRetry: false, recipientMasked: 'l•••@example.test', carriesSigningLink: false })];
    const status = url.searchParams.get('status');
    const filtered = status ? items.filter((m) => m.status === status) : items;
    return json({ items: filtered, page: 1, pageSize: 20, total: filtered.length });
  }
  if (path === '/platform/notification-messages/options') return json({ companies: [{ value: 'platform', label: 'Platform messages' }, { value: 'c-1', label: 'Bayline Solar' }] });
  if (path === '/platform/notification-messages/m-1/retry') return json({ id: 'm-1', reference: 'MSG-921', status: 'pending', manualRetryCount: 1 }, 202);
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...notifications.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const lastCall = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  state.permissions = ['platform.communications.manage', 'platform.audit.read'];
  state.read = false;
});

describe('Notifications feature', () => {
  it('registers the nav entry for every platform user', () => {
    expect(notifications.nav?.[0]).toMatchObject({ group: 'Operations', order: 150, label: 'Notifications', to: '/notifications' });
    expect(notifications.nav?.[0]?.permission).toBeUndefined();
  });

  it('UI-11 inbox lists items and marks one as read', async () => {
    const user = userEvent.setup();
    renderAt('/notifications');
    const list = await screen.findByRole('list', { name: 'Notifications' });
    expect(within(list).getByText('SMS delivery failed')).toBeInTheDocument();
    expect(within(list).getByText('New')).toBeInTheDocument();
    expect(within(list).getByText('Retry')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark “SMS delivery failed” as read' }));
    await waitFor(() => expect(lastCall('POST', '/platform/notifications/n-1/read')).toBeDefined());
    expect(await within(await screen.findByRole('list', { name: 'Notifications' })).findByText('Read')).toBeInTheDocument();
  });

  it('marks everything as read', async () => {
    const user = userEvent.setup();
    renderAt('/notifications');
    await screen.findByRole('list', { name: 'Notifications' });
    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(lastCall('POST', '/platform/notifications/read-all')).toBeDefined());
    expect(lastCall('POST', '/platform/notifications/read-all')!.body).toEqual({});
  });

  it('hides the message log from platform users without communications or audit access', async () => {
    state.permissions = ['platform.dashboard.read'];
    renderAt('/notifications?tab=messages');
    await screen.findByRole('list', { name: 'Notifications' });
    expect(screen.queryByRole('tab', { name: 'Message log' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.path === '/platform/notification-messages')).toBe(false);
  });

  it('message log shows masked recipients and retries only after the channel is confirmed', async () => {
    const user = userEvent.setup();
    renderAt('/notifications?tab=messages');
    const table = await screen.findByRole('table', { name: 'Message log' });
    expect(await within(table).findByText('+61 4•• ••• 821')).toBeInTheDocument();
    expect(within(table).getByText('Delivered')).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'Retry MSG-918' })).not.toBeInTheDocument();

    await user.click(within(table).getByRole('button', { name: 'Retry MSG-921' }));
    const dialog = await screen.findByRole('dialog', { name: 'Retry MSG-921?' });
    expect(within(dialog).getByText(/only resent while the link is still valid/)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Retry message' });
    expect(confirm).toBeDisabled();
    await user.click(within(dialog).getByLabelText(/I confirm SMS is the right channel/));
    await user.click(confirm);
    await waitFor(() => expect(lastCall('POST', '/platform/notification-messages/m-1/retry')).toBeDefined());
    expect(lastCall('POST', '/platform/notification-messages/m-1/retry')!.body).toEqual({ channelConfirmed: true });
    expect(await screen.findByText('MSG-921 queued for another attempt')).toBeInTheDocument();
  });

  it('filters the message log through the URL', async () => {
    const user = userEvent.setup();
    const router = renderAt('/notifications?tab=messages');
    await screen.findByRole('table', { name: 'Message log' });
    await user.click(screen.getByRole('button', { name: /^Status/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Failed' }));
    await waitFor(() => expect(router.state.location.search).toContain('status=failed'));
    await waitFor(() => expect(lastCall('GET', '/platform/notification-messages')!.query.get('status')).toBe('failed'));
  });
});
