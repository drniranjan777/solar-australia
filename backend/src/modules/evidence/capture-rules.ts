/*
 * Pure capture rules of the evidence module (BRD p8–p9; field-app-1 §0.7–§0.9; company-admin-2 C13/C14).
 * No database access: every threshold is passed in from the task's location policy or the platform
 * settings (field.siteRadiusM, field.accuracyLimitM, field.maxFixAgeSeconds,
 * field.clockDriftToleranceSeconds, field.distanceMismatchMetres). Nothing here is a regulatory constant.
 */
import { geodesicMetres, isValidLatLng } from '../../common/utils/geo';
import type { AssetFlag, AttemptConflictReason, LocationStatus, SerialFormatCheck } from '../../database/schema';

/** Location policy applied to one capture (task rule, else platform settings). */
export interface AppliedLocationPolicy {
  radiusM: number;
  accuracyLimitM: number;
  maxFixAgeS: number;
}

/** A device fix exactly as reported (never replaced by the site pin). */
export interface DeviceFix {
  lat: number;
  lng: number;
  /** Null when the device did not report an accuracy; that is never good enough. */
  accuracyM: number | null;
  fixAgeS?: number | null;
  mock?: boolean | null;
}

/** Location permission state the device reported with the capture. */
export type LocationPermissionState = 'granted' | 'denied' | 'precise_off';

export interface LocationEvaluation {
  status: LocationStatus;
  /** Server geodesic distance in metres, unrounded (null without a fix or a site pin). */
  distanceM: number | null;
  withinRadius: boolean | null;
  accuracyWithinLimit: boolean | null;
}

/**
 * Server location result (field-app-1 §0.9): the first reason that applies in the order
 * permission_denied → precise_off → missing (no fix) → mock_location → stale → poor_accuracy →
 * out_of_range → ok. Poor accuracy and out of range stay different reasons; the job pin is never
 * substituted for a missing measurement. Without a confirmed site pin no distance exists, so the
 * result is "missing" (the capture is kept and shown to the reviewer as "No site pin").
 */
export function evaluateLocation(
  fix: DeviceFix | null | undefined,
  site: { lat: number; lng: number } | null,
  policy: AppliedLocationPolicy,
  permission: LocationPermissionState = 'granted',
): LocationEvaluation {
  const validFix = !!fix && isValidLatLng({ lat: fix.lat, lng: fix.lng }) && (fix.accuracyM === null || (Number.isFinite(fix.accuracyM) && fix.accuracyM >= 0));
  const distanceM = validFix && site ? geodesicMetres(site, { lat: fix!.lat, lng: fix!.lng }) : null;
  const withinRadius = distanceM === null ? null : distanceM <= policy.radiusM;
  const accuracyWithinLimit = validFix && fix!.accuracyM !== null ? fix!.accuracyM <= policy.accuracyLimitM : null;
  const result = (status: LocationStatus): LocationEvaluation => ({ status, distanceM, withinRadius, accuracyWithinLimit });
  if (permission === 'denied') return result('permission_denied');
  if (permission === 'precise_off') return result('precise_off');
  if (!validFix) return result('missing');
  if (fix!.mock) return result('mock_location');
  if (fix!.fixAgeS !== null && fix!.fixAgeS !== undefined && fix!.fixAgeS > policy.maxFixAgeS) return result('stale');
  if (!accuracyWithinLimit) return result('poor_accuracy');
  if (distanceM === null) return result('missing');
  if (!withinRadius) return result('out_of_range');
  return result('ok');
}

export interface FlagInput {
  clockDriftS?: number | null;
  clockDriftToleranceS: number;
  /** Device capture instant and server receipt: a capture "from the future" is a clock problem too. */
  deviceCapturedAt: Date;
  serverReceivedAt: Date;
  deviceDistanceM?: number | null;
  serverDistanceM: number | null;
  distanceMismatchM: number;
  imageReused: boolean;
  advisory?: { faceDetected?: boolean | null; labelReadable?: boolean | null } | null;
  kind: string;
}

/** Advisory findings beside the location result (BRD p8: never a pass/fail on their own). */
export function captureFlags(input: FlagInput): AssetFlag[] {
  const flags: AssetFlag[] = [];
  const futureS = (input.deviceCapturedAt.getTime() - input.serverReceivedAt.getTime()) / 1000;
  if ((input.clockDriftS !== null && input.clockDriftS !== undefined && Math.abs(input.clockDriftS) > input.clockDriftToleranceS) || futureS > input.clockDriftToleranceS) {
    flags.push('clock_drift');
  }
  if (
    input.deviceDistanceM !== null &&
    input.deviceDistanceM !== undefined &&
    input.serverDistanceM !== null &&
    Math.abs(input.deviceDistanceM - input.serverDistanceM) > input.distanceMismatchM
  ) {
    flags.push('distance_mismatch');
  }
  if (input.kind === 'selfie' && input.advisory?.faceDetected === false) flags.push('face_not_detected');
  if ((input.kind === 'label' || input.kind === 'serial_frame') && input.advisory?.labelReadable === false) flags.push('label_unreadable');
  if (input.imageReused) flags.push('image_reused');
  return flags;
}

/**
 * C13/C14 overlay state, in the spec's priority order: restricted review, outside the radius, low
 * accuracy, position problems, synced. Each label says only what is known: an accuracy the phone did not
 * report is not "low", and a stale or simulated position is not a missing one. A reviewer's location
 * exception clears the location part.
 */
