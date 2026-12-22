import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BULLET,
  EN_DASH,
  MINUS,
  PLACEHOLDER,
  addDaysIso,
  daysUntil,
  formatAbn,
  formatAccuracy,
  formatAud,
  formatAudInput,
  formatAudWhole,
  formatAuDateInput,
  formatAuMobile,
  formatAuPhone,
  formatCoordinate,
  formatCoordinates,
  formatCount,
  formatDate,
  formatDateRange,
  formatDateTime,
  formatDecimal,
  formatDistance,
  formatFileSize,
  formatLongDate,
  formatNumber,
  formatPercent,
  formatRateCents,
  formatSignedAud,
  formatSignedNumber,
  formatTime,
  formatUnits,
  humanise,
  initials,
  isIsoDate,
  isValidAbn,
  maskTail,
  normaliseAuPhone,
  parseAudToCents,
  parseAuDate,
  relativeTime,
  toCalendarDate,
  toInstant,
  toIsoDate,
  toOrdinalWords,
  toWords,
  todayIso,
  zoneAbbreviation,
} from './format';

describe('numbers', () => {
  it('groups thousands with en-AU separators and a true minus', () => {
    expect(formatNumber(82640)).toBe('82,640');
    expect(formatNumber(-120)).toBe(`${MINUS}120`);
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber('1234567')).toBe('1,234,567');
    expect(formatNumber(12345678901234567890n)).toBe('12,345,678,901,234,567,890');
    expect(formatNumber(-5n)).toBe(`${MINUS}5`);
  });

  it('limits and pads fraction digits', () => {
    expect(formatNumber(1.23456)).toBe('1.235');
    expect(formatNumber(1.5, { minimumFractionDigits: 2 })).toBe('1.50');
    expect(formatNumber(2.675, { maximumFractionDigits: 2 })).toBe('2.68');
  });

  it('returns the placeholder for missing values', () => {
    expect(formatNumber(null)).toBe(PLACEHOLDER);
    expect(formatNumber(undefined)).toBe(PLACEHOLDER);
    expect(formatNumber('')).toBe(PLACEHOLDER);
    expect(formatNumber('abc')).toBe(PLACEHOLDER);
    expect(formatNumber(null, { fallback: 'n/a' })).toBe('n/a');
  });

  it('formats decimals half away from zero and trims trailing zeros', () => {
    expect(formatDecimal(11.0)).toBe('11');
    expect(formatDecimal('11.000')).toBe('11');
    expect(formatDecimal(6.6)).toBe('6.6');
    expect(formatDecimal('6.60')).toBe('6.6');
    expect(formatDecimal(1.005)).toBe('1.01');
    expect(formatDecimal(-1.005)).toBe(`${MINUS}1.01`);
    expect(formatDecimal(1.1, { minDecimals: 2 })).toBe('1.10');
    expect(formatDecimal(-0.001)).toBe('0');
    expect(formatDecimal('1,234.5')).toBe('1,234.5');
    expect(formatDecimal(1e20, { maxDecimals: 0 })).toBe('100,000,000,000,000,000,000');
    expect(formatDecimal(1e-7)).toBe('0');
    expect(formatDecimal(Number.NaN)).toBe(PLACEHOLDER);
    expect(formatDecimal(Number.POSITIVE_INFINITY)).toBe(PLACEHOLDER);
  });

  it('signs ledger quantities', () => {
    expect(formatSignedNumber(500)).toBe('+500');
    expect(formatSignedNumber(-120)).toBe(`${MINUS}120`);
    expect(formatSignedNumber(0)).toBe('0');
    expect(formatSignedNumber(null)).toBe(PLACEHOLDER);
  });

  it('formats percentages', () => {
    expect(formatPercent(72)).toBe('72%');
    expect(formatPercent(72.6)).toBe('73%');
    expect(formatPercent(12.345, { maxDecimals: 1 })).toBe('12.3%');
    expect(formatPercent(null)).toBe(PLACEHOLDER);
  });
});

