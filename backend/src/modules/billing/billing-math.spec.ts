import { addMonthsIso, checkoutAmounts, computeTax, creditsCover, deltaFigures, quoteFigures, taxConfigured, TaxNotConfiguredError } from './billing-math';

const NO_TAX = { policy: 'to_be_confirmed' as const, rateBp: null };

describe('billing math', () => {
  it('reproduces the BRD worked example (T10 fixture): 65 PV + 154 battery at 40c = A$87.60, no tax line', () => {
    const q = quoteFigures({
      pvUnits: 65,
      batteryUnits: 154,
      pvRateCents: 40,
      batteryRateCents: 40,
      includedRemaining: 0,
      includedAllocation: 'pv_first',
      availableCredits: 0,
      creditsAllocation: 'higher_rate_first',
      tax: NO_TAX,
    });
    expect(q.pvAmountCents).toBe(2600);
    expect(q.batteryAmountCents).toBe(6160);
    expect(q.feeCents).toBe(8760);
    expect(q.taxCents).toBe(0);
    expect(q.totalCents).toBe(8760);
    expect(q.creditsApplied).toBe(0);
  });

  it('applies included units first, then values credits (80 credits → A$32.00 off, payable A$55.60)', () => {
    const q = quoteFigures({
      pvUnits: 65,
      batteryUnits: 154,
      pvRateCents: 40,
      batteryRateCents: 40,
      includedRemaining: 0,
      includedAllocation: 'pv_first',
      availableCredits: 80,
      creditsAllocation: 'higher_rate_first',
      tax: NO_TAX,
    });
    expect(q.creditsApplied).toBe(80);
    expect(q.creditsValueCents).toBe(3200);
    const pay = checkoutAmounts(q, 'credits', NO_TAX);
    expect(pay.totalCents).toBe(5560);
    expect(pay.creditsUnits).toBe(80);
    expect(checkoutAmounts(q, 'hosted', NO_TAX).totalCents).toBe(8760);

    const allowance = quoteFigures({ ...baseInput(), includedRemaining: 100 });
    expect(allowance.allowanceUnits).toBe(100);
    expect(allowance.chargeablePvUnits).toBe(0);
    expect(allowance.chargeableBatteryUnits).toBe(119);
    expect(allowance.includedValueCents).toBe(4000);
    expect(allowance.feeCents).toBe(4760);
  });

  it('covers the higher-rate component first unless configured otherwise', () => {
    const input = { chargeablePvUnits: 10, chargeableBatteryUnits: 10, pvRateCents: 40, batteryRateCents: 45, availableCredits: 12 };
    expect(creditsCover(input, 'higher_rate_first')).toEqual({ units: 12, pvUnits: 2, batteryUnits: 10, valueCents: 2 * 40 + 10 * 45 });
    expect(creditsCover(input, 'pv_first')).toEqual({ units: 12, pvUnits: 10, batteryUnits: 2, valueCents: 10 * 40 + 2 * 45 });
    expect(creditsCover({ ...input, availableCredits: 0 }, 'battery_first').units).toBe(0);
  });

  it('adds tax only when a policy with a rate is configured', () => {
    expect(computeTax({ policy: 'gst_exclusive', rateBp: 1000 }, 8760)).toEqual({ taxCents: 876, totalCents: 9636 });
    expect(computeTax({ policy: 'gst_inclusive', rateBp: 1000 }, 8760)).toEqual({ taxCents: 796, totalCents: 8760 });
    expect(computeTax({ policy: 'gst_free', rateBp: null }, 8760)).toEqual({ taxCents: 0, totalCents: 8760 });
    expect(taxConfigured({ policy: 'gst_exclusive', rateBp: null })).toBe(false);
    expect(() => computeTax({ policy: 'gst_exclusive', rateBp: null }, 100)).toThrow(TaxNotConfiguredError);
  });

  it('charges only the increase of a changed job, or credits a reduction at the paid rates (BRD-p12-20)', () => {
    const up = deltaFigures({ newPvUnits: 70, newBatteryUnits: 154, paidPvUnits: 65, paidBatteryUnits: 154, paidPvRateCents: 40, paidBatteryRateCents: 40 });
    expect(up).toMatchObject({ pvUnits: 5, batteryUnits: 0, totalUnits: 5, priorPaidUnits: 219, creditUnits: 0, creditValueCents: 0 });
    const down = deltaFigures({ newPvUnits: 60, newBatteryUnits: 150, paidPvUnits: 65, paidBatteryUnits: 154, paidPvRateCents: 40, paidBatteryRateCents: 45 });
    expect(down).toMatchObject({ totalUnits: 0, creditUnits: 9, creditValueCents: 5 * 40 + 4 * 45 });
    const mixed = deltaFigures({ newPvUnits: 70, newBatteryUnits: 150, paidPvUnits: 65, paidBatteryUnits: 154, paidPvRateCents: 40, paidBatteryRateCents: 40 });
    expect(mixed).toMatchObject({ totalUnits: 5, creditUnits: 0, uncreditedReductionUnits: 4 });
    const same = deltaFigures({ newPvUnits: 65, newBatteryUnits: 154, paidPvUnits: 65, paidBatteryUnits: 154, paidPvRateCents: 40, paidBatteryRateCents: 40 });
    expect(same).toMatchObject({ totalUnits: 0, creditUnits: 0 });
  });

  it('rejects fractional units and adds calendar months', () => {
    expect(() => quoteFigures({ ...baseInput(), pvUnits: 1.5 })).toThrow(RangeError);
    expect(addMonthsIso('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsIso('2026-12-20', 12)).toBe('2027-12-20');
  });
});

function baseInput() {
  return {
    pvUnits: 65,
    batteryUnits: 154,
    pvRateCents: 40,
    batteryRateCents: 40,
    includedRemaining: 0,
    includedAllocation: 'pv_first' as const,
    availableCredits: 0,
    creditsAllocation: 'higher_rate_first' as const,
    tax: NO_TAX,
  };
}
