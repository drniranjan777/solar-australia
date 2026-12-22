import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import jobs from '../jobs/index';
import type { JobValidation, JobView } from '../jobs/api';
import jobTeam from './index';
import type { AssignmentPlanResponse, JobTeamResponse, RequirementsResponse, TeamCandidateList } from './api';
import { zonedInstant } from './time';
import { wizardSteps } from './wizardSteps';

vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => action(),
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../jobs/wizard/PinMap', () => ({ default: () => null }));

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any;
  headers: Headers;
}
const calls: Call[] = [];
const ALL = ['jobs.read', 'jobs.create', 'jobs.edit', 'jobs.assign', 'team.read', 'evidence.return'];
const state = { permissions: [...ALL], restricted: false };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const me = () => ({
  user: { id: 'u-nina', email: 'nina@example.test', firstName: 'Nina', lastName: 'Patel', initials: 'NP', mobile: null, mfaEnabled: true },
  surface: 'company',
  company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: state.restricted ? 'suspended' : 'active', restricted: state.restricted, timezone: 'Australia/Melbourne' },
  membership: { id: 'm-nina', roles: [] },
  platformRole: null,
  permissions: state.permissions.map((code) => ({ code, scope: 'company' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

const allowed = { allowed: true, reason: null };
function job(overrides: Partial<JobView> = {}): JobView {
  return {
    id: 'j-1',
    jobNumber: 'SL-1048',
    reference: 'BL-2041',
    name: 'Linden Road solar',
    jobType: 'PV',
    status: 'draft',
    statusChangedAt: '2026-12-10T00:00:00Z',
    installationDate: '2026-12-28',
    partner: { id: 'pa-1', name: 'Harbour Energy Partners' },
    retailer: { id: 're-1', name: 'Southern Solar Retail' },
    accountManager: null,
    clientType: 'individual',
    customer: {
      id: 'cu-1',
      type: 'individual',
      displayName: 'Amelia Park',
      firstName: 'Amelia',
      lastName: 'Park',
      organisationName: null,
      abn: null,
      contactName: null,
      email: 'amelia@example.test',
      phone: null,
      mobile: '+61491570006',
      missingChannelReasons: { phone: { code: 'no_landline', note: null }, mobile: null, email: null },
      preferredChannel: 'sms',
      notes: null,
      contactDetailsVisible: true,
      archivedAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      jobCount: 1,
      nonDraftJobCount: 0,
      rowVersion: 1,
    },
    site: {
      id: 's-1',
      unitType: null,
      unitNumber: null,
      streetNumber: '18',
      streetName: 'Linden',
      streetType: 'Road',
      suburb: 'Brighton',
      state: 'VIC',
      postcode: '3186',
      formattedAddress: '18 Linden Road, Brighton VIC 3186',
      timezone: 'Australia/Melbourne',
      addressLatitude: -37.9091,
      addressLongitude: 144.9924,
      latitude: null,
      longitude: null,
      pinVersion: 0,
      pinStatus: 'unconfirmed',
      pinSource: null,
      pinConfirmedAt: null,
      pinConfirmedByName: null,
      geocodeStatus: 'matched',
      postalSameAsSite: true,
      postalAddress: null,
      accessNotes: null,
      distanceFromAddressM: null,
      sharedWithOtherJobs: false,
    },
    siteTimezone: 'Australia/Melbourne',
    gridConnection: 'grid_connected',
    nmi: '6305123456',
    nmiMasked: false,
    meterNumber: null,
    gridApplicationRef: null,
    classification: null,
    previousSystem: null,
    buildingStatus: null,
    propertyUse: null,
    storeys: null,
    mounting: null,
    deemingPeriodMode: null,
    deemingPeriodYears: null,
    pvSystemClass: null,
    previousFailedClaim: null,
    previousFailedClaimNotes: null,
    multipleSystemsAtAddress: null,
    meterBoxSeparate: null,
    requiredBoardCount: 1,
    coesRequired: true,
    notes: null,
    battery: { aggregatedControl: null, defaultsChanged: null, changedSettings: null },
    totals: { dcKw: '8.800', acKw: '5.000', dcAcRatio: '1.76', batteryNominalKwh: null, batteryUsableKwh: null, panelCount: 20, inverterCount: 1, batteryModuleCount: 0 },
    estimate: { status: 'none', totalStcs: null, pvStcs: null, batteryStcs: null, reason: null },
    externalStatus: null,
    wizard: { step: 'site', completedSteps: ['customer'], visitedSteps: ['customer', 'site'] },
    validationStatus: 'incomplete',
    missingRequiredCount: 2,
    cancellation: null,
    version: 7,
    revision: 1,
    approvedRevision: null,
    allowedActions: { edit: allowed, editReopensReview: { allowed: false, reason: null }, assign: allowed, cancel: allowed, discardDraft: allowed, setExternalStatus: { allowed: false, reason: 'Assign the job first.' }, viewActivity: allowed, viewCustomer: allowed },
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-10T00:00:00Z',
    ...overrides,
  };
}


const TZ = 'Australia/Melbourne';
const step = (complete: boolean, issueCount = 0) => ({ complete, issueCount });
const validation = (canAssign: boolean): JobValidation => ({
  canAssign,
  steps: { customer: step(true), site: step(true), equipment: step(true), details: step(true), team: step(canAssign, canAssign ? 0 : 1), review: step(true) },
  issues: canAssign ? [] : [{ code: 'team.installer_required', step: 'team', field: 'team', severity: 'required', message: 'Add an installer.' }],
  checks: [],
  beforeApproval: [],
  duplicates: [],
  missingRequiredCount: canAssign ? 0 : 1,
  checkedAt: '2026-12-10T00:00:00Z',
});
const verified = { status: 'verified' as const, label: 'Verified', tone: 'g' as const, reason: null, expiresOn: '2027-09-18', credentialType: 'cec_installer' };
const free = { status: 'available' as const, conflicts: [], note: null };

function plan(withTeam: boolean, overrides: Partial<AssignmentPlanResponse> = {}): AssignmentPlanResponse {
  const leo = 'm-leo';
  return {
    jobId: 'j-1',
    version: 7,
    status: 'draft',
    editable: true,
    reassignment: false,
    templateVersion: { id: 'tv-1', label: 'PV v4', versionNo: 4 },
    templateMessage: null,
    timezone: TZ,
    installationDate: '2026-12-28',
    team: withTeam
      ? [
          { memberId: leo, name: 'Leo Chen', jobRole: 'installer', jobRoleLabel: 'Installer', isPrimary: true, credentialCheck: verified, availability: free, assignmentSummary: 'Stage photos +1', dueAt: zonedInstant('2026-12-28', '14:00', TZ), notified: false },
          {
            memberId: 'm-eli',
            name: 'Eli Walsh',
            jobRole: 'technician',
            jobRoleLabel: 'Technician',
            isPrimary: false,
            credentialCheck: { ...verified, status: 'not_required', label: 'Active', expiresOn: null, credentialType: null },
            availability: { status: 'booked', conflicts: [{ jobId: 'j-9', jobNumber: 'SL-1052', startsAt: zonedInstant('2026-12-28', '14:00', TZ), endsAt: zonedInstant('2026-12-28', '16:00', TZ) }], note: null },
            assignmentSummary: null,
            dueAt: null,
            notified: false,
          },
        ]
      : [],
    groups: [
      { code: 'stage_photos', label: 'Start, mid and end selfies', shortLabel: 'Stage photos', kind: 'field', eligibleRoles: ['installer'], taskCodes: ['ARR-01'], perInstaller: false, assigneeMemberId: withTeam ? leo : null, dueAt: zonedInstant('2026-12-28', '15:00', TZ), applicable: true, notRequiredReason: null, defaultDueTime: '15:00' },
      { code: 'panel_inverter', label: 'Panel and inverter labels', shortLabel: 'PV and inverter scans', kind: 'field', eligibleRoles: ['installer', 'technician'], taskCodes: ['PV-04'], perInstaller: false, assigneeMemberId: withTeam ? leo : null, dueAt: zonedInstant('2026-12-28', '14:00', TZ), applicable: true, notRequiredReason: null, defaultDueTime: '14:00' },
      { code: 'installer_declaration', label: 'Installer declaration', shortLabel: 'Installer sign-off', kind: 'declaration', eligibleRoles: ['installer'], taskCodes: ['SIG-01'], perInstaller: false, assigneeMemberId: withTeam ? leo : null, dueAt: null, applicable: true, notRequiredReason: null, defaultDueTime: '16:00' },
    ],
    arrival: { scheduledStartAt: zonedInstant('2026-12-28', '08:00', TZ), scheduledEndAt: zonedInstant('2026-12-28', '16:00', TZ), defaultStart: '08:00', defaultEnd: '16:00' },
    preview: { crewCount: withTeam ? 2 : 0, panelScans: 20, batteryScans: null, signatureRoles: 2, tasks: [] },
    issues: [],
    validation: validation(withTeam),
    checks: withTeam
      ? [
          { key: 'site', state: 'ready', title: 'Site confirmed', detail: 'Pin and address', targetStep: 'site', issues: [] },
          { key: 'team', state: 'ready', title: '2 assignments', detail: 'No conflicts', targetStep: 'team', issues: [] },
        ]
      : [{ key: 'team', state: 'required', title: 'Team incomplete', detail: 'Add an installer.', targetStep: 'team', issues: [{ code: 'team.installer_required', field: 'team', step: 'team', message: 'Add an installer.' }] }],
    estimate: { status: 'current', totalStcs: 100, reason: null },
    ...overrides,
  };
}

const candidates: TeamCandidateList = {
  items: [
    { memberId: 'm-leo', name: 'Leo Chen', email: 'leo@example.test', initials: 'LC', jobRoles: ['installer'], defaultJobRole: 'installer', credentialCheck: verified, availability: free, availabilityText: 'Available', onJob: false },
    {
      memberId: 'm-ivy',
      name: 'Ivy Expired',
      email: null,
      initials: 'IE',
      jobRoles: ['installer'],
      defaultJobRole: 'installer',
      credentialCheck: { status: 'expired', label: 'Expired', tone: 'r', reason: 'Ivy Expired’s SAA installer accreditation expired on 22 Dec 2026.', expiresOn: '2026-12-22', credentialType: 'cec_installer' },
      availability: free,
      availabilityText: 'Available',
      onJob: false,
    },
  ],
};

const teamView: JobTeamResponse = {
  assignments: [
    { memberId: 'm-leo', name: 'Leo Chen', jobRole: 'installer', jobRoleLabel: 'Installer', isPrimary: true, credentialStatus: 'verified', credentialExpiresOn: '2027-09-18', assignmentSummary: 'Stage photos', dueAt: '2026-12-28T04:00:00Z', status: 'active', notifiedAt: '2026-12-17T07:42:00Z' },
    { memberId: 'm-jack', name: 'Jack Smith', jobRole: 'electrician', jobRoleLabel: 'Electrician', isPrimary: false, credentialStatus: 'expired', credentialExpiresOn: '2026-12-01', assignmentSummary: 'Electrical checks', dueAt: null, status: 'active', notifiedAt: '2026-12-17T07:42:00Z' },
  ],
  installerRecords: [{ memberId: 'm-leo', name: 'Leo Chen', isPrimary: true, accreditation: 'Demo • 0192', scope: 'pv_battery', scopeLabel: 'PV and storage', validUntil: '2027-09-18' }],
  credentialsVisible: true,
  history: [{ id: 'h-1', type: 'crew_notified', title: 'Crew notified', detail: 'SL-1048 assigned', at: '2026-12-17T07:42:00Z', actorName: 'Nina Patel', state: 'sent' }],
  alerts: ['Jack Smith’s Electrical licence expired on 1 Dec 2026. Reassign their tasks before dispatch.'],
  timezone: TZ,
};

const requirements: RequirementsResponse = {
  title: 'PV checklist',
  jobType: 'PV',
  completedGroups: 1,
  totalGroups: 2,
  groups: [
    { key: 'ARR-02', label: 'Front of property', stage: 'arrival', taskIds: ['t-1'], primaryTaskId: 't-1', state: 'complete', received: 1, required: 1, notRequiredReason: null },
    { key: 'PV-04', label: 'PV serials', stage: 'equipment', taskIds: ['t-2'], primaryTaskId: 't-2', state: 'in_progress', received: 2, required: 3, notRequiredReason: null },
    { key: 'ARR-04', label: 'Meter box', stage: 'arrival', taskIds: ['t-3'], primaryTaskId: 't-3', state: 'not_required', received: 0, required: 0, notRequiredReason: 'Meter box is in the switchboard enclosure.' },
  ],
  focus: {
    taskId: 't-2',
    code: 'PV-04',
    label: 'Panel serials',
    groupLabel: 'PV serials',
    stage: 'equipment',
    evidenceType: 'serial_scan',
    status: 'in_progress',
    state: 'in_progress',
    received: 2,
    required: 3,
    notRequiredReason: null,
    assigneeName: 'Eli Walsh',
    dueAt: null,
    slotNoun: 'Panels',
    slots: [
      { slotNo: 1, label: 'Panel 01', record: 'SN-1', state: 'complete', assetId: 'a-1' },
      { slotNo: 2, label: 'Panel 02', record: 'SN-2', state: 'complete', assetId: 'a-2' },
      { slotNo: 3, label: 'Panel 03', record: null, state: 'missing', assetId: null },
    ],
    latest: { assetId: 'a-9', slotNo: 2, slotLabel: 'Panel 02', serial: 'SN-2', capturedByName: 'Eli Walsh', capturedAt: '2026-12-28T00:42:00Z', distanceM: 18, },
    historicMissing: false,
    siblingTaskIds: [],
  },
  generated: true,
  templateVersion: { id: 'tv-1', label: 'PV v4', versionNo: 4 },
  timezone: TZ,
};

let current: JobView = job();
let currentPlan = plan(false);

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' || request.method === 'DELETE' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body, headers: request.headers });
  const m = request.method;
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/jobs/j-1' && m === 'GET') return json(current);
  if (path === '/jobs/j-1/validation') return json(currentPlan.validation);
  if (path === '/jobs/j-1/equipment') return json({ lines: [], totals: current.totals, battery: current.battery, warnings: [], version: current.version });
  if (path === '/jobs/j-1/assignment-plan' && m === 'GET') return json(currentPlan);
  if (path === '/jobs/j-1/assignment-plan' && m === 'PUT') {
    currentPlan = plan(body.team.length > 0, { version: currentPlan.version + 1 });
    return json({ plan: currentPlan, validation: currentPlan.validation });
  }
  if (path === '/jobs/j-1/team-candidates') return json(candidates);
  if (path === '/jobs/j-1/assignments' && m === 'POST') {
    current = job({ status: 'assigned', version: current.version + 1 });
    return json({ job: current, tasksCreated: 21, notified: 2 }, 201);
  }
  if (path === '/jobs/j-1/reassignments' && m === 'POST') return json({ job: current, tasksMoved: 3, reassignmentId: 'r-1' }, 201);
  if (path === '/jobs/j-1/team') return json(teamView);
  if (path === '/jobs/j-1/requirements') return json(requirements);
  if (path === '/jobs/j-1/field-preview') {
    return json({
      people: [{ memberId: 'm-eli', userId: 'u-eli', name: 'Eli Walsh', jobRole: 'technician' }],
      viewAs: { memberId: 'm-eli', userId: 'u-eli', name: 'Eli Walsh', jobRole: 'technician' },
      stages: [{ stage: 'equipment', label: 'Equipment', tasks: [{ taskId: 't-2', code: 'PV-04', label: 'Panel serials', state: 'in_progress', received: 2, required: 3, dueAt: null, notRequiredReason: null }] }],
      timezone: TZ,
    });
  }
  if (path === '/jobs/j-1/overview') return json({});
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...jobs.routes, ...jobTeam.routes, { path: '*', element: <p>Elsewhere</p> }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}
const last = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  current = job({ wizard: { step: 'team', completedSteps: ['customer', 'site', 'equipment', 'details'], visitedSteps: ['customer', 'site', 'equipment', 'details', 'team'] } });
  currentPlan = plan(false);
  state.permissions = [...ALL];
  state.restricted = false;
});

describe('wizard steps', () => {
  it('registers C07 at 50 and C08 at 60', () => {
    expect(wizardSteps.map((s) => [s.id, s.order, s.path])).toEqual([
      ['team', 50, 'team'],
      ['dispatch', 60, 'review'],
    ]);
  });
});

describe('C07 team and assignments', () => {
  it('adds a member through the picker and saves the plan', async () => {
    renderAt('/jobs/j-1/edit/team');
    expect(await screen.findByText('No one is on this job yet.')).toBeInTheDocument();
    expect(screen.getByText('Shared checklist • PV v4')).toBeInTheDocument();
    expect(screen.getAllByText('Not required').length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole('button', { name: 'Add team member' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Add team member' });
    expect(await within(dialog).findByText('Ivy Expired’s SAA installer accreditation expired on 22 Dec 2026.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /Leo Chen/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to job' }));
    await waitFor(() => expect(last('PUT', '/jobs/j-1/assignment-plan')).toBeDefined());
    const put = last('PUT', '/jobs/j-1/assignment-plan')!;
    expect(put.body).toMatchObject({ expectedVersion: 7, team: [{ memberId: 'm-leo', jobRole: 'installer', isPrimary: true }], scheduledStartAt: null, scheduledEndAt: null });
    // Default due times are not pinned.
    expect(put.body.groups.every((g: { dueAt: string | null }) => g.dueAt === null)).toBe(true);
    const table = await screen.findByRole('table', { name: 'Installation team' });
    expect(await within(table).findByText('Eli Walsh')).toBeInTheDocument();
    expect(within(table).getByText('Lead')).toBeInTheDocument();
    expect(within(table).getByText(/Also booked 14:00–16:00 on SL-1052/)).toBeInTheDocument();
  });

  it('changes a group assignee and shows ineligible people disabled with a reason', async () => {
    currentPlan = plan(true);
    renderAt('/jobs/j-1/edit/team');
    const select = await screen.findByRole('combobox', { name: 'Start, mid and end selfies' });
    const eli = within(select).getByRole('option', { name: /Eli Walsh — Technicians can’t take start, mid and end selfies/ });
    expect(eli).toBeDisabled();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Panel and inverter labels' }), 'm-eli');
    await waitFor(() => expect(last('PUT', '/jobs/j-1/assignment-plan')?.body.groups).toContainEqual({ code: 'panel_inverter', assigneeMemberId: 'm-eli', dueAt: null }));
  });

  it('is read-only without jobs.assign', async () => {
    state.permissions = ['jobs.read', 'jobs.edit'];
    currentPlan = plan(true);
    renderAt('/jobs/j-1/edit/team');
    expect(await screen.findByText('You need permission to assign jobs. You can view the plan.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Panel and inverter labels' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Add team member' })).not.toBeInTheDocument();
  });

  it('stages changes on an assigned job and sends a reassignment with a reason', async () => {
    current = job({ status: 'assigned', version: 9 });
    currentPlan = plan(true, { status: 'assigned', reassignment: true, version: 9 });
    renderAt('/jobs/j-1/edit/team');
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Panel and inverter labels' }), 'm-eli');
    expect(last('PUT', '/jobs/j-1/assignment-plan')).toBeUndefined();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reassign tasks?' });
    expect(within(dialog).getByText('Panel and inverter labels: Leo Chen → Eli Walsh')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reassign tasks' }));
    expect(await within(dialog).findByText('Enter the reason for the change.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'Leo is needed on another site');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reassign tasks' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/reassignments')).toBeDefined());
    const post = last('POST', '/jobs/j-1/reassignments')!;
    expect(post.body).toEqual({ expectedVersion: 9, changes: [{ groupCode: 'panel_inverter', fromMemberId: 'm-leo', toMemberId: 'm-eli' }], reason: 'Leo is needed on another site' });
    expect(post.headers.get('Idempotency-Key')).toBeTruthy();
  });
});

describe('C08 review and assign', () => {
  it('blocks assignment until the checks pass and links the fixes', async () => {
    renderAt('/jobs/j-1/edit/review');
    expect(await screen.findByText('Fix 1 item before assigning')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add an installer.' })).toHaveAttribute('href', '/jobs/j-1/edit/team');
    expect(screen.getByRole('button', { name: 'Assign job' })).toBeDisabled();
    expect(screen.getByText('Fix the required items first.')).toBeInTheDocument();
  });

  it('assigns the job with an idempotency key and opens the workspace', async () => {
    currentPlan = plan(true);
    const router = renderAt('/jobs/j-1/edit/review');
    expect(await screen.findByText('Send assignment now')).toBeInTheDocument();
    expect(screen.getByText('Leo Chen and 1 other')).toBeInTheDocument();
    expect(screen.getByText('100 STCs (indicative)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Assign job' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1'));
    const post = last('POST', '/jobs/j-1/assignments')!;
    expect(post.body).toEqual({ expectedVersion: 7, acknowledgedDuplicateJobIds: [] });
    expect(post.headers.get('Idempotency-Key')).toBeTruthy();
    expect(await screen.findByText('SL-1048 assigned. 2 people notified.')).toBeInTheDocument();
  });

  it('needs the duplicate acknowledgement', async () => {
    const dup = { jobId: 'j-7', jobNumber: 'SL-1031', kind: 'site_date', status: 'assigned', installationDate: '2026-12-28', siteShortAddress: null, dateDifferenceDays: 0, matchedOn: null, sharedModels: [], maxQuantityDifferencePercent: null, warningStatus: 'open', message: 'Same site and date' };
    currentPlan = plan(true);
    currentPlan = { ...currentPlan, validation: { ...currentPlan.validation, duplicates: [dup] }, checks: [...currentPlan.checks, { key: 'duplicates', state: 'review', title: 'Possible duplicate', detail: 'SL-1031 • Same site and date', targetStep: null, issues: [] }] };
    renderAt('/jobs/j-1/edit/review');
    const button = await screen.findByRole('button', { name: 'Assign job' });
    expect(button).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: 'I’ve checked SL-1031 isn’t a duplicate' }));
    expect(button).toBeEnabled();
    await userEvent.click(button);
    await waitFor(() => expect(last('POST', '/jobs/j-1/assignments')?.body.acknowledgedDuplicateJobIds).toEqual(['j-7']));
  });
});

describe('C10 installation team and C12 requirements', () => {
  it('shows the crew, credential alerts, installer record and history', async () => {
    current = job({ status: 'assigned' });
    renderAt('/jobs/j-1/team');
    const table = await screen.findByRole('table', { name: 'Assigned people' });
    expect(within(table).getByText('Leo Chen')).toBeInTheDocument();
    expect(within(table).getByText('Expired')).toBeInTheDocument();
    expect(screen.getByText(/Jack Smith’s Electrical licence expired on 1 Dec 2026/)).toBeInTheDocument();
    expect(screen.getByText('Demo • 0192')).toBeInTheDocument();
    expect(screen.getByText('Crew notified')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Reassign tasks/ })).toHaveAttribute('href', '/jobs/j-1/edit/team');
  });

  it('lists checklist groups with counts, the focused requirement and the field view', async () => {
    current = job({ status: 'in_progress' });
    renderAt('/jobs/j-1/requirements');
    expect(await screen.findByText('PV checklist')).toBeInTheDocument();
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(screen.getByText('Meter box is in the switchboard enclosure.')).toBeInTheDocument();
    expect(screen.getByText('1 panel outstanding')).toBeInTheDocument();
    expect(screen.getByText('Eli Walsh • 11:42 AEDT • 18 m from site')).toBeInTheDocument();
    const slots = screen.getByRole('table', { name: 'Panels' });
    expect(within(slots).getByText('No serial received')).toBeInTheDocument();
    // Photos (C13) and Audit (C16) aren't registered yet: no link leads to a 404 (review fix).
    expect(screen.queryByRole('link', { name: /Request correction/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /All photos/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /View GPS/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Corrections and compliance escalations open from the evidence review screens/)).toBeInTheDocument();
    for (const link of screen.getAllByRole('link')) expect(link.getAttribute('href') ?? '').not.toMatch(/\/(photos|audit)\b/);
    await userEvent.click(screen.getByRole('button', { name: 'Open field view' }));
    const drawer = await screen.findByRole('dialog', { name: 'Field view' });
    expect(await within(drawer).findByText('Panel serials')).toBeInTheDocument();
  });
});
