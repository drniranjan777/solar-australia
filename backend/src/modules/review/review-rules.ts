/*
 * Pure rules of the review module (company-admin-2 C15, C18, C40, C44, C45, UI-CA-09; field-app M15,
 * M16, M30, M48). No I/O: labels, status mapping, due-time and channel rules, readiness roll-up and the
 * independent review (separation of duties) check. Unit tested in review-rules.spec.ts.
 */
import type { IssueReasonCode, IssueStatus, MessageChannel } from '../../database/schema';

/** C15 reason labels (codes of review_issues.reason_code). The offered list comes from review.correctionReasonCodes. */
export const REASON_LABELS: Readonly<Record<IssueReasonCode, string>> = {
  missing_serial: 'Missing serial',
  invalid_serial: 'Invalid serial',
  duplicate_serial: 'Duplicate serial',
  unreadable_label: 'Unreadable label',
  wrong_equipment: 'Wrong equipment',
  wrong_subject: 'Wrong subject',
  blurred: 'Blurred photo',
  missing_photo: 'Missing photo',
  outside_radius: 'Location outside radius',
  low_gps_accuracy: 'Poor GPS accuracy',
  location_exception: 'Location exception',
  pin_incorrect: 'Site pin incorrect',
  gps_unreliable: 'GPS unreliable',
  document_incorrect: 'Incorrect document',
  original_unavailable: 'Original unavailable',
  original_pending_upload: 'Original pending upload',
  original_damaged: 'Original damaged',
  stage_missed: 'Stage missed',
  equipment_details: 'Equipment details',
  customer_details: 'Customer details',
  evidence_attribution: 'Evidence attribution',
  electrical_details: 'Electrical details',
  design_mismatch: 'Design mismatch',
  design_revision: 'Design revision',
  address: 'Address',
  installation_date: 'Installation date',
  declaration_wording: 'Declaration wording',
  other: 'Other',
};

export function reasonLabel(code: string | null | undefined): string {
  if (!code) return '';
  return REASON_LABELS[code as IssueReasonCode] ?? code.replace(/_/g, ' ');
}

/** Reasons accepted for a compliance hold (C15 escalate mode, M30 stage evidence). */
export const HOLD_REASON_CODES = ['original_unavailable', 'original_pending_upload', 'original_damaged', 'stage_missed', 'other'] as const;
export type HoldReasonCode = (typeof HOLD_REASON_CODES)[number];

/**
 * Display status of an issue (C40, UI-CA-09): waiting_for_assignee (DB open), resubmitted, compliance_hold
 * (an active hold), closed (resolved), cancelled.
 */
export type IssueDisplayStatus = 'draft' | 'waiting_for_assignee' | 'resubmitted' | 'compliance_hold' | 'closed' | 'cancelled';

export function displayStatus(kind: string, status: IssueStatus | string): IssueDisplayStatus {
  if (status === 'draft') return 'draft';
  if (status === 'resolved') return 'closed';
  if (status === 'cancelled') return 'cancelled';
  if (kind === 'hold') return 'compliance_hold';
  if (status === 'resubmitted') return 'resubmitted';
  if (status === 'under_assessment') return 'compliance_hold';
  return 'waiting_for_assignee';
}

export const DISPLAY_STATUS_LABELS: Readonly<Record<IssueDisplayStatus, string>> = {
  draft: 'Draft',
  waiting_for_assignee: 'Waiting for assignee',
  resubmitted: 'Resubmitted',
  compliance_hold: 'Held for compliance',
  closed: 'Closed',
  cancelled: 'Cancelled',
};

/** C15 "Notification" choices: in-app always, plus email and/or SMS. */
export type NotifyChannel = 'in_app' | 'email' | 'sms';

/**
 * Out-of-app channels for a correction: the requested channels, limited to what the assignee can
 * receive (SMS only with a verified mobile; email only with an address). In-app is always sent.
 */
export function messageChannels(requested: readonly NotifyChannel[], recipient: { email: string | null; mobileVerified: boolean }): MessageChannel[] {
  const out: MessageChannel[] = [];
  if (requested.includes('email') && recipient.email) out.push('email');
  if (requested.includes('sms') && recipient.mobileVerified) out.push('sms');
  return out;
}

/** Normalises the requested channels: in_app always first, no duplicates. */
export function normaliseChannels(requested: readonly NotifyChannel[] | undefined): NotifyChannel[] {
  const set = new Set<NotifyChannel>(['in_app', ...(requested ?? ['in_app', 'email'])]);
  return (['in_app', 'email', 'sms'] as const).filter((c) => set.has(c));
}

/** Default due time (C15): now + hours, rounded up to the next 30 minutes. */
export function defaultDueAt(now: Date, hours: number): Date {
  const target = now.getTime() + hours * 3_600_000;
  const step = 30 * 60_000;
  return new Date(Math.ceil(target / step) * step);
}

