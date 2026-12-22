import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it } from 'vitest';
import settingsFeature from './index';
import type { CompanyPartnerItem, CompanySettingsResponse, NotificationPolicyItem } from './api';
import { logoProblem } from './BrandingPanel';
import { validateProfile } from './BusinessDetailsPanel';
import { warningDaysError } from './JobDefaultsPanel';
import { validatePartner } from './PartnersPanel';

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Headers;
}

const calls: Call[] = [];
const state = { canManage: true, stale: false, rowVersion: 3 };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = () => ({
  user: { id: 'u1', email: 'nina@example.test', firstName: 'Nina', lastName: 'Patel', initials: 'NP', mobile: null, mfaEnabled: true },
  surface: 'company',
  company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active', restricted: false, legalName: 'Bayline Solar Pty Ltd', timezone: 'Australia/Melbourne', subscriptionEndedOn: null },
  membership: { id: 'm1', jobTitle: 'Administrator', roles: [] },
  platformRole: null,
  permissions: ['settings.read', ...(state.canManage ? ['settings.manage'] : [])].map((code) => ({ code, scope: 'company' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

function settings(): CompanySettingsResponse {
  return {
    profile: {
      id: 'c-1',
      code: 'AU-042',
      tradingName: 'Bayline Solar',
      legalName: 'Bayline Solar Pty Ltd',
      abn: '51 824 753 556',
      state: 'VIC',
      timezone: 'Australia/Melbourne',
      officeEmail: 'office@example.test',
      phoneE164: '+61355500100',
      addressLine: '30 Bay Road',
      suburb: 'Brighton',
      postcode: '3186',
      officeAddress: '30 Bay Road, Brighton VIC 3186',
      customerUpdateChannels: 'email_sms',
      contactName: null,
      billingName: null,
      billingEmail: null,
      website: null,
      retailerId: 'r-1',
      defaultPartnerId: null,
      rowVersion: state.rowVersion,
    },
    branding: { hasLogo: false, logoUrl: null, logoUrlExpiresAt: null, logoSha256: null },
    defaults: { defaultJobType: 'PV', coesRequiredDefault: true, credentialExpiryWarningDays: null, platformCredentialExpiryWarningDays: 30, fieldShareTeamPhone: false, businessHours: { start: '08:00', end: '16:00' } },
    subscription: { planName: 'Growth', status: 'active', startsOn: '2026-01-01', endsOn: '2026-12-31', pvRateCents: 40, batteryRateCents: 40 },
    currency: 'AUD',
    platformSupportEmail: 'support@example.test',
    canManage: state.canManage,
    options: {
      states: [
        { value: 'VIC', label: 'Victoria' },
        { value: 'WA', label: 'Western Australia' },
      ],
      timezones: ['Australia/Melbourne', 'Australia/Perth', 'Australia/Sydney'],
      stateTimezones: { VIC: 'Australia/Melbourne', WA: 'Australia/Perth' },
      customerUpdateChannels: [
        { value: 'email_sms', label: 'Email and SMS' },
        { value: 'email', label: 'Email only' },
        { value: 'sms', label: 'SMS only' },
        { value: 'off', label: 'Off' },
      ],
      retailers: [{ id: 'r-1', name: 'Bayline Retail', status: 'active', isDefault: true }],
      partners: [{ id: 'p-1', name: 'Southern Partners', status: 'active', isDefault: false }],
      jobTypes: [
        { value: 'PV', label: 'PV', enabled: true },
        { value: 'PVB', label: 'PV and battery', enabled: true },
      ],
    },
  };
}

const policies: NotificationPolicyItem[] = [
  { eventKey: 'job.assigned', label: 'New assignments', description: 'When a job is assigned to a member.', category: 'job', audience: 'field_staff', enabled: true, channels: ['push', 'email'], availableChannels: ['push', 'email'], supportsLeadTime: false, leadTimeMinutes: null, leadTimeLabel: null, summary: 'Push and email', locked: false, platformDisabled: false, customised: false, rowVersion: null },
  { eventKey: 'task.due', label: 'Due tasks', description: null, category: 'job', audience: 'field_staff', enabled: true, channels: ['push'], availableChannels: ['push', 'email'], supportsLeadTime: true, leadTimeMinutes: 60, leadTimeLabel: 'One hour before', summary: 'One hour before', locked: false, platformDisabled: false, customised: true, rowVersion: 2 },
  { eventKey: 'security.changed', label: 'Security changes', description: null, category: 'security', audience: 'company_staff', enabled: true, channels: ['email'], availableChannels: ['email'], supportsLeadTime: false, leadTimeMinutes: null, leadTimeLabel: null, summary: 'Email', locked: true, platformDisabled: false, customised: false, rowVersion: null },
];

const partners: CompanyPartnerItem[] = [
  { id: 'p-1', kind: 'partner', kindLabel: 'Partner', name: 'Southern Partners', abn: null, contactEmail: 'hello@example.test', contactPhone: null, status: 'active', isDefault: false, jobCount: 3, deactivatedAt: null, updatedAt: '2026-12-01T00:00:00Z', rowVersion: 1 },
  { id: 'r-1', kind: 'retailer', kindLabel: 'Retailer', name: 'Bayline Retail', abn: null, contactEmail: null, contactPhone: null, status: 'active', isDefault: true, jobCount: 0, deactivatedAt: null, updatedAt: '2026-12-01T00:00:00Z', rowVersion: 1 },
];

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const isJson = (request.headers.get('content-type') ?? '').includes('application/json');
  const text = request.method === 'GET' || !isJson ? '' : await request.text();
  calls.push({ method: request.method, path, query: url.searchParams, body: text ? JSON.parse(text) : undefined, headers: request.headers });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/company/settings') return json(settings());
  if (path === '/company/profile') {
    if (state.stale) return json({ statusCode: 409, code: 'STALE_VERSION', message: 'This record was changed by someone else.', requestId: 'r-s' }, 409);
    state.rowVersion += 1;
    return json(settings());
  }
  if (path === '/company/notification-policies') return json({ items: policies, leadTimes: [{ value: '15', label: '15 minutes before' }, { value: '60', label: 'One hour before' }, { value: '1440', label: 'One day before' }] });
  if (path.startsWith('/company/notification-policies/')) return json(policies[1]);
  if (path === '/company/integration-status') {
    return json({
      items: [
        { key: 'maps_geocoding', label: 'Maps / geocoding', icon: 'map', status: 'connected', sandbox: false, message: null, checkedAt: '2026-12-18T03:00:00Z' },
        { key: 'email_sms', label: 'Email & SMS', icon: 'mail', status: 'outage', sandbox: false, message: 'SMS provider outage since 13:40 AEDT', checkedAt: null },
        { key: 'payment_gateway', label: 'Payment gateway', icon: 'credit-card', status: 'not_connected', sandbox: false, message: null, checkedAt: null },
      ],
      timezone: 'Australia/Melbourne',
    });
  }
  if (path === '/company/partners' && request.method === 'GET') return json({ items: partners });
  if (path === '/company/partners' && request.method === 'POST') return json({ ...partners[0], id: 'p-2', name: 'Coastal Installs' }, 201);
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...settingsFeature.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const lastCall = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  state.canManage = true;
  state.stale = false;
  state.rowVersion = 3;
});

describe('C28 Company settings', () => {
  it('registers /settings behind settings.read and validates input', () => {
    expect(settingsFeature.routes[0]).toMatchObject({ path: '/settings', handle: { title: 'Company settings', permission: 'settings.read' } });
    const base = { tradingName: 'B', state: 'VIC', timezone: 'Australia/Melbourne', officeEmail: 'bad', phone: '123', addressLine: '', suburb: '', postcode: '31', customerUpdateChannels: 'email', contactName: '', billingName: '', billingEmail: '', website: 'example', defaultRetailerId: '', defaultPartnerId: '' };
    expect(Object.keys(validateProfile(base)).sort()).toEqual(['officeEmail', 'phone', 'postcode', 'tradingName', 'website']);
    expect(warningDaysError('0')).toBe('Enter at least 1 day.');
    expect(warningDaysError('181')).toBe('Enter 180 days or fewer.');
    expect(warningDaysError('')).toBeUndefined();
    expect(logoProblem({ type: 'image/gif', size: 10 })).toBe('Choose a PNG or JPEG image.');
    expect(logoProblem({ type: 'image/png', size: 3 * 1024 * 1024 })).toMatch(/or less/);
    expect(validatePartner({ kind: 'partner', name: 'X', abn: '123', contactEmail: '', contactPhone: '', isDefault: false, status: 'active' })).toMatchObject({ name: expect.any(String), abn: expect.any(String) });
  });

  it('shows profile, subscription with currency, integrations and policies', async () => {
    renderAt('/settings');
    expect(await screen.findByLabelText(/Trading name/)).toHaveValue('Bayline Solar');
    expect(screen.getByLabelText(/Phone/)).toHaveValue('(03) 5550 0100');
    expect(screen.getByRole('link', { name: /My security/ })).toHaveAttribute('href', '/settings/security');
    const subscription = screen.getByRole('region', { name: 'Subscription' });
    expect(within(subscription).getByText('Growth')).toBeInTheDocument();
    expect(within(subscription).getByText('40¢ per STC')).toBeInTheDocument();
    expect(within(subscription).getByText('AUD')).toBeInTheDocument();
    const integrations = await screen.findByRole('list', { name: 'Integration status' });
    expect(within(integrations).getByText('Outage')).toBeInTheDocument();
    expect(within(integrations).getByText('SMS provider outage since 13:40 AEDT')).toBeInTheDocument();
    expect(within(integrations).getByText('Not connected')).toBeInTheDocument();
    const notifications = await screen.findByRole('list', { name: 'Notification settings' });
    expect(within(notifications).getByText('Push and email')).toBeInTheDocument();
  });

  it('saves the profile with the row version and pre-selects the state time zone', async () => {
    const user = userEvent.setup();
    renderAt('/settings');
    const name = await screen.findByLabelText(/Trading name/);
    await user.clear(name);
    await user.type(name, 'Bayline Solar Group');
    await user.selectOptions(screen.getByLabelText(/^State/), 'WA');
    expect(screen.getByLabelText(/Time zone/)).toHaveValue('Australia/Perth');
    await user.click(screen.getByRole('button', { name: /Save profile/ }));
    expect(await screen.findByText('Company profile saved')).toBeInTheDocument();
    expect(lastCall('PATCH', '/company/profile')!.body).toMatchObject({ rowVersion: 3, tradingName: 'Bayline Solar Group', state: 'WA', timezone: 'Australia/Perth', defaultRetailerId: 'r-1', defaultPartnerId: null });
  });

  it('shows the stale-record alert on 409', async () => {
    state.stale = true;
    const user = userEvent.setup();
    renderAt('/settings');
    await screen.findByLabelText(/Trading name/);
    await user.click(screen.getByRole('button', { name: /Save profile/ }));
    expect(await screen.findByText('Someone else saved changes')).toBeInTheDocument();
  });

  it('edits a notification policy and keeps locked ones read-only', async () => {
    const user = userEvent.setup();
    renderAt('/settings');
    const list = await screen.findByRole('list', { name: 'Notification settings' });
    await user.click(within(list).getByRole('button', { name: /Due tasks/ }));
    let dialog = await screen.findByRole('dialog', { name: 'Due tasks' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'Push' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Choose at least one channel, or turn this notification off.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Email' }));
    await user.selectOptions(within(dialog).getByLabelText('When'), '1440');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(lastCall('PUT', '/company/notification-policies/task.due')).toBeTruthy());
    expect(lastCall('PUT', '/company/notification-policies/task.due')!.body).toEqual({ enabled: true, channels: ['email'], leadTimeMinutes: 1440, rowVersion: 2 });
    await user.click(within(list).getByRole('button', { name: /Security changes/ }));
    dialog = await screen.findByRole('dialog', { name: 'Security changes' });
    expect(within(dialog).getByText('Security alerts can’t be turned off.')).toBeInTheDocument();
    expect(within(dialog).getByRole('switch', { name: 'Enabled' })).toBeDisabled();
    expect(within(dialog).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('adds a partner with an idempotency key', async () => {
    const user = userEvent.setup();
    renderAt('/settings');
    const panel = await screen.findByRole('region', { name: 'Partners and retailers' });
    expect(await within(panel).findByText('Southern Partners')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: /Add partner/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Add partner' });
    await user.type(within(dialog).getByLabelText(/Name/), 'Coastal Installs');
    await user.click(within(dialog).getByRole('button', { name: 'Add partner' }));
    expect(await screen.findByText('Coastal Installs added')).toBeInTheDocument();
    const post = lastCall('POST', '/company/partners')!;
    expect(post.body).toMatchObject({ kind: 'partner', name: 'Coastal Installs', isDefault: false });
    expect(post.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('is read-only without settings.manage', async () => {
    state.canManage = false;
    renderAt('/settings');
    expect(await screen.findByText('Read-only')).toBeInTheDocument();
    expect(screen.getByLabelText(/Trading name/)).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: /Save profile/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Upload logo/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add partner/ })).not.toBeInTheDocument();
  });

  it('focuses the notifications panel for /settings#notifications', async () => {
    renderAt('/settings#notifications');
    await screen.findByLabelText(/Trading name/);
    await waitFor(() => expect(document.activeElement?.id).toBe('notifications'));
  });
});
