/*
 * Site-time helpers for due times and the arrival window (company time zone, en-AU).
 */

function parts(instant: Date, timeZone: string) {
  const out: Record<string, number> = {};
  for (const p of new Intl.DateTimeFormat('en-AU', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instant)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return out as { year: number; month: number; day: number; hour: number; minute: number };
}

/** "YYYY-MM-DD" of an instant in the zone. */
export function localDate(iso: string, timeZone: string): string {
  const p = parts(new Date(iso), timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** "HH:mm" of an instant in the zone. */
export function localTime(iso: string, timeZone: string): string {
  const p = parts(new Date(iso), timeZone);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/** ISO instant for a wall-clock date and "HH:mm" in the zone (daylight saving aware). */
export function zonedInstant(isoDate: string, hhmm: string, timeZone: string): string {
  const [y, mo, d] = isoDate.split('-').map(Number) as [number, number, number];
  const [h, mi] = hhmm.split(':').map(Number) as [number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let instant = guess;
  for (let i = 0; i < 2; i += 1) {
    const p = parts(new Date(instant), timeZone);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    instant += guess - shown;
  }
  return new Date(instant).toISOString();
}

/** Quarter-hour times "06:00"…"20:00" for due and arrival selects. */
export function quarterHours(from = 6 * 60, to = 20 * 60): Array<{ value: string; label: string }> {
  const out: Array<{ value: string; label: string }> = [];
  for (let m = from; m <= to; m += 15) {
    const v = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    out.push({ value: v, label: v });
  }
  return out;
}
