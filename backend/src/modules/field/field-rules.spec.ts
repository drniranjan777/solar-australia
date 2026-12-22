import type { LocationEvaluation } from '../evidence/capture-rules';
import {
  checkInAccepted,
  decodeCursor,
  displayPhone,
  encodeCursor,
  evaluateCheckIn,
  fieldStatus,
  groupState,
  handoffRows,
  initials,
  jobTypeLabel,
  offsetMinutes,
  percent,
  requirementState,
  reviewState,
  type CheckInEvaluationInput,
  type TaskFigures,
} from './field-rules';

const ok: LocationEvaluation = { status: 'ok', distanceM: 11.2, withinRadius: true, accuracyWithinLimit: true };

function input(evaluation: LocationEvaluation, over: Partial<CheckInEvaluationInput> = {}): CheckInEvaluationInput {
  return {
    evaluation,
    siteReviewPending: false,
    deviceDistanceM: null,
    distanceMismatchM: 5,
    clockDriftS: 0,
    clockDriftToleranceS: 120,
    deviceAheadS: 0,
    versionChanged: false,
    assignmentRemoved: false,
    ...over,
  };
}

describe('field rules', () => {
  describe('evaluateCheckIn', () => {
    it('accepts an in-range, accurate, fresh fix', () => {
      const r = evaluateCheckIn(input(ok));
      expect(r).toEqual({ status: 'in_range', flags: [] });
      expect(checkInAccepted(r)).toBe(true);
    });

    it('keeps out of radius and poor accuracy distinguishable', () => {
      const far = evaluateCheckIn(input({ status: 'out_of_range', distanceM: 1100, withinRadius: false, accuracyWithinLimit: true }));
      expect(far.status).toBe('out_of_range');
      expect(far.flags).toEqual(['out_of_radius']);
      const blurry = evaluateCheckIn(input({ status: 'poor_accuracy', distanceM: 30, withinRadius: true, accuracyWithinLimit: false }));
      expect(blurry.status).toBe('low_accuracy');
      expect(blurry.flags).toEqual(['low_accuracy']);
      expect(checkInAccepted(far)).toBe(false);
    });

    it('maps stale, missing and permission problems', () => {
      expect(evaluateCheckIn(input({ status: 'stale', distanceM: 4, withinRadius: true, accuracyWithinLimit: true })).status).toBe('stale_fix');
      expect(evaluateCheckIn(input({ status: 'missing', distanceM: null, withinRadius: null, accuracyWithinLimit: null }))).toEqual({ status: 'no_fix', flags: ['no_fix'] });
      expect(evaluateCheckIn(input({ status: 'permission_denied', distanceM: null, withinRadius: null, accuracyWithinLimit: null })).status).toBe('no_fix');
      expect(evaluateCheckIn(input({ status: 'precise_off', distanceM: 40, withinRadius: true, accuracyWithinLimit: false })).status).toBe('low_accuracy');
    });

    it('turns a failing arrival into review_requested when a site review is on the server', () => {
      const r = evaluateCheckIn(input({ status: 'out_of_range', distanceM: 900, withinRadius: false, accuracyWithinLimit: true }, { siteReviewPending: true }));
      expect(r.status).toBe('review_requested');
      expect(r.flags).toEqual(expect.arrayContaining(['out_of_radius', 'site_review_pending']));
      expect(checkInAccepted(r)).toBe(true);
    });

    it('never rescues a mock location', () => {
      const r = evaluateCheckIn(input({ status: 'mock_location', distanceM: 3, withinRadius: true, accuracyWithinLimit: true }, { siteReviewPending: true }));
      expect(r.status).toBe('mock_location');
      expect(checkInAccepted(r)).toBe(false);
    });

    it('flags clock drift, distance mismatch, revision change and removal using the passed thresholds', () => {
      const r = evaluateCheckIn(input(ok, { clockDriftS: 300, deviceDistanceM: 30, versionChanged: true, assignmentRemoved: true }));
      expect(r.status).toBe('in_range');
      expect(r.flags).toEqual(['clock_drift', 'distance_mismatch', 'job_version_changed', 'assignment_removed']);
      expect(checkInAccepted(r)).toBe(false);
      expect(evaluateCheckIn(input(ok, { clockDriftS: 300, clockDriftToleranceS: 600, deviceDistanceM: 14, distanceMismatchM: 5 })).flags).toEqual([]);
      expect(evaluateCheckIn(input(ok, { clockDriftS: null, deviceAheadS: 200 })).flags).toEqual(['clock_drift']);
    });
  });

  describe('requirement and group states', () => {
    const base: TaskFigures = { status: 'not_started', applicability: 'required', required: 2, received: 0, held: 0, openIssue: null, lockedReason: null, stageClosed: false };
    it('applies the precedence', () => {
      expect(requirementState({ ...base, applicability: 'not_required' })).toBe('not_required');
      expect(requirementState({ ...base, openIssue: 'correction', received: 2 })).toBe('attention');
      expect(requirementState({ ...base, openIssue: 'hold' })).toBe('on_hold');
      expect(requirementState({ ...base, received: 2 })).toBe('complete');
      expect(requirementState({ ...base, lockedReason: 'Complete Arrival selfie first' })).toBe('locked');
      expect(requirementState({ ...base, received: 1 })).toBe('in_progress');
      expect(requirementState(base)).toBe('not_started');
    });
    it('rolls groups up', () => {
      expect(groupState([])).toBe('not_required');
      expect(groupState(['complete', 'attention'])).toBe('attention');
      expect(groupState(['complete', 'not_required'])).toBe('complete');
      expect(groupState(['complete', 'not_started'])).toBe('in_progress');
      expect(groupState(['locked', 'not_required'])).toBe('locked');
      expect(groupState(['not_started', 'locked'])).toBe('not_started');
    });
    it('floors percentages and never divides by zero', () => {
      expect(percent(0, 0)).toBe(0);
      expect(percent(2, 3)).toBe(66);
      expect(percent(3, 3)).toBe(100);
    });
  });

  describe('hand-off rows', () => {
    it('groups by handoff group in template order and skips none and zero-required rows', () => {
      const rows = handoffRows([
        { handoffGroup: 'panel_serials', required: 12, received: 13, held: 1, applicable: true, holdReferences: ['HOLD-04'] },
        { handoffGroup: 'installation_stages', required: 1, received: 1, held: 0, applicable: true, holdReferences: [] },
        { handoffGroup: 'installation_stages', required: 1, received: 0, held: 0, applicable: true, holdReferences: [] },
        { handoffGroup: 'none', required: 1, received: 1, held: 0, applicable: true, holdReferences: [] },
        { handoffGroup: 'battery_modules', required: 0, received: 0, held: 0, applicable: true, holdReferences: [] },
      ]);
      expect(rows.map((r) => r.key)).toEqual(['installation_stages', 'panel_serials']);
      expect(rows[0]).toMatchObject({ captured: 1, required: 2 });
      expect(rows[1]).toMatchObject({ captured: 12, required: 12, heldCount: 1, holdReferences: ['HOLD-04'] });
    });
  });

  describe('labels and helpers', () => {
    it('maps job statuses to field chips and review states', () => {
      expect(fieldStatus('assigned')).toMatchObject({ label: 'Ready to start', tone: 'b' });
      expect(fieldStatus('field_submitted').label).toBe('Sent to the office');
      expect(reviewState('field_submitted')).toBe('waiting');
      expect(reviewState('correction')).toBe('changes_requested');
      expect(reviewState('in_progress')).toBe('not_submitted');
    });
    it('round-trips cursors and rejects junk', () => {
      expect(decodeCursor(encodeCursor(40))).toBe(40);
      expect(decodeCursor('not-a-cursor')).toBe(0);
      expect(decodeCursor(undefined)).toBe(0);
    });
    it('formats names, phones, job types and offsets', () => {
      expect(initials('Leo', 'Chen')).toBe('LC');
      expect(displayPhone('+61491570006')).toBe('0491 570 006');
      expect(displayPhone('+61398765432')).toBe('(03) 9876 5432');
      expect(jobTypeLabel('PVB')).toBe('PV + battery');
      expect(offsetMinutes('2026-12-17T08:30:00+11:00')).toBe(660);
      expect(offsetMinutes('2026-12-17T08:30:00-03:30')).toBe(-210);
      expect(offsetMinutes('2026-12-17T08:30:00Z')).toBe(0);
    });
  });
});
