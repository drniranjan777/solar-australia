import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import settings from './index';
import type { DeclarationDetail, JobTypeItem, PlatformSettingItem, ReadinessItemDetail, ReadinessOptions } from './api';
import { formatSettingValue } from './format';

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
const state = { permissions: [] as string[] };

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

function setting(overrides: Partial<PlatformSettingItem>): PlatformSettingItem {
  return {
    key: 'platform.displayName',
    label: 'Display name',
    category: 'localisation',
    categoryLabel: 'Localisation',
    valueType: 'string',
    value: 'Solara',
    defaultValue: 'Solara',
    unit: null,
    description: 'Display name used in emails.',
    nullable: false,
    locked: false,
    requiresStepUp: false,
    min: null,
    max: null,
    allowed: null,
    updatedBy: null,
    updatedAt: null,
    rowVersion: 1,
    ...overrides,
  };
}

const registry = () => ({
  items: [
    setting({}),
    setting({ key: 'platform.market', label: 'Market', value: 'AU', locked: true, allowed: [{ value: 'AU', label: 'Australia' }] }),
    setting({ key: 'platform.timezone', label: 'Time zone', value: 'Australia/Melbourne', rowVersion: 4 }),
    setting({ key: 'platform.restrictedModules', label: 'Restricted modules', valueType: 'string_array', value: ['battery_only', 'hot_water', 'prc', 'external_trading'], locked: true }),
    setting({
      key: 'security.sessionIdleMinutes',
      label: 'Session idle timeout',
      category: 'security',
      categoryLabel: 'Security',
      valueType: 'integer',
      value: 30,
      unit: 'minutes',
      requiresStepUp: true,
      allowed: [
        { value: 15, label: '15 minutes' },
        { value: 30, label: '30 minutes' },
        { value: 60, label: '60 minutes' },
      ],
      rowVersion: 3,
    }),
  ],
  categories: [
    { value: 'localisation', label: 'Localisation', count: 2 },
    { value: 'security', label: 'Security', count: 1 },
  ],
  timeZones: ['Australia/Melbourne', 'Australia/Sydney'],
  canManage: state.permissions.includes('platform.settings.manage'),
});

const jobType = (overrides: Partial<JobTypeItem>): JobTypeItem => ({
  code: 'PV',
  label: 'Solar PV',
  description: 'Panels and inverter',
  icon: 'sun',
  enabled: true,
  restricted: false,
  sortOrder: 10,
  updatedBy: null,
  updatedAt: '2026-12-01T00:00:00Z',
  rowVersion: 1,
  ...overrides,
});

const options: ReadinessOptions = {
  kinds: [{ value: 'terms_of_use', label: 'Terms of use' }],
  gates: [{ value: 'terms_publication', label: 'Terms publication', enforced: true }],
  approverRoles: [{ value: 'business_owner', label: 'Business owner' }],
  subjectTypes: [{ value: 'terms_document', label: 'Terms document' }],
  decisions: [
    { value: 'approved', label: 'Approved' },
    { value: 'review_again', label: 'Review again' },
  ],
};

const item: ReadinessItemDetail = {
  id: 'r-1',
  reference: 'RR-004',
  kind: 'terms_of_use',
  kindLabel: 'Terms of use',
  title: 'Pilot terms wording',
  gate: 'terms_publication',
  gateLabel: 'Terms publication',
  subjectType: 'terms_document',
  subjectId: 't-1',
  subjectKey: 'abc',
  subjectLabel: 'Terms of use v1',
  documentReference: null,
  requiredApproverRole: 'business_owner',
  requiredApproverRoleLabel: 'Business owner',
  status: 'pending_approval',
  statusLabel: 'Awaiting approval',
  submissionNo: 1,
  createdBy: { id: 'u-ben', name: 'Ben Hart' },
  requestedBy: { id: 'u-ben', name: 'Ben Hart' },
  requestedAt: '2026-12-18T01:00:00Z',
  approvedAt: null,
  updatedAt: '2026-12-18T01:00:00Z',
  rowVersion: 2,
  description: null,
  approvalDecision: null,
  decisions: [],
  withdrawnBy: null,
  withdrawnAt: null,
  revokedBy: null,
  revokedAt: null,
  revokedReason: null,
  actions: { canEdit: false, canSubmit: false, canWithdraw: false, canDecide: true, canRevoke: false },
};

