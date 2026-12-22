import type { EvidenceReviewTab, GalleryStatusFilter } from './api';

/** C13 "All statuses" filter (values of GET /jobs/:jobId/evidence?status=). */
export const STATUS_FILTER_OPTIONS: ReadonlyArray<{ value: '' | GalleryStatusFilter; label: string }> = [
  { value: '', label: 'All statuses' },
  { value: 'synced', label: 'Synced' },
  { value: 'pending_review', label: 'Pending review' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'flagged', label: 'Flagged' },
  { value: 'returned', label: 'Returned' },
  { value: 'restricted', label: 'Restricted review' },
];

/** Review state shown after the caption, kept separate from the sync/location pill (BRD p13). */
export const REVIEW_SUFFIX: Record<string, string> = {
  accepted: 'Accepted',
  flagged: 'Flagged',
  returned: 'Returned',
  on_hold: 'On hold',
  superseded: 'Superseded',
  duplicate_blocked: 'Duplicate',
};

/** Why "Accept selected" left an item out (BulkDecisionResult.skipped[].reason). */
export const SKIP_REASON_LABELS: Record<string, string> = {
  not_pending: 'already decided',
  restricted_review: 'held for restricted review',
  location_exception: 'location needs a reviewer note',
  integrity_mismatch: 'integrity check failed',
  own_capture: 'you captured it',
  open_issue: 'an issue is open on the task',
  version_conflict: 'another item in the same slot was selected',
};

/** Reasons offered by "Flag issue" (subset of the platform issue reason codes that apply to one capture). */
export const FLAG_REASONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'blurred', label: 'Photo blurred or unclear' },
  { value: 'unreadable_label', label: 'Label unreadable' },
  { value: 'wrong_subject', label: 'Wrong subject photographed' },
  { value: 'wrong_equipment', label: 'Wrong equipment' },
  { value: 'invalid_serial', label: 'Serial does not match the label' },
  { value: 'duplicate_serial', label: 'Duplicate serial' },
  { value: 'outside_radius', label: 'Taken outside the site radius' },
  { value: 'low_gps_accuracy', label: 'GPS accuracy too low' },
  { value: 'gps_unreliable', label: 'GPS reading unreliable' },
  { value: 'pin_incorrect', label: 'Site pin looks wrong' },
];

export const FLAG_LABEL: Record<string, string> = Object.fromEntries(FLAG_REASONS.map((r) => [r.value, r.label]));

/** Advisory capture flags shown in the viewer. */
export const CAPTURE_FLAG_LABELS: Record<string, string> = {
  clock_drift: 'Device clock differed from server receipt',
  distance_mismatch: 'Device and server distances differ',
  blur_suspected: 'Device suspected blur',
  face_not_detected: 'No face detected',
  label_unreadable: 'Label may be unreadable',
  image_reused: 'Same image already submitted',
  site_review_pending: 'Site review pending',
};

export const DECISION_LABELS: Record<string, string> = {
  accept: 'Accepted',
  flag: 'Flagged',
  release: 'Released from restricted review',
  return: 'Returned',
  hold: 'Put on hold',
  reject: 'Rejected',
};

export const SERIAL_FORMAT_LABELS: Record<string, string> = {
  pass: 'Matches the catalogue pattern',
  fail: 'Does not match the catalogue pattern',
  no_pattern: 'No pattern configured for this product',
};

export const REVIEW_TABS: ReadonlyArray<{ id: EvidenceReviewTab; label: string; empty: string }> = [
  { id: 'needs_review', label: 'Needs review', empty: 'No jobs need evidence review.' },
  { id: 'flagged', label: 'Flagged', empty: 'No flagged evidence.' },
  { id: 'missing', label: 'Missing evidence', empty: 'No missing evidence.' },
  { id: 'complete', label: 'Complete', empty: 'No complete jobs yet.' },
  { id: 'all', label: 'All jobs', empty: 'No jobs with field evidence yet.' },
];

export const JOB_TYPE_OPTIONS = [
  { value: '', label: 'All job types' },
  { value: 'PV', label: 'PV' },
  { value: 'PVB', label: 'PV + battery' },
];

/** "18 m" (stored unrounded, shown rounded). */
export function metres(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${Math.round(value).toLocaleString('en-AU')} m`;
}

/** Coordinates as "−37.909230, 144.992520" (typographic minus). */
export function coordinates(lat: number | null, lng: number | null): string {
  if (lat === null || lng === null) return 'Not recorded';
  const f = (v: number) => v.toFixed(6).replace('-', '−');
  return `${f(lat)}, ${f(lng)}`;
}

/** Time part of "19 Dec 2026, 10:42 AEDT" → "10:42 AEDT". */
export function timePart(local: string | null | undefined): string {
  if (!local) return '—';
  const i = local.indexOf(', ');
  return i >= 0 ? local.slice(i + 2) : local;
}

/** Date part of "19 Dec 2026, 10:42 AEDT" → "19 Dec 2026". */
export function datePart(local: string | null | undefined): string {
  if (!local) return '';
  const i = local.indexOf(', ');
  return i >= 0 ? local.slice(0, i) : '';
}