/** A due time must be in the future (C15 422 "Choose a due time in the future."). */
export function isFutureDue(dueAt: Date, now: Date): boolean {
  return dueAt.getTime() > now.getTime();
}

/** "Five" for 1–10, digits above (C40 "The five original serials are preserved"). */
export function countWord(n: number): string {
  const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  return n >= 0 && n <= 10 ? words[n]! : String(n);
}

/** Attempt label as written on C15/C44 ("Attempt 01"). */
export function attemptName(no: number | null | undefined): string {
  return no ? `Attempt ${String(no).padStart(2, '0')}` : 'Attempt';
}

// ------------------------------------------------------------------ readiness (C18 final checks, C45 final approval)

export type ProductVerification = 'passed' | 'pending' | 'failed';
export type InstallationVerification = 'passed' | 'awaiting_decision' | 'open_issues';
export type CertificateState = 'reviewed' | 'pending' | 'missing' | 'not_required';
export type EstimateState = 'current' | 'invalidated' | 'unavailable';

export interface ReadinessOpenItem {
  /** Machine code: serials_incomplete, evidence_pending, gps_exception, signatures, certificate, hold, issue, estimate, product, extension codes. */
  code: string;
  label: string;
  count: number;
}

export interface ReadinessInput {
  productVerification: ProductVerification;
  installationVerification: InstallationVerification;
  serialCounts: Record<'pv' | 'inverter' | 'battery', { accepted: number; received: number; required: number }>;
  /** Required evidence tasks (non-serial) not yet accepted. */
  pendingEvidenceTasks: number;
  gpsExceptions: number;
  signatures: { signed: number; required: number };
  certificates: CertificateState;
  holds: number;
  otherIssues: number;
  estimateStatus: EstimateState;
  /** The current estimate was calculated with an example (illustrative) rule version, not a verified published one. */
  estimateExampleOnly?: boolean;
  /** Extra items registered by other modules (signatures, documents). */
  extensions: ReadinessOpenItem[];
}

/** Open items that block approval (BRD p10 Review → Approved gates). */
export function openItems(r: ReadinessInput): ReadinessOpenItem[] {
  const items: ReadinessOpenItem[] = [];
  if (r.productVerification !== 'passed') items.push({ code: 'product', label: r.productVerification === 'failed' ? 'Product checks failed' : 'Product checks pending', count: 1 });
  const missingSerials = (['pv', 'inverter', 'battery'] as const).reduce((n, k) => n + Math.max(0, r.serialCounts[k].required - r.serialCounts[k].accepted), 0);
  if (missingSerials > 0) items.push({ code: 'serials_incomplete', label: 'Serials not yet accepted', count: missingSerials });
  if (r.pendingEvidenceTasks > 0) items.push({ code: 'evidence_pending', label: 'Evidence tasks not yet accepted', count: r.pendingEvidenceTasks });
  if (r.gpsExceptions > 0) items.push({ code: 'gps_exception', label: 'GPS exceptions to review', count: r.gpsExceptions });
  if (r.signatures.signed < r.signatures.required) items.push({ code: 'signatures', label: 'Signatures outstanding', count: r.signatures.required - r.signatures.signed });
  if (r.certificates === 'pending' || r.certificates === 'missing') items.push({ code: 'certificate', label: r.certificates === 'missing' ? 'Certificate missing' : 'Certificate pending review', count: 1 });
  if (r.holds > 0) items.push({ code: 'hold', label: 'Compliance holds', count: r.holds });
  if (r.otherIssues > 0) items.push({ code: 'issue', label: 'Open issues', count: r.otherIssues });
  if (r.estimateStatus !== 'current') items.push({ code: 'estimate', label: r.estimateStatus === 'invalidated' ? 'Estimate out of date' : 'Estimate unavailable', count: 1 });
  else if (r.estimateExampleOnly) items.push({ code: 'estimate', label: 'Estimate uses an example rule', count: 1 });
  for (const e of r.extensions) if (e.count > 0 && !items.some((i) => i.code === e.code)) items.push(e);
  return items;
}

export function installationState(input: { pendingTasks: number; openIssues: number }): InstallationVerification {
  if (input.openIssues > 0) return 'open_issues';
  if (input.pendingTasks > 0) return 'awaiting_decision';
  return 'passed';
}

// ------------------------------------------------------------------ independent review (BRD p4)

export interface SodPair {
  first: string;
  second: string;
}

/** Earlier work on a job by the person deciding (captures and resubmissions). */
export interface PriorWork {
  captured: boolean;
  resubmitted: boolean;
}

/**
 * Whether the actor's earlier work on the job conflicts with a decision needing `decision` (jobs.approve,
 * evidence.review). A roles.separationOfDutiesPairs pair joining evidence.capture or evidence.correct with
 * the decision permission refuses that work; the company's independentReviewRequired (default on) refuses
 * both captured and resubmitted work.
 */
