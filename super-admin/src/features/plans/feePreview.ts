/**
 * Client mirror of backend/src/modules/plans/fee-preview.ts (S06 dark panel): integer cents only.
 * Included units reduce PV first or battery first per the platform setting billing.includedUnitsAllocation.
 */
import type { IncludedUnitsAllocation } from './api';

export interface FeePreviewInput {
  pvUnits: number;
  batteryUnits: number;
  pvRateCents: number;
  batteryRateCents: number;
  includedUnits: number;
  allocation: IncludedUnitsAllocation;
}

export interface FeePreviewResult {
  totalUnits: number;
  includedApplied: number;
  billablePvUnits: number;
  billableBatteryUnits: number;
  pvFeeCents: number;
  batteryFeeCents: number;
  totalCents: number;
}

function whole(name: string, n: number): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${name} must be a whole number of at least 0`);
  return n;
}

export function previewFee(input: FeePreviewInput): FeePreviewResult {
  const pv = whole('pvUnits', input.pvUnits);
  const battery = whole('batteryUnits', input.batteryUnits);
  const pvRate = whole('pvRateCents', input.pvRateCents);
  const batteryRate = whole('batteryRateCents', input.batteryRateCents);
  const included = whole('includedUnits', input.includedUnits);
  const totalUnits = pv + battery;
  const includedApplied = Math.min(included, totalUnits);
  let includedPv: number;
  let includedBattery: number;
  if (input.allocation === 'battery_first') {
    includedBattery = Math.min(includedApplied, battery);
    includedPv = includedApplied - includedBattery;
  } else {
    includedPv = Math.min(includedApplied, pv);
    includedBattery = includedApplied - includedPv;
  }
  const billablePvUnits = pv - includedPv;
  const billableBatteryUnits = battery - includedBattery;
  const pvFeeCents = billablePvUnits * pvRate;
  const batteryFeeCents = billableBatteryUnits * batteryRate;
  return { totalUnits, includedApplied, billablePvUnits, billableBatteryUnits, pvFeeCents, batteryFeeCents, totalCents: pvFeeCents + batteryFeeCents };
}

export type RateParse = { ok: true; cents: number } | { ok: false; message: string };

/**
 * A rate typed in cents ("40") or AUD ("0.40") to whole cents (BRD p5: whole cents, never fractional;
 * non-negative; at most A$1,000.00).
 */
export function parseRate(text: string, unit: 'cents' | 'aud'): RateParse | null {
  const value = text.trim().replace(/^A\$/i, '').replace(/,/g, '');
  if (value === '') return null;
  if (/^[-−]/.test(value)) return { ok: false, message: "Rate can't be negative." };
  if (unit === 'cents') {
    if (!/^\d+$/.test(value)) return { ok: false, message: 'Enter a whole number of cents. Fractional cents are not allowed.' };
    const cents = Number(value);
    if (cents > 100_000) return { ok: false, message: 'Enter at most 100,000 cents (A$1,000.00).' };
    return { ok: true, cents };
  }
  const match = /^(\d*)(?:\.(\d*))?$/.exec(value);
  if (!match || (match[1] === '' && !match[2])) return { ok: false, message: 'Enter an amount such as 0.40.' };
  const fraction = match[2] ?? '';
  if (fraction.length > 2 && /[1-9]/.test(fraction.slice(2))) return { ok: false, message: 'Fractional cents are not allowed.' };
  const cents = Number(match[1] || '0') * 100 + Number((fraction + '00').slice(0, 2));
  if (cents > 100_000) return { ok: false, message: 'Enter at most A$1,000.00.' };
  return { ok: true, cents };
}

/** Whole cents shown in the chosen entry unit ("40" or "0.40"). */
export function rateText(cents: number | null, unit: 'cents' | 'aud'): string {
  if (cents === null) return '';
  return unit === 'cents' ? String(cents) : (cents / 100).toFixed(2);
}
