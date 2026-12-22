/*
 * Pure assignment rules (company-admin-1 C07/C08; BRD p4, p6, p7 step 5; T04): which job roles a member
 * can take, the per-job credential check, availability against the arrival window, group eligibility,
 * the plan’s own issues and local-time helpers. No database access so every rule is unit-tested and
 * shared by the plan, dispatch, reassignment and schedule services.
 */
import { localIsoDate, timezoneOffsetMinutes } from '../../common/utils/dates';
import type { AuState } from '../../common/validation/au';
import type {
  CredentialScope,
  CredentialStatus,
  CredentialType,
  JobRole,
  JobRoleCredentialRequirements,
  JobTeamCredentialCheck,
  JobTeamCredentialStatus,
  JobType,
  MembershipAvailability,
  TaskRoleType,
  Weekday,
} from '../../database/schema';
import { CREDENTIAL_TYPE_LABELS } from '../team/credentials.service';

// ------------------------------------------------------------------ vocabulary
export const JOB_ROLE_LABELS: Record<JobRole, string> = {
  installer: 'Installer',
  designer: 'Designer',
  electrician: 'Electrician',
  technician: 'Technician',
  field_lead: 'Field lead',
};

/** Job roles offered in C07 (field_lead is not offered: the lead installer takes SYNC-01; open question #10). */
export const OFFERED_JOB_ROLES: readonly JobRole[] = ['installer', 'technician', 'designer', 'electrician'];

/** Job roles that work in the field app and need app access (C07 credential check). */
export const FIELD_JOB_ROLES: readonly JobRole[] = ['installer', 'technician', 'electrician', 'field_lead'];

/** Plural nouns used in eligibility reasons ("Technicians can’t take …"). */
const ROLE_PLURALS: Record<JobRole, string> = {
  installer: 'Installers',
  designer: 'Designers',
  electrician: 'Electricians',
  technician: 'Technicians',
  field_lead: 'Field leads',
};

export const CREDENTIAL_CHECK_LABELS: Record<JobTeamCredentialStatus, string> = {
  verified: 'Verified',
  not_required: 'Active',
  pending: 'Pending verification',
  expired: 'Expired',
  missing: 'Missing',
  out_of_scope: 'Out of scope',
  no_app_access: 'No app access',
  not_activated: 'Not activated',
  suspended: 'Suspended',
};

export type Tone = 'g' | 'y' | 'r' | 'b' | 'n';

/** §0.3 credentialCheck pill tones: every r or n value blocks assignment. */
export const CREDENTIAL_CHECK_TONES: Record<JobTeamCredentialStatus, Tone> = {
  verified: 'g',
  not_required: 'g',
  pending: 'r',
  expired: 'r',
  missing: 'r',
  out_of_scope: 'r',
  no_app_access: 'r',
  not_activated: 'r',
  suspended: 'n',
};

export function credentialAllowsDispatch(status: JobTeamCredentialStatus): boolean {
  return status === 'verified' || status === 'not_required';
}

// ------------------------------------------------------------------ roles
/** System role codes that are job roles. */
const SYSTEM_JOB_ROLE_CODES: Record<string, JobRole> = {
  installer: 'installer',
  technician: 'technician',
  designer: 'designer',
  electrician: 'electrician',
};

/** Permissions of custom roles that make the holder eligible for a job role. */
const PERMISSION_JOB_ROLES: Record<string, JobRole> = {
  'signatures.sign_installer': 'installer',
  'signatures.sign_designer': 'designer',
  'signatures.sign_electrician': 'electrician',
  'evidence.capture': 'technician',
};

export interface MemberRoleInfo {
  kind: 'system' | 'custom';
  code: string | null;
  permissions: readonly string[];
}

/**
 * Job roles a member can take, in OFFERED_JOB_ROLES order. System roles map by their code (installer,
 * technician, designer, electrician); custom roles map through the regulated signing permissions and
 * field capture. Office system roles (Company Admin, coordinator, reviewer) do not make anyone crew.
 */
export function eligibleJobRoles(roles: readonly MemberRoleInfo[]): JobRole[] {
  const out = new Set<JobRole>();
  for (const role of roles) {
    if (role.kind === 'system') {
      const mapped = role.code ? SYSTEM_JOB_ROLE_CODES[role.code] : undefined;
      if (mapped) out.add(mapped);
      continue;
    }
    for (const p of role.permissions) {
      const mapped = PERMISSION_JOB_ROLES[p];
      if (mapped) out.add(mapped);
    }
  }
  return OFFERED_JOB_ROLES.filter((r) => out.has(r));
}