const declaration: DeclarationDetail = {
  id: 'd-1',
  code: 'designer-declaration',
  role: 'designer',
  roleLabel: 'Designer',
  versionNo: 2,
  title: 'Designer declaration',
  status: 'in_review',
  consentVersion: 1,
  changeNote: 'Adviser wording',
  isSampleWording: false,
  publishedAt: null,
  updatedAt: '2026-12-18T01:00:00Z',
  rowVersion: 3,
  body: 'I declare that the design meets the standards.',
  consentText: 'I agree to sign electronically.',
  prerequisiteTaskCodes: [],
  bodyHash: null,
  consentTextHash: null,
  basedOnVersionId: null,
  createdBy: { id: 'u-ben', name: 'Ben Hart' },
  submissionNo: 1,
  submittedBy: { id: 'u-ben', name: 'Ben Hart' },
  submittedAt: '2026-12-18T01:00:00Z',
  approvedBy: null,
  approvedAt: null,
  supersededAt: null,
  retiredAt: null,
  retiredReason: null,
  reviews: [],
  actions: { canEdit: false, canDelete: false, canSubmit: false, canApprove: true, canReturn: true, canRetire: false },
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/platform/settings' && request.method === 'GET') return json(registry());
  if (path === '/platform/settings' && request.method === 'PUT') return json(registry());
  if (path === '/platform/job-types') return json({ items: [jobType({}), jobType({ code: 'PVB', label: 'PV + battery', rowVersion: 2 }), jobType({ code: 'BAT', label: 'Battery only', enabled: false, restricted: true })] });
  if (path.startsWith('/platform/job-types/')) return json(jobType({ code: path.split('/').pop()!, ...body }));
  if (path === '/platform/readiness/options') return json(options);
  if (path === '/platform/readiness/summary') return json({ gates: [{ gate: 'terms_publication', label: 'Terms publication', enforced: true, approved: false, approvedReference: null, pendingCount: 1 }], countsByStatus: { pending_approval: 1 } });
  if (path === '/platform/readiness/items') return json({ items: [item], page: 1, pageSize: 20, total: 1 });
  if (path === '/platform/readiness/items/r-1') return json(item);
  if (path === '/platform/readiness/items/r-1/decisions') return json({ ...item, status: 'approved', statusLabel: 'Approved' });
  if (path === '/platform/declarations/d-1') return json(declaration);
  if (path === '/platform/declarations/d-1/approve') return json({ ...declaration, status: 'published' });
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...settings.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const lastCall = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  stepUps.length = 0;
  state.permissions = ['platform.settings.manage', 'platform.readiness.manage', 'platform.readiness.approve', 'platform.declarations.manage', 'platform.declarations.publish'];
});

