import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import team from './index';
import type { InviteOptionsResponse, TeamMemberDetail, TeamMemberItem, TeamMemberPage } from './api';
import { emptyCredential, validateCredential } from './CredentialFields';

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
const state = {
  permissions: ['team.read', 'team.invite', 'team.manage', 'team.verify_credentials', 'roles.manage'] as string[],
  seats: { used: 7, limit: 10 as number | null },
  openWork: true,
};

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

function item(overrides: Partial<TeamMemberItem>): TeamMemberItem {
  return {
    id: 'm-x',
    userId: 'u-x',
    firstName: 'Liam',
    lastName: 'Carter',
    fullName: 'Liam Carter',
    initials: 'LC',
    email: 'liam@example.test',
    mobile: '+61491570006',
    jobTitle: 'Installer',
    roles: [{ id: 'r-inst', name: 'Installer', code: 'installer', kind: 'system' }],
    loginAccess: 'mobile',
    status: 'active',
    displayStatus: 'active',
    invitedAt: null,
    credentialStatus: 'verified',
    credentialExpiresOn: '2027-11-30',
    openJobs: 4,
    isSelf: false,
    ...overrides,
  };
}

const liam = item({ id: 'm-liam' });
const ava = item({
  id: 'm-ava',
  firstName: 'Ava',
  lastName: 'Singh',
  fullName: 'Ava Singh',
  displayStatus: 'credential_expired',
  credentialStatus: 'expired',
  credentialExpiresOn: '2026-12-01',
  openJobs: 0,
});
const nina = item({
  id: 'm1',
  firstName: 'Nina',
  lastName: 'Patel',
  fullName: 'Nina Patel',
  roles: [{ id: 'r-admin', name: 'Company Admin', code: 'company_admin', kind: 'system' }],
  loginAccess: 'web_mobile',
  credentialStatus: 'not_applicable',
  credentialExpiresOn: null,
  openJobs: 0,
  isSelf: true,
});

function page(items: TeamMemberItem[]): TeamMemberPage {
  return {
    items,
    page: 1,
    pageSize: 50,
    total: items.length,
    meta: { seats: state.seats, credentialAlerts: [{ memberId: 'm-ava', firstName: 'Ava', kind: 'expired', expiresOn: '2026-12-01' }], credentialAlertsMore: 0, credentialExpiringSoonDays: 30 },
  };
}

function detail(base: TeamMemberItem, overrides: Partial<TeamMemberDetail> = {}): TeamMemberDetail {
  return {
    ...base,
    invitedBy: null,
    activatedAt: '2026-10-01T00:00:00Z',
    suspendedAt: null,
    suspendedReason: null,
    suspensionSource: null,
    invitation: null,
    credentials: [
      {
        id: 'cr-1',
        type: 'cec_installer',
        number: 'A1234567',
        scope: 'pv_battery',
        state: null,
        licenceClass: null,
        issuer: null,
        expiresOn: '2027-11-30',
        status: 'verified',
        displayStatus: 'verified',
        required: true,
        document: { fileName: 'saa.pdf', contentType: 'application/pdf', sizeBytes: 1000, scanStatus: 'clean', uploadedAt: '2026-10-01T00:00:00Z' },
        verifiedBy: { id: 'u1', name: 'Nina Patel' },
        verifiedAt: '2026-10-02T00:00:00Z',
        rejectedReason: null,
        createdAt: '2026-10-01T00:00:00Z',
        rowVersion: 1,
      },
    ],
    requiredCredentialTypes: ['cec_installer'],
    openAssignments: state.openWork ? 2 : 0,
    canResetMfa: true,
    isCompanyAdmin: false,
    rowVersion: 5,
    ...overrides,
  };
}