describe('money (integer cents)', () => {
  it('formats AUD with two decimals', () => {
    expect(formatAud(129600)).toBe('A$1,296.00');
    expect(formatAud(5)).toBe('A$0.05');
    expect(formatAud(0)).toBe('A$0.00');
    expect(formatAud(-4200)).toBe(`${MINUS}A$42.00`);
    expect(formatAud('129600')).toBe('A$1,296.00');
    expect(formatAud(123456789012345678n)).toBe('A$1,234,567,890,123,456.78');
    expect(formatAud(null)).toBe(PLACEHOLDER);
    expect(formatAud('abc')).toBe(PLACEHOLDER);
    expect(formatAud(undefined, { fallback: 'Free' })).toBe('Free');
  });

  it('never shows a fractional cent', () => {
    expect(formatAud(1234.5)).toBe('A$12.35');
    expect(formatAud(-1234.5)).toBe(`${MINUS}A$12.35`);
  });

  it('formats whole dollars for KPIs, half away from zero', () => {
    expect(formatAudWhole(3241649)).toBe('A$32,416');
    expect(formatAudWhole(3241650)).toBe('A$32,417');
    expect(formatAudWhole(-3241650)).toBe(`${MINUS}A$32,417`);
    expect(formatAudWhole(-49)).toBe('A$0');
  });

  it('always signs amounts in ledgers', () => {
    expect(formatSignedAud(4200)).toBe('+A$42.00');
    expect(formatSignedAud(-4200)).toBe(`${MINUS}A$42.00`);
    expect(formatSignedAud(0)).toBe('A$0.00');
  });

  it('formats per-unit rates', () => {
    expect(formatRateCents(40)).toBe('40¢');
    expect(formatRateCents(99)).toBe('99¢');
    expect(formatRateCents(100)).toBe('A$1.00');
    expect(formatRateCents(120)).toBe('A$1.20');
    expect(formatRateCents(40, 'aud')).toBe('A$0.40');
    expect(formatRateCents(-40)).toBe(`${MINUS}40¢`);
  });

  it('formats editable text for MoneyInput', () => {
    expect(formatAudInput(129600)).toBe('1,296.00');
    expect(formatAudInput(null)).toBe('');
  });

  it('parses typed amounts into integer cents', () => {
    expect(parseAudToCents('12')).toEqual({ ok: true, cents: 1200 });
    expect(parseAudToCents('12.3')).toEqual({ ok: true, cents: 1230 });
    expect(parseAudToCents('12.30')).toEqual({ ok: true, cents: 1230 });
    expect(parseAudToCents('12.340')).toEqual({ ok: true, cents: 1234 });
    expect(parseAudToCents('1,296.00')).toEqual({ ok: true, cents: 129600 });
    expect(parseAudToCents('A$87.60')).toEqual({ ok: true, cents: 8760 });
    expect(parseAudToCents('$1,296')).toEqual({ ok: true, cents: 129600 });
    expect(parseAudToCents('.5')).toEqual({ ok: true, cents: 50 });
    expect(parseAudToCents(' 1 296.5 ')).toEqual({ ok: true, cents: 129650 });
    expect(parseAudToCents('+5')).toEqual({ ok: true, cents: 500 });
  });

  it('rejects fractional cents, bad formats and negatives', () => {
    expect(parseAudToCents('12.345')).toEqual({ ok: false, reason: 'fractional' });
    expect(parseAudToCents('0.001')).toEqual({ ok: false, reason: 'fractional' });
    expect(parseAudToCents('')).toEqual({ ok: false, reason: 'empty' });
    expect(parseAudToCents('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(parseAudToCents('abc')).toEqual({ ok: false, reason: 'format' });
    expect(parseAudToCents('1,29')).toEqual({ ok: false, reason: 'format' });
    expect(parseAudToCents('12.3.4')).toEqual({ ok: false, reason: 'format' });
    expect(parseAudToCents('.')).toEqual({ ok: false, reason: 'format' });
    expect(parseAudToCents('-5')).toEqual({ ok: false, reason: 'negative' });
    expect(parseAudToCents(`${MINUS}5`)).toEqual({ ok: false, reason: 'negative' });
    expect(parseAudToCents('-5', { allowNegative: true })).toEqual({ ok: true, cents: -500 });
    expect(parseAudToCents('99999999999999999')).toEqual({ ok: false, reason: 'too_large' });
  });
});

describe('units and locations', () => {
  it('formats metric quantities', () => {
    expect(formatUnits(500, 'W')).toBe('500 W');
    expect(formatUnits('11.000', 'kW DC')).toBe('11 kW DC');
    expect(formatUnits(6.655, 'kW')).toBe('6.66 kW');
    expect(formatUnits(5, 'kWh usable')).toBe('5 kWh usable');
    expect(formatUnits(50, 'metres')).toBe('50 metres');
    expect(formatUnits(1, 'metres')).toBe('1 metre');
    expect(formatUnits(18.4, 'm')).toBe('18 m');
    expect(formatUnits(1234.5, 'kWh')).toBe('1,234.5 kWh');
    expect(formatUnits(null, 'kW')).toBe(PLACEHOLDER);
  });

  it('formats distances, accuracy and file sizes', () => {
    expect(formatDistance(186.4)).toBe('186 m');
    expect(formatAccuracy(6)).toBe('±6 m');
    expect(formatAccuracy(null)).toBe(PLACEHOLDER);
    expect(formatFileSize(1)).toBe('1 byte');
    expect(formatFileSize(999)).toBe('999 bytes');
    expect(formatFileSize(860_000)).toBe('860 KB');
    expect(formatFileSize(1_400_000)).toBe('1.4 MB');
    expect(formatFileSize(2_500_000_000)).toBe('2.5 GB');
    expect(formatFileSize(-1)).toBe(PLACEHOLDER);
    expect(formatFileSize(null)).toBe(PLACEHOLDER);
  });

  it('formats coordinates with six decimals and a true minus', () => {
    expect(formatCoordinate(-37.90923)).toBe(`${MINUS}37.909230`);
    expect(formatCoordinates(-37.90923, 144.99252)).toBe(`${MINUS}37.909230, 144.992520`);
    expect(formatCoordinates(null, 144)).toBe(PLACEHOLDER);
  });
});

describe('calendar dates', () => {
  it('validates ISO dates including leap years', () => {
    expect(isIsoDate('2026-12-17')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('17/12/2026')).toBe(false);
    expect(isIsoDate(20261217)).toBe(false);
  });

  it('never shifts date-only values by a time zone', () => {
    expect(formatDate('2026-12-17', { timeZone: 'Pacific/Honolulu' })).toBe('17 Dec 2026');
    expect(toCalendarDate('2026-12-17')).toEqual({ year: 2026, month: 12, day: 17, weekday: 4 });
  });

  it('converts instants to the calendar date in the zone', () => {
    // 13:30 UTC on 16 Dec is 00:30 on 17 Dec in Melbourne (AEDT) and 23:30 on 16 Dec in Brisbane (AEST).
    expect(formatDate('2026-12-16T13:30:00Z')).toBe('17 Dec 2026');
    expect(formatDate('2026-12-16T13:30:00Z', { timeZone: 'Australia/Brisbane' })).toBe('16 Dec 2026');
    expect(toIsoDate('2026-12-16T13:30:00Z')).toBe('2026-12-17');
    expect(toIsoDate(new Date('2026-12-16T13:30:00Z'), 'Australia/Perth')).toBe('2026-12-16');
    expect(toInstant('not a date')).toBeNull();
    expect(toInstant(0)?.toISOString()).toBe('1970-01-01T00:00:00.000Z');
  });

  it('formats table, prose and range dates', () => {
    expect(formatDate('2025-06-03')).toBe('03 Jun 2025');
    expect(formatDate('2025-06-03', { year: false })).toBe('03 Jun');
    expect(formatDate(null)).toBe(PLACEHOLDER);
    expect(formatDate('nonsense')).toBe(PLACEHOLDER);
    expect(formatLongDate('2026-01-01')).toBe('1 January 2026');
    expect(formatLongDate('2026-12-17', { weekday: true })).toBe('Thursday, 17 December 2026');
    expect(formatLongDate('2026-12-17', { year: false })).toBe('17 December');
    expect(formatDateRange('2026-12-01', '2026-12-17')).toBe(`01 ${EN_DASH} 17 Dec 2026`);
    expect(formatDateRange('2026-11-28', '2026-12-17')).toBe(`28 Nov ${EN_DASH} 17 Dec 2026`);
    expect(formatDateRange('2026-12-28', '2027-01-03')).toBe(`28 Dec 2026 ${EN_DASH} 03 Jan 2027`);
    expect(formatDateRange('2026-12-01', '2026-12-17', { year: false })).toBe(`01 ${EN_DASH} 17 Dec`);
    expect(formatDateRange('2026-12-28', '2027-01-03', { year: false })).toBe(`28 Dec 2026 ${EN_DASH} 03 Jan 2027`);
    expect(formatDateRange('2026-12-17', '2026-12-01')).toBe(`01 ${EN_DASH} 17 Dec 2026`);
    expect(formatDateRange('2026-12-17', '2026-12-17')).toBe('17 Dec 2026');
    expect(formatDateRange('2026-12-17', null)).toBe('17 Dec 2026');
    expect(formatDateRange(null, null)).toBe(PLACEHOLDER);
  });

  it('does date arithmetic across months, years and leap days', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDaysIso('2026-03-01', -1)).toBe('2026-02-28');
    expect(() => addDaysIso('bad', 1)).toThrow(RangeError);
  });

  it('works out today and days remaining in Australian time', () => {
    const now = new Date('2026-12-16T14:00:00Z'); // 01:00 AEDT on 17 Dec in Melbourne, 22:00 on 16 Dec in Perth
    expect(todayIso('Australia/Melbourne', now)).toBe('2026-12-17');
    expect(todayIso('Australia/Perth', now)).toBe('2026-12-16');
    expect(daysUntil('2026-12-17', now)).toBe(0);
    expect(daysUntil('2026-12-20', now)).toBe(3);
    expect(daysUntil('2026-12-10', now)).toBe(-7);
    expect(daysUntil('bad', now)).toBeNull();
  });

  it('parses and formats DD/MM/YYYY input', () => {
    expect(parseAuDate('17/12/2026')).toBe('2026-12-17');
    expect(parseAuDate('5/1/2026')).toBe('2026-01-05');
    expect(parseAuDate(' 05/01/2026 ')).toBe('2026-01-05');
    expect(parseAuDate('12/31/2026')).toBeNull();
    expect(parseAuDate('31/02/2026')).toBeNull();
    expect(parseAuDate('29/02/2028')).toBe('2028-02-29');
    expect(parseAuDate('2026-12-17')).toBeNull();
    expect(parseAuDate('')).toBeNull();
    expect(formatAuDateInput('2026-12-17')).toBe('17/12/2026');
    expect(formatAuDateInput('2026-02-30')).toBe('');
    expect(formatAuDateInput(null)).toBe('');
  });
});

