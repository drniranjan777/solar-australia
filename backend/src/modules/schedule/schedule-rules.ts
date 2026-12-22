/**
 * Pure rules of the crew schedule (company-admin-1 C31): two-hour slots across the company's business
 * hours, cell state from leave / weekly pattern / bookings, entry labels and tones. No database access.
 */
import type { MembershipAvailability } from '../../database/schema';
import { addIsoDays, formatHm, localInstant, onLeave, parseHm, weekdayOf, workingIntervals } from '../assignments/assignment-rules';

export type ScheduleTone = 'b' | 'r' | 'y' | 'g';
export type CellState = 'booked' | 'available' | 'leave' | 'unavailable';

export const SLOT_MINUTES = 120;

export interface Slot {
  start: string;
  end: string;
  startMinutes: number;
  endMinutes: number;
}

/** Two-hour columns from businessHours (08:00–16:00 → four); a short last slot ends at closing time. */
export function slotsFor(businessHours: { start: string; end: string } | null): Slot[] {
  const s = parseHm(businessHours?.start);
  const e = parseHm(businessHours?.end);
  if (s === null || e === null || e <= s) return [];
  const out: Slot[] = [];
  for (let m = s; m < e; m += SLOT_MINUTES) {
    const end = Math.min(m + SLOT_MINUTES, e);
    out.push({ start: formatHm(m), end: formatHm(end), startMinutes: m, endMinutes: end });
  }
  return out;
}

/** Monday of the week containing the date, and the seven dates Monday–Sunday. */
export function weekOf(isoDate: string): string[] {
  const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const monday = addIsoDays(isoDate, -order.indexOf(weekdayOf(isoDate)));
  return Array.from({ length: 7 }, (_, i) => addIsoDays(monday, i));
}

export interface ScheduleVisit {
  jobId: string;
  jobNumber: string;
  visitType: 'installation' | 'inspection' | 'site_check' | 'return_visit';
  label: string | null;
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  startsAt: Date;
  endsAt: Date;
  /** The member has an open blocker issue on this job. */
  blocked: boolean;
}

export interface ScheduleTask {
  jobId: string;
  jobNumber: string;
  label: string;
  status: string;
  evidenceType: string;
  dueAt: Date;
  blocked: boolean;
}

export interface ScheduleEntry {
  jobId: string;
  jobNumber: string;
  label: string;
  tone: ScheduleTone;
}

export const VISIT_TYPE_LABELS: Record<ScheduleVisit['visitType'], string> = {
  installation: 'Installation',
  inspection: 'Inspection',
  site_check: 'Site checks',
  return_visit: 'Return visit',
};

const WAITING_EVIDENCE = new Set(['signature', 'document', 'review']);

/** Tone of a task: red open blocker / returned, green accepted, yellow sign-off or document waiting, else blue. */
export function taskTone(t: Pick<ScheduleTask, 'status' | 'evidenceType' | 'blocked'>): ScheduleTone {
  if (t.blocked || t.status === 'returned' || t.status === 'blocked') return 'r';
  if (t.status === 'accepted' || t.status === 'not_required') return 'g';
  if (WAITING_EVIDENCE.has(t.evidenceType) || t.status === 'on_hold' || t.status === 'submitted') return 'y';
  return 'b';
}

const overlaps = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) => aStart < bEnd && bStart < aEnd;

export interface DayCell {
  slotIndex: number;
  date: string;
  state: CellState;
  entries: ScheduleEntry[];
  bookedMinutes: number;
  note: string | null;
}

/**
 * One member's day row. Visits put "{job} • Arrival" in their first slot and the visit type later;
 * tasks due in a slot show their group short label with the task tone. Free slots read Available
 * inside the working pattern (or when none is recorded), Unavailable outside it, Leave on leave days.
 */
