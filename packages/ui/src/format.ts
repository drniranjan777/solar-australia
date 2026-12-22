/**
 * Australian formatting helpers shared by both portals (BRD p.13: Australian English,
 * day-first dates, AUD, local time with zone, metric units). Pure functions, no React.
 *
 * Conventions (docs/specs/super-admin-1.md §0.4, company-admin-1.md §0.2):
 * - Money arrives as integer cents. Display "A$1,296.00"; negatives use a true minus "−A$42.00".
 * - Dates: tables "03 Jun 2025", prose "1 January 2026", inputs DD/MM/YYYY, date-only values
 *   (YYYY-MM-DD) are never shifted by a time zone.
 * - Times: 24-hour with the zone abbreviation for that instant ("14:12 AEDT").
 * - Missing values render as an em dash so a table cell is never blank.
 */

export const MINUS = '−';
export const EN_DASH = '–';
export const BULLET = '•';
export const MASK_CHAR = '•';
/** Shown when a value is unavailable. */
export const PLACEHOLDER = '—';
export const DEFAULT_TIME_ZONE = 'Australia/Melbourne';

type Maybe<T> = T | null | undefined;
export type NumericInput = number | string | bigint;
export type DateInputValue = string | number | Date;

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export const monthNames = { short: MONTHS_SHORT, long: MONTHS_LONG } as const;
export const weekdayNames = WEEKDAYS_LONG;

// ---------------------------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------------------------

/** Adds thousands separators to a string of digits: "1234567" -> "1,234,567". */
function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function withMinus(text: string): string {
  return text.replace(/^-/, MINUS);
}

const DECIMAL_PATTERN = /^([+-]?)(\d*)(?:\.(\d*))?$/;

/**
 * Rounds a decimal value half away from zero to `maxDecimals` places using string arithmetic,
 * so 1.005 becomes "1.01" and "11.000" becomes "11". Returns a plain string with "-" for negatives.
 */
