import { ValidationFailedError } from '../../common/errors/app-errors';

export interface Period {
  from: string;
  to: string;
}

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
}

function isRealDate(iso: string): boolean {
  const [y, m, d] = parts(iso);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Last day of the month of an ISO date. */
export function endOfMonth(iso: string): string {
  const [y, m] = parts(iso);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

/** Same day `months` later (clamped to the month end). */
export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = parts(iso);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/** Maximum span of a ledger period (S14 "Custom range… maximum 24 months"). */
export const MAX_PERIOD_MONTHS = 24;

/**
 * Inclusive local-date period. Defaults to the current month of `today` (platform time zone); a single
 * bound is completed with the month of that bound. Rejects invalid dates, reversed ranges and spans
 * over 24 months (400 with field errors).
 */
export function resolvePeriod(from: string | undefined, to: string | undefined, today: string): Period {
  if (from && !isRealDate(from)) throw ValidationFailedError.field('from', 'Enter a real date as DD/MM/YYYY.');
  if (to && !isRealDate(to)) throw ValidationFailedError.field('to', 'Enter a real date as DD/MM/YYYY.');
  const start = from ?? (to ? startOfMonth(to) : startOfMonth(today));
  const end = to ?? (from ? endOfMonth(from) : endOfMonth(today));
  if (start > end) throw ValidationFailedError.field('to', 'The end date must be on or after the start date.');
  if (end >= addMonthsIso(start, MAX_PERIOD_MONTHS)) throw ValidationFailedError.field('to', 'Choose a range of 24 months or less.');
  return { from: start, to: end };
}
