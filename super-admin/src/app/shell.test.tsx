import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { Activity, Bell, BookOpen, Building2, LayoutDashboard } from 'lucide-react';
import { ToastProvider } from '@solara/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureModule } from './types';
import { createAppRoutes } from './routes';
import account from '../features/account';

// ---- test doubles --------------------------------------------------------------------------------
// The real @solara/api-client (client, AuthProvider, RequireAuth, useMe) runs against a fake `fetch`
// that answers the auth bootstrap and the shell endpoints. @solara/web-auth is replaced by stand-ins.

const api = {
  signedIn: true,
  permissions: [] as string[],
  unreadCount: 0,
  calls: [] as { method: string; path: string; query: URLSearchParams }[],
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function me() {
  return {
    user: { id: 'u1', email: 'ava@example.test', firstName: 'Ava', lastName: 'Cooper', initials: 'AC', mobile: null, mfaEnabled: true },
    surface: 'platform',
    company: null,
    membership: null,
    platformRole: { code: 'platform_owner', name: 'Platform owner' },
    permissions: api.permissions.map((code) => ({ code, scope: 'platform' })),
    companies: [],
    session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
    environment: 'staging',
    timezone: 'Australia/Melbourne',
  };
}

const companies = [
  { id: 'c-1', tradingName: 'Bayline Solar', code: 'AU-042', state: 'VIC', displayStatus: 'active' },
  { id: 'c-2', tradingName: 'Bayside Energy', code: 'AU-043', state: 'NSW', displayStatus: 'suspended' },
];

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  api.calls.push({ method: request.method, path, query: url.searchParams });
  if (path === '/auth/refresh') {
    return api.signedIn
      ? json({ accessToken: 'access-token', expiresIn: 900 })
      : json({ statusCode: 401, code: 'REFRESH_INVALID', message: 'Sign in again.', requestId: 'req-1' }, 401);
  }
  if (path === '/auth/me') return json(me());
  if (path === '/platform/notifications/unread-count') return json({ count: api.unreadCount });
  if (path === '/platform/companies') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const items = companies.filter((company) => company.tradingName.toLowerCase().includes(q));
    return json({ items, page: 1, pageSize: Number(url.searchParams.get('pageSize')), total: items.length });
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-2' }, 404);
};

const unreadCalls = () => api.calls.filter((call) => call.path === '/platform/notifications/unread-count').length;

vi.mock('@solara/web-auth', () => {
  function SignInProbe() {
    const location = useLocation();
    return createElement('div', null, createElement('h1', null, 'Welcome back'), createElement('output', { 'aria-label': 'location' }, `${location.pathname}${location.search}`));
  }
  return {
    authRoutes: () => [{ path: '/sign-in', element: createElement(SignInProbe), handle: { title: 'Sign in' } }],
    StepUpProvider: ({ children }: { children: ReactNode }) => children,
    IdleTimeout: () => null,
    AccountSecurityPage: () => createElement('h1', null, 'Account security page'),
  };
});


// ---- fixtures --------------------------------------------------------------------------------------

function page(title: string) {
  return createElement('h1', null, title);
}

const testFeatures: FeatureModule[] = [
  account,
  {
    id: 'activity',
    nav: [{ group: 'Operations', order: 140, label: 'Activity', icon: Activity, to: '/activity', permission: 'platform.audit.read' }],
    routes: [{ path: '/activity', handle: { title: 'Activity', permission: 'platform.audit.read' }, element: page('Activity page') }],
  },
  {
    id: 'companies',
    nav: [{ group: 'Overview', order: 20, label: 'Companies', icon: Building2, to: '/companies', permission: 'platform.companies.read' }],
    routes: [
      { path: '/companies', handle: { title: 'Companies', permission: 'platform.companies.read' }, element: page('Companies page') },
      { path: '/companies/:companyId', handle: { title: 'Company details', permission: 'platform.companies.read' }, element: page('Company details page') },
    ],
  },
  {
    id: 'dashboard',
    nav: [{ group: 'Overview', order: 10, label: 'Dashboard', icon: LayoutDashboard, to: '/dashboard', permission: 'platform.dashboard.read' }],
    routes: [{ path: '/dashboard', handle: { title: 'Platform overview', permission: 'platform.dashboard.read' }, element: page('Dashboard page') }],
  },
  {
    id: 'ledger',
    nav: [{ group: 'Configuration', order: 80, label: 'Usage ledger', icon: BookOpen, to: '/ledger', permission: 'platform.ledger.read' }],
    routes: [{ path: '/ledger', handle: { title: 'Usage ledger', permission: 'platform.ledger.read' }, element: page('Ledger page') }],
  },
  {
    id: 'notifications',
    nav: [{ group: 'Operations', order: 150, label: 'Notifications', icon: Bell, to: '/notifications' }],
    routes: [{ path: '/notifications', handle: { title: 'Notifications' }, element: page('Notifications page') }],
  },
];

const ALL = ['platform.dashboard.read', 'platform.companies.read', 'platform.ledger.read', 'platform.audit.read'];

function renderApp(path: string) {
  const router = createMemoryRouter(createAppRoutes(testFeatures), { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    createElement(
      ApiProvider,
      { client, queryClient },
      createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router }))),
    ),
  );
  return router;
}

