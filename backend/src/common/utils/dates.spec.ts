import {
  addDays,
  addMinutes,
  DEFAULT_TIMEZONE,
  daysUntil,
  formatAuDate,
  formatLocalDateTime,
  formatLocalTime,
  formatLongDate,
  isValidTimeZone,
  localIsoDate,
  parseAuDate,
  parseIsoDate,
  timezoneOffsetMinutes,
} from './dates';

const MELBOURNE = 'Australia/Melbourne';
const BRISBANE = 'Australia/Brisbane';
const at = (iso: string) => new Date(iso);

/*
 * Daylight saving in Victoria (Brisbane has none):
 *  - ends   Sunday 5 April 2026 at 03:00 AEDT -> 02:00 AEST, i.e. 2026-04-04T16:00:00Z;
 *  - starts Sunday 4 October 2026 at 02:00 AEST -> 03:00 AEDT, i.e. 2026-10-03T16:00:00Z.
 */
const DST_ENDS = '2026-04-04T16:00:00Z';
const DST_STARTS = '2026-10-03T16:00:00Z';

describe('dates', () => {
  it('uses Melbourne as the default company timezone', () => {
    expect(DEFAULT_TIMEZONE).toBe(MELBOURNE);
  });

  describe('parseAuDate (day-first DD/MM/YYYY input, BRD p13)', () => {
    it.each([
      ['17/12/2026', '2026-12-17'],
      ['1/2/2026', '2026-02-01'],
      ['01/02/2026', '2026-02-01'],
      ['31/01/2026', '2026-01-31'],
      ['29/02/2024', '2024-02-29'],
      ['29/02/2000', '2000-02-29'],
      ['  17/12/2026  ', '2026-12-17'],
    ])('reads %p as %p', (input, iso) => {
      expect(parseAuDate(input)).toBe(iso);
    });

    it.each([
      ['29/02/2026', '2026 is not a leap year'],
      ['29/02/1900', 'century years are leap years only when divisible by 400'],
      ['31/04/2026', 'April has 30 days'],
      ['30/02/2026', 'February never has 30 days'],
      ['00/01/2026', 'day zero'],
      ['32/01/2026', 'day 32'],
      ['15/13/2026', 'month 13'],
      ['15/00/2026', 'month zero'],
      ['12/16/2026', 'month-first order'],
      ['2026-12-17', 'ISO order'],
      ['17-12-2026', 'dashes'],
      ['17.12.2026', 'dots'],
      ['17/12/26', 'two-digit year'],
      ['17/12/2026 10:00', 'a time'],
      ['', 'empty'],
    ])('rejects %p (%s)', (input) => {
      expect(parseAuDate(input)).toBeNull();
    });
  });

  describe('parseIsoDate', () => {
    it('accepts and normalises valid calendar dates', () => {
      expect(parseIsoDate('2026-12-17')).toBe('2026-12-17');
      expect(parseIsoDate('2024-02-29')).toBe('2024-02-29');
      expect(parseIsoDate(' 2026-12-17 ')).toBe('2026-12-17');
    });

    it.each(['2026-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-2-3', '17/12/2026', '2026-12-17T00:00:00Z', '20261217', ''])(
      'rejects %p',
      (input) => {
        expect(parseIsoDate(input)).toBeNull();
      },
    );
  });

  describe('formatAuDate (DD/MM/YYYY)', () => {
    it('formats date-only values day first with zero padding', () => {
      expect(formatAuDate('2026-12-17')).toBe('17/12/2026');
      expect(formatAuDate('2026-06-03')).toBe('03/06/2026');
    });

    it('uses only the date part of a longer ISO string', () => {
      expect(formatAuDate('2026-12-17T03:12:00.000Z')).toBe('17/12/2026');
    });

    it('round-trips with parseAuDate', () => {
      for (const iso of ['2026-12-17', '2026-06-03', '2024-02-29', '2027-01-01']) {
        expect(parseAuDate(formatAuDate(iso))).toBe(iso);
      }
    });
  });

  describe('formatLongDate', () => {
    it('formats as "17 Dec 2026"', () => {
      expect(formatLongDate('2026-12-17')).toBe('17 Dec 2026');
      expect(formatLongDate('2026-01-01')).toBe('1 Jan 2026');
    });

    it.each([
      ['01', 'Jan'],
      ['02', 'Feb'],
      ['03', 'Mar'],
      ['04', 'Apr'],
      ['05', 'May'],
      ['06', 'Jun'],
      ['07', 'Jul'],
      ['08', 'Aug'],
      ['09', 'Sep'],
      ['10', 'Oct'],
      ['11', 'Nov'],
      ['12', 'Dec'],
    ])('abbreviates month %s as "%s", as in the designs ("03 Jun 2028", "18 Sep 2027")', (month, abbreviation) => {
      expect(formatLongDate(`2026-${month}-15`)).toBe(`15 ${abbreviation} 2026`);
    });

    it('uses only the date part of a longer ISO string, without a timezone shift', () => {
      expect(formatLongDate('2026-12-17T23:30:00.000Z')).toBe('17 Dec 2026');
    });

    it('throws a RangeError for text that is not a date instead of printing nonsense', () => {
      expect(() => formatLongDate('not-a-date')).toThrow(RangeError);
      expect(() => formatLongDate('')).toThrow(RangeError);
    });
  });

  describe('formatLocalTime', () => {
    it('shows 24-hour local time with the zone abbreviation, e.g. "10:42 AEDT" (BRD p9)', () => {
      expect(formatLocalTime(at('2026-12-16T23:42:00Z'))).toBe('10:42 AEDT');
      expect(formatLocalTime(at('2026-12-17T03:12:00Z'), MELBOURNE)).toBe('14:12 AEDT');
    });

    it('uses AEST in Melbourne in winter', () => {
      expect(formatLocalTime(at('2026-06-17T03:12:00Z'), MELBOURNE)).toBe('13:12 AEST');
    });

    it('uses AEST all year in Brisbane (no daylight saving)', () => {
      expect(formatLocalTime(at('2026-12-17T03:12:00Z'), BRISBANE)).toBe('13:12 AEST');
      expect(formatLocalTime(at('2026-06-17T03:12:00Z'), BRISBANE)).toBe('13:12 AEST');
    });

    it('covers the other mainland zones, including half-hour offsets', () => {
      const instant = at('2026-12-17T03:12:00Z');
      expect(formatLocalTime(instant, 'Australia/Perth')).toBe('11:12 AWST');
      expect(formatLocalTime(instant, 'Australia/Adelaide')).toBe('13:42 ACDT');
      expect(formatLocalTime(instant, 'Australia/Darwin')).toBe('12:42 ACST');
    });

    it('shows midnight as 00:xx, never 24:xx', () => {
      expect(formatLocalTime(at('2026-12-16T13:30:00Z'), MELBOURNE)).toBe('00:30 AEDT');
      expect(formatLocalTime(at('2026-12-16T14:00:00Z'), BRISBANE)).toBe('00:00 AEST');
    });

    it('repeats 02:00-02:59 when daylight saving ends in Melbourne (first Sunday in April)', () => {
      expect(formatLocalTime(at('2026-04-04T15:59:00Z'), MELBOURNE)).toBe('02:59 AEDT');
      expect(formatLocalTime(at(DST_ENDS), MELBOURNE)).toBe('02:00 AEST');
      expect(formatLocalTime(at('2026-04-04T16:59:00Z'), MELBOURNE)).toBe('02:59 AEST');
      expect(formatLocalTime(at('2026-04-04T17:00:00Z'), MELBOURNE)).toBe('03:00 AEST');
      expect(formatLocalTime(at(DST_ENDS), BRISBANE)).toBe('02:00 AEST');
    });

    it('skips 02:00-02:59 when daylight saving starts in Melbourne (first Sunday in October)', () => {
      expect(formatLocalTime(at('2026-10-03T15:59:00Z'), MELBOURNE)).toBe('01:59 AEST');
      expect(formatLocalTime(at(DST_STARTS), MELBOURNE)).toBe('03:00 AEDT');
      expect(formatLocalTime(at(DST_STARTS), BRISBANE)).toBe('02:00 AEST');
    });
  });

  describe('formatLocalDateTime', () => {
    it('formats as "17 Dec 2026 at 14:13 AEDT"', () => {
      expect(formatLocalDateTime(at('2026-12-17T03:13:00Z'))).toBe('17 Dec 2026 at 14:13 AEDT');
    });

    it('uses the calendar date in the given timezone, not the UTC date', () => {
      const instant = at('2026-12-16T13:30:00Z');
      expect(formatLocalDateTime(instant, MELBOURNE)).toBe('17 Dec 2026 at 00:30 AEDT');
      expect(formatLocalDateTime(instant, BRISBANE)).toBe('16 Dec 2026 at 23:30 AEST');
    });

    it('uses the same month abbreviations as formatLongDate', () => {
      expect(formatLocalDateTime(at('2026-06-03T00:00:00Z'), MELBOURNE)).toBe('3 Jun 2026 at 10:00 AEST');
      expect(formatLocalDateTime(at('2027-09-18T01:05:00Z'), BRISBANE)).toBe('18 Sep 2027 at 11:05 AEST');
    });
  });

  describe('localIsoDate', () => {
    it('returns the calendar date of an instant in a timezone', () => {
      const instant = at('2026-12-16T13:30:00Z');
      expect(localIsoDate(instant)).toBe('2026-12-17');
      expect(localIsoDate(instant, MELBOURNE)).toBe('2026-12-17');
      expect(localIsoDate(instant, BRISBANE)).toBe('2026-12-16');
      expect(localIsoDate(instant, 'UTC')).toBe('2026-12-16');
    });

    it('applies the offset in force at that instant on either side of the April change', () => {
      expect(localIsoDate(at('2026-04-03T13:30:00Z'), MELBOURNE)).toBe('2026-04-04'); // 00:30 AEDT
      expect(localIsoDate(at('2026-04-05T13:30:00Z'), MELBOURNE)).toBe('2026-04-05'); // 23:30 AEST
      expect(localIsoDate(at('2026-04-03T13:30:00Z'), BRISBANE)).toBe('2026-04-03'); // 23:30 AEST
    });
  });

  describe('timezoneOffsetMinutes', () => {
    it('is +660 in Melbourne in summer (AEDT) and +600 in winter (AEST)', () => {
      expect(timezoneOffsetMinutes(at('2026-12-17T03:00:00Z'), MELBOURNE)).toBe(660);
      expect(timezoneOffsetMinutes(at('2026-06-17T03:00:00Z'), MELBOURNE)).toBe(600);
      expect(timezoneOffsetMinutes(at('2026-12-17T03:00:00Z'))).toBe(660);
    });

    it('is +600 all year in Brisbane', () => {
      expect(timezoneOffsetMinutes(at('2026-12-17T03:00:00Z'), BRISBANE)).toBe(600);
      expect(timezoneOffsetMinutes(at('2026-06-17T03:00:00Z'), BRISBANE)).toBe(600);
    });

    it('handles half-hour and western offsets', () => {
      expect(timezoneOffsetMinutes(at('2026-12-17T03:00:00Z'), 'Australia/Adelaide')).toBe(630);
      expect(timezoneOffsetMinutes(at('2026-06-17T03:00:00Z'), 'Australia/Adelaide')).toBe(570);
      expect(timezoneOffsetMinutes(at('2026-06-17T03:00:00.999Z'), 'Australia/Perth')).toBe(480);
      expect(timezoneOffsetMinutes(at('2026-06-17T03:00:00Z'), 'UTC')).toBe(0);
    });

    it('switches at the exact instant daylight saving ends and starts in Melbourne, but never in Brisbane', () => {
      expect(timezoneOffsetMinutes(at('2026-04-04T15:59:59Z'), MELBOURNE)).toBe(660);
      expect(timezoneOffsetMinutes(at(DST_ENDS), MELBOURNE)).toBe(600);
      expect(timezoneOffsetMinutes(at('2026-10-03T15:59:59Z'), MELBOURNE)).toBe(600);
      expect(timezoneOffsetMinutes(at(DST_STARTS), MELBOURNE)).toBe(660);
      expect(timezoneOffsetMinutes(at(DST_ENDS), BRISBANE)).toBe(600);
      expect(timezoneOffsetMinutes(at(DST_STARTS), BRISBANE)).toBe(600);
    });
  });

  describe('addMinutes and addDays', () => {
    const start = at('2026-12-17T03:12:00Z');

    it('adds and subtracts minutes', () => {
      expect(addMinutes(start, 90).toISOString()).toBe('2026-12-17T04:42:00.000Z');
      expect(addMinutes(start, -15).toISOString()).toBe('2026-12-17T02:57:00.000Z');
      expect(addMinutes(start, 0).toISOString()).toBe(start.toISOString());
    });

    it('adds and subtracts days', () => {
      expect(addDays(start, 14).toISOString()).toBe('2026-12-31T03:12:00.000Z');
      expect(addDays(start, -1).toISOString()).toBe('2026-12-16T03:12:00.000Z');
    });

    it('returns a new Date and leaves the input unchanged', () => {
      const result = addDays(start, 1);
      expect(result).not.toBe(start);
      expect(start.toISOString()).toBe('2026-12-17T03:12:00.000Z');
      addMinutes(start, 30);
      expect(start.toISOString()).toBe('2026-12-17T03:12:00.000Z');
    });

    it('adds elapsed time, so a day across the April change lands an hour earlier on a Melbourne clock', () => {
      const before = at('2026-04-04T03:00:00Z'); // 14:00 AEDT on Saturday
      const after = addDays(before, 1);
      expect(after.getTime() - before.getTime()).toBe(24 * 60 * 60 * 1000);
      expect(formatLocalTime(before, MELBOURNE)).toBe('14:00 AEDT');
      expect(formatLocalTime(after, MELBOURNE)).toBe('13:00 AEST');
      expect(formatLocalTime(after, BRISBANE)).toBe(formatLocalTime(before, BRISBANE));
    });
  });

  describe('daysUntil', () => {
    const now = at('2026-12-17T03:00:00Z'); // 14:00 AEDT on 17 Dec

    it('counts whole calendar days from today in the company timezone', () => {
      expect(daysUntil('2026-12-17', now)).toBe(0);
      expect(daysUntil('2026-12-18', now)).toBe(1);
      expect(daysUntil('2026-12-31', now)).toBe(14);
      expect(daysUntil('2027-01-01', now)).toBe(15);
    });

    it('is negative for past dates', () => {
      expect(daysUntil('2026-12-10', now)).toBe(-7);
      expect(daysUntil('2026-12-16', now)).toBe(-1);
    });

    it('decides "today" in the given timezone', () => {
      const lateEvening = at('2026-12-16T13:30:00Z'); // 00:30 AEDT 17 Dec in Melbourne, 23:30 AEST 16 Dec in Brisbane
      expect(daysUntil('2026-12-17', lateEvening)).toBe(0);
      expect(daysUntil('2026-12-17', lateEvening, MELBOURNE)).toBe(0);
      expect(daysUntil('2026-12-17', lateEvening, BRISBANE)).toBe(1);
      expect(daysUntil('2026-12-17', lateEvening, 'UTC')).toBe(1);
    });

    it('counts calendar days across 25-hour and 23-hour daylight saving days', () => {
      expect(daysUntil('2026-04-06', at('2026-04-03T13:00:00Z'), MELBOURNE)).toBe(2); // from 00:00 AEDT 4 Apr
      expect(daysUntil('2026-10-05', at('2026-10-02T14:30:00Z'), MELBOURNE)).toBe(2); // from 00:30 AEST 3 Oct
    });

    it('handles leap days and ignores the time part of the target', () => {
      expect(daysUntil('2028-03-01', at('2028-02-28T01:00:00Z'), MELBOURNE)).toBe(2);
      expect(daysUntil('2026-12-18T09:00:00.000Z', now)).toBe(1);
    });
  });

  describe('isValidTimeZone', () => {
    it.each(['Australia/Melbourne', 'Australia/Sydney', 'Australia/Brisbane', 'Australia/Adelaide', 'Australia/Darwin', 'Australia/Perth', 'Australia/Hobart', 'UTC'])(
      'accepts %p',
      (tz) => {
        expect(isValidTimeZone(tz)).toBe(true);
      },
    );

    it.each(['', 'Mars/Olympus', 'Australia/Springfield', 'Melbourne', 'AEST', 'Australia/Sydney '])('rejects %p', (tz) => {
      expect(isValidTimeZone(tz)).toBe(false);
    });
  });
});
