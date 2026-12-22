import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Ban,
  CalendarClock,
  CircleX,
  Columns3,
  OctagonAlert,
  Upload,
  CircleCheck,
  CircleDot,
  Clock3,
  Clock4,
  CloudCheck,
  CloudOff,
  FileCheck,
  LoaderCircle,
  Minus,
  RefreshCcw,
  ShieldCheck,
} from 'lucide-react';
import { humanise } from '../../format';
import type { IconComponent } from './Icon';
import type { Tone } from './tone';

/**
 * Status pill dictionaries (label • tone • icon), transcribed from docs/specs:
 * super-admin-1 §0.5, super-admin-2 (ledger, support access, integrations, activity results),
 * company-admin-1 §0.3 and company-admin-2 (job status, signatures, documents, issues, location).
 * Every pill pairs colour with an icon and text (BRD p13: never colour alone).
 */

export interface PillParams {
  /** Overrides the dictionary label (e.g. a job number in a schedule cell). */
  label?: string;
  /** Signer role for "Awaiting {role}". */
  role?: string;
  /** Geofence radius in metres for "Outside {radius} m" / "Inside {radius} m". */
  radius?: number;
  /** Pin version for "Pin confirmed • v{n}". */
  version?: number;
  /** Formatted date for "Not listed on {date}". */
  date?: string;
}

export interface PillSpec {
  tone: Tone;
  icon: IconComponent;
  label: string;
  /** Spin the icon (autosave "Saving…"). */
  spin?: boolean;
}

interface PillEntry {
  tone: Tone;
  label: string | ((params: PillParams) => string);
  icon?: IconComponent;
  spin?: boolean;
}

/** Icon used when a dictionary entry names only a colour. */
export const TONE_ICONS: Record<Tone, IconComponent> = {
  g: CircleCheck,
  y: Clock3,
  r: AlertCircle,
  b: CircleDot,
  n: Minus,
  v: CircleDot,
};

/**
 * Pill value for a capture's location result. The server's "poor_accuracy" also covers an accuracy the
 * phone did not report, and "missing" a position on a job without a site pin: neither may be shown as
 * something it is not.
 */
export function locationPillValue(status: string, known: { hasPosition: boolean; accuracyM: number | null }): string {
  if (status === 'poor_accuracy' && known.accuracyM === null) return 'accuracy_unknown';
  if (status === 'missing' && known.hasPosition) return 'no_site_pin';
  return status;
}

const pill = (tone: Tone, label: PillEntry['label'], icon?: IconComponent, spin?: boolean): PillEntry => ({ tone, label, icon, spin });

const awaiting = (params: PillParams) => `Awaiting ${(params.role ?? 'signature').toLocaleLowerCase('en-AU')}`;
const outside = (params: PillParams) => (params.radius !== undefined ? `Outside ${params.radius} m` : 'Outside radius');
const inside = (params: PillParams) => (params.radius !== undefined ? `Inside ${params.radius} m` : 'Inside radius');

