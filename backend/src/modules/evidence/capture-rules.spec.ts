import {
  attemptLabel,
  captureFlags,
  conflictReason,
  evaluateLocation,
  galleryCaption,
  locationReason,
  normaliseSerial,
  overlayState,
  serialFormatCheck,
  viewerTitle,
} from './capture-rules';

const SITE = { lat: -37.9091, lng: 144.9924 };
const POLICY = { radiusM: 50, accuracyLimitM: 20, maxFixAgeS: 30 };
/** About 11 m north of the site. */
const NEAR = { lat: -37.909, lng: 144.9924, accuracyM: 6, fixAgeS: 2 };
/** About 1.1 km north. */
const FAR = { lat: -37.8991, lng: 144.9924, accuracyM: 6, fixAgeS: 2 };

describe('evaluateLocation', () => {
  it('passes a precise fix inside the radius and keeps the unrounded distance', () => {
    const r = evaluateLocation(NEAR, SITE, POLICY);
    expect(r.status).toBe('ok');
    expect(r.withinRadius).toBe(true);
    expect(r.distanceM).toBeGreaterThan(10);
    expect(r.distanceM).toBeLessThan(12);
    expect(Number.isInteger(r.distanceM)).toBe(false);
  });

  it('distinguishes out of range from poor accuracy and never substitutes the site pin', () => {
    expect(evaluateLocation(FAR, SITE, POLICY).status).toBe('out_of_range');
    expect(evaluateLocation({ ...NEAR, accuracyM: 35 }, SITE, POLICY)).toMatchObject({ status: 'poor_accuracy', accuracyWithinLimit: false });
    expect(evaluateLocation({ ...NEAR, accuracyM: null }, SITE, POLICY)).toMatchObject({ status: 'poor_accuracy', accuracyWithinLimit: null, withinRadius: true });
    expect(evaluateLocation(null, SITE, POLICY)).toEqual({ status: 'missing', distanceM: null, withinRadius: null, accuracyWithinLimit: null });
  });

  it('applies the documented precedence', () => {
    expect(evaluateLocation(NEAR, SITE, POLICY, 'denied').status).toBe('permission_denied');
    expect(evaluateLocation(NEAR, SITE, POLICY, 'precise_off').status).toBe('precise_off');
    expect(evaluateLocation({ ...FAR, mock: true }, SITE, POLICY).status).toBe('mock_location');
    expect(evaluateLocation({ ...FAR, fixAgeS: 90 }, SITE, POLICY).status).toBe('stale');
    expect(evaluateLocation({ ...FAR, accuracyM: 80 }, SITE, POLICY).status).toBe('poor_accuracy');
  });

  it('reports a missing result without a confirmed site pin', () => {
    expect(evaluateLocation(NEAR, null, POLICY)).toMatchObject({ status: 'missing', distanceM: null, accuracyWithinLimit: true });
  });

  it('uses the policy it is given rather than fixed values', () => {
    expect(evaluateLocation(FAR, SITE, { ...POLICY, radiusM: 2000 }).status).toBe('ok');
  });
});

describe('captureFlags', () => {
  const base = {
    clockDriftToleranceS: 120,
    deviceCapturedAt: new Date('2026-12-19T01:00:00Z'),
    serverReceivedAt: new Date('2026-12-19T01:05:00Z'),
    serverDistanceM: 10,
    distanceMismatchM: 5,
    imageReused: false,
    kind: 'photo',
  };
  it('flags clock drift, distance mismatch and reuse as advisory findings', () => {
    expect(captureFlags(base)).toEqual([]);
    expect(captureFlags({ ...base, clockDriftS: -300 })).toContain('clock_drift');
    expect(captureFlags({ ...base, deviceCapturedAt: new Date('2026-12-19T01:10:00Z') })).toContain('clock_drift');
    expect(captureFlags({ ...base, deviceDistanceM: 30 })).toContain('distance_mismatch');
    expect(captureFlags({ ...base, deviceDistanceM: 12 })).not.toContain('distance_mismatch');
    expect(captureFlags({ ...base, imageReused: true })).toContain('image_reused');
    expect(captureFlags({ ...base, kind: 'selfie', advisory: { faceDetected: false } })).toContain('face_not_detected');
    expect(captureFlags({ ...base, kind: 'label', advisory: { labelReadable: false } })).toContain('label_unreadable');
  });
});