const options = (): InviteOptionsResponse => ({
  roles: [
    { id: 'r-admin', name: 'Company Admin', code: 'company_admin', kind: 'system', webAccess: true, appAccess: true, requiredCredentialTypes: [], grantableByMe: true },
    { id: 'r-ops', name: 'Operations', code: 'operations', kind: 'system', webAccess: true, appAccess: false, requiredCredentialTypes: [], grantableByMe: true },
    { id: 'r-inst', name: 'Installer', code: 'installer', kind: 'system', webAccess: false, appAccess: true, requiredCredentialTypes: ['cec_installer'], grantableByMe: true },
  ],
  seats: state.seats,
  canVerifyCredentials: true,
  maxRolesPerMember: 4,
  blockers: state.seats.limit !== null && state.seats.used >= state.seats.limit ? [{ code: 'SEAT_LIMIT', message: 'Seat limit reached.' }] : [],
  today: '2026-12-19',
});

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' || request.method === 'DELETE' ? '' : await request.text();
  calls.push({ method: request.method, path, query: url.searchParams, body: text ? JSON.parse(text) : undefined });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/roles') return json(options().roles.map((r) => ({ id: r.id, name: r.name })));
  if (path === '/team/invite-options') return json(options());
  if (path === '/roles/effective-permissions') {
    return json({
      groups: [{ module: 'Jobs', allowed: true, summary: 'Create, edit and assign jobs', permissions: [] }],
      webAvailable: true,
      appAvailable: false,
      requiredCredentialTypes: [],
      combinationProblem: null,
    });
  }
  if (path === '/team/members') {
    const q = url.searchParams.get('q');
    return json(page(q ? [liam] : [nina, liam, ava]));
  }
  if (path === '/team/members/m-liam' && request.method === 'GET') return json(detail(liam));
  if (path === '/team/members/m1' && request.method === 'GET') return json(detail(nina, { requiredCredentialTypes: [], credentials: [], isCompanyAdmin: true, canResetMfa: false }));
  if (path === '/team/members/m-liam/suspend') return json({ member: detail({ ...liam, status: 'suspended', displayStatus: 'suspended' }), sessionsRevoked: 2, openAssignments: 2 });
  if (path === '/team/members/m-liam/open-assignments') {
    return json(
      state.openWork
        ? { items: [{ assignmentId: 'a1', kind: 'job_team', jobId: 'j-1', jobNumber: 'SL-1048', jobStatus: 'scheduled', label: 'Installer', dueAt: null }], jobs: 1 }
        : { items: [], jobs: 0 },
    );
  }
  if (path === '/team/members/m-liam/remove') return new Response(null, { status: 204 });
  if (path === '/team/invitations' && request.method === 'POST') {
    const body = JSON.parse(text) as { email?: string };
    if (body.email === 'liam@example.test') return apiError(409, 'ALREADY_MEMBER', 'This person is already a member.');
    return json({ memberId: 'm-new', invitationId: 'i-1', expiresAt: '2026-12-26T00:00:00Z', channel: 'email', sentToEmail: body.email, sentToMobile: null }, 201);
  }
  return apiError(404, 'NOT_FOUND', 'Not found');
};

