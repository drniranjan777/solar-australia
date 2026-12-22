/*
 * Pure rules of the field app API (field-app-1 §0.4, §0.6, §0.9; field-app-2 M42/M43/M51). No database
 * access: thresholds (site radius, GPS accuracy, fix age, clock drift, distance mismatch) are passed in
 * from task location policies and platform settings, never constants.
 */
import type { FieldCheckInFlag, FieldCheckInStatus, JobStatus, TaskHandoffGroup } from '../../database/schema';
import type { LocationEvaluation } from '../evidence/capture-rules';

/** Evidence types captured on site and counted towards field submission (M05, M51). */
/**
 * The field hand-off checklist (task library SYNC-01, BRD p8 "Before leaving the site"). The field submission
 * itself completes it, so it is the one checklist task marked submitted at hand-off and exempt from office review.
 */
export const HANDOFF_TASK_CODE = 'SYNC-01';

export const FIELD_CAPTURE_EVIDENCE_TYPES: ReadonlySet<string> = new Set(['location', 'photo', 'selfie', 'serial_scan', 'label_photo']);

/** Job statuses in which field work (check-in, capture) is accepted (BRD p10; mirrors evidence CAPTURE_JOB_STATUSES). */
/**
 * Finished records (M43). The crew has no further reason to call the customer, so contact details are
 * no longer served.
 */
export const FIELD_LOCKED_JOB_STATUSES: ReadonlySet<string> = new Set(['approved', 'exported', 'cancelled']);

export const FIELD_WORK_JOB_STATUSES: ReadonlySet<string> = new Set(['assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'on_hold']);

/** Job statuses from which the field lead may hand off (in_progress → field_submitted; rework → field_submitted). */
export const SUBMITTABLE_JOB_STATUSES: ReadonlySet<JobStatus> = new Set(['in_progress', 'correction']);

/** Statuses after the hand-off (M43 "Completed visits"). */
export const POST_FIELD_JOB_STATUSES: ReadonlySet<string> = new Set(['field_submitted', 'in_review', 'approved', 'exported']);

export type Tone = 'g' | 'y' | 'r' | 'b' | 'n' | 'v';

export interface StatusChip {
  code: string;
  label: string;
  tone: Tone;
  /** lucide icon key (§0.4: every state colour is paired with an icon and text). */
  icon: string;
}

/** Field-facing job status (M03, M22, M42, M43 pills). */
export function fieldStatus(status: string): StatusChip {
  switch (status) {
    case 'assigned':
      return { code: 'ready', label: 'Ready to start', tone: 'b', icon: 'circle-dot' };
    case 'in_progress':
      return { code: 'in_progress', label: 'In progress', tone: 'b', icon: 'circle-dot' };
    case 'correction':
      return { code: 'correction', label: 'Correction needed', tone: 'r', icon: 'alert-circle' };
    case 'on_hold':
      return { code: 'on_hold', label: 'On hold', tone: 'y', icon: 'shield-alert' };
    case 'field_submitted':
      return { code: 'sent_to_office', label: 'Sent to the office', tone: 'y', icon: 'clock-3' };
    case 'in_review':
      return { code: 'in_review', label: 'Office checks', tone: 'y', icon: 'clock-3' };
    case 'approved':
    case 'exported':
      return { code: 'approved', label: 'Approved', tone: 'g', icon: 'circle-check' };
    case 'cancelled':
      return { code: 'cancelled', label: 'Cancelled', tone: 'n', icon: 'minus' };
    default:
      return { code: status, label: status.replace(/_/g, ' '), tone: 'n', icon: 'circle' };
  }
}

/** Office review state of the hand-off (M51, M56). */
export function reviewState(status: string): 'not_submitted' | 'waiting' | 'in_review' | 'changes_requested' | 'approved' | 'on_hold' | 'cancelled' {
  switch (status) {
    case 'field_submitted':
      return 'waiting';
    case 'in_review':
      return 'in_review';
    case 'correction':
      return 'changes_requested';
    case 'approved':
    case 'exported':
      return 'approved';
    case 'on_hold':
      return 'on_hold';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'not_submitted';
  }
}

// ================================================================== tasks and groups

/** Per-task figures the read models work from (server-acknowledged values only, §0.4). */
export interface TaskFigures {
  status: string;
  applicability: string;
  required: number;
  /** Required slots the server holds a live record for (asset, or serial for serial tasks). */
  received: number;
  /** Received slots held for restricted review. */
  held: number;
  /** Active correction or hold on the task. */
  openIssue: 'correction' | 'hold' | null;
  lockedReason: string | null;
  stageClosed: boolean;
}

export type RequirementState = 'complete' | 'in_progress' | 'not_started' | 'attention' | 'on_hold' | 'locked' | 'not_required';

/** State of one requirement for the field checklist (§0.4 precedence: not required, attention, hold, complete, locked, progress). */
export function requirementState(t: TaskFigures): RequirementState {
  if (t.applicability === 'not_required' || t.status === 'not_required') return 'not_required';
  if (t.openIssue === 'correction' || t.status === 'returned') return 'attention';
  if (t.openIssue === 'hold' || t.status === 'on_hold') return 'on_hold';
  if (t.status === 'accepted' || (t.required > 0 && t.received >= t.required)) return 'complete';
  if (t.lockedReason) return 'locked';
  if (t.received > 0 || t.status === 'in_progress' || t.status === 'submitted') return 'in_progress';
  return 'not_started';
}

export const STATE_TONES: Readonly<Record<RequirementState, { tone: Tone; icon: string }>> = {
  complete: { tone: 'g', icon: 'circle-check' },
  in_progress: { tone: 'b', icon: 'circle-dot' },
  not_started: { tone: 'n', icon: 'circle' },
  attention: { tone: 'r', icon: 'alert-circle' },
  on_hold: { tone: 'y', icon: 'shield-alert' },
  locked: { tone: 'n', icon: 'lock' },
  not_required: { tone: 'n', icon: 'minus' },
};

/** State of a checklist group from its requirements. */
export function groupState(states: readonly RequirementState[]): RequirementState {
  if (!states.length || states.every((s) => s === 'not_required')) return 'not_required';
  if (states.includes('attention')) return 'attention';
  if (states.includes('on_hold')) return 'on_hold';
  if (states.every((s) => s === 'complete' || s === 'not_required')) return 'complete';
  if (states.some((s) => s === 'in_progress' || s === 'complete')) return 'in_progress';
  if (states.every((s) => s === 'locked' || s === 'not_required')) return 'locked';
  return 'not_started';
}

/** Percent for progress bars: floor, so a bar never shows 100 % early (§0.3). */
export function percent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.floor((done * 100) / total));
}

