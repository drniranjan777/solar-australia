import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import roles from './index';
import type { PermissionCatalogueItem, RoleDetail, RoleSummary } from './api';
import { grantableFor, groupCatalogue } from './roleUi';
import { channelLabel } from './CreateRolePage';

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
const state = { permissions: ['roles.manage', 'team.read'] as string[], impact: true, stale: false, problems: false };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
function apiError(status: number, code: string, message: string, details?: unknown): Response {
  return json({ statusCode: status, code, message, details, requestId: 'req-x' }, status);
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

function perm(code: string, label: string, module: string, overrides: Partial<PermissionCatalogueItem> = {}): PermissionCatalogueItem {
  return {
    code,
    module,
    label,
    description: `${label}.`,
    supportsWeb: true,
    supportsApp: true,
    scopes: ['company', 'assigned'],
    sensitive: false,
    regulated: false,
    credentialTypes: [],
    grantableByMe: true,
    grantableScopes: ['company', 'assigned'],
    ...overrides,
  };
}

const catalogue: PermissionCatalogueItem[] = [
  perm('jobs.read', 'View jobs', 'Jobs'),
  perm('evidence.capture', 'Capture site evidence', 'Evidence', { supportsWeb: false, scopes: ['assigned'], grantableScopes: ['assigned'] }),
  perm('evidence.review', 'Review evidence', 'Evidence', { supportsApp: false, scopes: ['company'] }),
  perm('billing.checkout', 'Pay invoices', 'Billing', { supportsApp: false, scopes: ['company'], grantableByMe: false, grantableScopes: [] }),
];

function summary(overrides: Partial<RoleSummary>): RoleSummary {
  return {
    id: 'r-x',
    code: null,
    name: 'Role',
    description: null,
    icon: null,
    kind: 'custom',
    isSystem: false,
    memberCount: 0,
    accessScope: 'assigned',
    webAccess: false,
    appAccess: true,
    permissionCount: 1,
    regulated: false,
    rowVersion: 3,
    ...overrides,
  };
}

const admin = summary({ id: 'r-admin', code: 'company_admin', name: 'Company Admin', kind: 'system', isSystem: true, memberCount: 2, accessScope: 'company', webAccess: true });
const photographer = summary({ id: 'r-photo', name: 'Site photographer', memberCount: 3 });

function detail(role: RoleSummary): RoleDetail {
  return {
    ...role,
    grants: role.isSystem
      ? [{ permission: 'jobs.read', scope: 'company', web: true, app: true }]
      : [{ permission: 'evidence.capture', scope: 'assigned', web: false, app: true }],
    canEdit: !role.isSystem,
    canDelete: !role.isSystem && role.memberCount === 0,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
  };
}

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' || request.method === 'DELETE' ? '' : await request.text();
  calls.push({ method: request.method, path, query: url.searchParams, body: text ? JSON.parse(text) : undefined });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/permissions') return json(catalogue);
  if (path === '/roles' && request.method === 'GET') return json([admin, photographer]);
  if (path === '/roles' && request.method === 'POST') {
    if (state.problems) {
      return apiError(422, 'GRANTS_NOT_ALLOWED', 'Some permissions can’t be granted.', {
        problems: [{ permission: 'jobs.read', code: 'GRANT_EXCEEDS_OWN', message: 'You don’t hold this permission.' }],
      });
    }
    return json(detail(summary({ id: 'r-new', name: 'Roof assessor' })), 201);
  }
  if (path === '/roles/r-admin') return json(detail(admin));
  if (path === '/roles/r-photo' && request.method === 'GET') return json(detail(photographer));
  if (path === '/roles/r-photo' && request.method === 'PUT') {
    if (state.stale) return apiError(409, 'STALE_VERSION', 'This record was changed by someone else.');
    if (state.impact && url.searchParams.get('confirmImpact') !== 'true') {
      return apiError(409, 'IMPACT_CONFIRMATION_REQUIRED', 'Confirm the change.', { membersAffected: 3, membersWithOpenWork: 1, openAssignments: 2 });
    }
    return json({ ...detail(photographer), rowVersion: 4 });
  }
  return apiError(404, 'NOT_FOUND', 'Not found');
};

