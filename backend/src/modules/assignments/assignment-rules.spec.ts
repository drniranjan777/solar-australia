import type { JobRoleCredentialRequirements } from '../../database/schema';
import {
  assignmentSummary,
  type CredentialCheckInput,
  type CredentialInput,
  credentialAllowsDispatch,
  eligibleJobRoles,
  evaluateAvailability,
  evaluateCredential,
  groupEligibleRoles,
  ineligibleReason,
  localInstant,
  localMinutes,
  planIssues,
  type PlanTeamMember,
} from './assignment-rules';

const REQUIREMENTS: JobRoleCredentialRequirements = {
  installer: { types: ['cec_installer'], scopesByJobType: { PV: ['pv', 'pv_battery'], PVB: ['pv_battery'] } },
  designer: { types: ['cec_designer'] },
  electrician: { types: ['electrical_licence'], stateMustMatchSite: true },
  technician: { types: [] },
};

const cred = (over: Partial<CredentialInput> = {}): CredentialInput => ({
  id: 'c1',
  type: 'cec_installer',
  number: 'A0192',
  issuer: 'Demo',
  state: null,
  scope: 'pv_battery',
  validFrom: null,
  expiresOn: '2027-12-31',
  status: 'verified',
  supersededById: null,
  ...over,
});

const input = (over: Partial<CredentialCheckInput> = {}): CredentialCheckInput => ({
  name: 'Leo Chen',
  jobRole: 'installer',
  jobType: 'PV',
  siteState: 'VIC',
  installationDate: '2027-01-10',
  today: '2026-12-19',
  membershipStatus: 'active',
  appAccess: true,
  credentials: [cred()],
  requirements: REQUIREMENTS,
  ...over,
});

describe('evaluateCredential (T04)', () => {
  it('accepts a verified credential valid on the installation date', () => {
    const check = evaluateCredential(input());
    expect(check.status).toBe('verified');
    expect(check.credentialNumber).toBe('A0192');
    expect(credentialAllowsDispatch(check.status)).toBe(true);
  });

  it('checks expiry against the installation date, not today', () => {
    const check = evaluateCredential(input({ credentials: [cred({ expiresOn: '2027-01-05' })] }));
    expect(check.status).toBe('expired');
    expect(check.issues[0]!.message).toContain('expired on 5 Jan 2027');
    expect(credentialAllowsDispatch(check.status)).toBe(false);
  });

  it('flags scope mismatches for battery jobs', () => {
    const check = evaluateCredential(input({ jobType: 'PVB', credentials: [cred({ scope: 'pv' })] }));
    expect(check.status).toBe('out_of_scope');
  });

  it('requires the electrical licence state to match the site', () => {
    const base = { jobRole: 'electrician' as const, credentials: [cred({ type: 'electrical_licence', scope: null, state: 'NSW' })] };
    expect(evaluateCredential(input(base)).status).toBe('out_of_scope');
    expect(evaluateCredential(input({ ...base, credentials: [cred({ type: 'electrical_licence', scope: null, state: 'VIC' })] })).status).toBe('verified');
  });

  it('distinguishes pending, missing, not required and access problems', () => {
    expect(evaluateCredential(input({ credentials: [cred({ status: 'pending' })] })).status).toBe('pending');
    expect(evaluateCredential(input({ credentials: [] })).status).toBe('missing');
    expect(evaluateCredential(input({ jobRole: 'technician', credentials: [] })).status).toBe('not_required');
    expect(evaluateCredential(input({ appAccess: false })).status).toBe('no_app_access');
    expect(evaluateCredential(input({ membershipStatus: 'suspended' })).status).toBe('suspended');
    expect(evaluateCredential(input({ membershipStatus: 'invited' })).status).toBe('not_activated');
  });

  it('ignores superseded credentials', () => {
    expect(evaluateCredential(input({ credentials: [cred({ supersededById: 'c2' })] })).status).toBe('missing');
  });
});

describe('eligibleJobRoles', () => {
  it('maps system field roles and ignores office roles', () => {
    expect(
      eligibleJobRoles([
        { kind: 'system', code: 'installer', permissions: [] },
        { kind: 'system', code: 'company_admin', permissions: ['jobs.assign'] },
      ]),
    ).toEqual(['installer']);
  });

  it('maps custom roles through signing permissions and capture', () => {
    expect(eligibleJobRoles([{ kind: 'custom', code: null, permissions: ['signatures.sign_designer', 'evidence.capture'] }])).toEqual(['technician', 'designer']);
  });
});

describe('groups', () => {
  it('uses the fixed role, else the roles every task allows', () => {
    expect(groupEligibleRoles('electrician', [])).toEqual(['electrician']);
    expect(
      groupEligibleRoles(null, [
        { code: 'PV-01', eligibleRoles: ['installer', 'technician'], quantityRule: 'per_model' },
        { code: 'PV-04', eligibleRoles: ['technician', 'installer'], quantityRule: 'per_unit' },
      ]),
    ).toEqual(['installer', 'technician']);
  });

  it('explains why a role cannot take a group', () => {
    expect(ineligibleReason('designer', ['installer', 'technician'], 'Panel and inverter labels')).toBe('Designers can’t take panel and inverter labels. Choose an installer or technician.');
  });

  it('summarises a member’s groups for the Assignment column', () => {
    expect(
      assignmentSummary([
        { kind: 'field', shortLabel: 'Stage photos' },
        { kind: 'field', shortLabel: 'PV and inverter scans' },
        { kind: 'declaration', shortLabel: 'Installer sign-off' },
      ]),
    ).toBe('Stage photos +1');
    expect(assignmentSummary([{ kind: 'declaration', shortLabel: 'Design sign-off' }])).toBe('Design sign-off');
    expect(assignmentSummary([])).toBeNull();
  });
});