describe('times and zones', () => {
  it('shows AEDT in Melbourne summer and AEST in winter', () => {
    expect(formatTime('2026-12-17T03:12:00Z')).toBe('14:12 AEDT');
    expect(formatTime('2026-06-17T04:12:00Z')).toBe('14:12 AEST');
    expect(zoneAbbreviation('2026-12-17T03:12:00Z', 'Australia/Melbourne')).toBe('AEDT');
    expect(zoneAbbreviation('2026-06-17T03:12:00Z', 'Australia/Melbourne')).toBe('AEST');
  });

  it('shows AEST all year in Brisbane (no daylight saving)', () => {
    expect(formatTime('2026-12-17T03:12:00Z', 'Australia/Brisbane')).toBe('13:12 AEST');
    expect(formatTime('2026-06-17T03:12:00Z', 'Australia/Brisbane')).toBe('13:12 AEST');
    expect(zoneAbbreviation('2026-12-17T03:12:00Z', 'Australia/Brisbane')).toBe('AEST');
  });

  it('follows the Melbourne daylight-saving transitions', () => {
    // Daylight saving ends 03:00 AEDT on Sunday 5 April 2026 (clocks go back to 02:00 AEST).
    expect(formatTime('2026-04-04T15:30:00Z')).toBe('02:30 AEDT');
    expect(formatTime('2026-04-04T16:00:00Z')).toBe('02:00 AEST');
    // Daylight saving starts 02:00 AEST on Sunday 4 October 2026 (clocks go forward to 03:00 AEDT).
    expect(formatTime('2026-10-03T15:59:00Z')).toBe('01:59 AEST');
    expect(formatTime('2026-10-03T16:00:00Z')).toBe('03:00 AEDT');
  });

  it('covers the other Australian zones', () => {
    expect(zoneAbbreviation('2026-12-17T03:12:00Z', 'Australia/Perth')).toBe('AWST');
    expect(zoneAbbreviation('2026-12-17T03:12:00Z', 'Australia/Adelaide')).toBe('ACDT');
    expect(zoneAbbreviation('2026-06-17T03:12:00Z', 'Australia/Adelaide')).toBe('ACST');
    expect(zoneAbbreviation('2026-12-17T03:12:00Z', 'Australia/Darwin')).toBe('ACST');
    expect(zoneAbbreviation(null)).toBe('');
  });

  it('falls back to Australian abbreviations when the runtime only knows GMT offsets', () => {
    const RealDateTimeFormat = Intl.DateTimeFormat;
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (locales?: string | string[], options?: Intl.DateTimeFormatOptions) {
      const real = new RealDateTimeFormat(locales, options);
      if (!options?.timeZoneName) return real;
      return {
        formatToParts: (date?: Date | number) =>
          real.formatToParts(date).map((part) => (part.type === 'timeZoneName' ? { ...part, value: 'GMT+11' } : part)),
      } as unknown as Intl.DateTimeFormat;
    } as unknown as typeof Intl.DateTimeFormat);
    expect(zoneAbbreviation('2026-12-17T03:12:00Z', 'Australia/Canberra')).toBe('AEDT');
    expect(zoneAbbreviation('2026-06-17T03:12:00Z', 'Australia/Canberra')).toBe('AEST');
  });

  it('formats compact timestamps', () => {
    expect(formatTime('2026-12-17T03:12:00Z', 'Australia/Melbourne', { zone: false })).toBe('14:12');
    expect(formatTime(null)).toBe(PLACEHOLDER);
    expect(formatDateTime('2026-12-17T03:12:00Z')).toBe(`17 Dec ${BULLET} 14:12`);
    expect(formatDateTime('2026-12-17T03:12:00Z', 'Australia/Melbourne', { year: true, zone: true })).toBe(`17 Dec 2026 ${BULLET} 14:12 AEDT`);
    expect(formatDateTime('2026-12-17T03:12:00Z', 'Australia/Brisbane', { zone: true })).toBe(`17 Dec ${BULLET} 13:12 AEST`);
    expect(formatDateTime(undefined)).toBe(PLACEHOLDER);
  });

  it('describes relative times', () => {
    const now = new Date('2026-12-17T03:00:00Z');
    expect(relativeTime('2026-12-17T02:59:40Z', now)).toBe('just now');
    expect(relativeTime('2026-12-17T02:55:00Z', now)).toBe('5 minutes ago');
    expect(relativeTime('2026-12-17T06:00:00Z', now)).toBe('in 3 hours');
    expect(relativeTime('2026-12-16T03:00:00Z', now)).toBe('yesterday');
    expect(relativeTime('2026-10-17T03:00:00Z', now)).toBe('2 months ago');
    expect(relativeTime(null, now)).toBe(PLACEHOLDER);
  });
});

