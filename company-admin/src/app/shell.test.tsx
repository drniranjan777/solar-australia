import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureModule } from './types';
import { NAV_ITEMS } from './navItems';
import { createAppRoutes } from './routes';
import account from '../features/account';

// ---- test doubles --------------------------------------------------------------------------------
// The API is mocked at the transport: the real @solara/api-client (client, AuthProvider, RequireAuth,
// useMe) runs against a fake `fetch` that answers the auth bootstrap and the shell endpoints.
// @solara/web-auth is replaced by stand-ins.

interface CompanyFixture {
  id: string;
  code: string;
  tradingName: string;
  status: string;
  restricted: boolean;
  subscriptionEndedOn?: string | null;
}

const BAYLINE: CompanyFixture = { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active', restricted: false };
const COASTAL: CompanyFixture = { id: 'c-2', code: 'AU-077', tradingName: 'Coastal Energy', status: 'active', restricted: false };

const api = {
  signedIn: true,
  permissions: [] as string[],
  company: BAYLINE,
  memberships: [BAYLINE] as CompanyFixture[],
  unreadCount: 0,
  switchStatus: 200,
  searchStatus: 200,
  search: { jobs: [] as unknown[], customers: [] as unknown[] },
  calls: [] as { method: string; path: string; query: URLSearchParams; body: string }[],
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function me() {
  const company = api.company;
  return {
    user: { id: 'u1', email: 'nina@example.test', firstName: 'Nina', lastName: 'Patel', initials: 'NP', mobile: null, mfaEnabled: true },
    surface: 'company',
    company: { subscriptionEndedOn: null, ...company, legalName: `${company.tradingName} Pty Ltd`, timezone: 'Australia/Melbourne' },
    membership: { id: 'm1', jobTitle: 'Administrator', roles: [{ id: 'r1', code: 'company_admin', name: 'Company Admin' }] },
    platformRole: null,
    permissions: api.permissions.map((code) => ({ code, scope: 'company' })),
    companies: api.memberships.map((membership) => ({
      companyId: membership.id,
      code: membership.code,
      tradingName: membership.tradingName,
      status: membership.status,
    })),
    session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
    environment: 'staging',
    timezone: 'Australia/Melbourne',
  };
}

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const body = request.method === 'GET' ? '' : await request.clone().text();
  api.calls.push({ method: request.method, path, query: url.searchParams, body });
  if (path === '/auth/refresh') {
    return api.signedIn
      ? json({ accessToken: 'access-token', expiresIn: 900 })
      : json({ statusCode: 401, code: 'REFRESH_INVALID', message: 'Sign in again.', requestId: 'req-1' }, 401);
  }
  if (path === '/auth/me') return json(me());
  if (path === '/auth/switch-company') {
    if (api.switchStatus !== 200) {
      return json({ statusCode: api.switchStatus, code: 'FORBIDDEN', message: 'No access.', requestId: 'req-3' }, api.switchStatus);
    }
    const { companyId } = JSON.parse(body) as { companyId: string };
    api.company = api.memberships.find((membership) => membership.id === companyId) ?? api.company;
    return json({ status: 'authenticated', accessToken: 'access-token-2', expiresIn: 900, me: me() });
  }
  if (path === '/notifications/unread-count') return json({ count: api.unreadCount, total: api.unreadCount, byCategory: {} });
  if (path === '/search') {
    if (api.searchStatus !== 200) {
      return json({ statusCode: api.searchStatus, code: 'UNAVAILABLE', message: 'Down', requestId: 'req-4' }, api.searchStatus);
    }
    return json(api.search);
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-2' }, 404);
};

const callsTo = (path: string) => api.calls.filter((call) => call.path === path);

vi.mock('@solara/web-auth', () => {
  function SignInProbe() {
    const location = useLocation();
    return createElement(
      'div',
      null,
      createElement('h1', null, 'Welcome back'),
      createElement('output', { 'aria-label': 'location' }, `${location.pathname}${location.search}`),
    );
  }
  return {
    authRoutes: () => [{ path: '/sign-in', element: createElement(SignInProbe), handle: { title: 'Sign in' } }],
    StepUpProvider: ({ children }: { children: ReactNode }) => children,
    IdleTimeout: () => null,
    AccountSecurityPage: () => createElement('h1', null, 'Account security page'),
  };
});

// ---- fixtures --------------------------------------------------------------------------------------

function Probe({ title }: { title: string }) {
  const location = useLocation();
  return createElement(
    'div',
    null,
    createElement('h1', null, title),
    createElement('output', { 'aria-label': 'page location' }, `${location.pathname}${location.search}`),
  );
}

const page = (title: string) => createElement(Probe, { title });

const testFeatures: FeatureModule[] = [
  account,
  {
    id: 'activity',
    nav: [NAV_ITEMS.activity],
    routes: [{ path: '/activity', handle: { title: 'Activity', permission: 'activity.read' }, element: page('Activity page') }],
  },
  {
    id: 'billing',
    nav: [NAV_ITEMS.billing],
    routes: [{ path: '/billing', handle: { title: 'Billing and usage', permission: 'billing.read' }, element: page('Billing page') }],
  },
  {
    id: 'customers',
    nav: [NAV_ITEMS.customers],
    routes: [
      { path: '/customers', handle: { title: 'Customers', permission: 'customers.read' }, element: page('Customers page') },
      { path: '/customers/:customerId', handle: { title: 'Customer', permission: 'customers.read' }, element: page('Customer page') },
    ],
  },
  {
    id: 'dashboard',
    nav: [NAV_ITEMS.dashboard],
    routes: [{ path: '/dashboard', handle: { title: 'Installation dashboard', permission: 'dashboard.read' }, element: page('Dashboard page') }],
  },
  {
    id: 'jobs',
    nav: [NAV_ITEMS.jobs],
    routes: [
      { path: '/jobs', handle: { title: 'STC jobs', permission: 'jobs.read' }, element: page('Jobs page') },
      { path: '/jobs/:jobId', handle: { title: 'Job overview', permission: 'jobs.read' }, element: page('Job page') },
      { path: '/jobs/:jobId/activity', handle: { title: 'Job activity', permission: 'jobs.read' }, element: page('Job activity page') },
      { path: '/jobs/:jobId/edit/:step', handle: { title: 'Job and customer', permission: 'jobs.read' }, element: page('Wizard page') },
    ],
  },
  {
    id: 'notifications',
    nav: [NAV_ITEMS.notifications],
    routes: [{ path: '/notifications', handle: { title: 'Notifications' }, element: page('Notifications page') }],
  },
];

const ALL = ['dashboard.read', 'jobs.read', 'customers.read', 'billing.read', 'activity.read'];

function renderApp(path: string) {
  const router = createMemoryRouter(createAppRoutes(testFeatures), { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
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
  api.company = BAYLINE;
  api.memberships = [BAYLINE];
  api.unreadCount = 0;
  api.switchStatus = 200;
  api.searchStatus = 200;
  api.search = { jobs: [], customers: [] };
  api.calls = [];
});

afterEach(() => {
  vi.useRealTimers();
});

// ---- navigation, layout and redirects ----------------------------------------------------------------

describe('Company Admin shell', () => {
  it('shows only permitted nav entries in Workspace then Management order', async () => {
    api.permissions = ['jobs.read', 'activity.read'];
    renderApp('/jobs');
    const nav = await screen.findByRole('navigation', { name: 'Company Admin navigation' });
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['STC jobs', 'Notifications', 'Activity']);
    expect(within(nav).getByText('Workspace')).toBeInTheDocument();
    expect(within(nav).getByText('Management')).toBeInTheDocument();
    expect(within(nav).queryByText('Dashboard')).not.toBeInTheDocument();
    expect(within(nav).queryByText('Billing')).not.toBeInTheDocument();
  });

  it('shows the org card, user block and environment badge', async () => {
    renderApp('/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard page' });
    expect(screen.getByText('Company Admin')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Switch company/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Nina Patel, Administrator/ })).toHaveAttribute('href', '/settings/security');
    expect(screen.getByText('Staging environment • AU')).toBeInTheDocument();
  });

  it('highlights STC jobs on job routes and Activity on the job activity log', async () => {
    const router = renderApp('/jobs/j-1');
    const nav = await screen.findByRole('navigation', { name: 'Company Admin navigation' });
    expect(within(nav).getByRole('link', { name: 'STC jobs' })).toHaveAttribute('aria-current', 'page');
    await act(async () => {
      await router.navigate('/jobs/j-1/activity');
    });
    expect(await screen.findByRole('heading', { name: 'Job activity page' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Activity' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'STC jobs' })).not.toHaveAttribute('aria-current');
  });

  it('redirects / to the dashboard', async () => {
    const router = renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/dashboard');
  });

  it('redirects / past entries the user cannot see', async () => {
    api.permissions = ['customers.read'];
    const router = renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Customers page' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/customers');
  });

  it('builds the breadcrumb "{company} › {title}" and the document title', async () => {
    renderApp('/jobs');
    const breadcrumb = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(within(breadcrumb).getByRole('link', { name: 'Bayline Solar' })).toHaveAttribute('href', '/');
    expect(within(breadcrumb).getByText('STC jobs')).toHaveAttribute('aria-current', 'page');
    await waitFor(() => expect(document.title).toBe('STC jobs • Bayline Solar • Solara'));
  });

  it('renders the 403 state when the route permission is missing', async () => {
    api.permissions = ['jobs.read'];
    renderApp('/billing');
    expect(await screen.findByRole('heading', { name: 'You don’t have access to this page' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('heading', { name: 'Billing page' })).not.toBeInTheDocument();
  });

  it('renders the 404 state inside the shell for unknown paths', async () => {
    renderApp('/no-such-page');
    expect(await screen.findByRole('heading', { name: 'We can’t find this record.' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Company Admin navigation' })).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Page not found • Bayline Solar • Solara'));
  });

  it('mounts the account security page at /settings/security', async () => {
    renderApp('/settings/security');
    expect(await screen.findByRole('heading', { name: 'Account security page' })).toBeInTheDocument();
  });

  it('sends unauthenticated visitors to /sign-in with the requested path', async () => {
    api.signedIn = false;
    const router = renderApp('/jobs?tab=drafts');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sign-in');
    expect(new URLSearchParams(router.state.location.search).get('next')).toBe('/jobs?tab=drafts');
    expect(screen.queryByRole('navigation', { name: 'Company Admin navigation' })).not.toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Sign in • Solara'));
  });

  it('shows the unread count on the bell and refreshes it on focus', async () => {
    api.unreadCount = 3;
    renderApp('/dashboard');
    expect(await screen.findByRole('link', { name: 'Notifications, 3 unread' })).toHaveAttribute('href', '/notifications');
    api.unreadCount = 0;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(await screen.findByRole('link', { name: 'Notifications' })).toBeInTheDocument();
    expect(callsTo('/notifications/unread-count').length).toBeGreaterThanOrEqual(2);
  });
});

// ---- company switcher ------------------------------------------------------------------------------

describe('company switcher', () => {
  it('appears only with more than one company and switches through POST /auth/switch-company', async () => {
    api.memberships = [BAYLINE, COASTAL];
    const user = userEvent.setup();
    const router = renderApp('/jobs');
    const trigger = await screen.findByRole('button', { name: 'Bayline Solar. Switch company' });
    await user.click(trigger);
    const menu = await screen.findByRole('menu');
    const options = within(menu).getAllByRole('menuitemradio');
    expect(options.map((option) => option.textContent)).toEqual(['Bayline Solar', 'Coastal Energy']);
    expect(options[0]).toHaveAttribute('aria-checked', 'true');
    await user.click(options[1]!);

    // The switch goes to `/`, which redirects to the first visible nav entry (the dashboard).
    await waitFor(() => expect(router.state.location.pathname).toBe('/dashboard'), { timeout: 4000 });
    const switchCall = callsTo('/auth/switch-company')[0]!;
    expect(switchCall.method).toBe('POST');
    expect(JSON.parse(switchCall.body)).toEqual({ companyId: 'c-2' });
    expect(await screen.findByRole('button', { name: 'Coastal Energy. Switch company' })).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Coastal Energy' })).toBeInTheDocument());
  });

  it('tells the user when the membership is no longer active', async () => {
    api.memberships = [BAYLINE, COASTAL];
    api.switchStatus = 403;
    const user = userEvent.setup();
    const router = renderApp('/jobs');
    await user.click(await screen.findByRole('button', { name: 'Bayline Solar. Switch company' }));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitemradio', { name: 'Coastal Energy' }));
    expect(await screen.findByText('You no longer have access to Coastal Energy.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/jobs');
  });
});

// ---- restricted mode ------------------------------------------------------------------------------

describe('restricted-company banner', () => {
  it('is hidden for an active company', async () => {
    renderApp('/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard page' });
    expect(screen.queryByText('Restricted mode')).not.toBeInTheDocument();
  });

  it('shows on every page while the company is restricted, with a billing link', async () => {
    api.company = { ...BAYLINE, status: 'expired', restricted: true, subscriptionEndedOn: '2026-12-31' };
    const router = renderApp('/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard page' });
    const banner = screen.getByText('Restricted mode').closest('.alert') as HTMLElement;
    expect(banner).toHaveClass('r');
    expect(
      within(banner).getByText('Your subscription ended on 31 Dec 2026. You can view jobs and save drafts, but new assignments and exports are paused.'),
    ).toBeInTheDocument();
    expect(within(banner).getByRole('link', { name: 'View billing' })).toHaveAttribute('href', '/billing');
    await act(async () => {
      await router.navigate('/jobs');
    });
    await screen.findByRole('heading', { name: 'Jobs page' });
    expect(screen.getByText('Restricted mode')).toBeInTheDocument();
  });

  it('names a suspended company and omits the billing link without billing.read', async () => {
    api.company = { ...BAYLINE, status: 'suspended', restricted: true };
    api.permissions = ['jobs.read'];
    renderApp('/jobs');
    await screen.findByRole('heading', { name: 'Jobs page' });
    const banner = screen.getByText('Restricted mode').closest('.alert') as HTMLElement;
    expect(within(banner).getByText(/^Bayline Solar is suspended\./)).toBeInTheDocument();
    expect(within(banner).queryByRole('link', { name: 'View billing' })).not.toBeInTheDocument();
  });
});

// ---- command palette ------------------------------------------------------------------------------

const SEARCH_RESULTS = {
  jobs: [
    { id: 'j-1', jobNumber: 'SL-1048', name: 'Linden Road solar', suburb: 'Brighton', installationDate: '2026-12-17', status: 'in_review' },
    { id: 'j-2', jobNumber: 'SL-1051', name: 'Lindsay Street battery', suburb: 'Hampton', installationDate: null, status: 'draft', wizardStep: 'equipment' },
  ],
  customers: [{ id: 'cu-1', displayName: 'Amelia Linden', suburb: 'Brighton', latestJobNumber: 'SL-1048' }],
};

async function openPalette() {
  const dialog = await screen.findByRole('dialog', { name: 'Search jobs and customers' });
  const input = within(dialog).getByRole('combobox', { name: 'Search jobs and customers' });
  await waitFor(() => expect(input).toHaveFocus());
  return { dialog, input };
}

describe('command palette', () => {
  it('opens with Ctrl/⌘K, waits for two characters and debounces requests by 300 ms', async () => {
    api.search = SEARCH_RESULTS;
    const user = userEvent.setup();
    renderApp('/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard page' });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const { dialog, input } = await openPalette();

    await user.type(input, 'l');
    expect(within(dialog).getByText('Type at least two characters to search.')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(callsTo('/search')).toHaveLength(0);

    await user.type(input, 'in');
    expect(callsTo('/search')).toHaveLength(0);
    await within(dialog).findAllByRole('option');
    const searches = callsTo('/search');
    expect(searches).toHaveLength(1);
    expect(searches[0]!.query.get('q')).toBe('lin');
    expect(searches[0]!.query.get('limit')).toBe('5');
  });

  it('shows Jobs and Customers groups', async () => {
    api.search = SEARCH_RESULTS;
    const user = userEvent.setup();
    renderApp('/dashboard');
    await user.click(await screen.findByRole('button', { name: /Search jobs or customers/ }));
    const { dialog, input } = await openPalette();
    await user.type(input, 'lin');
    const jobs = await within(dialog).findByRole('group', { name: 'Jobs' });
    const jobOptions = within(jobs).getAllByRole('option');
    expect(jobOptions).toHaveLength(2);
    expect(within(jobOptions[0]!).getByText('SL-1048 Linden Road solar')).toBeInTheDocument();
    expect(within(jobOptions[0]!).getByText('Brighton • 17 Dec 2026')).toBeInTheDocument();
    expect(within(jobOptions[0]!).getByText('In review')).toBeInTheDocument();
    const customers = within(dialog).getByRole('group', { name: 'Customers' });
    expect(within(customers).getByText('Amelia Linden')).toBeInTheDocument();
    expect(within(customers).getByText('Brighton • latest SL-1048')).toBeInTheDocument();
  });

  it('moves with the arrow keys and opens the highlighted customer with Enter', async () => {
    api.search = SEARCH_RESULTS;
    const user = userEvent.setup();
    const router = renderApp('/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard page' });
    await user.click(screen.getByRole('button', { name: /Search jobs or customers/ }));
    const { dialog, input } = await openPalette();
    await user.type(input, 'lin');
    const options = await within(dialog).findAllByRole('option');
    expect(options).toHaveLength(3);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', options[0]!.id);
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(options[2]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowUp}{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/customers/cu-1'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens a draft job at its wizard step and a job at its workspace', async () => {
    api.search = SEARCH_RESULTS;
    const user = userEvent.setup();
    const router = renderApp('/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard page' });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    let palette = await openPalette();
    await user.type(palette.input, 'lin');
    await within(palette.dialog).findAllByRole('option');
    await user.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-2/edit/equipment'));

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    palette = await openPalette();
    await user.type(palette.input, 'lin');
    await user.click((await within(palette.dialog).findAllByRole('option'))[0]!);
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1'));
  });

  it('opens with / outside text fields, closes with Esc and links to all job results', async () => {
    api.search = SEARCH_RESULTS;
    const user = userEvent.setup();
    const router = renderApp('/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard page' });
    await user.keyboard('/');
    let palette = await openPalette();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.keyboard('/');
    palette = await openPalette();
    await user.type(palette.input, 'linden');
    await user.click(within(palette.dialog).getByRole('button', { name: 'See all job results' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs'));
    expect(router.state.location.search).toBe('?q=linden');
  });

  it('shows the empty and unavailable messages', async () => {
    const user = userEvent.setup();
    renderApp('/dashboard');
    await screen.findByRole('heading', { name: 'Dashboard page' });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const { dialog, input } = await openPalette();
    await user.type(input, 'zz');
    expect(await within(dialog).findByText('No jobs or customers match ‘zz’.')).toBeInTheDocument();

    api.searchStatus = 503;
    await user.type(input, 'q');
    expect(await within(dialog).findByText('Search is unavailable. Try again.')).toBeInTheDocument();
    api.searchStatus = 200;
    api.search = SEARCH_RESULTS;
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(await within(dialog).findByRole('group', { name: 'Jobs' })).toBeInTheDocument();
  });

  it('shows only the groups the user may search, and no search slot without either permission', async () => {
    api.search = SEARCH_RESULTS;
    api.permissions = ['customers.read'];
    const user = userEvent.setup();
    renderApp('/customers');
    await screen.findByRole('heading', { name: 'Customers page' });
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const { dialog, input } = await openPalette();
    await user.type(input, 'lin');
    expect(await within(dialog).findByRole('group', { name: 'Customers' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('group', { name: 'Jobs' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'See all job results' })).not.toBeInTheDocument();
  });

  it('hides the search slot without jobs.read and customers.read', async () => {
    api.permissions = ['billing.read'];
    renderApp('/billing');
    await screen.findByRole('heading', { name: 'Billing page' });
    expect(screen.queryByRole('button', { name: /Search jobs or customers/ })).not.toBeInTheDocument();
  });
});
