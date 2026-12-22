/**
 * S14 period chip: Today · This week · This month · Last month · This financial year (1 Jul – 30 Jun) ·
 * Custom range (max 24 months, checked by the API). Dates are ISO calendar dates in the platform time zone.
 */
export const PERIOD_PRESETS = ['today', 'week', 'month', 'last_month', 'financial_year', 'custom'] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export const PERIOD_LABELS: Record<PeriodPreset, string> = {
  today: 'Today',
  week: 'This week',
  month: 'This month',
  last_month: 'Last month',
  financial_year: 'This financial year',
  custom: 'Custom range…',
};

function utc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function endOfMonth(year: number, monthIndex: number): string {
  return iso(new Date(Date.UTC(year, monthIndex + 1, 0)));
}

/** Inclusive [from, to] of a preset relative to `today`; null for custom. */
export function presetRange(preset: PeriodPreset, today: string): { from: string; to: string } | null {
  const t = utc(today);
  const y = t.getUTCFullYear();
  const m = t.getUTCMonth();
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'week': {
      // Weeks start on Monday (en-AU).
      const offset = (t.getUTCDay() + 6) % 7;
      const start = new Date(t.getTime() - offset * 86_400_000);
      return { from: iso(start), to: iso(new Date(start.getTime() + 6 * 86_400_000)) };
    }
    case 'month':
      return { from: iso(new Date(Date.UTC(y, m, 1))), to: endOfMonth(y, m) };
    case 'last_month':
      return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: endOfMonth(y, m - 1) };
    case 'financial_year': {
      const startYear = m >= 6 ? y : y - 1;
      return { from: `${startYear}-07-01`, to: `${startYear + 1}-06-30` };
    }
    default:
      return null;
  }
}
