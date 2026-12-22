import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ValidationFailedError } from '../../common/errors/app-errors';
import { localIsoDate } from '../../common/utils/dates';
import { DbService } from '../../database/db.service';
import { rowsOf } from '../../database/rows';
import type { JobRole } from '../../database/schema';
import { addIsoDays, JOB_ROLE_LABELS, localInstant, OFFERED_JOB_ROLES } from '../assignments/assignment-rules';
import { companyContext, loadCrew } from '../assignments/crew-data';
import type { ScheduleQueryDto } from './dto/schedule.dto';
import type { ScheduleResponse, ScheduleRowView } from './dto/schedule.response';
import { dayCells, type ScheduleTask, type ScheduleVisit, slotsFor, weekCell, weekOf } from './schedule-rules';

const ROLE_PLURALS: Record<string, string> = { installer: 'Installers', technician: 'Technicians', designer: 'Designers', electrician: 'Electricians' };
const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Crew schedule (company-admin-1 C31): active members holding a field or sign-off job role, their job
 * visits and the tasks due to them, in two-hour business-hours slots (day) or Monday–Sunday (week).
 * Read only; crews change in C07/C10. Bookings only, never positions (BRD p14).
 */
@Injectable()
export class ScheduleService {
  constructor(private readonly db: DbService) {}

  async schedule(actor: Actor, query: ScheduleQueryDto): Promise<ScheduleResponse> {
    return this.db.tx(async (tx) => {
      const company = await companyContext(tx, actor.companyId!);
      const tz = company.timezone;
      const today = localIsoDate(new Date(), tz);
      const date = query.date ?? today;
      if (Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
        throw ValidationFailedError.field('date', 'Enter a real date.');
      }
      const view = query.view ?? 'day';
      const days = view === 'week' ? weekOf(date) : [date];
      const from = localInstant(days[0]!, 0, tz);
      const to = localInstant(addIsoDays(days.at(-1)!, 1), 0, tz);

      const crew = (await loadCrew(tx, actor.companyId!)).filter((m) => m.status === 'active' && m.jobRoles.length > 0);
      const roleOptions = OFFERED_JOB_ROLES.map((r) => ({ value: r, label: ROLE_PLURALS[r] ?? JOB_ROLE_LABELS[r], count: crew.filter((m) => m.jobRoles.includes(r)).length })).filter((o) => o.count > 0);
      const roleOf = (roles: readonly JobRole[]): JobRole | undefined => (query.roles?.length ? roles.find((r) => query.roles!.includes(r)) : roles[0]);
      const rank = (r: JobRole) => OFFERED_JOB_ROLES.indexOf(r);
      const members = crew
        .filter((m) => roleOf(m.jobRoles) && (!query.memberIds?.length || query.memberIds.includes(m.memberId)))
        .map((m) => ({ ...m, role: roleOf(m.jobRoles)! }))
        .sort((a, b) => rank(a.role) - rank(b.role) || a.name.localeCompare(b.name, 'en-AU'));
      const memberOptions = crew
        .map((m) => ({ memberId: m.memberId, name: m.name, roleLabel: JOB_ROLE_LABELS[m.jobRoles[0]!] }))
        .sort((a, b) => a.name.localeCompare(b.name, 'en-AU'));
      const ids = members.map((m) => m.memberId);
      const idList = sql.join(ids.map((id) => sql`${id}::uuid`).concat(sql`null::uuid`), sql`, `);

      const visitRows = ids.length
        ? rowsOf<{ membership_id: string; job_id: string; job_number: string; visit_type: ScheduleVisit['visitType']; label: string | null; status: ScheduleVisit['status']; starts_at: string | Date; ends_at: string | Date; blocked: boolean }>(
            await tx.execute(sql`
              select vm.membership_id, v.job_id, j.job_number, v.visit_type, v.label, v.status, v.starts_at, v.ends_at,
                exists (select 1 from review_issues i where i.job_id = v.job_id and i.owner_membership_id = vm.membership_id
                  and i.severity = 'blocker' and i.status in ('open', 'resubmitted', 'under_assessment')) as blocked
              from job_visit_members vm
              join job_visits v on v.id = vm.visit_id
              join jobs j on j.id = v.job_id
              where vm.company_id = ${actor.companyId} and vm.removed_at is null and vm.membership_id in (${idList})
                and v.status <> 'cancelled' and j.status not in ('draft', 'cancelled')
                and v.starts_at < ${to} and v.ends_at > ${from}
              order by v.starts_at`),
          )
        : [];
      const taskRows = ids.length
        ? rowsOf<{ membership_id: string; job_id: string; job_number: string; label: string; status: string; evidence_type: string; due_at: string | Date; blocked: boolean }>(
            await tx.execute(sql`
              select t.assignee_membership_id as membership_id, t.job_id, j.job_number,
                coalesce(g.short_label, t.label) as label, t.status, t.evidence_type, t.due_at,
                exists (select 1 from review_issues i where i.job_task_id = t.id and i.severity = 'blocker'
                  and i.status in ('open', 'resubmitted', 'under_assessment')) as blocked
              from job_tasks t
              join jobs j on j.id = t.job_id
              left join task_assignment_groups g on g.template_version_id = j.template_version_id and g.code = t.assignment_group_code
              where t.company_id = ${actor.companyId} and t.assignee_membership_id in (${idList})
                and t.status <> 'not_required' and t.due_at >= ${from} and t.due_at < ${to}
                and j.status not in ('draft', 'cancelled')
              order by t.due_at, t.display_order`),
          )
        : [];
      const visitsOf = (id: string): ScheduleVisit[] =>
        visitRows
          .filter((v) => v.membership_id === id)
          .map((v) => ({ jobId: v.job_id, jobNumber: v.job_number, visitType: v.visit_type, label: v.label, status: v.status, startsAt: new Date(v.starts_at), endsAt: new Date(v.ends_at), blocked: !!v.blocked }));
      const tasksOf = (id: string): ScheduleTask[] =>
        taskRows
          .filter((t) => t.membership_id === id)
          .map((t) => ({ jobId: t.job_id, jobNumber: t.job_number, label: t.label, status: t.status, evidenceType: t.evidence_type, dueAt: new Date(t.due_at), blocked: !!t.blocked }));

      const slots = slotsFor(company.businessHours);
      const rows: ScheduleRowView[] = members.map((m) => {
        const visits = visitsOf(m.memberId);
        const tasks = tasksOf(m.memberId);
        const cells =
          view === 'day'
            ? dayCells({ date, slots, timeZone: tz, availability: m.availability, visits, tasks })
            : days.map((d, i) => weekCell({ date: d, timeZone: tz, availability: m.availability, visits, tasks, slotIndex: i }));
        return { memberId: m.memberId, name: m.name, role: m.role, roleLabel: JOB_ROLE_LABELS[m.role], cells };
      });
      return {
        view,
        date,
        today,
        timezone: tz,
        businessHoursSet: slots.length > 0,
        slots: slots.map((s) => ({ start: s.start, end: s.end })),
        days: view === 'week' ? days.map((d, i) => ({ date: d, label: `${WEEKDAY_SHORT[i]} ${Number(d.slice(8))}`, isToday: d === today })) : [],
        rows,
        roleOptions,
        memberOptions,
        hasCrew: crew.length > 0,
      };
    });
  }
}
