import { unitsTimesRate } from '../../common/utils/money';

/**
 * S06 fee preview (BRD p5 unit pricing, p11 worked example; T10): integer cents only.
 *
 *   fee = billable PV × PV rate + billable battery × battery rate
 *
 * Included units reduce billable units in the order given by the platform setting
 * billing.includedUnitsAllocation (default PV first, then battery; proposed, see open questions).
 * The sample quantities come from billing.feePreviewSample; nothing here is a regulatory constant.
 * The Super Admin page mirrors this function (super-admin/src/features/plans/feePreview.ts).
 */
export type IncludedUnitsAllocation = 'pv_first' | 'battery_first';

export interface FeePreviewInput {
  pvUnits: number;
  batteryUnits: number;
  pvRateCents: number;
  batteryRateCents: number;
  includedUnits: number;
  allocation: IncludedUnitsAllocation;
}

export interface FeePreviewResult {
  pvUnits: number;
  batteryUnits: number;
  totalUnits: number;
  pvRateCents: number;
  batteryRateCents: number;
  /** Included units available on the plan version. */
  includedUnits: number;
  /** Included units actually applied (≤ total units). */
  includedApplied: number;
  includedPvUnits: number;
  includedBatteryUnits: number;
  billablePvUnits: number;
  billableBatteryUnits: number;
  /** pvUnits × pvRateCents (S06 "65 PV × 40¢ → A$26.00"). */
  pvAmountCents: number;
  /** batteryUnits × batteryRateCents. */
  batteryAmountCents: number;
  /** Value of the included units applied. */
  includedValueCents: number;
  pvFeeCents: number;
  batteryFeeCents: number;
  /** Fee before any separate tax. */
  totalCents: number;
}

function assertWhole(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a non-negative whole number`);
}

export function previewFee(input: FeePreviewInput): FeePreviewResult {
  const { pvUnits, batteryUnits, pvRateCents, batteryRateCents, includedUnits } = input;
  assertWhole('pvUnits', pvUnits);
  assertWhole('batteryUnits', batteryUnits);
  assertWhole('pvRateCents', pvRateCents);
  assertWhole('batteryRateCents', batteryRateCents);
  assertWhole('includedUnits', includedUnits);

  let remaining = includedUnits;
  const take = (units: number) => {
    const used = Math.min(units, remaining);
    remaining -= used;
    return used;
  };
  let includedPvUnits: number;
  let includedBatteryUnits: number;
  if (input.allocation === 'battery_first') {
    includedBatteryUnits = take(batteryUnits);
    includedPvUnits = take(pvUnits);
  } else {
    includedPvUnits = take(pvUnits);
    includedBatteryUnits = take(batteryUnits);
  }
  const billablePvUnits = pvUnits - includedPvUnits;
  const billableBatteryUnits = batteryUnits - includedBatteryUnits;
  const pvAmountCents = unitsTimesRate(pvUnits, pvRateCents);
  const batteryAmountCents = unitsTimesRate(batteryUnits, batteryRateCents);
  const pvFeeCents = unitsTimesRate(billablePvUnits, pvRateCents);
  const batteryFeeCents = unitsTimesRate(billableBatteryUnits, batteryRateCents);
  const totalCents = pvFeeCents + batteryFeeCents;
  return {
    pvUnits,
    batteryUnits,
    totalUnits: pvUnits + batteryUnits,
    pvRateCents,
    batteryRateCents,
    includedUnits,
    includedApplied: includedPvUnits + includedBatteryUnits,
    includedPvUnits,
    includedBatteryUnits,
    billablePvUnits,
    billableBatteryUnits,
    pvAmountCents,
    batteryAmountCents,
    includedValueCents: pvAmountCents + batteryAmountCents - totalCents,
    pvFeeCents,
    batteryFeeCents,
    totalCents,
  };
}

/** Adds whole days to a calendar date (YYYY-MM-DD) without time-zone shifts. */
export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** "2027-01-01" → "01/01/2027" (spec messages use the input format). */
export function auDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}
