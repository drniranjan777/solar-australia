import { applyDeltas, movements, positiveUnits } from './ledger-math';
import { adjustmentStatus, entryTypeLabel, ledgerStatusLabel, paymentStatus, refundStatus, reservationStatus, signedUnits } from './ledger-labels';

describe('ledger math', () => {
  const start = { availableUnits: 80, reservedUnits: 10, usedUnits: 5 };

  it('moves units between buckets', () => {
    expect(applyDeltas(start, movements.hold(30))).toEqual({ ok: true, after: { availableUnits: 50, reservedUnits: 40, usedUnits: 5 } });
    expect(applyDeltas(start, movements.consume(10))).toEqual({ ok: true, after: { availableUnits: 80, reservedUnits: 0, usedUnits: 15 } });
    expect(applyDeltas(start, movements.release(10))).toEqual({ ok: true, after: { availableUnits: 90, reservedUnits: 0, usedUnits: 5 } });
    expect(applyDeltas(start, movements.credit(20)).after.availableUnits).toBe(100);
    expect(applyDeltas(start, movements.none()).after).toEqual(start);
  });

  it('never lets a bucket go negative', () => {
    expect(applyDeltas(start, movements.debit(81))).toMatchObject({ ok: false, bucket: 'availableUnits', shortBy: 1 });
    expect(applyDeltas(start, movements.consume(11))).toMatchObject({ ok: false, bucket: 'reservedUnits', shortBy: 1 });
    expect(applyDeltas(start, movements.debit(80))).toMatchObject({ ok: true });
  });

  it('rejects fractional or non-positive units', () => {
    expect(() => applyDeltas(start, { availableDelta: 0.5, reservedDelta: 0, usedDelta: 0 })).toThrow(RangeError);
    expect(() => positiveUnits(0)).toThrow(RangeError);
    expect(() => positiveUnits(1.5)).toThrow(RangeError);
    expect(() => positiveUnits(3)).not.toThrow();
  });
});

describe('ledger labels', () => {
  it('maps source statuses to read-model statuses', () => {
    expect(paymentStatus('succeeded')).toBe('paid');
    expect(paymentStatus('created')).toBe('pending');
    expect(refundStatus('succeeded')).toBe('refunded');
    expect(refundStatus('processing')).toBe('pending');
    expect(reservationStatus('consumed')).toBe('used');
    expect(reservationStatus('held')).toBe('reserved');
    expect(adjustmentStatus('pending')).toBe('awaiting_approval');
    expect(ledgerStatusLabel('awaiting_approval')).toBe('Awaiting approval');
    expect(entryTypeLabel('usage')).toBe('Credits used');
  });

  it('formats signed units with a true minus sign', () => {
    expect(signedUnits(20)).toBe('+20 units');
    expect(signedUnits(-1200)).toBe('−1,200 units');
    expect(signedUnits(1)).toBe('+1 unit');
  });
});