// ------------------------------------------------------------------ credentials (T04)
export interface CredentialInput {
  id: string;
  type: CredentialType;
  number: string;
  issuer: string | null;
  state: AuState | null;
  scope: CredentialScope | null;
  validFrom: string | null;
  expiresOn: string | null;
  status: CredentialStatus;
  supersededById: string | null;
}

export interface CredentialCheckInput {
  name: string;
  jobRole: JobRole;
  jobType: JobType;
  siteState: AuState | null;
  installationDate: string | null;
  /** Used when the installation date is not set yet. */
  today: string;
  membershipStatus: 'invited' | 'active' | 'suspended' | 'removed';
  appAccess: boolean;
  credentials: readonly CredentialInput[];
  requirements: JobRoleCredentialRequirements;
}

const SCOPE_LABELS: Record<CredentialScope, string> = { pv: 'PV', battery: 'battery', pv_battery: 'PV and storage' };

export function scopeLabel(scope: CredentialScope | null): string | null {
  if (!scope) return null;
  return scope === 'pv_battery' ? 'PV and storage' : scope === 'pv' ? 'PV' : 'Battery';
}

function longDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[(m ?? 1) - 1]} ${y}`;
}

/**
 * The credential check for one person in one job role (company-admin-1 C07 "Credential check"):
 * the membership must be active, field roles need app access, and the credential the platform setting
 * requires for the role must be verified, in scope for the job type (and the site’s state where the
 * setting says so) and valid on the installation date.
 */
export function evaluateCredential(input: CredentialCheckInput): JobTeamCredentialCheck {
  const on = input.installationDate ?? input.today;
  const evaluatedFor = { installationDate: input.installationDate, jobType: input.jobType, siteState: input.siteState };
  const result = (status: JobTeamCredentialStatus, issue?: { code: string; message: string }, cred?: CredentialInput): JobTeamCredentialCheck => ({
    status,
    ...(cred ? { credentialId: cred.id, credentialType: cred.type, credentialNumber: cred.number, expiresOn: cred.expiresOn } : {}),
    evaluatedFor,
    issues: issue ? [issue] : [],
  });
  const role = JOB_ROLE_LABELS[input.jobRole].toLowerCase();
  if (input.membershipStatus === 'suspended' || input.membershipStatus === 'removed') {
    return result('suspended', { code: 'member_suspended', message: `${input.name}’s access is suspended. Choose another ${role}.` });
  }
  if (input.membershipStatus === 'invited') {
    return result('not_activated', { code: 'member_not_activated', message: `${input.name} hasn’t accepted their invitation yet.` });
  }
  if (FIELD_JOB_ROLES.includes(input.jobRole) && !input.appAccess) {
    return result('no_app_access', { code: 'no_app_access', message: `${input.name} doesn’t have field app access. Give them app access or choose another ${role}.` });
  }
  const requirement = input.requirements[input.jobRole];
  const types = requirement?.types ?? [];
  if (!types.length) return result('not_required');
  const label = CREDENTIAL_TYPE_LABELS[types[0]!] ?? 'credential';
  const current = input.credentials.filter((c) => types.includes(c.type) && !c.supersededById);
  if (!current.length) {
    return result('missing', { code: 'credential_missing', message: `${input.name} has no ${label} on record. Add it before assigning them as ${role}.` });
  }
  const acceptedScopes = requirement?.scopesByJobType?.[input.jobType];
  const inScope = (c: CredentialInput) =>
    (!acceptedScopes || (c.scope !== null && acceptedScopes.includes(c.scope))) && (!requirement?.stateMustMatchSite || !input.siteState || c.state === input.siteState);
  const verified = current.filter((c) => c.status === 'verified' || c.status === 'expired');
  const scoped = verified.filter(inScope);
  if (verified.length && !scoped.length) {
    const c = verified[0]!;
    const detail = requirement?.stateMustMatchSite && input.siteState && c.state !== input.siteState ? `isn’t valid in ${input.siteState}` : `doesn’t cover ${input.jobType === 'PVB' ? 'PV + battery' : 'PV'} jobs${c.scope ? ` (scope ${SCOPE_LABELS[c.scope]})` : ''}`;
    return result('out_of_scope', { code: 'credential_out_of_scope', message: `${input.name}’s ${label} ${detail}.` }, c);
  }
  const valid = scoped.find((c) => c.status === 'verified' && (!c.validFrom || c.validFrom <= on) && (!c.expiresOn || c.expiresOn >= on));
  if (valid) return result('verified', undefined, valid);
  const notYet = scoped.find((c) => c.status === 'verified' && c.validFrom && c.validFrom > on);
  if (notYet) {
    return result('pending', { code: 'credential_not_yet_valid', message: `${input.name}’s ${label} is only valid from ${longDate(notYet.validFrom!)}.` }, notYet);
  }
  const lapsed = scoped.find((c) => c.expiresOn && c.expiresOn < on) ?? scoped.find((c) => c.status === 'expired');
  if (lapsed) {
    const when = lapsed.expiresOn ? ` on ${longDate(lapsed.expiresOn)}` : '';
    return result('expired', { code: 'credential_expired', message: `${input.name}’s ${label} expired${when}. Choose another ${role} before assigning.` }, lapsed);
  }
  const pending = current.find((c) => c.status === 'pending');
  if (pending) {
    return result('pending', { code: 'credential_pending', message: `${input.name}’s ${label} is waiting for verification.` }, pending);
  }
  return result('missing', { code: 'credential_missing', message: `${input.name} has no valid ${label}. Add it before assigning them as ${role}.` });
}

/** The first issue’s message, if any (C07 reason text and blocking alert). */
export function credentialReason(check: JobTeamCredentialCheck): string | null {
  return check.issues[0]?.message ?? null;
}

// ------------------------------------------------------------------ local time
/** Minutes since local midnight for "HH:mm" (null when malformed). */
export function parseHm(value: string | null | undefined): number | null {
  if (!value) return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

export function formatHm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** The instant of a local wall-clock time ("YYYY-MM-DD", minutes since midnight) in a time zone. */
export function localInstant(isoDate: string, minutes: number, timeZone: string): Date {
  const [y, mo, d] = isoDate.split('-').map(Number);
  const guess = Date.UTC(y!, mo! - 1, d!, 0, minutes);
  let instant = guess - timezoneOffsetMinutes(new Date(guess), timeZone) * 60_000;
  instant = guess - timezoneOffsetMinutes(new Date(instant), timeZone) * 60_000;
  return new Date(instant);
}

/** Local minutes since midnight of an instant in a time zone. */
export function localMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}

export function weekdayOf(isoDate: string): Weekday {
  const [y, m, d] = isoDate.split('-').map(Number);
  const day = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const)[day]!;
}

export function addIsoDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

// ------------------------------------------------------------------ availability
export type AvailabilityStatus = 'available' | 'booked' | 'leave' | 'unavailable';

export interface Booking {
  jobId: string;
  jobNumber: string;
  startsAt: Date;
  endsAt: Date;
}

export interface AvailabilityResult {
  status: AvailabilityStatus;
  conflicts: Booking[];
  /** Why the person is not available ("On leave", "Not working on Thursdays"). */
  note: string | null;
}

export function onLeave(availability: MembershipAvailability | null | undefined, isoDate: string): { from: string; to: string; note?: string } | null {
  return availability?.leave?.find((l) => l.from <= isoDate && isoDate <= l.to) ?? null;
}

/**
 * The member’s working intervals on a date (minutes since midnight), or null when no weekly pattern is
 * recorded (then every time counts as working).
 */
export function workingIntervals(availability: MembershipAvailability | null | undefined, isoDate: string): Array<{ start: number; end: number }> | null {
  const weekly = availability?.weekly;
  if (!weekly || !Object.keys(weekly).length) return null;
  return (weekly[weekdayOf(isoDate)] ?? [])
    .map((w) => ({ start: parseHm(w.start), end: parseHm(w.end) }))
    .filter((w): w is { start: number; end: number } => w.start !== null && w.end !== null && w.end > w.start);
}

const WEEKDAY_NAMES: Record<Weekday, string> = { mon: 'Mondays', tue: 'Tuesdays', wed: 'Wednesdays', thu: 'Thursdays', fri: 'Fridays', sat: 'Saturdays', sun: 'Sundays' };

/**
 * Availability for the arrival window of a job on its installation date (C07): leave wins, then the
 * weekly working pattern (when recorded), then overlapping bookings on other jobs.
 */
export function evaluateAvailability(input: {
  availability: MembershipAvailability | null | undefined;
  date: string | null;
  window: { start: Date; end: Date } | null;
  timeZone: string;
  bookings: readonly Booking[];
}): AvailabilityResult {
  if (!input.date) return { status: 'available', conflicts: [], note: null };
  const leave = onLeave(input.availability, input.date);
  if (leave) return { status: 'leave', conflicts: [], note: leave.note?.trim() ? `On leave: ${leave.note.trim()}` : 'On leave' };
  const intervals = workingIntervals(input.availability, input.date);
  if (intervals) {
    if (!intervals.length) return { status: 'unavailable', conflicts: [], note: `Not working on ${WEEKDAY_NAMES[weekdayOf(input.date)]}` };
    if (input.window) {
      const s = localMinutes(input.window.start, input.timeZone);
      const e = localIsoDate(input.window.end, input.timeZone) > input.date ? 24 * 60 : localMinutes(input.window.end, input.timeZone);
      if (!intervals.some((i) => i.start <= s && e <= i.end)) {
        return { status: 'unavailable', conflicts: [], note: `Works ${intervals.map((i) => `${formatHm(i.start)}–${formatHm(i.end)}`).join(', ')}` };
      }
    }
  }
  const conflicts = input.window ? input.bookings.filter((b) => b.startsAt < input.window!.end && input.window!.start < b.endsAt) : [];
  if (conflicts.length) return { status: 'booked', conflicts, note: null };
  return { status: 'available', conflicts: [], note: null };
}

// ------------------------------------------------------------------ groups
export interface GroupDefinitionInfo {
  code: string;
  eligibleRoles: readonly TaskRoleType[];
  quantityRule: string;
}

/**
 * Job roles that may take every task of a group (C07 "Options are the team members whose job role is
 * eligible for every task in the group"). A fixed job role wins (declarations, selfies). Task role
 * "assigned_field_user" accepts any field role.
 */
export function groupEligibleRoles(fixedJobRole: JobRole | null, definitions: readonly GroupDefinitionInfo[]): JobRole[] {
  if (fixedJobRole) return [fixedJobRole];
  let allowed: Set<JobRole> | null = null as Set<JobRole> | null;
  for (const d of definitions) {
    const roles = new Set<JobRole>();
    for (const r of d.eligibleRoles) {
      if (r === 'assigned_field_user') for (const f of ['installer', 'technician', 'electrician'] as JobRole[]) roles.add(f);
      else if ((OFFERED_JOB_ROLES as readonly string[]).includes(r)) roles.add(r as JobRole);
      else if (r === 'field_lead') roles.add('installer');
    }
    allowed = allowed ? new Set<JobRole>([...allowed].filter((x) => roles.has(x))) : roles;
  }
  return OFFERED_JOB_ROLES.filter((r) => allowed?.has(r));
}

/** "Technicians can’t take installer selfies" style reason for an ineligible member. */
export function ineligibleReason(jobRole: JobRole, eligible: readonly JobRole[], groupLabel: string): string {
  const who = ROLE_PLURALS[jobRole];
  if (!eligible.length) return `${who} can’t take ${groupLabel.toLowerCase()}.`;
  const allowed = eligible.map((r) => JOB_ROLE_LABELS[r].toLowerCase());
  const list = allowed.length > 1 ? `${allowed.slice(0, -1).join(', ')} or ${allowed.at(-1)}` : allowed[0];
  return `${who} can’t take ${groupLabel.toLowerCase()}. Choose ${/^[aeiou]/.test(list ?? '') ? 'an' : 'a'} ${list}.`;
}

/** C07 Assignment column: first field group’s short label + " +n", else the first declaration label. */
export function assignmentSummary(groups: ReadonlyArray<{ kind: 'field' | 'declaration'; shortLabel: string }>): string | null {
  const field = groups.filter((g) => g.kind === 'field');
  if (field.length) return field.length > 1 ? `${field[0]!.shortLabel} +${field.length - 1}` : field[0]!.shortLabel;
  return groups[0]?.shortLabel ?? null;
}

// ------------------------------------------------------------------ plan issues
export interface PlanIssue {
  code: string;
  field: string | null;
  severity: 'required' | 'conflict' | 'warning';
  message: string;
}

export interface PlanTeamMember {
  memberId: string;
  name: string;
  jobRole: JobRole;
  isPrimary: boolean;
  credential: JobTeamCredentialCheck;
  availability: AvailabilityResult;
}

export interface PlanGroup {
  code: string;
  label: string;
  kind: 'field' | 'declaration';
  applicable: boolean;
  eligibleRoles: readonly JobRole[];
  fixedJobRole: JobRole | null;
  assigneeMemberId: string | null;
  dueAt: Date | null;
}

const fmtTime = (d: Date, tz: string) => formatHm(localMinutes(d, tz));

/**
 * Issues the assignments module adds to the job validation (C07/C08 "Team" check): crew make-up,
 * credentials, group assignees and eligibility, the arrival window and schedule clashes.
 */
export function planIssues(input: {
  team: readonly PlanTeamMember[];
  groups: readonly PlanGroup[];
  arrival: { start: Date | null; end: Date | null };
  timeZone: string;
  templateAvailable: boolean;
}): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const add = (code: string, field: string | null, severity: PlanIssue['severity'], message: string) => issues.push({ code, field, severity, message });
  if (!input.templateAvailable) return issues;
  const roles = new Set(input.team.map((t) => t.jobRole));
  if (roles.has('installer') && !input.team.some((t) => t.isPrimary)) add('team.lead_required', 'team', 'required', 'Choose the lead installer.');
  for (const g of input.groups.filter((x) => x.applicable && x.fixedJobRole && x.kind === 'declaration')) {
    if (!roles.has(g.fixedJobRole!)) {
      const role = JOB_ROLE_LABELS[g.fixedJobRole!].toLowerCase();
      add(`team.${g.fixedJobRole}_required`, 'team', 'required', `Add ${/^[aeiou]/.test(role) ? 'an' : 'a'} ${role} for the ${g.label.toLowerCase()}.`);
    }
  }
  for (const m of input.team) {
    if (!credentialAllowsDispatch(m.credential.status)) {
      add('team.credential_invalid', `team.${m.memberId}`, 'required', credentialReason(m.credential) ?? `${m.name} can’t be assigned as ${JOB_ROLE_LABELS[m.jobRole].toLowerCase()}.`);
    }
    if (m.availability.status === 'booked') {
      for (const c of m.availability.conflicts) {
        add('team.booking_overlap', `team.${m.memberId}`, 'warning', `${m.name} is also booked ${fmtTime(c.startsAt, input.timeZone)}–${fmtTime(c.endsAt, input.timeZone)} on ${c.jobNumber}.`);
      }
    } else if (m.availability.status === 'leave') {
      add('team.on_leave', `team.${m.memberId}`, 'warning', `${m.name} is on leave on the installation date.`);
    } else if (m.availability.status === 'unavailable') {
      add('team.unavailable', `team.${m.memberId}`, 'warning', `${m.name} isn’t working during the arrival window${m.availability.note ? ` (${m.availability.note})` : ''}.`);
    }
  }
  const byId = new Map(input.team.map((t) => [t.memberId, t]));
  for (const g of input.groups.filter((x) => x.applicable && x.kind === 'field')) {
    if (!g.assigneeMemberId) {
      add('team.group_unassigned', `groups.${g.code}`, 'required', `Choose a team member for ${g.label.toLowerCase()}.`);
      continue;
    }
    const member = byId.get(g.assigneeMemberId);
    if (!member) add('team.group_assignee_not_on_team', `groups.${g.code}`, 'required', `The person chosen for ${g.label.toLowerCase()} isn’t on this job any more. Choose a team member.`);
    else if (!g.eligibleRoles.includes(member.jobRole)) add('team.group_assignee_ineligible', `groups.${g.code}`, 'required', ineligibleReason(member.jobRole, g.eligibleRoles, g.label));
    if (!g.dueAt) add('team.group_due_required', `groups.${g.code}`, 'required', `Set a due time for ${g.label.toLowerCase()}.`);
  }
  if (!input.arrival.start || !input.arrival.end) add('team.arrival_required', 'arrival', 'required', 'Set the arrival time and expected finish.');
  else if (input.arrival.end <= input.arrival.start) add('team.arrival_order', 'arrival', 'required', 'The expected finish must be after the arrival time.');
  return issues;
}