function roundDecimal(value: number | string, maxDecimals: number, minDecimals = 0): string | null {
  let text: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    text = /e/i.test(String(value)) ? value.toFixed(Math.min(100, Math.max(maxDecimals, 0))) : String(value);
  } else {
    text = value.trim().replace(/,/g, '').replace(/^−/, '-');
  }
  const match = DECIMAL_PATTERN.exec(text);
  if (!match || (match[2] === '' && (match[3] ?? '') === '')) return null;
  const sign = match[1] === '-' ? '-' : '';
  const intPart = match[2] || '0';
  const fracPart = match[3] ?? '';

  const scale = Math.max(0, maxDecimals);
  const kept = (fracPart + '0'.repeat(scale)).slice(0, scale);
  const nextDigit = fracPart.length > scale ? Number(fracPart[scale]) : 0;
  let scaled = BigInt(intPart + kept);
  if (nextDigit >= 5) scaled += 1n;

  const digits = scaled.toString().padStart(scale + 1, '0');
  const whole = scale === 0 ? digits : digits.slice(0, -scale);
  let fraction = scale === 0 ? '' : digits.slice(-scale);
  fraction = fraction.replace(/0+$/, '');
  if (fraction.length < minDecimals) fraction = fraction.padEnd(minDecimals, '0');
  const isZero = /^0*$/.test(whole) && /^0*$/.test(fraction);
  return `${sign && !isZero ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

export interface DecimalOptions {
  /** Maximum decimal places (rounded half away from zero). Default 2. */
  maxDecimals?: number;
  /** Minimum decimal places (pads with zeros), e.g. 2 for a DC to AC ratio "1.10". Default 0. */
  minDecimals?: number;
  /** Text for null, undefined or unparsable input. Default "—". */
  fallback?: string;
}

/** Formats a number or decimal string with en-AU grouping, trimming trailing zeros: 11.000 -> "11", 6.60 -> "6.6". */
export function formatDecimal(value: Maybe<number | string>, options: DecimalOptions = {}): string {
  const { maxDecimals = 2, minDecimals = 0, fallback = PLACEHOLDER } = options;
  if (value === null || value === undefined || value === '') return fallback;
  const rounded = roundDecimal(value, Math.max(maxDecimals, minDecimals), minDecimals);
  if (rounded === null) return fallback;
  const negative = rounded.startsWith('-');
  const [whole = '0', fraction] = rounded.replace('-', '').split('.');
  return `${negative ? MINUS : ''}${groupDigits(whole)}${fraction ? `.${fraction}` : ''}`;
}

export interface NumberOptions {
  maximumFractionDigits?: number;
  minimumFractionDigits?: number;
  fallback?: string;
}

/** Counts and quantities with en-AU grouping: 82640 -> "82,640", -120 -> "−120". */
export function formatNumber(value: Maybe<NumericInput>, options: NumberOptions = {}): string {
  const { fallback = PLACEHOLDER, maximumFractionDigits = 3, minimumFractionDigits = 0 } = options;
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'bigint') return withMinus(`${value < 0n ? '-' : ''}${groupDigits((value < 0n ? -value : value).toString())}`);
  return formatDecimal(value, { maxDecimals: maximumFractionDigits, minDecimals: minimumFractionDigits, fallback });
}

/** Signed counts for ledgers: 500 -> "+500", -120 -> "−120", 0 -> "0". */
export function formatSignedNumber(value: Maybe<NumericInput>, options: NumberOptions = {}): string {
  const text = formatNumber(value, options);
  if (text === (options.fallback ?? PLACEHOLDER)) return text;
  if (text.startsWith(MINUS) || /^0(\.0+)?$/.test(text)) return text;
  return `+${text}`;
}

/** Percentages from a 0–100 value: 72 -> "72%". */
export function formatPercent(value: Maybe<number>, options: DecimalOptions = {}): string {
  const text = formatDecimal(value, { maxDecimals: 0, ...options });
  return text === (options.fallback ?? PLACEHOLDER) ? text : `${text}%`;
}

// ---------------------------------------------------------------------------------------------
// Money (integer cents)
// ---------------------------------------------------------------------------------------------

/**
 * Normalises a cents value to a BigInt. Integer cents are used as-is; a fractional input (which the
 * API never sends) is rounded half away from zero so no fractional cent is ever displayed.
 */
function toCents(value: Maybe<NumericInput>): bigint | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    if (Number.isInteger(value)) return BigInt(value);
    const rounded = roundDecimal(value, 0);
    return rounded === null ? null : BigInt(rounded);
  }
  const text = value.trim().replace(/^−/, '-');
  if (text === '') return null;
  if (/^[+-]?\d+$/.test(text)) return BigInt(text);
  const rounded = roundDecimal(text, 0);
  return rounded === null ? null : BigInt(rounded);
}

export interface MoneyOptions {
  /** Text for null, undefined or unparsable input. Default "—". */
  fallback?: string;
}

/** Cents to AUD with two decimals: 129600 -> "A$1,296.00", -4200 -> "−A$42.00". */
export function formatAud(cents: Maybe<NumericInput>, options: MoneyOptions = {}): string {
  const value = toCents(cents);
  if (value === null) return options.fallback ?? PLACEHOLDER;
  const abs = value < 0n ? -value : value;
  const dollars = groupDigits((abs / 100n).toString());
  const remainder = (abs % 100n).toString().padStart(2, '0');
  return `${value < 0n ? MINUS : ''}A$${dollars}.${remainder}`;
}

/** Cents to whole dollars, half away from zero, for KPI figures: 3241649 -> "A$32,416". */
export function formatAudWhole(cents: Maybe<NumericInput>, options: MoneyOptions = {}): string {
  const value = toCents(cents);
  if (value === null) return options.fallback ?? PLACEHOLDER;
  const abs = value < 0n ? -value : value;
  const dollars = (abs + 50n) / 100n;
  return `${value < 0n && dollars > 0n ? MINUS : ''}A$${groupDigits(dollars.toString())}`;
}

/** Always shows the sign: 4200 -> "+A$42.00", -4200 -> "−A$42.00", 0 -> "A$0.00". */
export function formatSignedAud(cents: Maybe<NumericInput>, options: MoneyOptions = {}): string {
  const value = toCents(cents);
  if (value === null) return options.fallback ?? PLACEHOLDER;
  const text = formatAud(value);
  return value > 0n ? `+${text}` : text;
}

/**
 * Per-unit rates held in cents. `unit: 'cents'` (default) gives "40¢" below one dollar and
 * "A$1.20" from 100¢; `unit: 'aud'` always gives dollars ("A$0.40").
 */
export function formatRateCents(cents: Maybe<NumericInput>, unit: 'cents' | 'aud' = 'cents', options: MoneyOptions = {}): string {
  const value = toCents(cents);
  if (value === null) return options.fallback ?? PLACEHOLDER;
  const abs = value < 0n ? -value : value;
  if (unit === 'aud' || abs >= 100n) return formatAud(value);
  return `${value < 0n ? MINUS : ''}${abs.toString()}¢`;
}

/** Cents to the editable text used by MoneyInput: 129600 -> "1,296.00" (no currency prefix). */
export function formatAudInput(cents: Maybe<NumericInput>): string {
  const value = toCents(cents);
  if (value === null) return '';
  return formatAud(value).replace('A$', '');
}

export type AudParseFailure = 'empty' | 'format' | 'fractional' | 'negative' | 'too_large';
export type AudParseResult = { ok: true; cents: number } | { ok: false; reason: AudParseFailure };

/**
 * Parses an AUD amount typed by a person into integer cents. Accepts "12", "12.3", "1,296.00",
 * "A$87.60", ".5". Rejects fractional cents ("12.345") as the BRD requires (p.5).
 */
export function parseAudToCents(input: string, options: { allowNegative?: boolean } = {}): AudParseResult {
  let text = input.trim().replace(/\s+/g, '');
  if (text === '') return { ok: false, reason: 'empty' };
  let negative = false;
  if (/^[-−]/.test(text)) {
    negative = true;
    text = text.slice(1);
  } else if (text.startsWith('+')) {
    text = text.slice(1);
  }
  text = text.replace(/^A?\$/i, '');
  const match = /^(\d+|\d{1,3}(?:,\d{3})+)?(?:\.(\d*))?$/.exec(text);
  if (!match || (match[1] === undefined && (match[2] === undefined || match[2] === ''))) return { ok: false, reason: 'format' };
  if (negative && !options.allowNegative) return { ok: false, reason: 'negative' };
  const whole = (match[1] ?? '0').replace(/,/g, '');
  const fraction = match[2] ?? '';
  if (fraction.length > 2 && /[1-9]/.test(fraction.slice(2))) return { ok: false, reason: 'fractional' };
  const cents = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) return { ok: false, reason: 'too_large' };
  const result = Number(cents);
  return { ok: true, cents: negative && result !== 0 ? -result : result };
}

// ---------------------------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------------------------

export type UnitLabel =
  | 'W'
  | 'kW'
  | 'kW AC'
  | 'kW DC'
  | 'kWh'
  | 'kWh usable'
  | 'kWh nominal'
  | 'MWh'
  | 'm'
  | 'km'
  | 'metres'
  | (string & {});

export interface UnitOptions extends DecimalOptions {}

/**
 * Metric quantities with trailing zeros trimmed: (500, 'W') -> "500 W", ("11.000", 'kW DC') ->
 * "11 kW DC", (5, 'kWh usable') -> "5 kWh usable", (50, 'metres') -> "50 metres", (18.4, 'm') -> "18 m".
 * Distances in metres default to whole numbers; everything else to at most 2 decimals.
 */
export function formatUnits(value: Maybe<number | string>, unit: UnitLabel, options: UnitOptions = {}): string {
  const isMetres = unit === 'm' || unit === 'metres';
  const text = formatDecimal(value, { maxDecimals: isMetres ? 0 : 2, ...options });
  if (text === (options.fallback ?? PLACEHOLDER)) return text;
  if (unit === 'metres') return `${text} ${text === '1' ? 'metre' : 'metres'}`;
  return `${text} ${unit}`;
}

/** Whole metres: 18.4 -> "18 m". */
export function formatDistance(metres: Maybe<number | string>): string {
  return formatUnits(metres, 'm');
}

/** GPS accuracy: 6 -> "±6 m". */
export function formatAccuracy(metres: Maybe<number | string>): string {
  const text = formatUnits(metres, 'm');
  return text === PLACEHOLDER ? text : `±${text}`;
}

/** File sizes in SI units: 860000 -> "860 KB", 1400000 -> "1.4 MB". */
export function formatFileSize(bytes: Maybe<number>): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return PLACEHOLDER;
  if (bytes < 1000) return `${formatDecimal(bytes, { maxDecimals: 0 })} ${bytes === 1 ? 'byte' : 'bytes'}`;
  if (bytes < 1_000_000) return `${formatDecimal(bytes / 1000, { maxDecimals: 0 })} KB`;
  if (bytes < 1_000_000_000) return `${formatDecimal(bytes / 1_000_000, { maxDecimals: 1 })} MB`;
  return `${formatDecimal(bytes / 1_000_000_000, { maxDecimals: 1 })} GB`;
}

/** Decimal degrees with a true minus: -37.90923 -> "−37.909230". */
export function formatCoordinate(value: Maybe<number>, decimals = 6): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return PLACEHOLDER;
  return withMinus(value.toFixed(decimals));
}

/** "−37.909230, 144.992520" */
export function formatCoordinates(latitude: Maybe<number>, longitude: Maybe<number>, decimals = 6): string {
  if (latitude === null || latitude === undefined || longitude === null || longitude === undefined) return PLACEHOLDER;
  return `${formatCoordinate(latitude, decimals)}, ${formatCoordinate(longitude, decimals)}`;
}

// ---------------------------------------------------------------------------------------------
// Dates and times
// ---------------------------------------------------------------------------------------------

export interface CalendarDate {
  year: number;
  month: number; // 1–12
  day: number;
  weekday: number; // 0 = Sunday
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function validCalendarDate(year: number, month: number, day: number): CalendarDate | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCFullYear(year);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day, weekday: date.getUTCDay() };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function toIso(date: Pick<CalendarDate, 'year' | 'month' | 'day'>): string {
  return `${String(date.year).padStart(4, '0')}-${pad2(date.month)}-${pad2(date.day)}`;
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE.exec(value);
  return Boolean(match && validCalendarDate(Number(match[1]), Number(match[2]), Number(match[3])));
}

/** Parses an instant (ISO timestamp, epoch milliseconds or Date). Returns null when invalid. */
export function toInstant(value: Maybe<DateInputValue>): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = partsFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
    });
    partsFormatters.set(timeZone, formatter);
  }
  return formatter;
}

interface ZonedParts extends CalendarDate {
  hour: number;
  minute: number;
  second: number;
}

function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const parts = partsFormatter(timeZone).formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? '';
  return {
    year: Number(read('year')),
    month: Number(read('month')),
    day: Number(read('day')),
    hour: Number(read('hour')) % 24,
    minute: Number(read('minute')),
    second: Number(read('second')),
    weekday: WEEKDAY_INDEX[read('weekday')] ?? 0,
  };
}

/**
 * Calendar date for display. Date-only strings (YYYY-MM-DD) are used exactly as given; instants are
 * converted to the calendar date in `timeZone`.
 */
export function toCalendarDate(value: Maybe<DateInputValue>, timeZone: string = DEFAULT_TIME_ZONE): CalendarDate | null {
  if (typeof value === 'string') {
    const match = ISO_DATE.exec(value.trim());
    if (match) return validCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
  }
  const instant = toInstant(value);
  if (!instant) return null;
  const parts = zonedParts(instant, timeZone);
  return { year: parts.year, month: parts.month, day: parts.day, weekday: parts.weekday };
}

/** Calendar date (YYYY-MM-DD) of an instant in a time zone, e.g. today's date in Melbourne. */
export function toIsoDate(value: Maybe<DateInputValue>, timeZone: string = DEFAULT_TIME_ZONE): string | null {
  const date = toCalendarDate(value, timeZone);
  return date ? toIso(date) : null;
}

/** Today's calendar date in a time zone. */
export function todayIso(timeZone: string = DEFAULT_TIME_ZONE, now: Date = new Date()): string {
  return toIso(zonedParts(now, timeZone));
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDaysIso(isoDate: string, days: number): string {
  const date = toCalendarDate(isoDate);
  if (!date) throw new RangeError(`Invalid ISO date: ${isoDate}`);
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return toIso({ year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() });
}

/** Whole days from today (in the time zone) until a date; negative once the date has passed. */
export function daysUntil(isoDate: string, now: Date = new Date(), timeZone: string = DEFAULT_TIME_ZONE): number | null {
  const target = toCalendarDate(isoDate, timeZone);
  if (!target) return null;
  const today = zonedParts(now, timeZone);
  const diff = Date.UTC(target.year, target.month - 1, target.day) - Date.UTC(today.year, today.month - 1, today.day);
  return Math.round(diff / 86_400_000);
}

export interface DateFormatOptions {
  /** Zone used when the value is an instant. Default Australia/Melbourne. */
  timeZone?: string;
  fallback?: string;
}

/** Table and key dates: "03 Jun 2025". `year: false` gives "03 Jun". */
export function formatDate(value: Maybe<DateInputValue>, options: DateFormatOptions & { year?: boolean } = {}): string {
  const date = toCalendarDate(value, options.timeZone);
  if (!date) return options.fallback ?? PLACEHOLDER;
  const base = `${pad2(date.day)} ${MONTHS_SHORT[date.month - 1]}`;
  return options.year === false ? base : `${base} ${date.year}`;
}

/** Prose dates: "1 January 2026"; with `weekday: true` -> "Thursday, 17 December 2026". */
export function formatLongDate(value: Maybe<DateInputValue>, options: DateFormatOptions & { weekday?: boolean; year?: boolean } = {}): string {
  const date = toCalendarDate(value, options.timeZone);
  if (!date) return options.fallback ?? PLACEHOLDER;
  const core = `${date.day} ${MONTHS_LONG[date.month - 1]}${options.year === false ? '' : ` ${date.year}`}`;
  return options.weekday ? `${WEEKDAYS_LONG[date.weekday]}, ${core}` : core;
}

/**
 * Date ranges (spec §0.4): same month "01 – 17 Dec 2026", across months "28 Nov – 17 Dec 2026",
 * across years "28 Dec 2026 – 03 Jan 2027". `year: false` drops the year for pills ("01 – 17 Dec")
 * unless the range spans two years.
 */
export function formatDateRange(
  from: Maybe<DateInputValue>,
  to: Maybe<DateInputValue>,
  options: DateFormatOptions & { year?: boolean } = {},
): string {
  let start = toCalendarDate(from, options.timeZone);
  let end = toCalendarDate(to, options.timeZone);
  if (!start && !end) return options.fallback ?? PLACEHOLDER;
  if (!start || !end) return formatDate(toIso((start ?? end) as CalendarDate), { year: options.year });
  if (toIso(start) > toIso(end)) [start, end] = [end, start];
  const showYear = options.year !== false;
  const yearSuffix = (date: CalendarDate): string => (showYear ? ` ${date.year}` : '');
  const sep = ` ${EN_DASH} `;
  if (start.year !== end.year) {
    return `${pad2(start.day)} ${MONTHS_SHORT[start.month - 1]} ${start.year}${sep}${pad2(end.day)} ${MONTHS_SHORT[end.month - 1]} ${end.year}`;
  }
  if (start.month === end.month) {
    if (start.day === end.day) return `${pad2(start.day)} ${MONTHS_SHORT[start.month - 1]}${yearSuffix(start)}`;
    return `${pad2(start.day)}${sep}${pad2(end.day)} ${MONTHS_SHORT[end.month - 1]}${yearSuffix(end)}`;
  }
  return `${pad2(start.day)} ${MONTHS_SHORT[start.month - 1]}${sep}${pad2(end.day)} ${MONTHS_SHORT[end.month - 1]}${yearSuffix(end)}`;
}

const zoneNameFormatters = new Map<string, Intl.DateTimeFormat>();

/** Australian zone abbreviations used when the runtime only offers "GMT+11" style names. */
const AU_ZONE_ABBREVIATIONS: Record<string, readonly [standard: string, daylight: string]> = {
  Sydney: ['AEST', 'AEDT'],
  Melbourne: ['AEST', 'AEDT'],
  Hobart: ['AEST', 'AEDT'],
  Canberra: ['AEST', 'AEDT'],
  ACT: ['AEST', 'AEDT'],
  NSW: ['AEST', 'AEDT'],
  Victoria: ['AEST', 'AEDT'],
  Tasmania: ['AEST', 'AEDT'],
  Currie: ['AEST', 'AEDT'],
  Brisbane: ['AEST', 'AEDT'],
  Lindeman: ['AEST', 'AEDT'],
  Queensland: ['AEST', 'AEDT'],
  Adelaide: ['ACST', 'ACDT'],
  Broken_Hill: ['ACST', 'ACDT'],
  South: ['ACST', 'ACDT'],
  Yancowinna: ['ACST', 'ACDT'],
  Darwin: ['ACST', 'ACDT'],
  North: ['ACST', 'ACDT'],
  Perth: ['AWST', 'AWDT'],
  West: ['AWST', 'AWDT'],
  Eucla: ['ACWST', 'ACWDT'],
  Lord_Howe: ['LHST', 'LHDT'],
  LHI: ['LHST', 'LHDT'],
};

function offsetMinutes(instant: Date, timeZone: string): number {
  const parts = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/** Zone abbreviation for an instant: Melbourne in December -> "AEDT", in June -> "AEST"; Brisbane -> "AEST". */
export function zoneAbbreviation(value: Maybe<DateInputValue>, timeZone: string = DEFAULT_TIME_ZONE): string {
  const instant = toInstant(value);
  if (!instant) return '';
  let formatter = zoneNameFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-AU', { timeZone, timeZoneName: 'short' });
    zoneNameFormatters.set(timeZone, formatter);
  }
  const name = formatter.formatToParts(instant).find((part) => part.type === 'timeZoneName')?.value ?? '';
  if (name && !/^(GMT|UTC)[+-]/.test(name)) return name;

  const city = timeZone.startsWith('Australia/') ? timeZone.slice('Australia/'.length) : '';
  const names = AU_ZONE_ABBREVIATIONS[city];
  if (!names) return name;
  const year = zonedParts(instant, timeZone).year;
  const january = offsetMinutes(new Date(Date.UTC(year, 0, 1)), timeZone);
  const july = offsetMinutes(new Date(Date.UTC(year, 6, 1)), timeZone);
  const standard = Math.min(january, july);
  return offsetMinutes(instant, timeZone) > standard ? names[1] : names[0];
}

export interface TimeFormatOptions {
  /** Append the zone abbreviation. Default true for formatTime, false for formatDateTime. */
  zone?: boolean;
  fallback?: string;
}

/** 24-hour time in a zone with its abbreviation: "14:12 AEDT". */
export function formatTime(value: Maybe<DateInputValue>, timeZone: string = DEFAULT_TIME_ZONE, options: TimeFormatOptions = {}): string {
  const instant = toInstant(value);
  if (!instant) return options.fallback ?? PLACEHOLDER;
  const parts = zonedParts(instant, timeZone);
  const time = `${pad2(parts.hour)}:${pad2(parts.minute)}`;
  if (options.zone === false) return time;
  const zone = zoneAbbreviation(instant, timeZone);
  return zone ? `${time} ${zone}` : time;
}

/** Compact timestamp "17 Dec • 14:12" (options add the year or the zone). */
export function formatDateTime(
  value: Maybe<DateInputValue>,
  timeZone: string = DEFAULT_TIME_ZONE,
  options: TimeFormatOptions & { year?: boolean } = {},
): string {
  const instant = toInstant(value);
  if (!instant) return options.fallback ?? PLACEHOLDER;
  const date = formatDate(instant, { timeZone, year: options.year === true });
  return `${date} ${BULLET} ${formatTime(instant, timeZone, { zone: options.zone === true })}`;
}

const relativeFormatter = typeof Intl.RelativeTimeFormat === 'function' ? new Intl.RelativeTimeFormat('en-AU', { numeric: 'auto' }) : null;

/** "just now", "5 minutes ago", "in 3 hours", "yesterday", "2 months ago". */
export function relativeTime(value: Maybe<DateInputValue>, now: Date = new Date()): string {
  const instant = toInstant(value);
  if (!instant) return PLACEHOLDER;
  const seconds = Math.round((instant.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return 'just now';
  const units: Array<[Intl.RelativeTimeFormatUnit, number, number]> = [
    ['minute', 60, 45 * 60],
    ['hour', 3600, 22 * 3600],
    ['day', 86_400, 26 * 86_400],
    ['month', 30 * 86_400, 320 * 86_400],
    ['year', 365 * 86_400, Number.POSITIVE_INFINITY],
  ];
  for (const [unit, size, limit] of units) {
    if (abs < limit) {
      const amount = Math.round(seconds / size) || Math.sign(seconds);
      if (relativeFormatter) return relativeFormatter.format(amount, unit);
      const count = Math.abs(amount);
      const label = `${count} ${unit}${count === 1 ? '' : 's'}`;
      return amount < 0 ? `${label} ago` : `in ${label}`;
    }
  }
  return formatDate(instant);
}

/** Parses day-first input "17/12/2026" (or "5/1/2026") to "2026-12-17". US order and impossible dates return null. */
export function parseAuDate(input: Maybe<string>): string | null {
  if (!input) return null;
  const match = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(input);
  if (!match) return null;
  const date = validCalendarDate(Number(match[3]), Number(match[2]), Number(match[1]));
  return date ? toIso(date) : null;
}

/** "2026-12-17" -> "17/12/2026"; anything else -> "". */
export function formatAuDateInput(isoDate: Maybe<string>): string {
  if (!isoDate || !isIsoDate(isoDate)) return '';
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

// ---------------------------------------------------------------------------------------------
// Identifiers and contact details
// ---------------------------------------------------------------------------------------------

const ABN_WEIGHTS = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];

/** Validates an 11-digit ABN with the ATO check-digit algorithm. */
export function isValidAbn(value: Maybe<string>): boolean {
  const digits = (value ?? '').replace(/\s+/g, '');
  if (!/^\d{11}$/.test(digits)) return false;
  const sum = digits.split('').reduce((total, digit, index) => {
    const n = Number(digit) - (index === 0 ? 1 : 0);
    return total + n * (ABN_WEIGHTS[index] ?? 0);
  }, 0);
  return sum % 89 === 0;
}

/** "51824753556" -> "51 824 753 556"; masked -> "•• ••• ••• 556". */
export function formatAbn(value: Maybe<string>, options: { masked?: boolean } = {}): string {
  const raw = (value ?? '').trim();
  if (!raw) return PLACEHOLDER;
  const digits = raw.replace(/\s+/g, '');
  if (!/^\d{11}$/.test(digits)) return raw;
  const groups = [digits.slice(0, 2), digits.slice(2, 5), digits.slice(5, 8), digits.slice(8)];
  if (options.masked) return `${MASK_CHAR.repeat(2)} ${MASK_CHAR.repeat(3)} ${MASK_CHAR.repeat(3)} ${groups[3]}`;
  return groups.join(' ');
}

/** Keeps the last `visible` characters: ("6102000182", 4) -> "••••••0182". */
export function maskTail(value: Maybe<string>, visible = 4): string {
  const raw = (value ?? '').trim();
  if (!raw) return PLACEHOLDER;
  if (raw.length <= visible) return raw;
  return MASK_CHAR.repeat(raw.length - visible) + raw.slice(-visible);
}

/** Converts "+61 491 570 006", "0061491570006", "61491570006" or "+61 (0)491 570 006" to national digits. */
function nationalPhoneDigits(value: string): string {
  let digits = value.replace(/[\s()\-.]/g, '');
  if (digits.startsWith('+61')) digits = `0${digits.slice(3)}`;
  else if (digits.startsWith('0061')) digits = `0${digits.slice(4)}`;
  else if (/^61\d{9}$/.test(digits)) digits = `0${digits.slice(2)}`;
  if (/^00\d{9}$/.test(digits)) digits = digits.slice(1);
  return digits;
}

/** Australian mobile for display: "+61491570006" -> "0491 570 006". Other values are returned trimmed. */
export function formatAuMobile(value: Maybe<string>): string {
  const raw = (value ?? '').trim();
  if (!raw) return PLACEHOLDER;
  const digits = nationalPhoneDigits(raw);
  if (/^04\d{8}$/.test(digits)) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  return raw;
}

/** Any Australian phone for display: mobiles "0491 570 006", landlines "(03) 5550 0110", "1300 123 456". */
export function formatAuPhone(value: Maybe<string>): string {
  const raw = (value ?? '').trim();
  if (!raw) return PLACEHOLDER;
  const digits = nationalPhoneDigits(raw);
  if (/^04\d{8}$/.test(digits)) return formatAuMobile(digits);
  if (/^0[2378]\d{8}$/.test(digits)) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)} ${digits.slice(6)}`;
  if (/^1[38]00\d{6}$/.test(digits)) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  if (/^13\d{4}$/.test(digits)) return `${digits.slice(0, 2)} ${digits.slice(2, 4)} ${digits.slice(4)}`;
  return raw;
}