function renderAt(path: string) {
  const router = createMemoryRouter([...team.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  calls.length = 0;
  state.permissions = ['team.read', 'team.invite', 'team.manage', 'team.verify_credentials', 'roles.manage'];
  state.seats = { used: 7, limit: 10 };
  state.openWork = true;
});

describe('team feature', () => {
  it('registers /team, /team/invite and /team/:memberId', () => {
    expect(team.routes.map((r) => r.path)).toEqual(['/team', '/team/invite', '/team/:memberId']);
    expect(team.routes[1]!.handle).toMatchObject({ permission: 'team.invite' });
    expect(team.nav?.[0]).toMatchObject({ to: '/team', permission: 'team.read' });
  });

  it('validates credentials like the API', () => {
    const draft = { ...emptyCredential('cec_installer'), number: 'A1234567', expiresOn: '2027-01-01', status: 'verified' as const };
    expect(validateCredential(draft, '2026-12-19')).toEqual({ scope: 'Choose the accreditation scope.', file: 'Upload the credential document before verifying it.' });
    expect(validateCredential({ ...emptyCredential('electrical_licence'), number: 'x', expiresOn: '2020-01-01' }, '2026-12-19')).toMatchObject({
      state: 'Choose the state that issued the licence.',
      expiresOn: 'This credential has already expired.',
    });
  });
});

describe('C24 Team members', () => {
  it('lists members with seats, pills and credential alerts', async () => {
    const user = userEvent.setup();
    const router = renderAt('/team');
    const table = await screen.findByRole('table', { name: 'Company directory' });
    expect(await within(table).findByText('Liam Carter')).toBeInTheDocument();
    expect(within(table).getByText('(you)')).toBeInTheDocument();
    expect(within(table).getAllByText('Active').length).toBeGreaterThan(0);
    expect(within(table).getByText('Not applicable')).toBeInTheDocument();
    expect(screen.getByText('7 / 10 seats')).toBeInTheDocument();
    expect(screen.getByText('Credential expired')).toBeInTheDocument();
    expect(screen.getByText(/Ava can’t be assigned regulated tasks/)).toBeInTheDocument();
    await user.click(within(table).getByText('Liam Carter'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/team/m-liam'));
  });

  it('keeps filters in the URL', async () => {
    const user = userEvent.setup();
    const router = renderAt('/team');
    await screen.findByText('Liam Carter');
    await user.type(screen.getByRole('searchbox'), 'A123');
    await waitFor(() => expect(router.state.location.search).toBe('?q=A123'));
    await waitFor(() => expect(calls.some((c) => c.path === '/team/members' && c.query.get('q') === 'A123')).toBe(true));
  });

  it('disables Invite at the seat limit', async () => {
    state.seats = { used: 10, limit: 10 };
    renderAt('/team');
    await screen.findByText('10 / 10 seats');
    expect(screen.getByRole('button', { name: /Invite user/ })).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('C25 Invite a team member', () => {
  it('limits login access to the role channels and sends the invitation', async () => {
    const user = userEvent.setup();
    const router = renderAt('/team/invite');
    await user.type(await screen.findByRole('textbox', { name: /First name/ }), 'Ella');
    await user.type(screen.getByRole('textbox', { name: /Last name/ }), 'Moore');
    await user.type(screen.getByRole('textbox', { name: /Email/ }), 'ella@example.test');
    await user.selectOptions(screen.getByRole('combobox', { name: /^Role/ }), 'r-ops');
    const access = screen.getByRole('combobox', { name: /Login access/ });
    await waitFor(() => expect(access).toHaveValue('web'));
    expect(within(access).queryByRole('option', { name: 'Mobile app' })).not.toBeInTheDocument();
    expect(await screen.findByText('Create, edit and assign jobs')).toBeInTheDocument();
    expect(screen.getByText('The new user will receive a one-time link to set up web login.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Send invitation/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/team'));
    const post = calls.find((c) => c.method === 'POST' && c.path === '/team/invitations')!;
    expect(post.body).toEqual({
      firstName: 'Ella',
      lastName: 'Moore',
      email: 'ella@example.test',
      mobile: null,
      jobTitle: null,
      roleIds: ['r-ops'],
      loginAccess: 'web',
      credentials: [],
    });
  });

  it('asks for the installer credential before sending', async () => {
    const user = userEvent.setup();
    renderAt('/team/invite');
    await user.type(await screen.findByRole('textbox', { name: /First name/ }), 'Ella');
    await user.type(screen.getByRole('textbox', { name: /Last name/ }), 'Moore');
    await user.type(screen.getByRole('textbox', { name: /Mobile/ }), '0491 570 006');
    await user.selectOptions(screen.getByRole('combobox', { name: /^Role/ }), 'r-inst');
    expect(await screen.findByText('SAA installer accreditation')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Send invitation/ }));
    expect(await screen.findByText('Enter the accreditation or licence number (2 to 40 characters).')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/team/invitations')).toBe(false);
  });

  it('shows an existing member conflict on the email field', async () => {
    const user = userEvent.setup();
    renderAt('/team/invite');
    await user.type(await screen.findByRole('textbox', { name: /First name/ }), 'Liam');
    await user.type(screen.getByRole('textbox', { name: /Last name/ }), 'Carter');
    await user.type(screen.getByRole('textbox', { name: /Email/ }), 'liam@example.test');
    await user.selectOptions(screen.getByRole('combobox', { name: /^Role/ }), 'r-ops');
    await user.click(screen.getByRole('button', { name: /Send invitation/ }));
    expect(await screen.findByText('This person is already a member.')).toBeInTheDocument();
  });

  it('blocks invitations at the seat limit', async () => {
    state.seats = { used: 10, limit: 10 };
    renderAt('/team/invite');
    expect(await screen.findByText('Seat limit reached')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send invitation/ })).toBeDisabled();
  });
});

describe('C25 edit mode', () => {
  it('shows credentials and suspends with a reason', async () => {
    const user = userEvent.setup();
    renderAt('/team/m-liam');
    expect(await screen.findByRole('heading', { name: 'Liam Carter', level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/SAA installer accreditation • A1234567/)).toBeInTheDocument();
    expect(screen.getByText(/Liam Carter holds 2 open assignments/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Suspend access/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Suspend Liam Carter?' });
    await user.type(within(dialog).getByRole('textbox'), 'Left the company');
    await user.click(within(dialog).getByRole('button', { name: /Suspend access/ }));
    await waitFor(() => expect(calls.some((c) => c.path === '/team/members/m-liam/suspend')).toBe(true));
    expect(calls.find((c) => c.path === '/team/members/m-liam/suspend')!.body).toEqual({ reason: 'Left the company' });
  });

  it('locks the name and contact details of an active member (the person changes them in their profile)', async () => {
    renderAt('/team/m-liam');
    await screen.findByRole('heading', { name: 'Liam Carter', level: 1 });
    expect(await screen.findByRole('textbox', { name: /First name/ })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: /Last name/ })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: /Email/ })).toBeDisabled();
  });

  it('lists open assignments and blocks removal until they are reassigned', async () => {
    const user = userEvent.setup();
    renderAt('/team/m-liam');
    await user.click(await screen.findByRole('button', { name: /Remove user/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Liam Carter' });
    expect(await within(dialog).findByRole('link', { name: /SL-1048/ })).toHaveAttribute('href', '/jobs/j-1');
    expect(within(dialog).getByRole('button', { name: /Remove user/ })).toBeDisabled();
  });

  it('removes a member without open work', async () => {
    state.openWork = false;
    const user = userEvent.setup();
    const router = renderAt('/team/m-liam');
    await user.click(await screen.findByRole('button', { name: /Remove user/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Liam Carter' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Contract ended');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: /Remove user/ })).toBeEnabled());
    await user.click(within(dialog).getByRole('button', { name: /Remove user/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/team'));
    expect(calls.find((c) => c.path === '/team/members/m-liam/remove')!.body).toEqual({ reason: 'Contract ended' });
  });

  it('does not let members change their own access', async () => {
    renderAt('/team/m1');
    expect(await screen.findByText('You can’t change your own roles or login access. Ask another administrator.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /^Role/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Remove user/ })).toHaveAttribute('aria-disabled', 'true');
  });
});
