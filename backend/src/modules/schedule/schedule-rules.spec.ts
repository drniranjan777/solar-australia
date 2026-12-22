import { localInstant } from '../assignments/assignment-rules';
import { dayCells, slotsFor, taskTone, weekCell, weekOf, type ScheduleVisit } from './schedule-rules';

const tz = 'Australia/Melbourne';
const at = (date: string, hm: string) => localInstant(date, Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)), tz);

describe('slotsFor', () => {
  it('splits business hours into two-hour columns', () => {
    expect(slotsFor({ start: '08:00', end: '16:00' }).map((s) => `${s.start}–${s.end}`)).toEqual(['08:00–10:00', '10:00–12:00', '12:00–14:00', '14:00–16:00']);
    expect(slotsFor({ start: '08:00', end: '17:00' }).at(-1)).toMatchObject({ start: '16:00', end: '17:00' });
    expect(slotsFor(null)).toEqual([]);
  });
});

describe('weekOf', () => {
  it('returns Monday to Sunday', () => {
    expect(weekOf('2026-12-17')).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
  });
});

describe('dayCells', () => {
  const slots = slotsFor({ start: '08:00', end: '16:00' });
  const date = '2026-12-17';
  const visit: ScheduleVisit = { jobId: 'j1', jobNumber: 'SL-1048', visitType: 'installation', label: null, status: 'scheduled', startsAt: at(date, '08:00'), endsAt: at(date, '13:00'), blocked: false };

  it('labels the arrival slot, later visit slots and due tasks', () => {
    const cells = dayCells({
      date,
      slots,
      timeZone: tz,
      availability: null,
      visits: [visit],
      tasks: [{ jobId: 'j1', jobNumber: 'SL-1048', label: 'Installer sign-off', status: 'not_started', evidenceType: 'signature', dueAt: at(date, '15:00'), blocked: false }],
    });
    expect(cells.map((c) => c.entries.map((e) => `${e.tone}:${e.label}`))).toEqual([['b:SL-1048 • Arrival'], ['b:Installation'], ['b:Installation'], ['y:Installer sign-off']]);
    expect(cells[0]!.bookedMinutes).toBe(120);
    expect(cells[2]!.bookedMinutes).toBe(60);
  });

  it('marks free slots available, leave and outside the working pattern', () => {
    expect(dayCells({ date, slots, timeZone: tz, availability: null, visits: [], tasks: [] }).every((c) => c.state === 'available')).toBe(true);
    const leave = dayCells({ date, slots, timeZone: tz, availability: { leave: [{ from: date, to: date, note: 'Annual leave' }] }, visits: [], tasks: [] });
    expect(leave[0]).toMatchObject({ state: 'leave', note: 'Annual leave' });
    const partTime = dayCells({ date, slots, timeZone: tz, availability: { weekly: { thu: [{ start: '08:00', end: '12:00' }] } }, visits: [], tasks: [] });
    expect(partTime.map((c) => c.state)).toEqual(['available', 'available', 'unavailable', 'unavailable']);
    const off = dayCells({ date, slots, timeZone: tz, availability: { weekly: { mon: [{ start: '08:00', end: '16:00' }] } }, visits: [], tasks: [] });
    expect(off[0]).toMatchObject({ state: 'unavailable', note: 'Non-working day' });
  });
});

describe('tones and week cells', () => {
  it('ranks blockers red, waiting yellow, done green', () => {
    expect(taskTone({ status: 'returned', evidenceType: 'photo', blocked: false })).toBe('r');
    expect(taskTone({ status: 'not_started', evidenceType: 'photo', blocked: true })).toBe('r');
    expect(taskTone({ status: 'not_started', evidenceType: 'document', blocked: false })).toBe('y');
    expect(taskTone({ status: 'accepted', evidenceType: 'photo', blocked: false })).toBe('g');
    expect(taskTone({ status: 'in_progress', evidenceType: 'serial_scan', blocked: false })).toBe('b');
  });

  it('shows one pill per job with booked minutes', () => {
    const date = '2026-12-17';
    const cell = weekCell({
      date,
      timeZone: tz,
      availability: null,
      slotIndex: 3,
      visits: [{ jobId: 'j1', jobNumber: 'SL-1048', visitType: 'installation', label: null, status: 'scheduled', startsAt: at(date, '08:00'), endsAt: at(date, '16:00'), blocked: false }],
      tasks: [{ jobId: 'j1', jobNumber: 'SL-1048', label: 'Module check', status: 'returned', evidenceType: 'photo', dueAt: at(date, '12:00'), blocked: false }],
    });
    expect(cell).toMatchObject({ state: 'booked', bookedMinutes: 480, entries: [{ jobNumber: 'SL-1048', label: 'SL-1048', tone: 'r' }] });
  });
});