describe('local time and availability', () => {
  const tz = 'Australia/Melbourne';

  it('converts local wall time in daylight saving', () => {
    const at = localInstant('2027-01-10', 8 * 60, tz);
    expect(at.toISOString()).toBe('2027-01-09T21:00:00.000Z');
    expect(localMinutes(at, tz)).toBe(480);
  });

  it('puts leave first, then the weekly pattern, then bookings', () => {
    const window = { start: localInstant('2027-01-11', 8 * 60, tz), end: localInstant('2027-01-11', 16 * 60, tz) };
    expect(evaluateAvailability({ availability: { leave: [{ from: '2027-01-11', to: '2027-01-12', note: 'Annual leave' }] }, date: '2027-01-11', window, timeZone: tz, bookings: [] })).toMatchObject({
      status: 'leave',
      note: 'On leave: Annual leave',
    });
    expect(evaluateAvailability({ availability: { weekly: { tue: [{ start: '08:00', end: '16:00' }] } }, date: '2027-01-11', window, timeZone: tz, bookings: [] })).toMatchObject({
      status: 'unavailable',
      note: 'Not working on Mondays',
    });
    const booking = { jobId: 'j', jobNumber: 'SL-1050', startsAt: localInstant('2027-01-11', 13 * 60, tz), endsAt: localInstant('2027-01-11', 17 * 60, tz) };
    expect(evaluateAvailability({ availability: null, date: '2027-01-11', window, timeZone: tz, bookings: [booking] }).status).toBe('booked');
    expect(evaluateAvailability({ availability: null, date: '2027-01-11', window, timeZone: tz, bookings: [] }).status).toBe('available');
  });
});

describe('planIssues', () => {
  const tz = 'Australia/Melbourne';
  const ok = evaluateCredential(input());
  const member = (over: Partial<PlanTeamMember>): PlanTeamMember => ({
    memberId: 'leo',
    name: 'Leo Chen',
    jobRole: 'installer',
    isPrimary: true,
    credential: ok,
    availability: { status: 'available', conflicts: [], note: null },
    ...over,
  });
  const arrival = { start: localInstant('2027-01-10', 480, tz), end: localInstant('2027-01-10', 960, tz) };
  const due = localInstant('2027-01-10', 900, tz);

  it('requires the declaration roles, eligible assignees, due times and the arrival window', () => {
    const issues = planIssues({
      team: [member({ isPrimary: false }), member({ memberId: 'zoe', name: 'Zoe Lin', jobRole: 'designer', isPrimary: false })],
      groups: [
        { code: 'panel_inverter', label: 'Panel and inverter labels', kind: 'field', applicable: true, eligibleRoles: ['installer', 'technician'], fixedJobRole: null, assigneeMemberId: 'zoe', dueAt: due },
        { code: 'electrical', label: 'Switchboard and meter', kind: 'field', applicable: true, eligibleRoles: ['electrician'], fixedJobRole: 'electrician', assigneeMemberId: null, dueAt: due },
        { code: 'electrical_declaration', label: 'Electrical declaration', kind: 'declaration', applicable: true, eligibleRoles: ['electrician'], fixedJobRole: 'electrician', assigneeMemberId: null, dueAt: due },
        { code: 'battery_serials', label: 'Battery module serials', kind: 'field', applicable: false, eligibleRoles: ['installer'], fixedJobRole: null, assigneeMemberId: null, dueAt: null },
      ],
      arrival: { start: arrival.end, end: arrival.start },
      timeZone: tz,
      templateAvailable: true,
    });
    expect(issues.map((i) => i.code)).toEqual(['team.lead_required', 'team.electrician_required', 'team.group_assignee_ineligible', 'team.group_unassigned', 'team.arrival_order']);
    expect(issues.find((i) => i.code === 'team.electrician_required')!.message).toBe('Add an electrician for the electrical declaration.');
  });

  it('blocks invalid credentials and warns about clashes', () => {
    const expired = evaluateCredential(input({ credentials: [cred({ expiresOn: '2027-01-01' })] }));
    const booking = { jobId: 'j', jobNumber: 'SL-1050', startsAt: arrival.start, endsAt: arrival.end };
    const issues = planIssues({
      team: [member({ credential: expired, availability: { status: 'booked', conflicts: [booking], note: null } })],
      groups: [],
      arrival,
      timeZone: tz,
      templateAvailable: true,
    });
    expect(issues.find((i) => i.code === 'team.credential_invalid')!.severity).toBe('required');
    expect(issues.find((i) => i.code === 'team.booking_overlap')).toMatchObject({ severity: 'warning', message: 'Leo Chen is also booked 08:00–16:00 on SL-1050.' });
  });
});
