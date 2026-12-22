import { audToCents, formatAud, MoneyError, parseCents, taxCents, unitsTimesRate } from './money';

/**
 * BRD p5 (unit pricing): enter a non-negative amount in cents or AUD, store whole
 * cents, echo both units, reject fractional cents under the pilot policy.
 * BRD p11 / acceptance test T10: 219 units at 40 cents = 8,760 cents = A$87.60.
 */
describe('money', () => {
  describe('audToCents', () => {
    it.each([
      ['0.40', 40],
      ['0.4', 40],
      ['37', 3700],
      ['87.60', 8760],
      ['87.6', 8760],
      ['1,250.5', 125050],
      ['22,450', 2245000],
      ['A$87.60', 8760],
      ['$37', 3700],
      [' A$ 1 250.05 ', 125005],
      ['007.50', 750],
      ['0', 0],
      ['0.00', 0],
    ])('parses %p as %p cents', (input, cents) => {
      expect(audToCents(input)).toBe(cents);
    });

    it('parses numbers that have at most two decimal places', () => {
      expect(audToCents(37)).toBe(3700);
      expect(audToCents(0.4)).toBe(40);
      expect(audToCents(87.6)).toBe(8760);
      expect(audToCents(0)).toBe(0);
    });

    it.each(['0.405', '1.001', '87.605', 'A$0.401'])('rejects the fractional cent in %p (pilot policy)', (input) => {
      expect(() => audToCents(input)).toThrow(MoneyError);
      expect(() => audToCents(input)).toThrow('Enter a non-negative amount with at most two decimal places.');
    });

    it('rejects a floating-point amount carrying a fractional cent instead of rounding it', () => {
      expect(() => audToCents(0.1 + 0.2)).toThrow(MoneyError); // 0.30000000000000004
      expect(() => audToCents(1.005)).toThrow(MoneyError);
    });

    it.each(['-1', '-0.40', '', '   ', 'abc', '.5', '5.', '1e3', '0x10', 'AUD 5', '12.3.4', '€5'])('rejects %p', (input) => {
      expect(() => audToCents(input)).toThrow(MoneyError);
    });

    it.each([-1, -0.4, Number.NaN, Number.POSITIVE_INFINITY, 1e21])('rejects the number %p', (input) => {
      expect(() => audToCents(input)).toThrow(MoneyError);
    });

    it('accepts amounts up to the largest safe number of cents and rejects anything larger', () => {
      expect(audToCents('90071992547409.91')).toBe(Number.MAX_SAFE_INTEGER);
      expect(() => audToCents('90071992547409.92')).toThrow('Amount is too large.');
    });

    it('throws MoneyError, which is a plain Error subclass callers can map to a field error', () => {
      expect.assertions(2);
      try {
        audToCents('0.405');
      } catch (err) {
        expect(err).toBeInstanceOf(MoneyError);
        expect(err).toBeInstanceOf(Error);
      }
    });
  });

  describe('parseCents', () => {
    it('parses whole cents from strings and numbers', () => {
      expect(parseCents('40')).toBe(40);
      expect(parseCents(' 8760 ')).toBe(8760);
      expect(parseCents(40)).toBe(40);
      expect(parseCents('0')).toBe(0);
    });

    it.each(['40.5', '0.5', '-1', '', 'forty', '4e1'])('rejects %p', (input) => {
      expect(() => parseCents(input)).toThrow('Enter a whole number of cents. Fractional cents are not accepted.');
    });

    it('rejects fractional numbers', () => {
      expect(() => parseCents(40.5)).toThrow(MoneyError);
      expect(() => parseCents(-40)).toThrow(MoneyError);
    });

    it('accepts the largest safe number of cents and rejects anything larger', () => {
      expect(parseCents(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
      expect(() => parseCents('9007199254740992')).toThrow('Amount is too large.');
      expect(() => parseCents(Number.MAX_SAFE_INTEGER + 1)).toThrow('Amount is too large.');
    });

    it('echoes the same amount as audToCents for the BRD rate of 40 cents', () => {
      expect(parseCents('40')).toBe(audToCents('0.40'));
    });
  });

  describe('formatAud', () => {
    it.each([
      [8760, 'A$87.60'],
      [0, 'A$0.00'],
      [5, 'A$0.05'],
      [40, 'A$0.40'],
      [100, 'A$1.00'],
      [129600, 'A$1,296.00'],
      [810300, 'A$8,103.00'],
      [2245000, 'A$22,450.00'],
      [123456789, 'A$1,234,567.89'],
    ])('formats %p cents as %p', (cents, text) => {
      expect(formatAud(cents)).toBe(text);
    });

    it('puts the minus sign before the currency prefix', () => {
      expect(formatAud(-1550)).toBe('-A$15.50');
      expect(formatAud(-5)).toBe('-A$0.05');
    });

    it('accepts a different prefix, including none', () => {
      expect(formatAud(8760, { prefix: '$' })).toBe('$87.60');
      expect(formatAud(8760, { prefix: '' })).toBe('87.60');
    });

    it('round-trips with audToCents', () => {
      for (const cents of [0, 1, 40, 8760, 125050, 123456789]) {
        expect(audToCents(formatAud(cents))).toBe(cents);
      }
    });
  });

  describe('unitsTimesRate', () => {
    it('reproduces the BRD platform fee: 219 units at 40 cents = 8,760 cents = A$87.60 (BRD p11, T10)', () => {
      const fee = unitsTimesRate(219, audToCents('0.40'));
      expect(fee).toBe(8760);
      expect(formatAud(fee)).toBe('A$87.60');
    });

    it('reproduces the BRD indicative value lines at A$37 per STC (BRD p11)', () => {
      const rate = audToCents('37');
      expect(formatAud(unitsTimesRate(65, rate))).toBe('A$2,405.00');
      expect(formatAud(unitsTimesRate(154, rate))).toBe('A$5,698.00');
      const combined = unitsTimesRate(219, rate);
      expect(formatAud(combined)).toBe('A$8,103.00');
      expect(formatAud(audToCents('22,450') - combined)).toBe('A$14,347.00');
    });

    it('returns zero for zero units or a zero rate', () => {
      expect(unitsTimesRate(0, 40)).toBe(0);
      expect(unitsTimesRate(219, 0)).toBe(0);
    });

    it.each([
      [2.5, 40],
      [219, 40.5],
      [Number.NaN, 40],
      [219, Number.POSITIVE_INFINITY],
    ])('rejects non-integer inputs %p x %p', (units, rate) => {
      expect(() => unitsTimesRate(units, rate)).toThrow('Units and rate must be integers.');
    });

    it('rejects products beyond the safe integer range', () => {
      expect(unitsTimesRate(2 ** 26, 2 ** 26)).toBe(2 ** 52);
      expect(() => unitsTimesRate(2 ** 27, 2 ** 26)).toThrow('Amount is too large.');
      expect(() => unitsTimesRate(Number.MAX_SAFE_INTEGER, 2)).toThrow(MoneyError);
    });
  });

  describe('taxCents', () => {
    it('is zero while no tax rate is configured (GST on service fees is an open decision, BRD p11)', () => {
      expect(taxCents(8760, null)).toBe(0);
      expect(taxCents(8760, undefined)).toBe(0);
      expect(taxCents(8760, 0)).toBe(0);
    });

    it('applies a rate expressed in basis points', () => {
      expect(taxCents(8760, 1000)).toBe(876); // 10 %
      expect(taxCents(10000, 1)).toBe(1); // 0.01 %
      expect(taxCents(0, 1000)).toBe(0);
    });

    it.each([
      [4, 1000, 0], // 0.4 c
      [5, 1000, 1], // 0.5 c rounds up
      [6, 1000, 1], // 0.6 c
      [25, 1000, 3], // 2.5 c rounds up
      [8764, 1000, 876], // 876.4 c
      [8765, 1000, 877], // 876.5 c rounds up
      [333, 1500, 50], // 49.95 c
    ])('rounds %p cents at %p basis points to the nearest cent (half up): %p', (amount, rate, expected) => {
      expect(taxCents(amount, rate)).toBe(expected);
    });

    it('keeps tax separate from the fee: the BRD fee stays A$87.60 before any tax (T10)', () => {
      const fee = unitsTimesRate(219, 40);
      const tax = taxCents(fee, 1000);
      expect(formatAud(fee)).toBe('A$87.60');
      expect(formatAud(tax)).toBe('A$8.76');
      expect(formatAud(fee + tax)).toBe('A$96.36');
    });
  });
});
