import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import users from './index';
import type { UserAccessDetail, UserAccessItem, UserAccessPage } from './api';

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
  permissions: ['platform.users.manage', 'platform.companies.read'].map((code) => ({ code, scope: 'platform' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
};

function item(overrides: Partial<UserAccessItem>): UserAccessItem {
  return {
    userId: 'u-1',
    fullName: 'Nina Patel',
    email: 'nina@example.test',
    roleId: 'r-admin',
    roleCode: 'platform_admin',
    roleName: 'Platform administrator',
    title: 'Administrator',
    membershipId: null,
    companyId: null,
    companyCode: null,
    companyName: null,
    isPrimaryAdmin: false,
    suspensionSource: null,
    mfaEnrolled: true,
    lastSignInAt: '2026-12-16T22:12:00Z',
    status: 'active',
    isSelf: false,
    ...overrides,
  };
}

const platformPage: UserAccessPage = {
  items: [
    item({ userId: 'u-self', fullName: 'Ava Cooper', email: 'ava@example.test', roleId: 'r-owner', roleCode: 'platform_owner', roleName: 'Platform owner', isSelf: true }),
    item({}),
    item({ userId: 'u-2', fullName: 'Rory Bell', email: 'rory@example.test', mfaEnrolled: false, lastSignInAt: null, status: 'invited' }),
  ],
  page: 1,
  pageSize: 25,
  total: 3,
  counts: { platform: 3, platformActive: 2, companyAdmins: 1 },
};

const companyPage: UserAccessPage = {
  items: [
    item({
      userId: 'u-ca',
      fullName: 'Liam Ward',
      email: 'liam@bayline.test',
      roleId: null,
      roleCode: 'company_admin',
      roleName: 'Company Admin',
      title: null,
      membershipId: 'm-ca',
      companyId: 'c-1',
      companyCode: 'AU-042',
      companyName: 'Bayline Solar',
      isPrimaryAdmin: true,
    }),
  ],
  page: 1,
  pageSize: 25,
  total: 1,
  counts: platformPage.counts,
};

function detail(userId: string): UserAccessDetail {
  if (userId === 'u-ca') {
    return {
      userId,
      fullName: 'Liam Ward',
      email: 'liam@bayline.test',
      userStatus: 'active',
      lastSignInAt: null,
      mfa: { enrolled: true, method: 'totp', enrolledAt: '2026-02-02T00:00:00Z' },
      activeSessions: 2,
      isSelf: false,
      platform: null,
      companyAdminships: [
        {
          membershipId: 'm-ca',
          companyId: 'c-1',
          companyCode: 'AU-042',
          companyName: 'Bayline Solar',
          companyStatus: 'active',
          isPrimaryAdmin: true,
          status: 'active',
          suspensionSource: null,
          suspendedReason: null,
          roleNames: 'Company Admin',
          invitation: null,
        },
      ],
    };
  }
  const self = userId === 'u-self';
  return {
    userId,
    fullName: self ? 'Ava Cooper' : 'Nina Patel',
    email: self ? 'ava@example.test' : 'nina@example.test',
    userStatus: 'active',
    lastSignInAt: '2026-12-16T22:12:00Z',
    mfa: { enrolled: true, method: 'totp', enrolledAt: '2026-02-02T00:00:00Z' },
    activeSessions: 1,
    isSelf: self,
    platform: {
      membershipId: `pm-${userId}`,
      status: 'active',
      roleId: self ? 'r-owner' : 'r-admin',
      roleCode: self ? 'platform_owner' : 'platform_admin',
      roleName: self ? 'Platform owner' : 'Platform administrator',
      title: 'Administrator',
      invitedAt: '2026-01-10T00:00:00Z',
      invitedBy: { id: 'u-self', name: 'Ava Cooper' },
      activatedAt: '2026-01-11T00:00:00Z',
      suspendedAt: null,
      suspendedReason: null,
      invitation: null,
      rowVersion: 4,
    },
    companyAdminships: [],
  };
}

const roles = [
  { id: 'r-owner', code: 'platform_owner', name: 'Platform owner', description: null, permissions: ['platform.users.manage'], memberCount: 1 },
  { id: 'r-admin', code: 'platform_admin', name: 'Platform administrator', description: null, permissions: [], memberCount: 1 },
  { id: 'r-viewer', code: 'platform_viewer', name: 'Read only', description: null, permissions: [], memberCount: 0 },
];

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  calls.push({ method: request.method, path, query: url.searchParams, body: text ? JSON.parse(text) : undefined });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me);
  if (path === '/platform/roles') return json(roles);
  if (path === '/platform/companies') return json({ items: [{ id: 'c-1', tradingName: 'Bayline Solar', code: 'AU-042' }], page: 1, pageSize: 100, total: 1 });
  if (path === '/platform/users' && request.method === 'GET') return json(url.searchParams.get('tab') === 'company-admins' ? companyPage : platformPage);
  if (path === '/platform/users/invitations') {
    return json({ userId: 'u-new', status: 'invited', expiresAt: '2026-12-20T00:00:00Z', channel: 'email', sentToEmail: 'j•••@example.test', sentToMobile: null }, 201);
  }
  const match = /^\/platform\/users\/([^/]+)(\/.*)?$/.exec(path);
  if (match) {
    const [, userId, rest] = match;
    if (!rest && request.method === 'GET') return json(detail(userId!));
    if (!rest && request.method === 'PATCH') return json(detail(userId!));
    if (rest === '/suspend' || rest === '/reactivate') return json(detail(userId!));
    if (rest === '/sessions/revoke') return json({ revoked: 2 });
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderPage(path = '/users') {
  const router = createMemoryRouter(users.routes, { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const lastCall = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
});

describe('UI-03 Users & access', () => {
  it('registers the nav entry and route with platform.users.manage', () => {
    expect(users.nav?.[0]).toMatchObject({ group: 'Overview', order: 30, label: 'Users & access', to: '/users', permission: 'platform.users.manage' });
    expect(users.routes[0]?.handle).toEqual({ title: 'Users & access', permission: 'platform.users.manage' });
  });

  it('lists the platform team with tab counts, MFA and status pills', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Users & access' })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Platform team' });
    expect(await within(table).findByText('Nina Patel')).toBeInTheDocument();
    expect(within(table).getByText('Rory Bell')).toBeInTheDocument();
    expect(within(table).getByText('Not enrolled')).toBeInTheDocument();
    expect(within(table).getByText('Invited')).toBeInTheDocument();
    expect(screen.getByText('2 active')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Platform team/ })).toHaveTextContent('3');
    expect(lastCall('GET', '/platform/users')?.query.get('tab')).toBe('platform');
  });

  it('invites an administrator after validating the form', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Invite administrator' }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite administrator' });
    await user.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(await within(dialog).findByText('Enter a first name.')).toBeInTheDocument();
    expect(lastCall('POST', '/platform/users/invitations')).toBeUndefined();

    await user.type(within(dialog).getByLabelText(/First name/), 'Jordan');
    await user.type(within(dialog).getByLabelText(/Last name/), 'Hale');
    await user.type(within(dialog).getByLabelText(/Work email/), 'jordan@example.test');
    await user.selectOptions(within(dialog).getByLabelText(/Platform role/), 'r-viewer');
    await user.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    await waitFor(() => expect(lastCall('POST', '/platform/users/invitations')).toBeDefined());
    expect(lastCall('POST', '/platform/users/invitations')?.body).toEqual({ firstName: 'Jordan', lastName: 'Hale', email: 'jordan@example.test', platformRoleId: 'r-viewer' });
    expect(await screen.findByText('Invitation sent to jordan@example.test')).toBeInTheDocument();
  });

  it('saves a role change with a reason and the row version', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Manage Nina Patel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Manage access' });
    await within(dialog).findByText('nina@example.test');
    await user.selectOptions(within(dialog).getByLabelText(/^Role/), 'r-viewer');
    await user.type(within(dialog).getByLabelText(/Reason for the change/), 'Moved to the reporting team');
    await user.click(within(dialog).getByRole('button', { name: 'Save role' }));
    await waitFor(() => expect(lastCall('PATCH', '/platform/users/u-1')).toBeDefined());
    expect(lastCall('PATCH', '/platform/users/u-1')?.body).toEqual({ platformRoleId: 'r-viewer', title: 'Administrator', reason: 'Moved to the reporting team', rowVersion: 4 });
  });

  it('never lets the signed-in user change their own access', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Manage Ava Cooper' }));
    const dialog = await screen.findByRole('dialog', { name: 'Manage access' });
    await within(dialog).findByText(/You can’t change your own access/);
    expect(within(dialog).getByRole('button', { name: 'Save role' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Suspend access' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Reset MFA' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Revoke sessions' })).toBeDisabled();
  });

  it('suspends a company administrator with a reason (security use)', async () => {
    const user = userEvent.setup();
    renderPage('/users?tab=company-admins');
    const table = await screen.findByRole('table', { name: 'Company administrators' });
    expect(await within(table).findByText('Bayline Solar')).toBeInTheDocument();
    expect(within(table).getByText('Primary administrator')).toBeInTheDocument();
    expect(lastCall('GET', '/platform/users')?.query.get('tab')).toBe('company-admins');
    expect(screen.queryByRole('button', { name: 'Invite administrator' })).not.toBeInTheDocument();

    await user.click(within(table).getByRole('button', { name: 'View Liam Ward' }));
    const dialog = await screen.findByRole('dialog', { name: 'Company administrator' });
    await user.click(await within(dialog).findByRole('button', { name: 'Suspend user' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Suspend Liam Ward?' });
    await user.type(within(confirm).getByLabelText(/Reason/), 'Credentials leaked');
    await user.click(within(confirm).getByRole('button', { name: 'Suspend user' }));
    await waitFor(() => expect(lastCall('POST', '/platform/users/u-ca/suspend')).toBeDefined());
    expect(lastCall('POST', '/platform/users/u-ca/suspend')?.body).toEqual({ reason: 'Credentials leaked', membershipId: 'm-ca' });
  });

  it('filters by status through the query string', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('table', { name: 'Platform team' });
    await user.click(screen.getByRole('button', { name: 'Status: All statuses' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Suspended' }));
    await waitFor(() => expect(lastCall('GET', '/platform/users')?.query.get('status')).toBe('suspended'));
  });
});
