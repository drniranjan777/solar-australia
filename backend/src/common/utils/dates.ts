/**
 * Date helpers. Instants are stored in UTC; site/company timezones are kept
 * separately and date-only fields stay date-only (BRD p15). UI dates are
 * day-first (BRD p13).
 */

export const DEFAULT_TIMEZONE = 'Australia/Melbourne';

/** Parses DD/MM/YYYY into an ISO date string (YYYY-MM-DD); returns null when invalid. */
export function parseAuDate(input: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(input.trim());
  if (!m) return null;
  const [, d, mo, y] = m;
  return toIsoDate(Number(y), Number(mo), Number(d));
}

/** Validates and normalises an ISO date (YYYY-MM-DD); returns null when invalid. */
export function parseIsoDate(input: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
  if (!m) return null;
  return toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

function toIsoDate(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "2026-12-17" -> "17/12/2026" */
export function formatAuDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Month abbreviations used throughout the designs ("03 Jun 2028", "18 Sep 2027"). Fixed rather than taken from
 * Intl: ICU's en-AU data abbreviates June, July and September as "June", "July" and "Sept".
 */
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-17" -> "17 Dec 2026" */
export function formatLongDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(date.getTime())) throw new RangeError('Invalid time value');
  return `${date.getUTCDate()} ${SHORT_MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** Formats an instant in a site timezone with its abbreviation, e.g. "10:42 AEDT". */
export function formatLocalTime(instant: Date, timeZone = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-AU', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone, timeZoneName: 'short' })
    .format(instant)
    .replace(/\s+/g, ' ');
}

/** Formats an instant as "17 Dec 2026 at 14:13 AEDT" in the given timezone. */
export function formatLocalDateTime(instant: Date, timeZone = DEFAULT_TIMEZONE): string {
  return `${formatLongDate(localIsoDate(instant, timeZone))} at ${formatLocalTime(instant, timeZone)}`;
}

/** Calendar date (YYYY-MM-DD) of an instant in a timezone. */
export function localIsoDate(instant: Date, timeZone = DEFAULT_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Offset of a timezone from UTC in minutes at a given instant (e.g. +660 for AEDT). */
export function timezoneOffsetMinutes(instant: Date, timeZone = DEFAULT_TIMEZONE): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - instant.getTime()) / 60000);
}

export function addMinutes(instant: Date, minutes: number): Date {
  return new Date(instant.getTime() + minutes * 60_000);
}

export function addDays(instant: Date, days: number): Date {
  return new Date(instant.getTime() + days * 86_400_000);
}

/** Whole days from today (in timezone) until an ISO date; negative when past. */
export function daysUntil(isoDate: string, now = new Date(), timeZone = DEFAULT_TIMEZONE): number {
  const today = Date.parse(`${localIsoDate(now, timeZone)}T00:00:00Z`);
  const target = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  return Math.round((target - today) / 86_400_000);
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-AU', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