/** Labels of the M51 hand-off rows, keyed by task_definitions.handoffGroup (template vocabulary). */
export const HANDOFF_GROUP_LABELS: Readonly<Record<Exclude<TaskHandoffGroup, 'none'>, string>> = {
  installation_stages: 'Installation stages',
  panel_serials: 'Panel serials',
  inverter_serials: 'Inverter serials',
  battery_modules: 'Battery modules',
  other: 'Other required items',
};

export interface HandoffInput {
  handoffGroup: TaskHandoffGroup;
  required: number;
  received: number;
  held: number;
  applicable: boolean;
  holdReferences: string[];
}

export interface HandoffRow {
  key: string;
  label: string;
  captured: number;
  required: number;
  synced: number;
  heldCount: number;
  holdReferences: string[];
}

/** Aggregates required capture tasks into the M51 rows. A row with nothing required is left out (never "0/0 complete", BRD p6). */
export function handoffRows(tasks: readonly HandoffInput[]): HandoffRow[] {
  const order = Object.keys(HANDOFF_GROUP_LABELS) as Array<keyof typeof HANDOFF_GROUP_LABELS>;
  const rows = new Map<string, HandoffRow>();
  for (const t of tasks) {
    if (!t.applicable || t.handoffGroup === 'none' || t.required <= 0) continue;
    const key = t.handoffGroup;
    const row = rows.get(key) ?? { key, label: HANDOFF_GROUP_LABELS[key], captured: 0, required: 0, synced: 0, heldCount: 0, holdReferences: [] };
    const captured = Math.min(t.received, t.required);
    row.captured += captured;
    row.synced += captured;
    row.required += t.required;
    row.heldCount += t.held;
    for (const r of t.holdReferences) if (!row.holdReferences.includes(r)) row.holdReferences.push(r);
    rows.set(key, row);
  }
  return order.filter((k) => rows.has(k)).map((k) => rows.get(k)!);
}

// ================================================================== check-in evaluation (M06, §0.9)

export interface CheckInEvaluationInput {
  evaluation: LocationEvaluation;
  /** A site review request from this user is on the server for this arrival (M09 → M06 "Site review requested"). */
  siteReviewPending: boolean;
  /** Device and server distance differ by more than field.distanceMismatchMetres. */
  deviceDistanceM?: number | null;
  distanceMismatchM: number;
  clockDriftS: number | null;
  clockDriftToleranceS: number;
  /** Device time later than server receipt (a clock running fast). */
  deviceAheadS: number;
  /** The device held an older job revision or pin version than the server. */
  versionChanged: boolean;
  /** Received after the user's assignment to the job ended. */
  assignmentRemoved: boolean;
}

