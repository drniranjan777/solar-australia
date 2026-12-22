import { describe, expect, it } from 'vitest';
import { presetRange } from './period';

describe('presetRange', () => {
  const today = '2026-12-19'; // a Saturday
  it('computes the S14 presets', () => {
    expect(presetRange('today', today)).toEqual({ from: today, to: today });
    expect(presetRange('week', today)).toEqual({ from: '2026-12-14', to: '2026-12-20' });
    expect(presetRange('month', today)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetRange('last_month', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(presetRange('financial_year', today)).toEqual({ from: '2026-07-01', to: '2027-06-30' });
    expect(presetRange('financial_year', '2027-03-01')).toEqual({ from: '2026-07-01', to: '2027-06-30' });
    expect(presetRange('last_month', '2027-01-10')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetRange('custom', today)).toBeNull();
  });
});
