import { AU_STATES } from '../../common/validation/au';
import { AU_STATE_NAMES, AU_TIMEZONES, channelSummary, imageKind, rollupIntegration, STATE_DEFAULT_TIMEZONES } from './company-settings.constants';
import { formatOfficeAddress } from './company-settings.service';

describe('company settings helpers', () => {
  it('names every state and maps it to an offered time zone', () => {
    for (const s of AU_STATES) {
      expect(AU_STATE_NAMES[s]).toBeTruthy();
      expect(AU_TIMEZONES).toContain(STATE_DEFAULT_TIMEZONES[s]);
    }
  });

  it('summarises channels in Australian English', () => {
    expect(channelSummary(['push', 'email'])).toBe('Push and email');
    expect(channelSummary(['email'])).toBe('Email');
    expect(channelSummary(['push', 'email', 'sms'])).toBe('Push, email and SMS');
    expect(channelSummary([])).toBe('No channels');
  });

  it('rolls integration rows up to one company status', () => {
    expect(rollupIntegration([], 2)).toBe('not_connected');
    expect(rollupIntegration([{ status: 'connected', health: 'healthy' }, { status: 'connected', health: 'unknown' }], 2)).toBe('connected');
    expect(rollupIntegration([{ status: 'connected', health: 'healthy' }], 2)).toBe('degraded');
    expect(rollupIntegration([{ status: 'connected', health: 'degraded' }], 1)).toBe('degraded');
    expect(rollupIntegration([{ status: 'error', health: 'unknown' }, { status: 'connected', health: 'healthy' }], 2)).toBe('outage');
    expect(rollupIntegration([{ status: 'connected', health: 'outage' }], 1)).toBe('outage');
    expect(rollupIntegration([{ status: 'untested', health: 'unknown' }], 1)).toBe('not_connected');
  });

  it('recognises PNG and JPEG by their bytes only', () => {
    expect(imageKind(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('png');
    expect(imageKind(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(imageKind(Buffer.from('GIF89a'))).toBeNull();
  });

  it('formats the office address', () => {
    expect(formatOfficeAddress({ addressLine: '30 Bay Road', suburb: 'Brighton', state: 'VIC', postcode: '3186' })).toBe('30 Bay Road, Brighton VIC 3186');
    expect(formatOfficeAddress({ addressLine: null, suburb: null, state: 'VIC', postcode: null })).toBeNull();
  });
});
