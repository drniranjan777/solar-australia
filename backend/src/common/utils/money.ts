/**
 * Money is stored and computed in whole cents (integers) only (BRD p5: store
 * whole cents, echo both units, reject fractional cents under the pilot policy).
 */

export class MoneyError extends Error {}

/** Parses a non-negative AUD amount string ("0.40", "37", "1,250.5") into whole cents. Rejects fractional cents. */
export function audToCents(input: string | number): number {
  const raw = typeof input === 'number' ? input.toString() : input.trim().replace(/[,\s]/g, '').replace(/^A?\$/, '');
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw new MoneyError('Enter a non-negative amount with at most two decimal places.');
  const [whole, frac = ''] = raw.split('.');
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents)) throw new MoneyError('Amount is too large.');
  return cents;
}

/** Parses a non-negative whole number of cents ("40"). Rejects fractions. */
export function parseCents(input: string | number): number {
  const raw = typeof input === 'number' ? input.toString() : input.trim();
  if (!/^\d+$/.test(raw)) throw new MoneyError('Enter a whole number of cents. Fractional cents are not accepted.');
  const cents = Number(raw);
  if (!Number.isSafeInteger(cents)) throw new MoneyError('Amount is too large.');
  return cents;
}

/** Formats cents as Australian dollars, e.g. 8760 -> "A$87.60". */
export function formatAud(cents: number, opts: { prefix?: string } = {}): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString('en-AU');
  const rem = String(abs % 100).padStart(2, '0');
  return `${sign}${opts.prefix ?? 'A$'}${dollars}.${rem}`;
}

/** Multiplies an integer unit count by a per-unit rate in cents, guarding against overflow. */
export function unitsTimesRate(units: number, rateCents: number): number {
  if (!Number.isInteger(units) || !Number.isInteger(rateCents)) throw new MoneyError('Units and rate must be integers.');
  const total = units * rateCents;
  if (!Number.isSafeInteger(total)) throw new MoneyError('Amount is too large.');
  return total;
}

/** GST is a separate open decision (BRD p11); compute only when a tax rate in basis points is configured. */
export function taxCents(amountCents: number, rateBasisPoints: number | null | undefined): number {
  if (!rateBasisPoints) return 0;
  return Math.round((amountCents * rateBasisPoints) / 10000);
}
