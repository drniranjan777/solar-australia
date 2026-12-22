/*
 * Open work held by company members (C24 "Open jobs", C25 removal and suspension warnings, C26 role
 * impact). An assignment is open while its job is not exported or cancelled and:
 *   - job_team: the member is on the job's crew (not removed);
 *   - task: a checklist task assigned to the member is not accepted or not required;
 *   - assignment_group: a draft assignment plan row (not yet applied) names the member.
 * Moving the work to someone else is done from the job's team tab (assignments module, C10).
 */
import { sql, type SQL } from 'drizzle-orm';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';

/** Job statuses after which nothing is left to do for the crew. */
export const CLOSED_JOB_STATUSES = ['exported', 'cancelled'] as const;
/** Task statuses that still need the assignee. */
export const OPEN_TASK_STATUSES = ['not_started', 'in_progress', 'returned', 'on_hold', 'blocked'] as const;

export type OpenWorkKind = 'job_team' | 'task' | 'assignment_group';

export interface OpenWorkRow {
  assignmentId: string;
  kind: OpenWorkKind;
  membershipId: string;
  jobId: string;
  jobNumber: string;
  jobStatus: string;
  label: string;
  dueAt: Date | null;
}

const list = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

/** Union of the open assignments of the given memberships (company scope). */
export function openWorkSql(companyId: string, membershipIds: string[]): SQL {
  const ids = sql.join(membershipIds.map((id) => sql`${id}::uuid`), sql`, `);
  return sql`
    select jt.id as assignment_id, 'job_team' as kind, jt.membership_id, j.id as job_id, j.job_number, j.status as job_status,
      jt.job_role as label, j.scheduled_start_at as due_at
    from job_team jt join jobs j on j.id = jt.job_id
    where jt.company_id = ${companyId}::uuid and jt.membership_id in (${ids}) and jt.removed_at is null
      and j.status not in (${list(CLOSED_JOB_STATUSES)})
    union all
    select t.id, 'task', t.assignee_membership_id, j.id, j.job_number, j.status, t.label, t.due_at
    from job_tasks t join jobs j on j.id = t.job_id
    where t.company_id = ${companyId}::uuid and t.assignee_membership_id in (${ids})
      and t.status in (${list(OPEN_TASK_STATUSES)}) and t.applicability <> 'not_required'
      and j.status not in (${list(CLOSED_JOB_STATUSES)})
    union all
    select g.id, 'assignment_group', g.assignee_membership_id, j.id, j.job_number, j.status, g.group_code, g.due_at
    from job_assignment_groups g join jobs j on j.id = g.job_id
    where g.company_id = ${companyId}::uuid and g.assignee_membership_id in (${ids}) and g.applied_at is null
      and j.status not in (${list(CLOSED_JOB_STATUSES)})`;
}

export async function openWork(tx: Tx, companyId: string, membershipIds: string[]): Promise<OpenWorkRow[]> {
  if (!membershipIds.length) return [];
  const rows = rowsOf<{
    assignment_id: string;
    kind: OpenWorkKind;
    membership_id: string;
    job_id: string;
    job_number: string;
    job_status: string;
    label: string;
    due_at: string | Date | null;
  }>(await tx.execute(sql`select * from (${openWorkSql(companyId, membershipIds)}) w order by w.job_number, w.kind, w.label`));
  return rows.map((r) => ({
    assignmentId: r.assignment_id,
    kind: r.kind,
    membershipId: r.membership_id,
    jobId: r.job_id,
    jobNumber: r.job_number,
    jobStatus: r.job_status,
    label: r.label,
    dueAt: r.due_at == null ? null : r.due_at instanceof Date ? r.due_at : new Date(r.due_at),
  }));
}

/** Distinct open jobs per membership (C24 "Open jobs"). */
export async function openJobCounts(tx: Tx, companyId: string, membershipIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!membershipIds.length) return out;
  const rows = rowsOf<{ membership_id: string; n: number }>(
    await tx.execute(sql`select w.membership_id, count(distinct w.job_id)::int as n from (${openWorkSql(companyId, membershipIds)}) w group by w.membership_id`),
  );
  for (const r of rows) out.set(r.membership_id, Number(r.n));
  return out;
}