export const STATUS_PILLS = {
  /** Company display status (S03/S04, super-admin-1 §0.5). */
  company: {
    active: pill('g', 'Active'),
    expiring: pill('y', 'Expiring'),
    invited: pill('b', 'Invited'),
    pending: pill('b', 'Invited'),
    suspended: pill('r', 'Suspended'),
    expired: pill('r', 'Expired'),
    archived: pill('n', 'Archived'),
  },
  /** Plan without an active rate. */
  plan: {
    pending: pill('y', 'Pending'),
    active: pill('g', 'Active'),
  },
  planVersion: {
    draft: pill('y', 'Draft'),
    scheduled: pill('b', 'Scheduled'),
    active: pill('g', 'Active'),
    published: pill('g', 'Active'),
    archived: pill('n', 'Archived'),
    retired: pill('n', 'Archived'),
    cancelled: pill('n', 'Cancelled'),
  },
  stcRule: {
    draft: pill('y', 'Draft'),
    in_review: pill('b', 'In review'),
    scheduled: pill('b', 'Scheduled'),
    active: pill('g', 'Active'),
    archived: pill('n', 'Archived'),
    pending: pill('y', 'Pending'),
  },
  /** Boundary / fixture test result. */
  fixtureTest: {
    matched: pill('g', 'Matched'),
    review: pill('y', 'Review'),
    mismatch: pill('r', 'Mismatch'),
    not_run: pill('n', 'Not run'),
  },
  /** Catalogue listing (S08/C05; `not_listed` is company-admin "Not yet listed"). */
  catalogue: {
    active: pill('g', 'Active'),
    expiring: pill('y', 'Expiring'),
    unverified: pill('y', 'Unverified', AlertTriangle),
    pending_verification: pill('y', 'Pending verification'),
    draft: pill('y', 'Draft'),
    not_listed: pill('r', 'Not yet listed'),
    expired: pill('r', 'Expired'),
    retired: pill('n', 'Retired'),
  },
  templateVersion: {
    published: pill('g', 'Published'),
    scheduled: pill('b', 'Scheduled', CalendarClock),
    in_review: pill('b', 'In review'),
    draft: pill('y', 'Draft'),
    superseded: pill('n', 'Superseded', Archive),
    archived: pill('n', 'Archived'),
  },
  dependency: {
    required: pill('g', 'Required'),
    optional: pill('n', 'Optional'),
  },
  /** Generated requirement; use requirementPill() for "{qty} {noun}". */
  requirement: {
    not_required: pill('n', 'Not required'),
  },
  /** Payment transaction (S15). */
  payment: {
    paid: pill('g', 'Paid'),
    succeeded: pill('g', 'Paid'),
    pending: pill('y', 'Pending'),
    created: pill('y', 'Pending'),
    processing: pill('b', 'Processing'),
    failed: pill('r', 'Failed'),
    refunded: pill('b', 'Refunded'),
    partially_refunded: pill('b', 'Part refunded'),
    cancelled: pill('n', 'Cancelled'),
    expired: pill('n', 'Expired'),
    unmatched: pill('r', 'Unmatched', AlertTriangle),
  },
  /** Usage ledger rows (S14). */
  ledger: {
    pending: pill('y', 'Pending'),
    paid: pill('g', 'Paid'),
    failed: pill('r', 'Failed'),
    cancelled: pill('n', 'Cancelled'),
    expired: pill('n', 'Expired'),
    refunded: pill('b', 'Refunded'),
    reserved: pill('b', 'Reserved', Clock4),
    used: pill('g', 'Used'),
    released: pill('n', 'Released'),
    awaiting_approval: pill('y', 'Awaiting approval'),
    approved: pill('g', 'Approved'),
    rejected: pill('r', 'Rejected'),
    withdrawn: pill('n', 'Withdrawn'),
    posted: pill('g', 'Posted'),
  },
  /** Refund request (S16). */
  refund: {
    awaiting_approval: pill('y', 'Awaiting approval'),
    processing: pill('b', 'Processing'),
    refunded: pill('b', 'Refunded'),
    rejected: pill('r', 'Rejected'),
    failed: pill('r', 'Failed'),
  },
  /** User or membership status. */
  user: {
    active: pill('g', 'Active'),
    invited: pill('b', 'Invited'),
    suspended: pill('r', 'Suspended'),
    disabled: pill('r', 'Disabled'),
    locked: pill('r', 'Locked'),
    removed: pill('n', 'Removed'),
  },
  mfa: {
    enrolled: pill('g', 'Enrolled', ShieldCheck),
    not_enrolled: pill('r', 'Not enrolled'),
  },
  /** Job state shown as platform aggregates (S02). */
  jobAggregate: {
    assigned: pill('y', 'Assigned'),
    in_progress: pill('b', 'In progress'),
    in_review: pill('y', 'In review'),
    rework: pill('r', 'Rework'),
    approved: pill('g', 'Approved'),
    exported: pill('g', 'Exported', FileCheck),
  },
  /** Job status in company lists (company-admin-1 §0.3). */
  job: {
    draft: pill('b', 'Draft'),
    assigned: pill('n', 'Assigned'),
    in_progress: pill('b', 'In progress'),
    field_submitted: pill('y', 'In review'),
    in_review: pill('y', 'In review'),
    correction: pill('r', 'Correction'),
    correction_needed: pill('r', 'Correction'),
    on_hold: pill('r', 'On hold'),
    approved: pill('g', 'Approved'),
    exported: pill('g', 'Exported'),
    cancelled: pill('n', 'Cancelled'),
  },
  /** Job status in a job header (company-admin-2 JobStatusPill). */
  jobHeader: {
    draft: pill('b', 'Draft'),
    assigned: pill('n', 'Assigned'),
    in_progress: pill('b', 'In progress'),
    field_submitted: pill('y', 'In review'),
    in_review: pill('y', 'In review'),
    correction: pill('r', 'Correction needed'),
    correction_needed: pill('r', 'Correction needed'),
    on_hold: pill('r', 'On hold'),
    approved: pill('g', 'Approved'),
    exported: pill('g', 'Exported'),
    cancelled: pill('n', 'Cancelled'),
  },
  /** Wizard autosave state. */
  autosave: {
    saved: pill('g', 'Draft saved', CloudCheck),
    saving: pill('b', 'Saving…', LoaderCircle, true),
    failed: pill('r', 'Not saved', CloudOff),
    idle: pill('n', 'Not yet saved'),
  },
  /** Credential check for a job (C07). Every r or n value blocks assignment. */
  credentialCheck: {
    verified: pill('g', 'Verified'),
    not_required: pill('g', 'Active'),
    pending: pill('r', 'Pending verification'),
    expired: pill('r', 'Expired'),
    missing: pill('r', 'Missing'),
    out_of_scope: pill('r', 'Out of scope'),
    no_app_access: pill('r', 'No app access'),
    not_activated: pill('r', 'Not activated'),
    suspended: pill('n', 'Suspended'),
  },
  /** Credential status on the job team (C10). */
  credential: {
    verified: pill('g', 'Verified'),
    active: pill('g', 'Active'),
    expiring: pill('y', 'Expiring'),
    unverified: pill('y', 'Unverified'),
    expired: pill('r', 'Expired'),
    removed: pill('n', 'Removed'),
  },
  /** Equipment line snapshot (C05). `valid` shows no pill. */
  snapshot: {
    stale: pill('y', 'Newer record', RefreshCcw),
    expired: pill('r', (params) => (params.date ? `Not listed on ${params.date}` : 'Not listed')),
  },
  /** Installed equipment verification (C11). */
  equipmentVerification: {
    pending_verification: pill('y', 'Pending verification'),
    expired_at_installation: pill('r', 'Listing expired'),
    stale_snapshot: pill('y', 'Revalidate'),
    retired: pill('n', 'Retired'),
  },
  /** Dispatch check (C08). */
  dispatch: {
    ready: pill('g', 'Ready'),
    required: pill('r', 'Required'),
    review: pill('y', 'Review'),
    later: pill('n', 'Later'),
    blocked: pill('r', 'Blocked'),
  },
  /** Site pin (C04). */
  pin: {
    unconfirmed: pill('y', 'Pin not confirmed'),
    confirmed: pill('g', (params) => (params.version !== undefined ? `Pin confirmed • v${params.version}` : 'Pin confirmed')),
    address_changed: pill('y', 'Confirm the pin again'),
  },
  /** Schedule cell (C31); pass `label` for booked cells (job number). */
  schedule: {
    booked: pill('b', 'Booked'),
    blocked: pill('r', 'Blocked'),
    waiting: pill('y', 'Waiting'),
    done: pill('g', 'Done'),
    available: pill('n', 'Available'),
    leave: pill('n', 'Leave'),
    unavailable: pill('n', 'Unavailable'),
  },
  modelRequest: {
    open: pill('b', 'Open'),
    in_review: pill('y', 'In review'),
    added: pill('g', 'Added'),
    rejected: pill('n', 'Rejected'),
  },
  /** Dashboard "Needs attention" items (C01). */
  attention: {
    missing: pill('r', 'Missing'),
    flagged: pill('r', 'Flagged'),
    overdue: pill('r', 'Overdue'),
    waiting: pill('y', 'Waiting'),
    resend: pill('y', 'Resend'),
  },
  /** Declarations and signatures (C16). Backend request states map to "Awaiting {role}". */
  signature: {
    signed: pill('g', 'Signed'),
    awaiting: pill('y', awaiting),
    pending: pill('y', awaiting),
    sent: pill('y', awaiting),
    viewed: pill('y', awaiting),
    not_requested: pill('n', 'Not requested'),
    expired: pill('r', 'Link expired'),
    declined: pill('r', 'Change requested'),
    change_requested: pill('r', 'Change requested'),
    invalidated: pill('r', 'Re-sign required'),
    not_required: pill('n', 'Not required'),
    cancelled: pill('n', 'Cancelled'),
  },
  /** Documents (C17/C18). */
  document: {
    reviewed: pill('g', 'Reviewed'),
    pending: pill('y', 'Pending'),
    pending_review: pill('y', 'Pending review'),
    scanning: pill('y', 'Scanning'),
    returned: pill('r', 'Returned'),
    blocked: pill('r', 'Blocked'),
    missing: pill('r', 'Missing'),
    superseded: pill('n', 'Superseded'),
  },
  /** Evidence overlay: sync and location state (C13/C14), in the spec's priority order. */
  location: {
    restricted_review: pill('r', 'Restricted review'),
    outside: pill('r', outside),
    out_of_range: pill('r', outside),
    low_accuracy: pill('y', 'Low accuracy'),
    poor_accuracy: pill('y', 'Low accuracy'),
    accuracy_unknown: pill('y', 'Accuracy unknown'),
    stale: pill('y', 'GPS position out of date'),
    stale_fix: pill('y', 'GPS position out of date'),
    mock_location: pill('r', 'Simulated location'),
    precise_off: pill('y', 'Approximate location'),
    no_site_pin: pill('y', 'No site pin'),
    permission_denied: pill('r', 'Location not allowed'),
    no_fix: pill('r', 'No GPS fix'),
    missing: pill('r', 'No GPS fix'),
    synced: pill('g', 'Synced'),
    inside: pill('g', inside),
    ok: pill('g', inside),
  },
  /** Evidence review decision. */
  evidenceReview: {
    pending: pill('y', 'Pending review'),
    accepted: pill('g', 'Accepted'),
    flagged: pill('r', 'Flagged'),
    returned: pill('r', 'Returned'),
  },
  /** Serial register entries. */
  serial: {
    accepted: pill('g', 'Accepted'),
    complete: pill('g', 'Complete'),
    pending_review: pill('y', 'Pending review'),
    duplicate: pill('r', 'Duplicate'),
    missing: pill('r', 'Missing'),
    flagged: pill('r', 'Flagged'),
    rejected: pill('r', 'Rejected'),
    superseded: pill('n', 'Superseded'),
  },
  /** Audit issue (C21/C40). */
  issue: {
    waiting_for_assignee: pill('y', 'Waiting for assignee'),
    open: pill('y', 'Waiting for assignee'),
    resubmitted: pill('b', 'Resubmitted'),
    compliance_hold: pill('r', 'Compliance hold'),
    escalated: pill('r', 'Compliance hold'),
    unresolved: pill('r', 'Unresolved'),
    closed: pill('g', 'Closed'),
    resolved: pill('g', 'Closed'),
    cancelled: pill('n', 'Cancelled'),
  },
  /** Review queue item types (C20). */
  reviewItem: {
    resubmission: pill('b', 'Resubmitted'),
    document_review: pill('y', 'Pending'),
    location_flag: pill('r', 'Flagged'),
    duplicate_serial: pill('r', 'Flagged'),
    signature_expired: pill('r', 'Expired'),
    signature_declined: pill('r', 'Change requested'),
    compliance_hold: pill('r', 'On hold'),
    field_submitted: pill('b', 'Submitted'),
    ready_for_approval: pill('g', 'Ready'),
  },
  /** Final pack contents (C19). */
  pack: {
    ready: pill('g', 'Ready'),
    pending: pill('y', 'Pending'),
    missing: pill('r', 'Missing'),
    not_required: pill('n', 'Not required'),
    superseded: pill('n', 'Superseded'),
  },
  /** Activity log result (S18). */
  activityResult: {
    processed: pill('g', 'Processed'),
    published: pill('g', 'Published'),
    approved: pill('g', 'Approved'),
    saved: pill('g', 'Saved'),
    sent: pill('g', 'Sent'),
    draft: pill('y', 'Draft'),
    pending: pill('y', 'Pending'),
    failed: pill('r', 'Failed'),
    rejected: pill('r', 'Rejected'),
    denied: pill('r', 'Denied'),
    closed: pill('n', 'Closed'),
    revoked: pill('n', 'Revoked'),
    expired: pill('n', 'Expired'),
  },
  /** Support access requests (S20). */
  supportAccess: {
    pending: pill('y', 'Pending'),
    active: pill('g', 'Active'),
    expired: pill('n', 'Expired'),
    revoked: pill('n', 'Revoked'),
    declined: pill('r', 'Declined'),
    withdrawn: pill('n', 'Withdrawn'),
    not_answered: pill('n', 'Not answered'),
    /** Pending request nobody answered in time (stored status). */
    lapsed: pill('n', 'Not answered'),
    /** Platform "End access now" (stored status); reads as Revoked (S20-A). */
    ended: pill('n', 'Revoked'),
  },
  /** Equipment import batches (S10/S24). */
  catalogueImport: {
    uploaded: pill('b', 'Uploaded', Upload),
    validating: pill('b', 'Checking', LoaderCircle, true),
    mapping_required: pill('y', 'Match columns', Columns3),
    blocked: pill('r', 'Blocked rows', OctagonAlert),
    validated: pill('g', 'Ready to publish', CircleCheck),
    committed: pill('g', 'Published', CircleCheck),
    cancelled: pill('n', 'Cancelled', Ban),
    superseded: pill('n', 'Replaced', Clock3),
    failed: pill('r', 'Unreadable file', CircleX),
  },
  /** Outbound message delivery (S17 message log). */
  message: {
    pending: pill('y', 'Pending'),
    sending: pill('b', 'Sending'),
    sent: pill('g', 'Sent'),
    delivered: pill('g', 'Delivered'),
    retry: pill('y', 'Retry'),
    failed: pill('r', 'Failed'),
    cancelled: pill('n', 'Cancelled'),
  },
  /** Integration health (S21). */
  integration: {
    not_connected: pill('n', 'Not connected'),
    sandbox: pill('b', 'Sandbox'),
    connected: pill('g', 'Connected'),
    degraded: pill('y', 'Degraded'),
    outage: pill('r', 'Outage'),
  },
} satisfies Record<string, Record<string, PillEntry>>;

