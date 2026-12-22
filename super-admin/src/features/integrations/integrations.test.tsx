import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import integrations from './index';
import type { IntegrationDetail, IntegrationSummary, ProductDataLicenceView } from './api';

const stepUps: number[] = [];
vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => {
    stepUps.push(1);
    return action();
  },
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

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = {
  user: { id: 'u-self', email: 'ava@example.test', firstName: 'Ava', lastName: 'Cooper', initials: 'AC', mobile: null, mfaEnabled: true },
  surface: 'platform',
  company: null,
  membership: null,
  platformRole: { code: 'platform_owner', name: 'Platform owner' },
  permissions: ['platform.integrations.manage'].map((code) => ({ code, scope: 'platform' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
};

const summary = (overrides: Partial<IntegrationSummary>): IntegrationSummary => ({
  key: 'maps',
  name: 'Maps / geocoding',
  description: 'Address search, site pins and satellite view',
  icon: 'map-pin',
  target: '/integrations/maps',
  status: 'connected',
  environment: 'sandbox',
  lastCheckAt: '2026-12-18T02:00:00Z',
  lastError: null,
  outageSince: null,
  consequence: 'Address search falls back to manual pin confirmation.',
  ...overrides,
});

const maps: IntegrationDetail = {
  ...summary({}),
  providers: [
    { value: 'sandbox', label: 'Sandbox (test addresses)' },
    { value: 'google_maps', label: 'Google Maps Platform' },
  ],
  secretFields: [{ value: 'apiKey', label: 'API key' }],
  regions: [],
  environments: [
    {
      environment: 'sandbox',
      provider: 'sandbox',
      enabled: true,
      isActive: true,
      configStatus: 'connected',
      settings: { country: 'AU', layers: ['map'] },
      secrets: [{ name: 'apiKey', label: 'API key', configured: true, last4: '9917', required: false }],
      lastTestedAt: '2026-12-18T02:00:00Z',
      lastTestResult: { ok: true, message: 'Geocoder answered', latencyMs: 120 },
      healthStatus: 'healthy',
      updatedAt: '2026-12-18T02:00:00Z',
      rowVersion: 2,
    },
  ],
  consecutiveFailures: 0,
  canManage: true,
};

const licence: ProductDataLicenceView = {
  id: 'l-1',
  sourceName: 'Clean Energy Council product register',
  licensor: 'Clean Energy Council',
  holder: 'Solara Pty Ltd',
  licenceReference: 'CEC-2026-114',
  scope: 'Approved PV modules and inverters',
  usageRights: true,
  updateRights: true,
  startsOn: '2026-12-01',
  expiresOn: null,
  evidenceReference: 'Signed licence 01 Dec 2026',
  notes: null,
  status: 'pending',
  inForce: false,
  recordedByName: 'Ava Cooper',
  activatedByName: null,
  activatedAt: null,
  revokedAt: null,
  revokedReason: null,
  rowVersion: 1,
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me);
  if (path === '/platform/integrations') {
    return json({
      items: [
        summary({}),
        summary({ key: 'email-sms', name: 'Email & SMS', icon: 'send', target: '/communications', status: 'outage', lastError: 'SMTP refused the connection', consequence: 'Invitations cannot be sent.' }),
      ],
      connectedCount: 1,
    });
  }
  if (path === '/platform/integrations/events' || path.endsWith('/events')) {
    return json({ items: [{ id: 'e-1', occurredAt: '2026-12-18T02:00:00Z', service: 'Maps / geocoding', action: 'integrations.tested', event: 'Connection tested', actorName: 'Ava Cooper', result: 'processed' }] });
  }
  if (path === '/platform/integrations/maps' && request.method === 'GET') return json(maps);
  if (path === '/platform/integrations/maps' && request.method === 'PUT') return json({ ...maps, environments: [{ ...maps.environments[0]!, rowVersion: 3 }] });
  if (path === '/platform/integrations/maps/test') return json({ ok: true, message: 'Geocoder answered in 120 ms', latencyMs: 120, testedAt: '2026-12-18T03:00:00Z', status: 'connected' });
  if (path === '/platform/integrations/equipment-data') {
    return json({ ...maps, key: 'equipment-data', name: 'Approved equipment data', providers: [{ value: 'product_register', label: 'Product register' }], secretFields: [], environments: [] });
  }
  if (path === '/platform/integrations/equipment-data/licences') return json({ items: [licence] });
  if (path === '/platform/integrations/equipment-data/licences/l-1/activate') return json({ ...licence, status: 'active', inForce: true, rowVersion: 2 });
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...integrations.routes, { path: '/communications', element: <h1>Email & SMS screen</h1> }, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const lastCall = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  stepUps.length = 0;
});

describe('Integrations feature', () => {
  it('registers the nav entry and routes', () => {
    expect(integrations.nav?.[0]).toMatchObject({ group: 'Configuration', order: 110, label: 'Integrations', to: '/integrations', permission: 'platform.integrations.manage' });
    expect(integrations.routes.map((r) => r.path)).toEqual(['/integrations', '/integrations/:integrationKey']);
  });

  it('UI-12 lists services with status pills and an outage alert', async () => {
    renderAt('/integrations');
    const list = await screen.findByRole('list', { name: 'Services' });
    expect(within(list).getByText('Maps / geocoding')).toBeInTheDocument();
    expect(within(list).getByText('Connected')).toBeInTheDocument();
    expect(within(list).getByText('Outage')).toBeInTheDocument();
    expect(screen.getByText(/SMTP refused the connection/)).toBeInTheDocument();
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
  });

  it('Email & SMS opens S17 instead of a detail page', async () => {
    renderAt('/integrations/email-sms');
    expect(await screen.findByRole('heading', { name: 'Email & SMS screen' })).toBeInTheDocument();
  });

  it('UI-12-A saves settings; a new key goes through step-up and is never displayed', async () => {
    const user = userEvent.setup();
    renderAt('/integrations/maps');
    expect(await screen.findByText(/Saved value ending 9917/)).toBeInTheDocument();
    await user.click(screen.getByLabelText('Satellite'));
    await user.click(screen.getByRole('button', { name: 'Save connection' }));
    await waitFor(() => expect(lastCall('PUT', '/platform/integrations/maps')).toBeDefined());
    expect(lastCall('PUT', '/platform/integrations/maps')!.body).toEqual({ environment: 'sandbox', provider: 'sandbox', enabled: true, settings: { layers: ['map', 'satellite'] }, rowVersion: 2 });
    expect(stepUps).toHaveLength(0);

    await user.type(screen.getByLabelText(/^API key/), 'AIzaSyNewKey-0042');
    await user.click(screen.getByRole('button', { name: 'Save connection' }));
    await waitFor(() => expect(stepUps).toHaveLength(1));
    expect(lastCall('PUT', '/platform/integrations/maps')!.body.secrets).toEqual({ apiKey: 'AIzaSyNewKey-0042' });
  });

  it('tests the connection', async () => {
    const user = userEvent.setup();
    renderAt('/integrations/maps');
    await user.click(await screen.findByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('Geocoder answered in 120 ms')).toBeInTheDocument();
  });

  it('approved equipment data shows the licence register and activates with step-up', async () => {
    const user = userEvent.setup();
    renderAt('/integrations/equipment-data');
    const table = await screen.findByRole('table', { name: 'Product data licences' });
    expect(await within(table).findByText('Clean Energy Council product register')).toBeInTheDocument();
    expect(within(table).getByText('Pending activation')).toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(lastCall('POST', '/platform/integrations/equipment-data/licences/l-1/activate')).toBeDefined());
    expect(lastCall('POST', '/platform/integrations/equipment-data/licences/l-1/activate')!.body).toEqual({ rowVersion: 1 });
    expect(stepUps).toHaveLength(1);
  });
});