describe('identifiers and phones', () => {
  it('validates and formats ABNs', () => {
    expect(isValidAbn('51824753556')).toBe(true);
    expect(isValidAbn('51 824 753 556')).toBe(true);
    expect(isValidAbn('51824753557')).toBe(false);
    expect(isValidAbn('123')).toBe(false);
    expect(isValidAbn(null)).toBe(false);
    expect(formatAbn('51824753556')).toBe('51 824 753 556');
    expect(formatAbn('51824753556', { masked: true })).toBe('•• ••• ••• 556');
    expect(formatAbn('')).toBe(PLACEHOLDER);
    expect(formatAbn('not an abn')).toBe('not an abn');
  });

  it('masks all but the tail', () => {
    expect(maskTail('6102000182')).toBe('••••••0182');
    expect(maskTail('123')).toBe('123');
    expect(maskTail('')).toBe(PLACEHOLDER);
  });

  it('formats Australian mobiles from any common notation', () => {
    expect(formatAuMobile('0491570006')).toBe('0491 570 006');
    expect(formatAuMobile('+61491570006')).toBe('0491 570 006');
    expect(formatAuMobile('0061491570006')).toBe('0491 570 006');
    expect(formatAuMobile('61491570006')).toBe('0491 570 006');
    expect(formatAuMobile('+61 (0)491 570 006')).toBe('0491 570 006');
    expect(formatAuMobile('12345')).toBe('12345');
    expect(formatAuMobile(null)).toBe(PLACEHOLDER);
  });

  it('formats landlines and service numbers', () => {
    expect(formatAuPhone('0355500110')).toBe('(03) 5550 0110');
    expect(formatAuPhone('+61 3 5550 0110')).toBe('(03) 5550 0110');
    expect(formatAuPhone('1300123456')).toBe('1300 123 456');
    expect(formatAuPhone('1800 123 456')).toBe('1800 123 456');
    expect(formatAuPhone('131313')).toBe('13 13 13');
    expect(formatAuPhone('0491570006')).toBe('0491 570 006');
  });

  it('normalises to E.164', () => {
    expect(normaliseAuPhone('0491 570 006')).toBe('+61491570006');
    expect(normaliseAuPhone('(03) 5550 0110')).toBe('+61355500110');
    expect(normaliseAuPhone('(03) 5550 0110', 'mobile')).toBeNull();
    expect(normaliseAuPhone('0491 570 006', 'mobile')).toBe('+61491570006');
    expect(normaliseAuPhone('123')).toBeNull();
    expect(normaliseAuPhone(undefined)).toBeNull();
  });
});

