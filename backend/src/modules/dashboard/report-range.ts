/*
 * Inclusive local-date ranges for the company dashboard (C01) and the operations report (C27).
 * Operational figures use the installation date (BRD p5); the default is month to date in the
 * company time zone. The longest span comes from a platform setting (dashboard.maxRangeDays,
 * reports.operationsMaxRangeDays), never from a constant here.
 */
import { sql } from 'drizzle-orm';
import { ValidationFailedError } from '../../common/errors/app-errors';
import { DEFAULT_TIMEZONE, isValidTimeZone, localIsoDate, parseIsoDate } from '../../common/utils/dates';
import type { Tx } from '../../database/db.types';
import { platformSettings } from '../../database/schema';
import { type PlatformSettingKey, settingDefault } from '../../database/seed/reference/platform-settings';

export interface LocalRange {
  from: string;
  to: string;
}

/** Whole days in an inclusive range ("2026-12-01".."2026-12-17" → 17). */
export function daysInRange(range: LocalRange): number {
  return Math.round((Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** "2026-12-17" + 3 → "2026-12-20" (calendar arithmetic, no time zone involved). */
export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Every calendar date of the range, in order. */
export function datesOf(range: LocalRange): string[] {
  const out: string[] = [];
  for (let d = range.from; d <= range.to; d = addDaysIso(d, 1)) out.push(d);
  return out;
}

/** Message for a range longer than the configured maximum ("Choose a range of up to 12 months."). */
export function rangeTooLongMessage(maxDays: number): string {
  if (maxDays >= 365 && maxDays <= 366) return 'Choose a range of up to 12 months.';
  return `Choose a range of up to ${maxDays.toLocaleString('en-AU')} ${maxDays === 1 ? 'day' : 'days'}.`;
}

/**
 * Resolves `from`/`to` (YYYY-MM-DD, inclusive) against today in the company time zone. Missing values
 * default to month to date; a lone `from` runs to today (or to itself when in the future); a lone `to`
 * starts on the first of its month. Errors are 400 field errors with the C01/C27 copy.
 */
export function resolveRange(from: string | undefined, to: string | undefined, today: string, maxDays: number): LocalRange & { defaulted: boolean } {
  const f = from ? parseIsoDate(from) : null;
  const t = to ? parseIsoDate(to) : null;
  if (from && !f) throw ValidationFailedError.field('from', 'Enter a real date as DD/MM/YYYY.');
  if (to && !t) throw ValidationFailedError.field('to', 'Enter a real date as DD/MM/YYYY.');
  const end = t ?? (f && f > today ? f : today);
  const start = f ?? `${end.slice(0, 8)}01`;
  if (start > end) throw ValidationFailedError.field('to', 'End date must be on or after the start date.');
  if (daysInRange({ from: start, to: end }) > maxDays) throw ValidationFailedError.field('to', rangeTooLongMessage(maxDays));
  return { from: start, to: end, defaulted: !from && !to };
}

/** Today's date in a time zone (falls back to the platform default zone when the stored one is invalid). */
export function todayIn(timeZone: string | undefined, now = new Date()): { today: string; timeZone: string } {
  const tz = timeZone && isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  return { today: localIsoDate(now, tz), timeZone: tz };
}

/** Stored platform setting value, falling back to the registry default (S21 values win). */
export async function readSetting<T>(tx: Tx, key: PlatformSettingKey): Promise<T> {
  const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(sql`${platformSettings.key} = ${key}`).limit(1);
  if (row && row.value !== undefined && row.value !== null) return row.value as T;
  return settingDefault<T>(key);
}

/** A positive whole-number setting; a malformed stored value falls back to the registry default. */
export async function readPositiveInt(tx: Tx, key: PlatformSettingKey): Promise<number> {
  const value = Number(await readSetting<number>(tx, key));
  if (Number.isInteger(value) && value > 0) return value;
  return Number(settingDefault<number>(key));
}

/** "Australia/Melbourne" → "Melbourne"; "America/Argentina/Buenos_Aires" → "Buenos Aires". */
export function cityOf(timeZone: string): string {
  const last = timeZone.split('/').pop() ?? timeZone;
  return last.replace(/_/g, ' ');
}

/**
 * SQL bounds of an inclusive local-date range on a timestamptz column, written so the column stays
 * index-friendly: col >= start-of-from (local) and col < start-of-(to + 1) (local).
 */
export function instantBoundsSql(range: LocalRange, timeZone: string) {
  const lo = sql`((${range.from}::date)::timestamp at time zone ${timeZone})`;
  const hi = sql`(((${range.to}::date) + 1)::timestamp at time zone ${timeZone})`;
  return { lo, hi };
}