export function dayCells(input: {
  date: string;
  slots: readonly Slot[];
  timeZone: string;
  availability: MembershipAvailability | null;
  visits: readonly ScheduleVisit[];
  tasks: readonly ScheduleTask[];
}): DayCell[] {
  const leave = onLeave(input.availability, input.date);
  const intervals = workingIntervals(input.availability, input.date);
  const nonWorking = intervals !== null && intervals.length === 0;
  return input.slots.map((slot, slotIndex) => {
    const from = localInstant(input.date, slot.startMinutes, input.timeZone);
    const to = localInstant(input.date, slot.endMinutes, input.timeZone);
    const entries: ScheduleEntry[] = [];
    const push = (e: ScheduleEntry) => {
      if (!entries.some((x) => x.jobId === e.jobId && x.label === e.label)) entries.push(e);
    };
    // Work due at closing time belongs to the last column.
    const last = slotIndex === input.slots.length - 1;
    const tasks = input.tasks.filter((t) => t.dueAt >= from && (t.dueAt < to || (last && t.dueAt.getTime() === to.getTime())));
    let booked = 0;
    for (const v of input.visits.filter((x) => x.status !== 'cancelled' && overlaps(x.startsAt, x.endsAt, from, to))) {
      booked += Math.round((Math.min(v.endsAt.getTime(), to.getTime()) - Math.max(v.startsAt.getTime(), from.getTime())) / 60_000);
      const tone: ScheduleTone = v.blocked ? 'r' : v.status === 'completed' ? 'g' : 'b';
      const first = v.startsAt >= from && v.startsAt < to;
      const jobTasks = tasks.filter((t) => t.jobId === v.jobId);
      if (first) push({ jobId: v.jobId, jobNumber: v.jobNumber, label: `${v.jobNumber} • ${v.visitType === 'installation' ? 'Arrival' : (v.label ?? VISIT_TYPE_LABELS[v.visitType])}`, tone });
      else if (!jobTasks.length) push({ jobId: v.jobId, jobNumber: v.jobNumber, label: v.label ?? VISIT_TYPE_LABELS[v.visitType], tone });
    }
    for (const t of tasks) push({ jobId: t.jobId, jobNumber: t.jobNumber, label: t.label, tone: taskTone(t) });
    let state: CellState;
    let note: string | null = null;
    if (entries.length) state = 'booked';
    else if (leave) {
      state = 'leave';
      note = leave.note?.trim() || null;
    } else if (intervals !== null && !intervals.some((i) => i.start < slot.endMinutes && slot.startMinutes < i.end)) {
      state = 'unavailable';
      note = nonWorking ? 'Non-working day' : null;
    } else state = 'available';
    return { slotIndex, date: input.date, state, entries, bookedMinutes: Math.max(0, booked), note };
  });
}

/** One member's week cell: job pills (job number) and booked hours of the day. */
export function weekCell(input: {
  date: string;
  timeZone: string;
  availability: MembershipAvailability | null;
  visits: readonly ScheduleVisit[];
  tasks: readonly ScheduleTask[];
  slotIndex: number;
}): DayCell {
  const from = localInstant(input.date, 0, input.timeZone);
  const to = localInstant(addIsoDays(input.date, 1), 0, input.timeZone);
  const entries: ScheduleEntry[] = [];
  let booked = 0;
  const toneRank: Record<ScheduleTone, number> = { r: 3, y: 2, b: 1, g: 0 };
  const add = (jobId: string, jobNumber: string, tone: ScheduleTone) => {
    const existing = entries.find((e) => e.jobId === jobId);
    if (!existing) entries.push({ jobId, jobNumber, label: jobNumber, tone });
    else if (toneRank[tone] > toneRank[existing.tone]) existing.tone = tone;
  };
  for (const v of input.visits.filter((x) => x.status !== 'cancelled' && overlaps(x.startsAt, x.endsAt, from, to))) {
    booked += Math.round((Math.min(v.endsAt.getTime(), to.getTime()) - Math.max(v.startsAt.getTime(), from.getTime())) / 60_000);
    add(v.jobId, v.jobNumber, v.blocked ? 'r' : v.status === 'completed' ? 'g' : 'b');
  }
  for (const t of input.tasks.filter((x) => x.dueAt >= from && x.dueAt < to)) add(t.jobId, t.jobNumber, taskTone(t));
  const leave = onLeave(input.availability, input.date);
  const intervals = workingIntervals(input.availability, input.date);
  let state: CellState = 'available';
  let note: string | null = null;
  if (entries.length) state = 'booked';
  else if (leave) {
    state = 'leave';
    note = leave.note?.trim() || null;
  } else if (intervals !== null && intervals.length === 0) {
    state = 'unavailable';
    note = 'Non-working day';
  }
  return { slotIndex: input.slotIndex, date: input.date, state, entries, bookedMinutes: booked, note };
}
