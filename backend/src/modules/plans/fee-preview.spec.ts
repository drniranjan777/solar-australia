import { addDaysIso, auDate, previewFee } from './fee-preview';

describe('previewFee', () => {
  // The BRD worked example is used only as a test fixture (BRD p11, T10): 65 PV + 154 battery at 40¢.
  it('reproduces 219 STCs at 40¢ = A$87.60 with no included units', () => {
    const r = previewFee({ pvUnits: 65, batteryUnits: 154, pvRateCents: 40, batteryRateCents: 40, includedUnits: 0, allocation: 'pv_first' });
    expect(r.totalUnits).toBe(219);
    expect(r.pvAmountCents).toBe(2600);
    expect(r.batteryAmountCents).toBe(6160);
    expect(r.totalCents).toBe(8760);
    expect(r.includedApplied).toBe(0);
    expect(r.includedValueCents).toBe(0);
  });

  it('applies included units to PV first, then battery', () => {
    const r = previewFee({ pvUnits: 65, batteryUnits: 154, pvRateCents: 40, batteryRateCents: 35, includedUnits: 100, allocation: 'pv_first' });
    expect(r.includedPvUnits).toBe(65);
    expect(r.includedBatteryUnits).toBe(35);
    expect(r.billablePvUnits).toBe(0);
    expect(r.billableBatteryUnits).toBe(119);
    expect(r.totalCents).toBe(119 * 35);
    expect(r.includedValueCents).toBe(65 * 40 + 35 * 35);
  });

  it('applies included units to battery first when configured', () => {
    const r = previewFee({ pvUnits: 10, batteryUnits: 5, pvRateCents: 40, batteryRateCents: 40, includedUnits: 8, allocation: 'battery_first' });
    expect(r.includedBatteryUnits).toBe(5);
    expect(r.includedPvUnits).toBe(3);
    expect(r.billablePvUnits).toBe(7);
  });

  it('caps included units at the quantity being billed', () => {
    const r = previewFee({ pvUnits: 1, batteryUnits: 1, pvRateCents: 40, batteryRateCents: 40, includedUnits: 1000, allocation: 'pv_first' });
    expect(r.includedApplied).toBe(2);
    expect(r.totalCents).toBe(0);
  });

  it('rejects fractional or negative inputs', () => {
    expect(() => previewFee({ pvUnits: 1, batteryUnits: 1, pvRateCents: 40.5, batteryRateCents: 40, includedUnits: 0, allocation: 'pv_first' })).toThrow(RangeError);
    expect(() => previewFee({ pvUnits: -1, batteryUnits: 1, pvRateCents: 40, batteryRateCents: 40, includedUnits: 0, allocation: 'pv_first' })).toThrow(RangeError);
  });
});

describe('date helpers', () => {
  it('adds days across month and year ends', () => {
    expect(addDaysIso('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDaysIso('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('formats input dates day first', () => {
    expect(auDate('2027-01-01')).toBe('01/01/2027');
  });
});