describe('words', () => {
  it('writes small counts as words', () => {
    expect(toWords(6)).toBe('six');
    expect(toWords(1, { capitalise: true })).toBe('One');
    expect(toWords(10)).toBe('10');
    expect(toWords(10, { max: 10 })).toBe('ten');
    expect(toWords(0)).toBe('0');
    expect(toWords(1200)).toBe('1,200');
  });

  it('writes ordinals', () => {
    expect(toOrdinalWords(6)).toBe('sixth');
    expect(toOrdinalWords(1, { capitalise: true })).toBe('First');
    expect(toOrdinalWords(11)).toBe('11th');
    expect(toOrdinalWords(22)).toBe('22nd');
    expect(toOrdinalWords(23)).toBe('23rd');
    expect(toOrdinalWords(101)).toBe('101st');
    expect(toOrdinalWords(112)).toBe('112th');
  });

  it('pluralises counts', () => {
    expect(formatCount(1, 'company', 'companies')).toBe('1 company');
    expect(formatCount(8, 'company', 'companies')).toBe('8 companies');
    expect(formatCount(1234, 'model')).toBe('1,234 models');
    expect(formatCount(null, 'model')).toBe(PLACEHOLDER);
  });

  it('derives initials and readable labels', () => {
    expect(initials('Ava Cooper')).toBe('AC');
    expect(initials('Nina')).toBe('N');
    expect(initials('mary-jane watson')).toBe('MW');
    expect(initials('  ')).toBe('');
    expect(humanise('pending_verification')).toBe('Pending verification');
    expect(humanise('IN-REVIEW')).toBe('In review');
    expect(humanise(null)).toBe('');
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