export type StatusDomain = keyof typeof STATUS_PILLS;
export type StatusValue<D extends StatusDomain> = keyof (typeof STATUS_PILLS)[D] & string;

function resolve(entry: PillEntry, params: PillParams): PillSpec {
  const label = params.label ?? (typeof entry.label === 'function' ? entry.label(params) : entry.label);
  return { tone: entry.tone, icon: entry.icon ?? TONE_ICONS[entry.tone], label, spin: entry.spin };
}

/**
 * Looks up the pill for a status value: statusPill('job', 'in_review') → { tone: 'y', icon: Clock3,
 * label: 'In review' }. Values are matched case-insensitively with spaces or hyphens treated as
 * underscores. Unknown values fall back to a neutral pill with a readable label, never a crash.
 */
export function statusPill<D extends StatusDomain>(domain: D, value: StatusValue<D> | (string & {}) | null | undefined, params: PillParams = {}): PillSpec {
  const key = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const dictionary = STATUS_PILLS[domain] as Record<string, PillEntry>;
  const entry = dictionary[key];
  if (entry) return resolve(entry, params);
  return { tone: 'n', icon: TONE_ICONS.n, label: params.label ?? (humanise(key) || 'Unknown') };
}

/** Renewal countdown (S04): "{n} days" amber within the warning window, green otherwise, red once expired. */
export function renewalPill(daysRemaining: number, warningDays = 30): PillSpec {
  if (daysRemaining < 0) return { tone: 'r', icon: AlertCircle, label: 'Expired' };
  const label = `${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'}`;
  return daysRemaining <= warningDays ? { tone: 'y', icon: Clock3, label } : { tone: 'g', icon: CircleCheck, label };
}

/** Generated requirement (S11): "{qty} {noun}" in blue, or "Not required". */
export function requirementPill(quantity: number, noun: string): PillSpec {
  if (quantity <= 0) return { tone: 'n', icon: Minus, label: 'Not required' };
  return { tone: 'b', icon: CircleDot, label: `${quantity} ${noun}` };
}