describe('Settings feature', () => {
  it('registers the nav entry and settings sub-routes', () => {
    expect(settings.nav?.[0]).toMatchObject({ group: 'Operations', order: 170, label: 'Settings', to: '/settings', permission: ['platform.settings.manage', 'platform.readiness.manage', 'platform.readiness.approve', 'platform.declarations.manage', 'platform.declarations.publish'] });
    expect(settings.routes.map((r) => r.path)).toEqual([
      '/settings',
      '/settings/readiness',
      '/settings/readiness/:itemId',
      '/settings/terms',
      '/settings/terms/:termsId',
      '/settings/declarations',
      '/settings/declarations/:declarationId',
    ]);
    expect(formatSettingValue({ value: 30, valueType: 'integer', unit: 'minutes', allowed: [{ value: 30, label: '30 minutes' }] })).toBe('30 minutes');
    expect(formatSettingValue({ value: 5, valueType: 'integer', unit: 'attempts', allowed: null })).toBe('5 attempts');
    expect(formatSettingValue({ value: true, valueType: 'boolean', unit: null, allowed: null })).toBe('On');
  });

  it('S21 lists the registry by category with locked settings read-only', async () => {
    renderAt('/settings');
    const table = await screen.findByRole('table', { name: 'Localisation settings' });
    expect(within(table).getByText('Display name')).toBeInTheDocument();
    expect(within(table).getAllByText('Locked').length).toBeGreaterThan(0);
    expect(within(table).getByRole('button', { name: 'Edit Display name' })).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'Edit Market' })).not.toBeInTheDocument();
  });

  it('S21 shows the designed layout: workspace defaults, restricted modules, enabled job types, security and sign out', async () => {
    state.permissions = ['platform.settings.manage', 'platform.audit.read', 'platform.support.request'];
    renderAt('/settings');
    expect(await screen.findByRole('heading', { name: 'Platform settings' })).toBeInTheDocument();
    expect(screen.getByText('Control business defaults, localisation and administrator access.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Workspace defaults' })).toBeInTheDocument();
    expect(screen.getByText('Battery-only, hot water, PRC and external trading remain disabled for the pilot.')).toBeInTheDocument();
    const enabled = await screen.findByRole('list', { name: 'Enabled job types' });
    expect(within(enabled).getByText('Solar PV')).toBeInTheDocument();
    expect(within(enabled).getAllByText('Active')).toHaveLength(2);
    expect(within(enabled).queryByText('Battery only')).not.toBeInTheDocument();
    const security = screen.getByRole('list', { name: 'Security' });
    expect(within(security).getByRole('link', { name: /Support access/ })).toHaveAttribute('href', '/support-access');
    expect(within(security).getByRole('link', { name: /Admin audit/ })).toHaveAttribute('href', '/activity');
  });

  it('saves workspace defaults in one request, with step-up for the session timeout, then opens the dashboard', async () => {
    const user = userEvent.setup();
    const router = renderAt('/settings');
    await screen.findByRole('heading', { name: 'Workspace defaults' });
    await user.selectOptions(screen.getByLabelText(/Session timeout/), '15');
    await user.click(screen.getByRole('button', { name: 'Save defaults' }));
    await waitFor(() => expect(lastCall('PUT', '/platform/settings')).toBeDefined());
    expect(lastCall('PUT', '/platform/settings')!.body).toEqual({ changes: [{ key: 'security.sessionIdleMinutes', value: 15, rowVersion: 3 }] });
    expect(stepUps).toHaveLength(1);
    await waitFor(() => expect(router.state.location.pathname).toBe('/dashboard'));
  });

  it('asks before changing the platform time zone', async () => {
    const user = userEvent.setup();
    renderAt('/settings');
    await screen.findByRole('heading', { name: 'Workspace defaults' });
    await user.selectOptions(screen.getByLabelText(/^Time zone/), 'Australia/Sydney');
    await user.click(screen.getByRole('button', { name: 'Save defaults' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Change the platform time zone?' });
    expect(within(dialog).getByText(/grouped by Australia\/Sydney/)).toBeInTheDocument();
    expect(lastCall('PUT', '/platform/settings')).toBeUndefined();
    await user.click(within(dialog).getByRole('button', { name: 'Change time zone' }));
    await waitFor(() => expect(lastCall('PUT', '/platform/settings')).toBeDefined());
    expect(lastCall('PUT', '/platform/settings')!.body).toEqual({ changes: [{ key: 'platform.timezone', value: 'Australia/Sydney', rowVersion: 4 }] });
    expect(stepUps).toHaveLength(0);
  });

  it('read-only users see values but no edit buttons', async () => {
    state.permissions = [];
    renderAt('/settings');
    const table = await screen.findByRole('table', { name: 'Localisation settings' });
    expect(within(table).getByText('Solara')).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: /Edit/ })).not.toBeInTheDocument();
  });

  it('a step-up setting is saved through step-up with its version and reason', async () => {
    const user = userEvent.setup();
    renderAt('/settings?category=security');
    const table = await screen.findByRole('table', { name: 'Security settings' });
    expect(within(table).getByText('Step-up')).toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: 'Edit Session idle timeout' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Session idle timeout' });
    await user.selectOptions(within(dialog).getByLabelText('Value'), '15');
    await user.type(within(dialog).getByLabelText(/Reason/), 'Pilot security review');
    await user.click(within(dialog).getByRole('button', { name: 'Save setting' }));
    await waitFor(() => expect(lastCall('PUT', '/platform/settings')).toBeDefined());
    expect(lastCall('PUT', '/platform/settings')!.body).toEqual({ changes: [{ key: 'security.sessionIdleMinutes', value: 15, rowVersion: 3 }], reason: 'Pilot security review' });
    expect(stepUps).toHaveLength(1);
  });

  it('turning a job type off needs a reason; restricted types cannot be turned on', async () => {
    const user = userEvent.setup();
    renderAt('/settings');
    const list = await screen.findByRole('list', { name: 'Job types' });
    expect(within(list).getByRole('switch', { name: 'Battery only enabled' })).toBeDisabled();
    await user.click(within(list).getByRole('switch', { name: 'PV + battery enabled' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Turn off PV + battery?' });
    await user.type(within(dialog).getByRole('textbox'), 'Battery evidence not ready');
    await user.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(lastCall('PATCH', '/platform/job-types/PVB')).toBeDefined());
    expect(lastCall('PATCH', '/platform/job-types/PVB')!.body).toEqual({ enabled: false, reason: 'Battery evidence not ready', rowVersion: 2 });
  });

  it('release readiness shows gates and records a second-person decision with step-up', async () => {
    const user = userEvent.setup();
    renderAt('/settings/readiness');
    expect(await screen.findByRole('list', { name: 'Production gates' })).toBeInTheDocument();
    expect(screen.getByText('1 awaiting approval')).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Release readiness items' });
    expect(await within(table).findByText('RR-004')).toBeInTheDocument();

    renderAt('/settings/readiness/r-1');
    await user.click(await screen.findByRole('button', { name: 'Record decision' }));
    const dialog = await screen.findByRole('dialog', { name: 'Record decision on RR-004' });
    await user.click(within(dialog).getByRole('button', { name: 'Record decision' }));
    expect(await within(dialog).findByText('Enter the approver’s name.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Approver name/), 'Jordan Lee');
    await user.type(within(dialog).getByLabelText(/Evidence/), 'Minutes 12 Dec 2026');
    await user.click(within(dialog).getByRole('button', { name: 'Record decision' }));
    await waitFor(() => expect(lastCall('POST', '/platform/readiness/items/r-1/decisions')).toBeDefined());
    expect(lastCall('POST', '/platform/readiness/items/r-1/decisions')!.body).toEqual({
      decision: 'approved',
      approverName: 'Jordan Lee',
      approverRole: 'business_owner',
      evidenceReference: 'Minutes 12 Dec 2026',
      rowVersion: 2,
    });
    expect(stepUps).toHaveLength(1);
  });

  it('declaration wording in review is approved by a second person with step-up', async () => {
    const user = userEvent.setup();
    renderAt('/settings/declarations/d-1');
    await user.click(await screen.findByRole('button', { name: 'Approve and publish' }));
    const dialog = await screen.findByRole('alertdialog', { name: /Approve designer declaration v2/ });
    await user.click(within(dialog).getByRole('button', { name: 'Approve and publish' }));
    await waitFor(() => expect(lastCall('POST', '/platform/declarations/d-1/approve')).toBeDefined());
    expect(lastCall('POST', '/platform/declarations/d-1/approve')!.body).toEqual({ rowVersion: 3 });
    expect(stepUps).toHaveLength(1);
  });
});
