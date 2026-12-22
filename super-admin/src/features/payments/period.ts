/**
 * UI-05 period chip: Today · This week · This month · Last month · This financial year (1 Jul – 30 Jun) ·
 * Custom range. ISO calendar dates in the platform time zone; the API checks the range.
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

/** Inclusive [from, to] of a preset relative to `today` (never past today); null for custom. */
export function presetRange(preset: PeriodPreset, today: string): { from: string; to: string } | null {
  const t = utc(today);
  const y = t.getUTCFullYear();
  const m = t.getUTCMonth();
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'week': {
      const offset = (t.getUTCDay() + 6) % 7;
      return { from: iso(new Date(t.getTime() - offset * 86_400_000)), to: today };
    }
    case 'month':
      return { from: iso(new Date(Date.UTC(y, m, 1))), to: today };
    case 'last_month':
      return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: iso(new Date(Date.UTC(y, m, 0))) };
    case 'financial_year': {
      const startYear = m >= 6 ? y : y - 1;
      return { from: `${startYear}-07-01`, to: today };
    }
    default:
      return null;
  }
}

/** Reads the preset from a URL value (falls back to `fallback`). */
export function readPreset(value: string | null, fallback: PeriodPreset = 'month'): PeriodPreset {
  return (PERIOD_PRESETS as readonly string[]).includes(value ?? '') ? (value as PeriodPreset) : fallback;
}
