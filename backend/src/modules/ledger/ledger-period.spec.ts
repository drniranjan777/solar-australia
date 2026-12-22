import { addMonthsIso, endOfMonth, resolvePeriod } from './ledger-period';

describe('ledger period', () => {
  it('defaults to the current month', () => {
    expect(resolvePeriod(undefined, undefined, '2026-12-19')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(resolvePeriod(undefined, undefined, '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('completes a single bound with that month', () => {
    expect(resolvePeriod('2026-07-01', undefined, '2026-12-19')).toEqual({ from: '2026-07-01', to: '2026-07-31' });
    expect(resolvePeriod(undefined, '2026-06-30', '2026-12-19')).toEqual({ from: '2026-06-01', to: '2026-06-30' });
  });

  it('accepts up to 24 months and rejects longer, reversed or impossible ranges', () => {
    expect(resolvePeriod('2025-01-01', '2026-12-31', '2026-12-19')).toEqual({ from: '2025-01-01', to: '2026-12-31' });
    expect(() => resolvePeriod('2025-01-01', '2027-01-01', '2026-12-19')).toThrow();
    expect(() => resolvePeriod('2026-12-10', '2026-12-01', '2026-12-19')).toThrow();
    expect(() => resolvePeriod('2026-02-30', undefined, '2026-12-19')).toThrow();
  });

  it('does month arithmetic on calendar dates', () => {
    expect(endOfMonth('2026-02-11')).toBe('2026-02-28');
    expect(addMonthsIso('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsIso('2025-01-01', 24)).toBe('2027-01-01');
  });
});