export function independentReviewConflict(decision: string, prior: PriorWork, pairs: readonly SodPair[], companyRequires: boolean | undefined): boolean {
  const paired = new Set<string>();
  for (const p of pairs) {
    if (p.first === decision) paired.add(p.second);
    if (p.second === decision) paired.add(p.first);
  }
  const captureConflicts = paired.has('evidence.capture') || companyRequires !== false;
  const correctConflicts = paired.has('evidence.correct') || paired.has('evidence.capture') || companyRequires !== false;
  return (prior.captured && captureConflicts) || (prior.resubmitted && correctConflicts);
}

/** Reads the separation pairs setting defensively. */
export function sodPairs(value: unknown): SodPair[] {
  const pairs = (value as { pairs?: unknown } | null)?.pairs;
  if (!Array.isArray(pairs)) return [];
  return pairs.filter((p): p is SodPair => !!p && typeof (p as SodPair).first === 'string' && typeof (p as SodPair).second === 'string');
}

// ------------------------------------------------------------------ review queue (C18)

export const QUEUE_ITEM_ORDER = ['compliance_hold', 'location_flag', 'duplicate_serial', 'signature_expired', 'signature_declined', 'restricted_review', 'resubmission', 'document_review', 'field_submitted', 'field_request', 'signing_renewal', 'ready_for_approval'] as const;

/** C18 subject line per item type. */
export function queueSubject(itemType: string, context: { slotLabel?: string | null; taskLabel?: string | null; docLabel?: string | null }): string {
  switch (itemType) {
    case 'resubmission':
      return `${context.slotLabel ?? context.taskLabel ?? 'Correction'} received`;
    case 'document_review':
      return context.docLabel ?? 'Document to review';
    case 'location_flag':
      return 'GPS accuracy';
    case 'duplicate_serial':
      return 'Duplicate serial';
    case 'signature_expired':
      return 'Link expired';
    case 'signature_declined':
      return 'Change requested';
    case 'compliance_hold':
      return `${context.taskLabel ?? 'Task'} on hold`;
    case 'field_submitted':
      return 'Field work submitted';
    case 'restricted_review':
      return 'Restricted review';
    case 'ready_for_approval':
      return 'All items verified';
    default:
      return context.taskLabel ?? itemType.replace(/_/g, ' ');
  }
}

// ------------------------------------------------------------------ local time labels (company time zone)

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(instant: Date, timeZone: string): { y: number; m: number; d: number; hh: string; mm: string; zone: string } {
  const p = new Intl.DateTimeFormat('en-AU', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone, timeZoneName: 'short' }).formatToParts(instant);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  const hh = get('hour') === '24' ? '00' : get('hour');
  return { y: Number(get('year')), m: Number(get('month')), d: Number(get('day')), hh, mm: get('minute'), zone: get('timeZoneName') };
}

/** "17 Dec • 14:30" (C40, UI-CA-09). */
export function shortStamp(instant: Date | string | null | undefined, timeZone: string): string | null {
  if (!instant) return null;
  const p = parts(new Date(instant), timeZone);
  return `${p.d} ${SHORT_MONTHS[p.m - 1]} • ${p.hh}:${p.mm}`;
}

/** "17 Dec 2026 • 10:43 AEDT" (C45). */
export function longStamp(instant: Date | string | null | undefined, timeZone: string): string | null {
  if (!instant) return null;
  const p = parts(new Date(instant), timeZone);
  return `${p.d} ${SHORT_MONTHS[p.m - 1]} ${p.y} • ${p.hh}:${p.mm} ${p.zone}`;
}

/** "14:30 AEDT". */
export function timeLabel(instant: Date | string | null | undefined, timeZone: string): string | null {
  if (!instant) return null;
  const p = parts(new Date(instant), timeZone);
  return `${p.hh}:${p.mm} ${p.zone}`;
}

/** Zone abbreviation at an instant ("AEDT"). */
export function zoneAbbreviation(instant: Date, timeZone: string): string {
  return parts(instant, timeZone).zone;
}

/** "Due today" / "Due tomorrow" / "Due 18 Dec" relative to now in the time zone (M15). */
export function dueLabel(dueAt: Date | string | null | undefined, now: Date, timeZone: string): string {
  if (!dueAt) return 'No due date';
  const due = parts(new Date(dueAt), timeZone);
  const today = parts(now, timeZone);
  const dayNo = (p: { y: number; m: number; d: number }) => Date.UTC(p.y, p.m - 1, p.d) / 86_400_000;
  const diff = dayNo(due) - dayNo(today);
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  return `Due ${due.d} ${SHORT_MONTHS[due.m - 1]}`;
}
