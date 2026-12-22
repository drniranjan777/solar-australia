import { addDaysIso, formatDate, formatDateRange, formatNumber, todayIso } from '@solara/ui';
import type { Me } from '@solara/api-client/react';

/** Range presets of the C01 and C27 date pickers (installation date, company time zone). */
export type RangePreset = 'today' | 'this_week' | 'month_to_date' | 'last_30_days' | 'last_month' | 'custom';

export const DASHBOARD_PRESETS: ReadonlyArray<{
  value: RangePreset;
  label: string;
}> = [
  { value: 'today', label: 'Today' },
  { value: 'this_week', label: 'This week' },
  { value: 'month_to_date', label: 'Month to date' },
  { value: 'last_30_days', label: 'Last 30 days' },
  { value: 'last_month', label: 'Last month' },
  { value: 'custom', label: 'Custom' },
];

/** C27 offers This month, Last month, Last 30 days and Custom. */
export const REPORT_PRESETS: ReadonlyArray<{
  value: RangePreset;
  label: string;
}> = [
  { value: 'month_to_date', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'last_30_days', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom' },
];

export interface IsoRange {
  from: string;
  to: string;
}

/** Monday-based weekday (0 = Monday) of a calendar date. */
function weekdayIndex(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return (new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay() + 6) % 7;
}

/** The dates a preset covers relative to `today` (YYYY-MM-DD in the company time zone). */
export function presetRange(preset: Exclude<RangePreset, 'custom'>, today: string): IsoRange {
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'this_week':
      return { from: addDaysIso(today, -weekdayIndex(today)), to: today };
    case 'last_30_days':
      return { from: addDaysIso(today, -29), to: today };
    case 'last_month': {
      const firstOfThisMonth = `${today.slice(0, 8)}01`;
      const end = addDaysIso(firstOfThisMonth, -1);
      return { from: `${end.slice(0, 8)}01`, to: end };
    }
    case 'month_to_date':
    default:
      return { from: `${today.slice(0, 8)}01`, to: today };
  }
}

/** The preset a range matches (custom when none does). */
export function presetOf(range: IsoRange, today: string, presets: ReadonlyArray<{ value: RangePreset }>): RangePreset {
  for (const p of presets) {
    if (p.value === 'custom') continue;
    const r = presetRange(p.value, today);
    if (r.from === range.from && r.to === range.to) return p.value;
  }
  return 'custom';
}

/** Days in an inclusive range. */
export function daysIn(range: IsoRange): number {
  const a = Date.parse(`${range.from}T00:00:00Z`);
  const b = Date.parse(`${range.to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000) + 1;
}

/** Client-side check of a custom range (the server repeats it): the C01/C27 copy. */
export function rangeError(range: Partial<IsoRange>, maxDays = 366): string | null {
  if (!range.from || !range.to) return null;
  if (range.from > range.to) return 'End date must be on or after the start date.';
  if (daysIn(range as IsoRange) > maxDays) return 'Choose a range of up to 12 months.';
  return null;
}

/** The company time zone from the session (falls back to Melbourne, the platform default). */
export function companyTimeZone(me: Me | null | undefined): string {
  const m = me as
    | {
        timezone?: string | null;
        company?: { timezone?: string | null } | null;
      }
    | null
    | undefined;
  return m?.company?.timezone ?? m?.timezone ?? 'Australia/Melbourne';
}

/** Range from the URL, defaulting to month to date in the company zone. */
export function rangeFromParams(params: URLSearchParams, timeZone: string): IsoRange & { today: string } {
  const today = todayIso(timeZone);
  const mtd = presetRange('month_to_date', today);
  const from = params.get('from');
  const to = params.get('to');
  if (!from && !to) return { ...mtd, today };
  return {
    from: from ?? `${(to ?? today).slice(0, 8)}01`,
    to: to ?? (from && from > today ? from : today),
    today,
  };
}

/** "01 – 17 Dec 2026". */
export const rangeLabel = (r: IsoRange, year = true) => formatDateRange(r.from, r.to, { year });

/** "Jobs created per day, 01 to 17 Dec 2026, highest 87 on 16 Dec". */
export function chartSummary(range: IsoRange, peak: { date: string; count: number } | null): string {
  const span = rangeLabel(range).replace(' – ', ' to ');
  return peak
    ? `Jobs created per day, ${span}, highest ${formatNumber(peak.count)} on ${formatDate(peak.date, { year: false })}`
    : `Jobs created per day, ${span}, no jobs created`;
}
