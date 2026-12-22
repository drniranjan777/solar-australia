/**
 * Exact decimal arithmetic for STC calculations. Rule parameters and inputs are decimal strings
 * ("1.185", "0.6000", "11"); every intermediate value is an exact fraction of two BigInts, so a result
 * such as 65.175 is never 65.17499999 and the rounding mode decides the whole number on its own.
 * Nothing here knows about STCs; it is plain arithmetic.
 */
import type { StcRoundingMode } from '../../../database/schema';

const DECIMAL = /^-?(\d+)(\.(\d+))?$/;

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

/** An exact rational number n/d (d > 0, reduced). */
export class Exact {
  readonly n: bigint;
  readonly d: bigint;

  private constructor(n: bigint, d: bigint) {
    if (d === 0n) throw new RangeError('Division by zero');
    if (d < 0n) {
      n = -n;
      d = -d;
    }
    const g = gcd(n, d);
    this.n = n / g;
    this.d = d / g;
  }

  static of(n: bigint | number, d: bigint | number = 1n): Exact {
    if (typeof n === 'number' && !Number.isInteger(n)) throw new RangeError('Exact.of() takes integers; parse decimals from strings');
    if (typeof d === 'number' && !Number.isInteger(d)) throw new RangeError('Exact.of() takes integers');
    return new Exact(BigInt(n), BigInt(d));
  }

  static readonly ZERO = Exact.of(0);
  static readonly ONE = Exact.of(1);

  /** Parses a plain decimal string ("12", "-0.5", "1.1850"); null when it is not one. */
  static parse(text: string | number | null | undefined): Exact | null {
    if (text === null || text === undefined) return null;
    const s = typeof text === 'number' ? (Number.isFinite(text) ? String(text) : '') : text.trim();
    const m = DECIMAL.exec(s);
    if (!m) return null;
    const frac = m[3] ?? '';
    const digits = BigInt(`${m[1]}${frac}`);
    const scale = 10n ** BigInt(frac.length);
    return new Exact(s.startsWith('-') ? -digits : digits, scale);
  }

  add(o: Exact): Exact {
    return new Exact(this.n * o.d + o.n * this.d, this.d * o.d);
  }

  sub(o: Exact): Exact {
    return new Exact(this.n * o.d - o.n * this.d, this.d * o.d);
  }

  mul(o: Exact): Exact {
    return new Exact(this.n * o.n, this.d * o.d);
  }

  div(o: Exact): Exact {
    return new Exact(this.n * o.d, this.d * o.n);
  }

  cmp(o: Exact): -1 | 0 | 1 {
    const l = this.n * o.d;
    const r = o.n * this.d;
    return l < r ? -1 : l > r ? 1 : 0;
  }

  lt(o: Exact): boolean {
    return this.cmp(o) < 0;
  }
  lte(o: Exact): boolean {
    return this.cmp(o) <= 0;
  }
  gt(o: Exact): boolean {
    return this.cmp(o) > 0;
  }
  gte(o: Exact): boolean {
    return this.cmp(o) >= 0;
  }
  eq(o: Exact): boolean {
    return this.cmp(o) === 0;
  }

  isNegative(): boolean {
    return this.n < 0n;
  }

  static min(a: Exact, b: Exact): Exact {
    return a.lte(b) ? a : b;
  }

  static max(a: Exact, b: Exact): Exact {
    return a.gte(b) ? a : b;
  }

  /** Rounds to a whole number with the version's rounding mode. */
  round(mode: StcRoundingMode): bigint {
    const q = this.n / this.d; // truncated toward zero
    const r = this.n % this.d; // same sign as n
    if (r === 0n) return q;
    const floor = this.n < 0n ? q - 1n : q;
    const ceil = floor + 1n;
    switch (mode) {
      case 'floor':
        return floor;
      case 'ceil':
        return ceil;
      case 'half_up':
      case 'half_even': {
        // Compare the fractional part (this - floor) with one half: 2 * (n - floor*d) vs d.
        const twice = 2n * (this.n - floor * this.d);
        if (twice < this.d) return floor;
        if (twice > this.d) return ceil;
        if (mode === 'half_up') return this.n < 0n ? floor : ceil; // half away from zero
        return floor % 2n === 0n ? floor : ceil;
      }
      default: {
        const unknown: never = mode;
        throw new RangeError(`Unknown rounding mode ${String(unknown)}`);
      }
    }
  }

  /** Fixed-point text with `digits` decimals (half away from zero), for traces and reviews. */
  toFixed(digits = 4): string {
    const scale = 10n ** BigInt(digits);
    const scaled = this.mul(Exact.of(scale));
    const whole = scaled.round('half_up');
    const negative = whole < 0n;
    const abs = negative ? -whole : whole;
    const text = abs.toString().padStart(digits + 1, '0');
    const head = text.slice(0, text.length - digits);
    const tail = digits > 0 ? `.${text.slice(text.length - digits)}` : '';
    return `${negative ? '-' : ''}${head}${tail}`;
  }

  /** Shortest exact decimal text when the value terminates within 12 places, else toFixed(12) trimmed. */
  toString(): string {
    const fixed = this.toFixed(12);
    return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
  }
}

/** Number of decimal places written in a decimal string ("0.6000" → 4). */
export function decimalPlaces(text: string): number {
  const m = DECIMAL.exec(text.trim());
  return m?.[3]?.length ?? 0;
}

/** True when the text is a plain non-negative decimal ("0", "14", "1.185"). */
export function isPlainDecimal(text: unknown): text is string {
  return typeof text === 'string' && /^\d+(\.\d+)?$/.test(text.trim());
}