export interface CheckInResult {
  status: FieldCheckInStatus;
  flags: FieldCheckInFlag[];
}

/**
 * Check-in status (field_check_ins.status) from the server location evaluation. Reason precedence follows
 * §0.9; permission problems store "no_fix" (no usable measurement), approximate-only location is a low
 * accuracy reading. A failing arrival backed by a site review request on the server is "review_requested"
 * (M06 Q3: capture allowed, each photo flagged until the office confirms the pin). Every failing value is
 * kept as a flag, so poor accuracy and out of radius stay distinguishable.
 */
export function evaluateCheckIn(input: CheckInEvaluationInput): CheckInResult {
  const e = input.evaluation;
  let status: FieldCheckInStatus;
  switch (e.status) {
    case 'ok':
      status = 'in_range';
      break;
    case 'out_of_range':
      status = 'out_of_range';
      break;
    case 'poor_accuracy':
    case 'precise_off':
      status = 'low_accuracy';
      break;
    case 'stale':
      status = 'stale_fix';
      break;
    case 'mock_location':
      status = 'mock_location';
      break;
    default:
      status = 'no_fix';
  }
  const flags = new Set<FieldCheckInFlag>();
  if (e.withinRadius === false) flags.add('out_of_radius');
  if (e.accuracyWithinLimit === false || e.status === 'poor_accuracy' || e.status === 'precise_off') flags.add('low_accuracy');
  if (e.status === 'stale') flags.add('stale_fix');
  if (e.status === 'missing' || e.status === 'permission_denied') flags.add('no_fix');
  if (e.status === 'mock_location') flags.add('mock_location');
  if ((input.clockDriftS !== null && Math.abs(input.clockDriftS) > input.clockDriftToleranceS) || input.deviceAheadS > input.clockDriftToleranceS) flags.add('clock_drift');
  if (input.deviceDistanceM !== null && input.deviceDistanceM !== undefined && e.distanceM !== null && Math.abs(input.deviceDistanceM - e.distanceM) > input.distanceMismatchM) {
    flags.add('distance_mismatch');
  }
  if (input.versionChanged) flags.add('job_version_changed');
  if (input.assignmentRemoved) flags.add('assignment_removed');
  // A mock location is never rescued by a site review: the reading cannot be trusted (M06).
  if (status !== 'in_range' && status !== 'mock_location' && input.siteReviewPending) {
    status = 'review_requested';
    flags.add('site_review_pending');
  }
  return { status, flags: [...flags] };
}

/** True when the check-in satisfies CHK-01 (generated column field_check_ins.accepted, minus held arrivals). */
export function checkInAccepted(result: CheckInResult): boolean {
  return (result.status === 'in_range' || result.status === 'review_requested') && !result.flags.includes('assignment_removed');
}

// ================================================================== cursors

/** Opaque list cursor (offset), base64url. */
export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset })).toString('base64url');
}

export function decodeCursor(cursor: string | undefined | null): number {
  if (!cursor) return 0;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { o?: unknown };
    return typeof v.o === 'number' && Number.isInteger(v.o) && v.o >= 0 ? v.o : 0;
  } catch {
    return 0;
  }
}

// ================================================================== formatting helpers

/** Initials from first and last name ("Leo Chen" → "LC"). */
export function initials(first: string | null | undefined, last: string | null | undefined): string {
  return `${(first ?? '').trim().charAt(0)}${(last ?? '').trim().charAt(0)}`.toUpperCase();
}

/** Display form of an Australian number in E.164: mobiles "0491 570 006", others unchanged. */
export function displayPhone(e164: string | null | undefined): string | null {
  if (!e164) return null;
  const m = /^\+61(4\d{2})(\d{3})(\d{3})$/.exec(e164);
  if (m) return `0${m[1]} ${m[2]} ${m[3]}`;
  const l = /^\+61([2378])(\d{4})(\d{4})$/.exec(e164);
  if (l) return `(0${l[1]}) ${l[2]} ${l[3]}`;
  return e164;
}

/** "PV" / "PV + battery" (§0.3 canonical job type labels). */
export function jobTypeLabel(jobType: string): string {
  return jobType === 'PVB' ? 'PV + battery' : jobType === 'PV' ? 'PV' : jobType;
}

/** UTC offset in minutes of an ISO 8601 timestamp ("…+10:00" → 600, "Z" → 0). */
export function offsetMinutes(value: string): number {
  const m = /([+-])(\d{2}):(\d{2})$/.exec(value);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** Numeric column → number (null stays null). */
export const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

export const isoOrNull = (v: Date | string | null | undefined): string | null => (v ? (v instanceof Date ? v : new Date(v)).toISOString() : null);
