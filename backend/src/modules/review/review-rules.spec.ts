import * as rules from './review-rules';
import {
  countWord,
  defaultDueAt,
  displayStatus,
  independentReviewConflict,
  installationState,
  isFutureDue,
  messageChannels,
  normaliseChannels,
  openItems,
  reasonLabel,
  sodPairs,
  type ReadinessInput,
} from './review-rules';

const ready: ReadinessInput = {
  productVerification: 'passed',
  installationVerification: 'passed',
  serialCounts: { pv: { accepted: 22, received: 22, required: 22 }, inverter: { accepted: 1, received: 1, required: 1 }, battery: { accepted: 0, received: 0, required: 0 } },
  pendingEvidenceTasks: 0,
  gpsExceptions: 0,
  signatures: { signed: 4, required: 4 },
  certificates: 'reviewed',
  holds: 0,
  otherIssues: 0,
  estimateStatus: 'current',
  extensions: [],
};

describe('review rules', () => {
  it('maps issue states to the C40 display statuses', () => {
    expect(displayStatus('correction', 'open')).toBe('waiting_for_assignee');
    expect(displayStatus('correction', 'resubmitted')).toBe('resubmitted');
    expect(displayStatus('hold', 'under_assessment')).toBe('compliance_hold');
    expect(displayStatus('hold', 'resolved')).toBe('closed');
    expect(displayStatus('correction', 'cancelled')).toBe('cancelled');
    expect(displayStatus('correction', 'draft')).toBe('draft');
  });

  it('labels reason codes in Australian English and falls back to the code', () => {
    expect(reasonLabel('low_gps_accuracy')).toBe('Poor GPS accuracy');
    expect(reasonLabel('something_new')).toBe('something new');
    expect(reasonLabel(null)).toBe('');
  });

  it('rounds the default due time up to the next 30 minutes', () => {
    expect(defaultDueAt(new Date('2026-12-17T00:14:00Z'), 3).toISOString()).toBe('2026-12-17T03:30:00.000Z');
    expect(defaultDueAt(new Date('2026-12-17T00:30:00Z'), 3).toISOString()).toBe('2026-12-17T03:30:00.000Z');
    expect(isFutureDue(new Date('2026-12-17T00:00:00Z'), new Date('2026-12-17T00:00:00Z'))).toBe(false);
    expect(isFutureDue(new Date('2026-12-17T00:00:01Z'), new Date('2026-12-17T00:00:00Z'))).toBe(true);
  });

  it('only sends SMS to a verified mobile and email to an address', () => {
    expect(messageChannels(['in_app', 'email', 'sms'], { email: 'a@b.au', mobileVerified: false })).toEqual(['email']);
    expect(messageChannels(['in_app', 'sms'], { email: null, mobileVerified: true })).toEqual(['sms']);
    expect(normaliseChannels(['sms'])).toEqual(['in_app', 'sms']);
    expect(normaliseChannels(undefined)).toEqual(['in_app', 'email']);
  });

  it('is ready only when every gate passes', () => {
    expect(openItems(ready)).toEqual([]);
    const blocked = openItems({ ...ready, serialCounts: { ...ready.serialCounts, battery: { accepted: 5, received: 6, required: 6 } }, holds: 1, estimateStatus: 'unavailable' });
    expect(blocked.map((i) => i.code)).toEqual(['serials_incomplete', 'hold', 'estimate']);
    expect(blocked[0]!.count).toBe(1);
    expect(openItems({ ...ready, extensions: [{ code: 'declaration_version', label: 'Declaration out of date', count: 1 }] }).map((i) => i.code)).toEqual(['declaration_version']);
  });

  it('blocks approval on an estimate calculated with an example rule', () => {
    expect(openItems({ ...ready, estimateExampleOnly: true })).toEqual([{ code: 'estimate', label: 'Estimate uses an example rule', count: 1 }]);
    expect(openItems({ ...ready, estimateStatus: 'invalidated', estimateExampleOnly: true })).toEqual([{ code: 'estimate', label: 'Estimate out of date', count: 1 }]);
  });

  it('derives the installation verification state', () => {
    expect(installationState({ pendingTasks: 0, openIssues: 0 })).toBe('passed');
    expect(installationState({ pendingTasks: 2, openIssues: 0 })).toBe('awaiting_decision');
    expect(installationState({ pendingTasks: 2, openIssues: 1 })).toBe('open_issues');
  });

  it('refuses approval of own work by default and through the separation pairs', () => {
    const pairs = sodPairs({ pairs: [{ first: 'evidence.capture', second: 'jobs.approve' }, { first: 'billing.checkout', second: 'roles.manage' }] });
    expect(pairs).toHaveLength(2);
    expect(independentReviewConflict('jobs.approve', { captured: true, resubmitted: false }, pairs, false)).toBe(true);
    expect(independentReviewConflict('jobs.approve', { captured: false, resubmitted: true }, [], undefined)).toBe(true);
    expect(independentReviewConflict('jobs.approve', { captured: false, resubmitted: true }, [], false)).toBe(false);
    expect(independentReviewConflict('jobs.approve', { captured: false, resubmitted: false }, pairs, true)).toBe(false);
    expect(sodPairs(null)).toEqual([]);
  });

  it('writes small counts as words', () => {
    expect(countWord(5)).toBe('five');
    expect(countWord(22)).toBe('22');
  });
});

describe('review time labels', () => {
  const r = rules;
  it('formats instants in the company time zone', () => {
    const at = new Date('2026-12-17T03:30:00Z');
    expect(r.shortStamp(at, 'Australia/Melbourne')).toBe('17 Dec • 14:30');
    expect(r.longStamp(at, 'Australia/Melbourne')).toBe('17 Dec 2026 • 14:30 AEDT');
    expect(r.timeLabel(at, 'Australia/Melbourne')).toBe('14:30 AEDT');
    expect(r.shortStamp(null, 'Australia/Melbourne')).toBeNull();
  });
  it('labels due days relative to today', () => {
    const now = new Date('2026-12-17T00:00:00Z');
    expect(r.dueLabel(new Date('2026-12-17T03:30:00Z'), now, 'Australia/Melbourne')).toBe('Due today');
    expect(r.dueLabel(new Date('2026-12-18T03:30:00Z'), now, 'Australia/Melbourne')).toBe('Due tomorrow');
    expect(r.dueLabel(new Date('2026-12-20T03:30:00Z'), now, 'Australia/Melbourne')).toBe('Due 20 Dec');
  });
});
