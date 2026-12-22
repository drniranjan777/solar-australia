/**
 * Test harness: a mocked `useAuth()` / `useApiClient()` (wired with vi.mock('@solara/api-client/react') in each
 * test file), a fake AuthApi, and a memory router with TanStack Query and toasts.
 */
import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useLocation, type RouteObject } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import { ApiError, type Me } from '@solara/api-client';
import { ToastProvider } from '@solara/ui';

export function apiError(status: number, code: string, message = 'Request failed.', extra: { fieldErrors?: Record<string, string[]>; details?: Record<string, unknown>; requestId?: string } = {}) {
  return new ApiError({ status, code, message, ...extra });
}

export function makeMe(overrides: Partial<Me> = {}): Me {
  return {
    user: { id: 'u1', email: 'nina@example.test', firstName: 'Nina', lastName: 'Patel', initials: 'NP', mobile: null, mfaEnabled: true },
    surface: 'company',
    company: { id: 'c1', code: 'AU-042', tradingName: 'Bayline Solar', legalName: 'Bayline Solar Pty Ltd', status: 'active', timezone: 'Australia/Melbourne', restricted: false, subscriptionEndedOn: null },
    membership: { id: 'm1', jobTitle: null, roles: [{ id: 'r1', code: 'company_admin', name: 'Company Admin' }] },
    platformRole: null,
    permissions: [],
    companies: [],
    session: { id: 's1', expiresAt: '2026-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
    environment: 'development',
    timezone: 'Australia/Melbourne',
    ...overrides,
  } as Me;
}

export function makeAuth(overrides: Record<string, unknown> = {}) {
  return {
    status: 'anonymous' as 'loading' | 'authenticated' | 'anonymous',
    me: null as Me | null,
    endReason: null,
    signIn: vi.fn(),
    verifyMfa: vi.fn(),
    selectCompany: vi.fn(),
    exchangeHandoff: vi.fn(async () => undefined),
    acceptInvitation: vi.fn(),
    switchCompany: vi.fn(async () => undefined),
    signOut: vi.fn(async () => undefined),
    reloadMe: vi.fn(async () => undefined),
    ...overrides,
  };
}

export function makeAuthApi() {
  return {
    forgotPassword: vi.fn(async () => undefined),
    resetPassword: vi.fn(async () => undefined),
    verifyRecoveryEmail: vi.fn(async () => undefined),
    getInvitation: vi.fn(),
    createInvitationMfa: vi.fn(),
    stepUp: vi.fn(async () => ({ stepUpUntil: '2026-12-18T10:10:00Z' })),
    getSecurity: vi.fn(),
    listSessions: vi.fn(),
    revokeSession: vi.fn(async () => undefined),
    revokeOtherSessions: vi.fn(async () => ({ revoked: 0 })),
    sendRecoveryLink: vi.fn(async () => undefined),
    updateRecoveryEmail: vi.fn(async () => undefined),
    createMfaEnrolment: vi.fn(),
    verifyMfaEnrolment: vi.fn(),
  };
}

export type MockAuth = ReturnType<typeof makeAuth>;
export type MockAuthApi = ReturnType<typeof makeAuthApi>;

/** Mutable state read by the mocked hooks; reset it in beforeEach. */
export const state = {
  auth: makeAuth(),
  authApi: makeAuthApi(),
  /** client.request (untyped endpoints such as /auth/terms). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  request: vi.fn<(...args: any[]) => Promise<any>>(),
};

export function resetState(): { auth: MockAuth; authApi: MockAuthApi } {
  state.auth = makeAuth();
  state.authApi = makeAuthApi();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  state.request = vi.fn<(...args: any[]) => Promise<any>>();
  return state;
}

const client = {
  get auth() {
    return state.authApi;
  },
  http: {},
  session: {},
  request: (...args: unknown[]) => state.request(...args),
  config: { baseUrl: 'http://localhost/api/v1', surface: 'company', clientApp: 'company-admin' },
};

/** Factory result for vi.mock('@solara/api-client/react'). */
export const apiClientReactMock = {
  useAuth: () => state.auth,
  useApiClient: () => client,
};

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

export interface RenderOptions {
  path?: string;
  initialEntry?: string;
  routes?: RouteObject[];
}

export function renderRoute(element: ReactElement, { path = '/', initialEntry = '/', routes = [] }: RenderOptions = {}) {
  const router = createMemoryRouter(
    [{ path, element }, ...routes, { path: '*', element: <LocationProbe /> }],
    { initialEntries: [initialEntry] },
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const user = userEvent.setup();
  const result = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...result, router, user, queryClient };
}

export function currentLocation(router: ReturnType<typeof createMemoryRouter>): string {
  return `${router.state.location.pathname}${router.state.location.search}`;
}
