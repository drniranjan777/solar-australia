/**
 * Pure credit-balance arithmetic (integer service units only). Every ledger posting moves units between
 * the three buckets of company_credit_balances (available, reserved, used); no bucket may go below zero
 * (BRD p12 "balances never negative").
 */

export interface CreditBuckets {
  availableUnits: number;
  reservedUnits: number;
  usedUnits: number;
}

export interface CreditDeltas {
  availableDelta: number;
  reservedDelta: number;
  usedDelta: number;
}

export type ApplyResult = { ok: true; after: CreditBuckets } | { ok: false; bucket: keyof CreditBuckets; shortBy: number; after: CreditBuckets };

function assertWhole(name: string, n: number): void {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${name} must be a whole number of units`);
}

/** Applies deltas to a balance; reports the first bucket that would go negative. */
export function applyDeltas(before: CreditBuckets, d: CreditDeltas): ApplyResult {
  assertWhole('availableDelta', d.availableDelta);
  assertWhole('reservedDelta', d.reservedDelta);
  assertWhole('usedDelta', d.usedDelta);
  const after: CreditBuckets = {
    availableUnits: before.availableUnits + d.availableDelta,
    reservedUnits: before.reservedUnits + d.reservedDelta,
    usedUnits: before.usedUnits + d.usedDelta,
  };
  for (const bucket of ['availableUnits', 'reservedUnits', 'usedUnits'] as const) {
    if (after[bucket] < 0) return { ok: false, bucket, shortBy: -after[bucket], after };
  }
  return { ok: true, after };
}

/** Deltas for the standard movements. `units` is always a positive whole number. */
export const movements = {
  /** Purchase, grant, allowance or opening balance: new available units. */
  credit: (units: number): CreditDeltas => ({ availableDelta: units, reservedDelta: 0, usedDelta: 0 }),
  /** Expiry or a negative adjustment: available units removed. */
  debit: (units: number): CreditDeltas => ({ availableDelta: -units, reservedDelta: 0, usedDelta: 0 }),
  /** Checkout hold: available → reserved. */
  hold: (units: number): CreditDeltas => ({ availableDelta: -units, reservedDelta: units, usedDelta: 0 }),
  /** Hold released after failure, cancellation or expiry: reserved → available. */
  release: (units: number): CreditDeltas => ({ availableDelta: units, reservedDelta: -units, usedDelta: 0 }),
  /** Hold consumed on verified payment success: reserved → used. */
  consume: (units: number): CreditDeltas => ({ availableDelta: 0, reservedDelta: -units, usedDelta: units }),
  /** Statement-only row (card-settled units): no balance change. */
  none: (): CreditDeltas => ({ availableDelta: 0, reservedDelta: 0, usedDelta: 0 }),
};

export function positiveUnits(units: number): void {
  if (!Number.isSafeInteger(units) || units <= 0) throw new RangeError('units must be a positive whole number');
}
