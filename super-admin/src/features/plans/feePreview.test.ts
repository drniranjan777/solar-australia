import { describe, expect, it } from 'vitest';
import { parseRate, previewFee, rateText } from './feePreview';

describe('previewFee (mirror of the backend calculation)', () => {
  it('matches the BRD worked example used as a fixture: 219 STCs at 40c = A$87.60', () => {
    const r = previewFee({ pvUnits: 65, batteryUnits: 154, pvRateCents: 40, batteryRateCents: 40, includedUnits: 0, allocation: 'pv_first' });
    expect(r).toMatchObject({ totalUnits: 219, pvFeeCents: 2600, batteryFeeCents: 6160, totalCents: 8760 });
  });

  it('applies included units PV first or battery first', () => {
    const pvFirst = previewFee({ pvUnits: 65, batteryUnits: 154, pvRateCents: 40, batteryRateCents: 35, includedUnits: 100, allocation: 'pv_first' });
    expect(pvFirst).toMatchObject({ billablePvUnits: 0, billableBatteryUnits: 119, totalCents: 119 * 35 });
    const batteryFirst = previewFee({ pvUnits: 65, batteryUnits: 154, pvRateCents: 40, batteryRateCents: 35, includedUnits: 100, allocation: 'battery_first' });
    expect(batteryFirst).toMatchObject({ billablePvUnits: 65, billableBatteryUnits: 54, totalCents: 65 * 40 + 54 * 35 });
    const capped = previewFee({ pvUnits: 1, batteryUnits: 1, pvRateCents: 40, batteryRateCents: 40, includedUnits: 10, allocation: 'pv_first' });
    expect(capped).toMatchObject({ includedApplied: 2, totalCents: 0 });
  });

  it('rejects fractional input', () => {
    expect(() => previewFee({ pvUnits: 1, batteryUnits: 0, pvRateCents: 40.5, batteryRateCents: 0, includedUnits: 0, allocation: 'pv_first' })).toThrow(RangeError);
  });
});

describe('parseRate', () => {
  it('parses whole cents and AUD with at most two decimals', () => {
    expect(parseRate('40', 'cents')).toEqual({ ok: true, cents: 40 });
    expect(parseRate('0.40', 'aud')).toEqual({ ok: true, cents: 40 });
    expect(parseRate('A$1,000.00', 'aud')).toEqual({ ok: true, cents: 100000 });
    expect(parseRate('', 'cents')).toBeNull();
  });

  it('rejects fractional cents, negatives and too-large values', () => {
    expect(parseRate('40.5', 'cents')).toMatchObject({ ok: false, message: expect.stringMatching(/whole number of cents/) });
    expect(parseRate('0.405', 'aud')).toMatchObject({ ok: false, message: 'Fractional cents are not allowed.' });
    expect(parseRate('-1', 'cents')).toMatchObject({ ok: false, message: "Rate can't be negative." });
    expect(parseRate('100001', 'cents')).toMatchObject({ ok: false });
  });

  it('echoes cents in either unit', () => {
    expect(rateText(40, 'cents')).toBe('40');
    expect(rateText(40, 'aud')).toBe('0.40');
    expect(rateText(null, 'aud')).toBe('');
  });
});