beforeEach(() => {
  api.signedIn = true;
  api.permissions = [...ALL];
  api.unreadCount = 0;
  api.calls = [];
});

afterEach(() => {
  vi.useRealTimers();
});

// ---- tests -----------------------------------------------------------------------------------------

describe('Super Admin shell', () => {
  it('shows only the nav entries the user holds a permission for, in §0.3 group order', async () => {
    api.permissions = ['platform.companies.read', 'platform.audit.read'];
    renderApp('/companies');
    const nav = await screen.findByRole('navigation', { name: 'Super Admin navigation' });
    const links = within(nav).getAllByRole('link').map((link) => link.textContent);
    expect(links).toEqual(['Companies', 'Activity', 'Notifications']);
    expect(within(nav).queryByText('Dashboard')).not.toBeInTheDocument();
    expect(within(nav).queryByText('Configuration')).not.toBeInTheDocument();
    expect(within(nav).getByText('Overview')).toBeInTheDocument();
    expect(within(nav).getByText('Operations')).toBeInTheDocument();
    const workspace = screen.getByText('Platform workspace');
    expect(workspace.previousElementSibling).toHaveTextContent('Super Admin');
    expect(screen.getByRole('link', { name: /Ava Cooper, Platform owner/ })).toHaveAttribute('href', '/account/security');
    expect(screen.getByText('Staging environment · AU')).toBeInTheDocument();
  });

  it('redirects / to the first visible nav entry', async () => {
    const router = renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/dashboard');
  });

  it('redirects / past entries the user cannot see', async () => {
    api.permissions = ['platform.ledger.read'];
    const router = renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Ledger page' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/ledger');
  });

  it('builds the breadcrumb and document title from the route handle title', async () => {
    renderApp('/companies/c-1');
    const breadcrumb = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(within(breadcrumb).getByRole('link', { name: 'Super Admin' })).toHaveAttribute('href', '/');
    expect(within(breadcrumb).getByText('Company details')).toHaveAttribute('aria-current', 'page');
    await waitFor(() => expect(document.title).toBe('Company details • Solara Super Admin'));
  });

  it('renders the 403 state when the route permission is missing and the 404 state for unknown paths', async () => {
    api.permissions = ['platform.companies.read'];
    renderApp('/ledger');
    expect(await screen.findByRole('heading', { name: 'You don’t have access to this page' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Ledger page' })).not.toBeInTheDocument();
  });

  it('renders the 404 state inside the shell for unknown paths', async () => {
    renderApp('/no-such-page');
    expect(await screen.findByRole('heading', { name: 'We can’t find this record.' })).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Page not found • Solara Super Admin'));
  });

  it('mounts the account security page at /account/security', async () => {
    renderApp('/account/security');
    expect(await screen.findByRole('heading', { name: 'Account security page' })).toBeInTheDocument();
  });

  it('opens the company quick-find with Ctrl+K and supports arrow keys and Enter', async () => {
    const user = userEvent.setup();
    const router = renderApp('/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard page' });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Find a company' });
    const input = within(dialog).getByRole('combobox', { name: 'Find a company' });
    await waitFor(() => expect(input).toHaveFocus());
    await user.type(input, 'bay');
    const options = await within(dialog).findAllByRole('option');
    expect(options).toHaveLength(2);
    const search = api.calls.filter((call) => call.path === '/platform/companies').at(-1)!;
    expect(search.query.get('q')).toBe('bay');
    expect(search.query.get('pageSize')).toBe('8');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(within(options[1]!).getByText('NSW • AU-043')).toBeInTheDocument();
    await user.keyboard('{ArrowDown}');
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowUp}{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/companies/c-2'));
    expect(screen.queryByRole('dialog', { name: 'Find a company' })).not.toBeInTheDocument();
  });

  it('hides the quick-find without the companies permission', async () => {
    api.permissions = ['platform.dashboard.read'];
    renderApp('/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard page' });
    expect(screen.queryByRole('button', { name: /Find a company/ })).not.toBeInTheDocument();
  });

  it('shows the unread count on the bell and refreshes it on focus and every 60 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    api.unreadCount = 3;
    renderApp('/dashboard');
    expect(await screen.findByRole('link', { name: 'Notifications, 3 unread' })).toHaveAttribute('href', '/notifications');

    api.unreadCount = 5;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(await screen.findByRole('link', { name: 'Notifications, 5 unread' })).toBeInTheDocument();

    api.unreadCount = 0;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    const header = screen.getByRole('banner');
    expect(await within(header).findByRole('link', { name: 'Notifications' })).toHaveAttribute('href', '/notifications');
    expect(unreadCalls()).toBeGreaterThanOrEqual(3);
  });

  it('sends unauthenticated visitors to /sign-in with the requested path', async () => {
    api.signedIn = false;
    const router = renderApp('/companies?status=active');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(new URLSearchParams(router.state.location.search).get('next')).toBe('/companies?status=active');
    expect(screen.queryByRole('navigation', { name: 'Super Admin navigation' })).not.toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Sign in • Solara Super Admin'));
  });
});
