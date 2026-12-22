import { ValidationFailedError } from '../../common/errors/app-errors';
import { addMonthsIso, startOfMonth } from '../ledger/ledger-period';

export interface ReportPeriod {
  from: string;
  to: string;
}

export type Interval = 'day' | 'week' | 'month';

function isRealDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Whole days between two ISO dates (inclusive count). */
export function daysInPeriod(period: ReportPeriod): number {
  return Math.round((Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000) + 1;
}

/**
 * Inclusive local-date period for S02 and S19. Default: month to date (1st of this month → today, platform
 * time zone). Rejects invalid dates, reversed ranges and spans longer than `maxMonths` (S02 24 months,
 * S19 3 years) with 400 field errors.
 */
export function resolveReportPeriod(from: string | undefined, to: string | undefined, today: string, maxMonths: number): ReportPeriod {
  if (from && !isRealDate(from)) throw ValidationFailedError.field('from', 'Enter a real date as DD/MM/YYYY.');
  if (to && !isRealDate(to)) throw ValidationFailedError.field('to', 'Enter a real date as DD/MM/YYYY.');
  const end = to ?? (from && from > today ? from : today);
  const start = from ?? startOfMonth(end);
  if (start > end) throw ValidationFailedError.field('to', 'The end date must be on or after the start date.');
  if (end >= addMonthsIso(start, maxMonths)) {
    throw ValidationFailedError.field('to', maxMonths % 12 === 0 ? `Choose a range of ${maxMonths / 12} years or less.` : `Choose a range of ${maxMonths} months or less.`);
  }
  return { from: start, to: end };
}

/** Chart granularity: day up to 62 days, week up to about 6 months (S02) or a year (S19), month beyond. */
export function intervalFor(period: ReportPeriod, requested: Interval | undefined, weekLimitDays: number): Interval {
  const days = daysInPeriod(period);
  const auto: Interval = days <= 62 ? 'day' : days <= weekLimitDays ? 'week' : 'month';
  if (!requested) return auto;
  // A finer interval than the range allows would draw thousands of points: fall back to the automatic one.
  const rank: Record<Interval, number> = { day: 0, week: 1, month: 2 };
  return rank[requested] >= rank[auto] ? requested : auto;
}
