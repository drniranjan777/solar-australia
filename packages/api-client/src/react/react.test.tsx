import { QueryClient } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { createApiClient, type ApiClient } from '../client';
import { ApiError } from '../errors';
import { apiError, authenticated, BASE, json, makeMe, mockFetch, type Handler } from '../test/mock-fetch';
import { ApiProvider, createQueryClient } from './ApiProvider';
import { AuthProvider, useAuth, type AuthContextValue } from './AuthProvider';
import { Can, RequireAuth, hasPermissions, useCan } from './guards';

const signedIn: Handler = (c) => {
  if (c.path === '/auth/refresh') return json(200, { accessToken: 'tok-1', expiresIn: 900 });
  if (c.path === '/auth/me') return json(200, makeMe());
  if (c.path === '/auth/logout') return json(204);
  return json(404, { code: 'NOT_FOUND', message: 'Not found' });
};

const anonymous: Handler = (c) => {
  if (c.path === '/auth/refresh') return apiError(401, 'REFRESH_INVALID');
  return json(404, { code: 'NOT_FOUND', message: 'Not found' });
};

function setup(handler: Handler, surface: 'company' | 'platform' = 'company') {
  const mock = mockFetch(handler);
  const client = createApiClient({
    baseUrl: BASE,
    surface,
    clientApp: surface === 'company' ? 'company-admin' : 'super-admin',
    fetch: mock.fetch,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <ApiProvider client={client} queryClient={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </ApiProvider>
  );
  return { ...mock, client, queryClient, wrapper };
}

async function renderAuth(handler: Handler) {
  const ctx = setup(handler);
  const hook = renderHook(() => useAuth(), { wrapper: ctx.wrapper });
  await waitFor(() => expect(hook.result.current.status).not.toBe('loading'));
  return { ...ctx, hook };
}

describe('AuthProvider bootstrap', () => {
  it('restores the session from the refresh cookie and loads /auth/me', async () => {
    const { hook, calls, client } = await renderAuth(signedIn);
    expect(hook.result.current.status).toBe('authenticated');
    expect(hook.result.current.me?.user.firstName).toBe('Ava');
    expect(calls.map((c) => c.path)).toEqual(['/auth/refresh', '/auth/me']);
    expect(calls[1]!.headers.get('Authorization')).toBe('Bearer tok-1');
    expect(client.session.getAccessToken()).toBe('tok-1');
  });

  it('is anonymous without a reason when there is no session', async () => {
    const { hook, calls } = await renderAuth(anonymous);
    expect(hook.result.current).toMatchObject({ status: 'anonymous', me: null, endReason: null });
    expect(calls.map((c) => c.path)).toEqual(['/auth/refresh']);
  });

  it('is anonymous when /auth/me fails after a refresh', async () => {
    const { hook } = await renderAuth((c) =>
      c.path === '/auth/refresh' ? json(200, { accessToken: 't', expiresIn: 900 }) : json(500, { code: 'SERVER_ERROR', message: 'x' }),
    );
    expect(hook.result.current.status).toBe('anonymous');
  });
});

describe('signIn outcomes', () => {
  const loginWith = (body: unknown, status = 200): Handler => (c) =>
    c.path === '/auth/login' ? json(status, body) : anonymous(c);

  const input = { email: ' ava@example.test ', password: 'correct horse battery', otp: '123 456', surface: 'company' as const };

  it('authenticated: stores the token, sets me and sends this app as clientApp', async () => {
    const { hook, calls, client } = await renderAuth(loginWith(authenticated(makeMe(), 'tok-login')));
    let outcome: Awaited<ReturnType<AuthContextValue['signIn']>> | undefined;
    await act(async () => {
      outcome = await hook.result.current.signIn(input);
    });
    expect(outcome).toMatchObject({ kind: 'authenticated', me: { user: { email: 'ava@example.test' } } });
    expect(hook.result.current.status).toBe('authenticated');
    expect(client.session.getAccessToken()).toBe('tok-login');
    const body = JSON.parse(calls.find((c) => c.path === '/auth/login')!.body);
    expect(body).toEqual({ login: 'ava@example.test', password: 'correct horse battery', otp: '123 456', surface: 'company', clientApp: 'company-admin' });
  });

  it('omits an empty otp', async () => {
    const { hook, calls } = await renderAuth(loginWith({ status: 'mfa_required', challengeToken: 'ct_1' }));
    await act(async () => {
      await hook.result.current.signIn({ ...input, otp: '  ' });
    });
    expect(JSON.parse(calls.find((c) => c.path === '/auth/login')!.body)).not.toHaveProperty('otp');
  });

  it('select_company', async () => {
    const companies = [{ companyId: 'c1', code: 'AU-1', tradingName: 'One', status: 'active', roleNames: ['Company Admin'] }];
    const { hook } = await renderAuth(loginWith({ status: 'select_company', selectionToken: 'st_1', companies }));
    let outcome: unknown;
    await act(async () => {
      outcome = await hook.result.current.signIn(input);
    });
    expect(outcome).toEqual({ kind: 'select_company', selectionToken: 'st_1', companies });
    expect(hook.result.current.status).toBe('anonymous');
  });

  it('mfa_required, then verifyMfa authenticates', async () => {
    const { hook } = await renderAuth((c) => {
      if (c.path === '/auth/login') return json(200, { status: 'mfa_required', challengeToken: 'ct_1' });
      if (c.path === '/auth/mfa/verify') return json(200, authenticated());
      return anonymous(c);
    });
    let outcome: unknown;
    await act(async () => {
      outcome = await hook.result.current.signIn(input);
    });
    expect(outcome).toEqual({ kind: 'mfa_required', challengeToken: 'ct_1' });
    await act(async () => {
      outcome = await hook.result.current.verifyMfa({ challengeToken: 'ct_1', code: '123456' });
    });
    expect(outcome).toMatchObject({ kind: 'authenticated' });
    expect(hook.result.current.status).toBe('authenticated');
  });

  it('handoff returns the redirect URL without signing in here', async () => {
    const { hook } = await renderAuth(loginWith({ status: 'handoff', redirectUrl: 'http://localhost:5174/auth/handoff?code=abc' }));
    let outcome: unknown;
    await act(async () => {
      outcome = await hook.result.current.signIn({ ...input, surface: 'platform' });
    });
    expect(outcome).toEqual({ kind: 'handoff', redirectUrl: 'http://localhost:5174/auth/handoff?code=abc' });
    expect(hook.result.current.status).toBe('anonymous');
  });

  it('rejects with ApiError for wrong credentials', async () => {
    const { hook } = await renderAuth(loginWith({ statusCode: 401, code: 'INVALID_CREDENTIALS', message: 'Those details are not right.' }, 401));
    let error: unknown;
    await act(async () => {
      error = await hook.result.current.signIn(input).catch((e: unknown) => e);
    });
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(hook.result.current.status).toBe('anonymous');
  });

  it('a handoff started on page load survives the rejected refresh of the old session', async () => {
    const slow = { release: () => {} };
    const gate = new Promise<void>((resolve) => (slow.release = resolve));
    const ctx = setup((c) => {
      if (c.path === '/auth/handoff') return json(200, authenticated());
      return anonymous(c);
    });
    const client = createApiClient({
      baseUrl: BASE,
      surface: 'company',
      clientApp: 'company-admin',
      fetch: async (request) => {
        if ((request as Request).url.endsWith('/auth/refresh')) await gate;
        return ctx.fetch(request);
      },
    });
    const wrapper = ({ children }: { children?: ReactNode }) => (
      <ApiProvider client={client} queryClient={ctx.queryClient}>
        <AuthProvider>{children}</AuthProvider>
      </ApiProvider>
    );
    const hook = renderHook(() => useAuth(), { wrapper });
    await act(async () => {
      const done = hook.result.current.exchangeHandoff('code-1');
      setTimeout(slow.release, 20);
      await done;
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(hook.result.current).toMatchObject({ status: 'authenticated', endReason: null });
    expect(client.session.getAccessToken()).not.toBeNull();
  });

  it('a late refresh answer never replaces a newer sign-in', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const client = createApiClient({
      baseUrl: BASE,
      surface: 'company',
      clientApp: 'company-admin',
      fetch: async () => {
        await gate;
        return apiError(401, 'REFRESH_INVALID');
      },
    });
    const refreshing = client.session.refresh();
    client.session.setAccessToken('newer', 900);
    release();
    expect(await refreshing).toBe(true);
    expect(client.session.getAccessToken()).toBe('newer');
  });

  it('selectCompany and exchangeHandoff authenticate', async () => {
    const { hook, calls } = await renderAuth((c) => {
      if (c.path === '/auth/select-company' || c.path === '/auth/handoff') return json(200, authenticated());
      return anonymous(c);
    });
    await act(async () => {
      await hook.result.current.selectCompany('st_1', 'c1');
    });
    expect(hook.result.current.status).toBe('authenticated');
    await act(async () => {
      await hook.result.current.exchangeHandoff('code-1');
    });
    expect(JSON.parse(calls.find((c) => c.path === '/auth/select-company')!.body)).toEqual({ selectionToken: 'st_1', companyId: 'c1' });
    expect(JSON.parse(calls.find((c) => c.path === '/auth/handoff')!.body)).toEqual({ code: 'code-1' });
  });

  it('acceptInvitation fills in surface and clientApp', async () => {
    const { hook, calls } = await renderAuth((c) => (c.path === '/auth/invitations/accept' ? json(201, authenticated()) : anonymous(c)));
    await act(async () => {
      await hook.result.current.acceptInvitation({ token: 'inv', code: '123456', password: 'a long enough password' });
    });
    expect(JSON.parse(calls.find((c) => c.path === '/auth/invitations/accept')!.body)).toMatchObject({
      token: 'inv',
      surface: 'company',
      clientApp: 'company-admin',
    });
    expect(hook.result.current.status).toBe('authenticated');
  });
});

describe('cache clearing', () => {
  it('signOut posts /auth/logout, clears the query cache and the token', async () => {
    const { hook, queryClient, client, calls } = await renderAuth(signedIn);
    queryClient.setQueryData(['jobs', 'list'], { items: [1] });

    await act(async () => {
      await hook.result.current.signOut();
    });

    expect(calls.some((c) => c.path === '/auth/logout' && c.method === 'POST')).toBe(true);
    expect(queryClient.getQueryData(['jobs', 'list'])).toBeUndefined();
    expect(client.session.getAccessToken()).toBeNull();
    expect(hook.result.current).toMatchObject({ status: 'anonymous', me: null, endReason: 'signed_out' });
  });

  it('signOut still ends the local session when the API is unreachable', async () => {
    const { hook, client, fetch } = await renderAuth(signedIn);
    (fetch as unknown as { mockImplementation: (f: () => never) => void }).mockImplementation(() => {
      throw new TypeError('offline');
    });
    await act(async () => {
      await hook.result.current.signOut();
    });
    expect(client.session.getAccessToken()).toBeNull();
    expect(hook.result.current.status).toBe('anonymous');
  });

  it('switchCompany starts a new session and clears the cache', async () => {
    const other = makeMe({ company: { ...makeMe().company!, id: 'c2', tradingName: 'Other Co' } });
    const { hook, queryClient, client } = await renderAuth((c) =>
      c.path === '/auth/switch-company' ? json(200, authenticated(other, 'tok-2')) : signedIn(c),
    );
    queryClient.setQueryData(['jobs'], ['old']);
    await act(async () => {
      await hook.result.current.switchCompany('c2');
    });
    expect(queryClient.getQueryData(['jobs'])).toBeUndefined();
    expect(client.session.getAccessToken()).toBe('tok-2');
    expect(hook.result.current.me?.company?.tradingName).toBe('Other Co');
  });

  it('a session end from any request clears the cache and records the reason', async () => {
    const { hook, queryClient, client } = await renderAuth((c) =>
      c.path === '/jobs' ? apiError(401, 'SESSION_EXPIRED') : signedIn(c),
    );
    queryClient.setQueryData(['jobs'], ['old']);
    await act(async () => {
      await client.request('/jobs').catch(() => undefined);
    });
    expect(queryClient.getQueryData(['jobs'])).toBeUndefined();
    expect(hook.result.current).toMatchObject({ status: 'anonymous', me: null, endReason: 'expired' });
  });

  it('reloadMe refreshes the user', async () => {
    let first = true;
    const { hook } = await renderAuth((c) => {
      if (c.path === '/auth/me') {
        const me = makeMe({ user: { ...makeMe().user, firstName: first ? 'Ava' : 'Avery' } });
        first = false;
        return json(200, me);
      }
      return signedIn(c);
    });
    await act(async () => {
      await hook.result.current.reloadMe();
    });
    expect(hook.result.current.me?.user.firstName).toBe('Avery');
  });
});

describe('permissions', () => {
  it('hasPermissions handles all/any and empty lists', () => {
    const me = makeMe();
    expect(hasPermissions(me, 'jobs.read')).toBe(true);
    expect(hasPermissions(me, ['jobs.read', 'jobs.create'])).toBe(true);
    expect(hasPermissions(me, ['jobs.read', 'billing.checkout'])).toBe(false);
    expect(hasPermissions(me, ['jobs.read', 'billing.checkout'], 'any')).toBe(true);
    expect(hasPermissions(me, ['billing.checkout', 'team.manage'], 'any')).toBe(false);
    expect(hasPermissions(me, [])).toBe(true);
    expect(hasPermissions(null, 'jobs.read')).toBe(false);
  });

  it('useCan answers for the signed-in user in all and any modes', async () => {
    const ctx = setup(signedIn);
    const { result } = renderHook(
      () => ({
        auth: useAuth(),
        single: useCan('jobs.read'),
        all: useCan(['jobs.read', 'billing.checkout']),
        any: useCan(['jobs.read', 'billing.checkout'], { mode: 'any' }),
        none: useCan(['billing.checkout', 'team.manage'], { mode: 'any' }),
      }),
      { wrapper: ctx.wrapper },
    );
    expect(result.current.single).toBe(false); // still loading: no user yet
    await waitFor(() => expect(result.current.auth.status).toBe('authenticated'));
    expect(result.current).toMatchObject({ single: true, all: false, any: true, none: false });
  });

  it('<Can> renders children or the fallback', async () => {
    const ctx = setup(signedIn);
    render(
      <ctx.wrapper>
        <Can permission="jobs.create">Create job</Can>
        <Can permission={['billing.checkout']} fallback={<span>No billing</span>}>
          Billing
        </Can>
      </ctx.wrapper>,
    );
    expect(await screen.findByText('Create job')).toBeInTheDocument();
    expect(screen.getByText('No billing')).toBeInTheDocument();
    expect(screen.queryByText('Billing')).not.toBeInTheDocument();
  });
});

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderGuarded(client: ApiClient, queryClient: QueryClient, surface: 'company' | 'platform', initial: string) {
  const router = createMemoryRouter(
    [
      { path: '/sign-in', element: <LocationProbe /> },
      {
        path: '*',
        element: (
          <RequireAuth surface={surface}>
            <div>Protected content</div>
          </RequireAuth>
        ),
      },
    ],
    { initialEntries: [initial] },
  );
  render(
    <ApiProvider client={client} queryClient={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </ApiProvider>,
  );
  return router;
}

describe('RequireAuth', () => {
  it('shows the full-page loader while restoring, then the content', async () => {
    const { client, queryClient } = setup(signedIn);
    renderGuarded(client, queryClient, 'company', '/jobs');
    expect(screen.getByRole('status')).toHaveTextContent('Loading Solara');
    expect(await screen.findByText('Protected content')).toBeInTheDocument();
  });

  it('redirects anonymous users to /sign-in with next', async () => {
    const { client, queryClient } = setup(anonymous);
    renderGuarded(client, queryClient, 'company', '/jobs?page=2');
    const location = await screen.findByTestId('location');
    expect(location).toHaveTextContent('/sign-in?next=%2Fjobs%3Fpage%3D2');
    expect(location.textContent).not.toContain('reason=');
  });

  it('adds the end reason after the session ends', async () => {
    const { client, queryClient } = setup((c) => (c.path === '/jobs' ? apiError(401, 'SESSION_REVOKED') : signedIn(c)));
    renderGuarded(client, queryClient, 'company', '/jobs');
    await screen.findByText('Protected content');
    await act(async () => {
      await client.request('/jobs').catch(() => undefined);
    });
    expect(await screen.findByTestId('location')).toHaveTextContent('/sign-in?next=%2Fjobs&reason=revoked');
  });

  it('sends a session of the other surface to /sign-in', async () => {
    const { client, queryClient } = setup(signedIn);
    renderGuarded(client, queryClient, 'platform', '/companies');
    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/sign-in$/);
  });
});

describe('createQueryClient', () => {
  it('retries only network and 5xx failures, at most twice, and never mutations', () => {
    const qc = createQueryClient();
    const { queries, mutations } = qc.getDefaultOptions();
    expect(queries?.staleTime).toBe(30_000);
    expect(mutations?.retry).toBe(false);
    const retry = queries?.retry as (count: number, error: unknown) => boolean;
    expect(retry(0, ApiError.network())).toBe(true);
    expect(retry(1, ApiError.fromBody(503, {}))).toBe(true);
    expect(retry(2, ApiError.network())).toBe(false);
    expect(retry(0, ApiError.fromBody(404, {}))).toBe(false);
    expect(retry(0, new Error('x'))).toBe(false);
  });
});
