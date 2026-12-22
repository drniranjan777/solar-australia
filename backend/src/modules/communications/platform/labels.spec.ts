import { channelsLabel, previewChannelsLabel, renderSenderName, smsParts, timingLabel } from './labels';

describe('communications labels (S17)', () => {
  it('names channel sets in Australian English', () => {
    expect(channelsLabel(['push', 'email'])).toBe('Push and email');
    expect(channelsLabel(['email', 'sms'])).toBe('Email and SMS');
    expect(previewChannelsLabel(['push', 'email'])).toBe('App notification and email');
  });

  it('describes rule timing', () => {
    expect(timingLabel({ triggerKey: 'job_assignment', timing: 'immediate', timingHours: null, remindEveryHours: null, maxReminders: null, daysBefore: null })).toBe('Immediate');
    expect(timingLabel({ triggerKey: 'task_due', timing: 'before_due', timingHours: 2, remindEveryHours: null, maxReminders: null, daysBefore: null })).toBe('2 hours before due');
    expect(timingLabel({ triggerKey: 'plan_expiry_warning', timing: 'before_expiry', timingHours: null, remindEveryHours: null, maxReminders: null, daysBefore: [30, 14, 7] })).toBe('30, 14 and 7 days before expiry');
  });

  it('counts SMS parts for GSM and Unicode text', () => {
    expect(smsParts('a'.repeat(160))).toBe(1);
    expect(smsParts('a'.repeat(161))).toBe(2);
    expect(smsParts('é'.repeat(10) + '✓')).toBe(1);
    expect(smsParts('✓'.repeat(71))).toBe(2);
  });

  it('renders the sender name pattern, falling back to the platform name without a company', () => {
    expect(renderSenderName('{company} via Solara', 'Bayline Solar', 'Solara')).toBe('Bayline Solar via Solara');
    expect(renderSenderName('{company} via Solara', null, 'Solara')).toBe('Solara');
    expect(renderSenderName('Solara notifications', 'Bayline Solar', 'Solara')).toBe('Solara notifications');
  });
});