describe('overlayState', () => {
  const asset = { restrictedReason: null, restrictedReleasedAt: null, locationStatus: 'ok' as const, locationExceptionAccepted: false, hasPosition: true, accuracyKnown: true };
  it('follows the C13 priority', () => {
    expect(overlayState({ ...asset, restrictedReason: 'task_closed', locationStatus: 'out_of_range' })).toBe('restricted_review');
    expect(overlayState({ ...asset, restrictedReason: 'task_closed', restrictedReleasedAt: new Date() })).toBe('synced');
    expect(overlayState({ ...asset, locationStatus: 'out_of_range' })).toBe('out_of_range');
    expect(overlayState({ ...asset, locationStatus: 'poor_accuracy' })).toBe('poor_accuracy');
    expect(overlayState({ ...asset, locationStatus: 'missing', hasPosition: false })).toBe('no_fix');
    expect(overlayState({ ...asset, locationStatus: 'permission_denied', hasPosition: false })).toBe('no_fix');
    expect(overlayState({ ...asset, locationStatus: 'out_of_range', locationExceptionAccepted: true })).toBe('synced');
    expect(overlayState(asset)).toBe('synced');
  });
  it('names only what is known about the position', () => {
    expect(overlayState({ ...asset, locationStatus: 'poor_accuracy', accuracyKnown: false })).toBe('accuracy_unknown');
    expect(overlayState({ ...asset, locationStatus: 'stale' })).toBe('stale');
    expect(overlayState({ ...asset, locationStatus: 'mock_location' })).toBe('mock_location');
    expect(overlayState({ ...asset, locationStatus: 'precise_off' })).toBe('precise_off');
    expect(overlayState({ ...asset, locationStatus: 'missing' })).toBe('no_site_pin');
  });
  it('explains missing locations in plain words', () => {
    expect(locationReason('permission_denied', { maxFixAgeS: 30 })).toBe('Location permission denied');
    expect(locationReason('stale', { maxFixAgeS: 30 })).toBe('Fix older than 30 s');
    expect(locationReason('ok', { maxFixAgeS: 30 })).toBeNull();
  });
});

describe('conflictReason', () => {
  const base = { capturedJobVersion: 3, jobMaterialVersion: 3, stillAssigned: true, capturedTemplateVersionId: 't1', taskTemplateVersionId: 't1', taskClosed: false };
  it('returns the first conflict in precedence order', () => {
    expect(conflictReason(base)).toBeNull();
    expect(conflictReason({ ...base, jobMaterialVersion: 4, stillAssigned: false })).toBe('job_version_changed');
    expect(conflictReason({ ...base, stillAssigned: false, taskClosed: true })).toBe('assignment_removed');
    expect(conflictReason({ ...base, capturedTemplateVersionId: 't0' })).toBe('template_changed');
    expect(conflictReason({ ...base, taskClosed: true })).toBe('task_closed');
    expect(conflictReason({ ...base, capturedJobVersion: null })).toBeNull();
  });
});

describe('serials', () => {
  it('normalises for matching only', () => {
    expect(normaliseSerial(' bt5 kx 9831 ')).toBe('BT5KX9831');
  });
  it('checks the catalogue pattern as advice', () => {
    expect(serialFormatCheck('BT5KX9831', '^BT5[A-Z]{2}\\d{4}$')).toEqual({ check: 'matched', applied: '^BT5[A-Z]{2}\\d{4}$' });
    expect(serialFormatCheck('XX', '^BT5')).toMatchObject({ check: 'mismatch' });
    expect(serialFormatCheck('XX', null)).toEqual({ check: 'no_pattern', applied: null });
    expect(serialFormatCheck('XX', '(')).toEqual({ check: 'no_pattern', applied: null });
  });
});

describe('labels', () => {
  it('formats attempts, titles and captions', () => {
    expect(attemptLabel(1, 'original')).toBe('01 / original');
    expect(attemptLabel(2, 'resubmission')).toBe('02 / resubmission');
    expect(viewerTitle({ viewerTitle: 'Battery module', label: 'Battery serials' }, { slotNo: 5, label: 'Module 05' }, 8)).toBe('Battery module 05');
    expect(viewerTitle({ viewerTitle: null, label: 'Meter box' }, { slotNo: 1, label: null }, 1)).toBe('Meter box');
    expect(galleryCaption({ galleryCaption: 'Panel label', viewerTitle: null, label: 'Panel serials' }, { label: 'Panel 03' }, 20, 'JA123')).toBe('Panel 03 • JA123');
    expect(galleryCaption({ galleryCaption: 'Meter box', viewerTitle: null, label: 'Meter' }, { label: null }, 1, null)).toBe('Meter box');
  });
});