export const OVERLAY_STATES = [
  'restricted_review',
  'out_of_range',
  'poor_accuracy',
  'accuracy_unknown',
  'stale',
  'mock_location',
  'precise_off',
  'no_site_pin',
  'no_fix',
  'synced',
] as const;
export type OverlayState = (typeof OVERLAY_STATES)[number];

export function overlayState(a: {
  restrictedReason: string | null;
  restrictedReleasedAt: Date | string | null;
  locationStatus: LocationStatus;
  locationExceptionAccepted: boolean;
  hasPosition: boolean;
  accuracyKnown: boolean;
}): OverlayState {
  if (a.restrictedReason && !a.restrictedReleasedAt) return 'restricted_review';
  if (a.locationExceptionAccepted || a.locationStatus === 'ok') return 'synced';
  if (a.locationStatus === 'out_of_range') return 'out_of_range';
  if (a.locationStatus === 'poor_accuracy') return a.accuracyKnown ? 'poor_accuracy' : 'accuracy_unknown';
  if (!a.hasPosition) return 'no_fix';
  if (a.locationStatus === 'missing') return 'no_site_pin';
  return a.locationStatus === 'permission_denied' ? 'no_fix' : a.locationStatus;
}

/** Plain-language reason for a location result (C14 small text under "Not recorded"). */
export function locationReason(status: LocationStatus, policy: { maxFixAgeS: number | null }): string | null {
  switch (status) {
    case 'permission_denied':
      return 'Location permission denied';
    case 'precise_off':
      return 'Precise location turned off';
    case 'missing':
      return 'No location fix at capture';
    case 'mock_location':
      return 'The device reported a simulated location';
    case 'stale':
      return policy.maxFixAgeS ? `Fix older than ${policy.maxFixAgeS} s` : 'Fix too old';
    default:
      return null;
  }
}

/**
 * Offline conflicts (field-app-1 §0.8): the first reason in precedence order, or null. A capture that
 * arrives in conflict is kept for restricted review, never merged silently and never discarded (BRD p9).
 */
export function conflictReason(input: {
  capturedJobVersion?: number | null;
  jobMaterialVersion: number;
  stillAssigned: boolean;
  capturedTemplateVersionId?: string | null;
  taskTemplateVersionId: string;
  taskClosed: boolean;
}): AttemptConflictReason | null {
  if (input.capturedJobVersion !== null && input.capturedJobVersion !== undefined && input.capturedJobVersion !== input.jobMaterialVersion) return 'job_version_changed';
  if (!input.stillAssigned) return 'assignment_removed';
  if (input.capturedTemplateVersionId && input.capturedTemplateVersionId !== input.taskTemplateVersionId) return 'template_changed';
  if (input.taskClosed) return 'task_closed';
  return null;
}

/** Serial text used for matching: surrounding and inner whitespace removed, upper case. The original text is kept as captured. */
export function normaliseSerial(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

/**
 * Advisory catalogue pattern check (BRD p8; never blocks capture). A pattern that is not a valid
 * regular expression is treated as absent rather than failing the capture.
 */
export function serialFormatCheck(serial: string, pattern: string | null | undefined): { check: SerialFormatCheck; applied: string | null } {
  if (!pattern || !pattern.trim()) return { check: 'no_pattern', applied: null };
  let re: RegExp;
  try {
    re = new RegExp(pattern);
  } catch {
    return { check: 'no_pattern', applied: null };
  }
  return { check: re.test(serial.trim()) ? 'matched' : 'mismatch', applied: pattern.slice(0, 200) };
}

/** "01 / original", "02 / resubmission" (C14 attempt key). */
export function attemptLabel(attemptNo: number, kind: string): string {
  return `${String(attemptNo).padStart(2, '0')} / ${kind === 'resubmission' ? 'resubmission' : 'original'}`;
}

/** Viewer title (C14): the task's viewer title, numbered by slot when the task has several units ("Battery module 05"). */
export function viewerTitle(def: { viewerTitle: string | null; label: string }, slot: { slotNo: number; label: string | null }, requiredQuantity: number): string {
  const base = def.viewerTitle?.trim() || def.label;
  if (requiredQuantity > 1) return def.viewerTitle?.trim() ? `${base} ${String(slot.slotNo).padStart(2, '0')}` : `${base} • ${slot.label ?? String(slot.slotNo).padStart(2, '0')}`;
  return base;
}

/** Gallery caption (C13): the template caption, or the slot label for multi-unit tasks, with the serial appended for label scans. */
export function galleryCaption(def: { galleryCaption: string | null; viewerTitle: string | null; label: string }, slot: { label: string | null }, requiredQuantity: number, serial: string | null): string {
  const base = requiredQuantity > 1 && slot.label ? slot.label : def.galleryCaption?.trim() || def.viewerTitle?.trim() || def.label;
  return serial ? `${base} • ${serial}` : base;
}

/** "In-app camera" / "Barcode scan frame" / "Authorised recovery" (C14 capture method). */
export const CAPTURE_METHOD_LABELS: Record<string, string> = {
  in_app_camera: 'In-app camera',
  scanner: 'Barcode scan frame',
  recovery_upload: 'Authorised recovery',
};

/** Reasons a capture is held for restricted review, as shown to reviewers. */
export const RESTRICTED_REASON_LABELS: Record<string, string> = {
  job_version_changed: 'Captured while the job details changed offline',
  assignment_removed: 'Captured after the task was reassigned',
  template_changed: 'Captured against an earlier checklist version',
  task_closed: 'Received after the task or stage was closed',
  recovery_upload: 'Authorised recovery upload from a revoked device',
  external_duplicate: 'The serial may already be registered elsewhere',
};