function renderAt(path: string) {
  const router = createMemoryRouter([...roles.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  calls.length = 0;
  state.permissions = ['roles.manage', 'team.read'];
  state.impact = true;
  state.stale = false;
  state.problems = false;
});

describe('roles feature', () => {
  it('registers /roles, /roles/new and /roles/:roleId', () => {
    expect(roles.routes.map((r) => r.path)).toEqual(['/roles', '/roles/new', '/roles/:roleId']);
    expect(roles.routes[1]!.handle).toMatchObject({ permission: 'roles.manage' });
    expect(roles.nav?.[0]).toMatchObject({ to: '/roles', permission: ['roles.read', 'roles.manage'] });
  });

  it('groups the catalogue and applies grantable scopes', () => {
    expect(groupCatalogue(catalogue).map((g) => g.module)).toEqual(['Jobs', 'Evidence', 'Billing']);
    expect(grantableFor(catalogue[1]!, 'company')).toBe(true); // single-scope key uses its own scope
    expect(grantableFor(catalogue[3]!, 'company')).toBe(false);
    expect(channelLabel(true, false)).toBe('Web only');
    expect(channelLabel(false, true)).toBe('Mobile only');
  });
});

describe('C26 Roles & permissions', () => {
  it('selects the first custom role and shows the matrix', async () => {
    const router = renderAt('/roles');
    await waitFor(() => expect(router.state.location.pathname).toBe('/roles/r-photo'));
    expect(await screen.findByRole('switch', { name: 'Capture site evidence in the field app' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('3 people')).toBeInTheDocument();
    expect(screen.getByText('Protected permissions')).toBeInTheDocument();
    // Web-only key is locked in the field-app column.
    expect(screen.getByRole('button', { name: 'Review evidence in the field app: not available' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows system roles read-only', async () => {
    renderAt('/roles/r-admin');
    expect(await screen.findByText('System role')).toBeInTheDocument();
    expect(screen.getByText(/At least one active Company Admin is required/)).toBeInTheDocument();
    expect(await screen.findByRole('switch', { name: 'View jobs in the web portal' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('button', { name: 'Save role' })).not.toBeInTheDocument();
  });

  it('asks before applying changes to members and then saves', async () => {
    const user = userEvent.setup();
    renderAt('/roles/r-photo');
    await user.click(await screen.findByRole('switch', { name: 'View jobs in the field app' }));
    await user.click(screen.getByRole('button', { name: 'Save role' }));
    expect(await screen.findByRole('alertdialog', { name: 'Apply changes to 3 people?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.query.get('confirmImpact') === 'true')).toBe(true));
    const put = calls.filter((c) => c.method === 'PUT').at(-1)!;
    expect(put.body).toMatchObject({
      rowVersion: 3,
      appAccess: true,
      webAccess: false,
      grants: expect.arrayContaining([{ permission: 'jobs.read', web: false, app: true }]),
    });
    expect(await screen.findByText('Site photographer role saved')).toBeInTheDocument();
  });

  it('reports a stale version', async () => {
    state.stale = true;
    const user = userEvent.setup();
    renderAt('/roles/r-photo');
    await user.click(await screen.findByRole('switch', { name: 'View jobs in the field app' }));
    await user.click(screen.getByRole('button', { name: 'Save role' }));
    expect(await screen.findByText('This role was changed by someone else')).toBeInTheDocument();
  });

  it('is read-only without roles.manage', async () => {
    state.permissions = ['roles.read' as string];
    renderAt('/roles/r-photo');
    expect(await screen.findByText('Read only')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Create role/ })).not.toBeInTheDocument();
  });
});

describe('C50 Create a custom role', () => {
  it('starts denied, creates the role and returns to Team members', async () => {
    const user = userEvent.setup();
    const router = renderAt('/roles/new');
    await user.type(await screen.findByRole('textbox', { name: /Role name/ }), 'Roof assessor');
    const capture = await screen.findByRole('switch', { name: 'Capture site evidence' });
    expect(capture).toHaveAttribute('aria-checked', 'false');
    expect(capture).toHaveTextContent('Denied');
    await user.click(capture);
    expect(capture).toHaveAttribute('aria-checked', 'true');
    // Web-only keys are hidden while web access is disabled.
    expect(screen.queryByRole('switch', { name: 'Review evidence' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Create role/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/team'));
    const post = calls.find((c) => c.method === 'POST' && c.path === '/roles')!;
    expect(post.body).toEqual({
      name: 'Roof assessor',
      accessScope: 'assigned',
      webAccess: false,
      appAccess: true,
      grants: [{ permission: 'evidence.capture', web: false, app: true }],
    });
  });

  it('lists permissions that cannot be granted', async () => {
    state.problems = true;
    const user = userEvent.setup();
    renderAt('/roles/new');
    await user.type(await screen.findByRole('textbox', { name: /Role name/ }), 'Roof assessor');
    await user.click(await screen.findByRole('switch', { name: 'View jobs' }));
    await user.click(screen.getByRole('button', { name: /Create role/ }));
    expect(await screen.findByText('Some permissions can’t be granted')).toBeInTheDocument();
    expect(screen.getByText(/View jobs: You don’t hold this permission/)).toBeInTheDocument();
  });

  it('validates the name and channels', async () => {
    const user = userEvent.setup();
    renderAt('/roles/new');
    await user.click(await screen.findByRole('button', { name: /Create role/ }));
    expect(await screen.findByText('Enter a role name of 2 to 60 characters.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/roles')).toBe(false);
  });
});