/** Normalises an Australian mobile or landline to E.164 (+61…); null when it is not a valid number. */
export function normaliseAuPhone(value: Maybe<string>, kind: 'any' | 'mobile' = 'any'): string | null {
  const digits = nationalPhoneDigits((value ?? '').trim());
  const valid = kind === 'mobile' ? /^04\d{8}$/.test(digits) : /^0[234578]\d{8}$/.test(digits);
  return valid ? `+61${digits.slice(1)}` : null;
}

// ---------------------------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------------------------

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ORDINAL_WORDS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

function capitaliseFirst(text: string): string {
  return text.charAt(0).toLocaleUpperCase('en-AU') + text.slice(1);
}

/**
 * Small counts in prose as words (spec §0.4): 1–9 by default ("one inverter and six battery
 * modules"); pass `max: 10` for the company specs' one-to-ten rule. Larger numbers stay numeric.
 */
export function toWords(value: number, options: { capitalise?: boolean; max?: number } = {}): string {
  const max = Math.min(options.max ?? 9, 10);
  const text = Number.isInteger(value) && value >= 1 && value <= max ? (NUMBER_WORDS[value] as string) : formatNumber(value);
  return options.capitalise ? capitaliseFirst(text) : text;
}

/** Ordinals: 6 -> "sixth"; above ten -> "11th", "22nd". */
export function toOrdinalWords(value: number, options: { capitalise?: boolean } = {}): string {
  let text: string;
  if (Number.isInteger(value) && value >= 1 && value <= 10) text = ORDINAL_WORDS[value] as string;
  else {
    const mod100 = Math.abs(value) % 100;
    const mod10 = Math.abs(value) % 10;
    const suffix = mod100 >= 11 && mod100 <= 13 ? 'th' : mod10 === 1 ? 'st' : mod10 === 2 ? 'nd' : mod10 === 3 ? 'rd' : 'th';
    text = `${formatNumber(value)}${suffix}`;
  }
  return options.capitalise ? capitaliseFirst(text) : text;
}

/** "8 companies", "1 company", "1,234 models". */
export function formatCount(count: Maybe<number>, singular: string, plural = `${singular}s`): string {
  if (count === null || count === undefined || !Number.isFinite(count)) return PLACEHOLDER;
  return `${formatNumber(count)} ${count === 1 ? singular : plural}`;
}

/** Avatar initials: "Ava Cooper" -> "AC", "Nina" -> "N". */
export function initials(name: Maybe<string>, maxLetters = 2): string {
  const words = (name ?? '').trim().split(/[\s\-]+/).filter(Boolean);
  if (words.length === 0) return '';
  const picked = words.length === 1 ? [words[0] as string] : [words[0] as string, words[words.length - 1] as string];
  return picked
    .slice(0, maxLetters)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toLocaleUpperCase('en-AU');
}

/** Converts a status code to a readable label: "pending_verification" -> "Pending verification". */
export function humanise(code: Maybe<string>): string {
  const text = (code ?? '').replace(/[_-]+/g, ' ').trim();
  return text ? capitaliseFirst(text.toLocaleLowerCase('en-AU')) : '';
}
