import { decimalPlaces, Exact, isPlainDecimal } from './decimal';

const x = (s: string) => Exact.parse(s)!;

describe('Exact decimal arithmetic', () => {
  it('parses plain decimals exactly and rejects anything else', () => {
    expect(x('1.185').toString()).toBe('1.185');
    expect(x('0.6000').toString()).toBe('0.6');
    expect(x('-2.50').toString()).toBe('-2.5');
    expect(x('0800').toString()).toBe('800');
    for (const bad of ['', ' ', '1e3', '1.', '.5', 'abc', '1,000', 'NaN']) expect(Exact.parse(bad)).toBeNull();
    expect(Exact.parse(null)).toBeNull();
  });

  it('adds, subtracts, multiplies and divides without binary floating point error', () => {
    expect(x('0.1').add(x('0.2')).eq(x('0.3'))).toBe(true);
    expect(x('11').mul(x('1.185')).mul(Exact.of(5)).toString()).toBe('65.175');
    expect(x('22.7').mul(x('6.8')).toString()).toBe('154.36');
    expect(x('1').div(x('3')).toFixed(6)).toBe('0.333333');
    expect(x('5').sub(x('7.25')).toString()).toBe('-2.25');
  });

  it('compares values', () => {
    expect(x('14').cmp(x('14.00'))).toBe(0);
    expect(x('13.99').lt(x('14'))).toBe(true);
    expect(Exact.min(x('3'), x('2')).toString()).toBe('2');
    expect(Exact.max(x('3'), x('2')).toString()).toBe('3');
  });

  it.each([
    ['65.175', 'floor', 65n],
    ['65.175', 'ceil', 66n],
    ['65.5', 'half_up', 66n],
    ['65.49', 'half_up', 65n],
    ['65.5', 'half_even', 66n],
    ['64.5', 'half_even', 64n],
    ['64.51', 'half_even', 65n],
    ['154', 'floor', 154n],
    ['154', 'ceil', 154n],
    ['-1.5', 'half_up', -2n],
    ['-1.5', 'half_even', -2n],
    ['-1.2', 'floor', -2n],
    ['-1.2', 'ceil', -1n],
  ] as const)('rounds %s with %s to %s', (value, mode, expected) => {
    expect(x(value).round(mode)).toBe(expected);
  });

  it('formats fixed-point text', () => {
    expect(x('2.5').toFixed(0)).toBe('3');
    expect(x('0.00005').toFixed(4)).toBe('0.0001');
    expect(x('-0.25').toFixed(1)).toBe('-0.3');
  });

  it('reports decimal places and plain decimals', () => {
    expect(decimalPlaces('0.6000')).toBe(4);
    expect(decimalPlaces('14')).toBe(0);
    expect(isPlainDecimal('1.5')).toBe(true);
    expect(isPlainDecimal('-1.5')).toBe(false);
    expect(isPlainDecimal(1.5)).toBe(false);
  });

  it('refuses non-integer construction and division by zero', () => {
    expect(() => Exact.of(1.5)).toThrow(RangeError);
    expect(() => x('1').div(x('0'))).toThrow(RangeError);
  });
});
