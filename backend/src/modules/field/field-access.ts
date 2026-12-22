/*
 * Field app access rules (field-app-1 §0.5): app-surface sessions only, assigned work only. Unknown,
 * cross-tenant and unassigned jobs are 404 so nothing is disclosed (BRD p14); a known resource the caller
 * may not act on is 403 with a stable code.
 */
import { type SQL, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { DEFAULT_TIMEZONE } from '../../common/utils/dates';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';

/** /field/* routes refuse company (web) and platform sessions, whatever permissions they hold. */
export function assertFieldSession(actor: Actor): void {
  if (actor.surface !== 'field' || !actor.companyId || !actor.membershipId) {
    throw new ForbiddenError('This action is only available in the Solara field app.', 'FIELD_SESSION_REQUIRED');
  }
}

/** A job of the caller's company joined with the caller's active place on its team. */
export interface FieldJob {
  id: string;
  company_id: string;
  job_number: string;
  job_sequence_no: number;
  name: string | null;
  job_type: string;
  status: string;
  material_version: number;
  package_version: number;
  package_updated_at: Date | string | null;
  row_version: number;
  installation_date: string | null;
  scheduled_start_at: Date | string | null;
  scheduled_end_at: Date | string | null;
  template_version_id: string | null;
  customer_id: string | null;
  site_id: string | null;
  reviewer_membership_id: string | null;
  account_manager_membership_id: string | null;
  notes: string | null;
  dc_kw: string | null;
  ac_kw: string | null;
  battery_usable_kwh: string | null;
  battery_nominal_kwh: string | null;
  panel_count: number;
  inverter_count: number;
  battery_module_count: number;
  field_submitted_at: Date | string | null;
  latest_field_submission_id: string | null;
  first_field_activity_at: Date | string | null;
  /** The caller's job roles on this job (several rows are possible, e.g. installer + electrician). */
  my_roles: string[];
  is_lead: boolean;
  company_timezone: string;
}

/**
 * The job if the caller is an active member of its team (job_team.status = 'active'), else 404. Planned
 * (not yet dispatched) and removed members are not on the job for the field app.
 */
export async function loadFieldJob(tx: Tx, actor: Actor, jobId: string, opts: { lock?: boolean } = {}): Promise<FieldJob> {
  assertFieldSession(actor);
  // Lock first so the row read below is the one this transaction will change (field submission).
  if (opts.lock) await tx.execute(sql`select id from jobs where id = ${jobId} and company_id = ${actor.companyId!} for update`);
  const row = firstRow<FieldJob>(
    await tx.execute(sql`
      select j.id, j.company_id, j.job_number, j.job_sequence_no, j.name, j.job_type, j.status, j.material_version, j.package_version, j.package_updated_at,
        j.row_version, j.installation_date::text as installation_date, j.scheduled_start_at, j.scheduled_end_at, j.template_version_id, j.customer_id, j.site_id,
        j.reviewer_membership_id, j.account_manager_membership_id, j.notes, j.dc_kw, j.ac_kw, j.battery_usable_kwh, j.battery_nominal_kwh,
        j.panel_count, j.inverter_count, j.battery_module_count, j.field_submitted_at, j.latest_field_submission_id, j.first_field_activity_at,
        tm.roles as my_roles, tm.is_lead, coalesce(c.timezone, ${DEFAULT_TIMEZONE}) as company_timezone
      from jobs j
      join companies c on c.id = j.company_id
      join lateral (select array_agg(distinct x.job_role) as roles, bool_or(x.is_primary) as is_lead from job_team x
        where x.job_id = j.id and x.user_id = ${actor.userId} and x.membership_id = ${actor.membershipId!} and x.status = 'active' and x.removed_at is null) tm on tm.roles is not null
      where j.id = ${jobId} and j.company_id = ${actor.companyId!} and j.status <> 'draft'`),
  );
  if (!row) throw new NotFoundError('job', 'Job not found.');
  return { ...row, material_version: Number(row.material_version), package_version: Number(row.package_version), is_lead: !!row.is_lead };
}

/**
 * SQL predicate shared by every /field/* reader (documents, signatures, evidence previews, field issues):
 * the caller's own membership is an active member of the job's team (status 'active', not removed) and
 * the job has left draft. Planned (not yet dispatched) and removed members do not reach the job.
 */
export function activeFieldMemberSql(actor: Actor, jobId: SQL | string): SQL {
  return sql`exists (select 1 from job_team fx join jobs fj on fj.id = fx.job_id
    where fx.job_id = ${jobId} and fx.user_id = ${actor.userId} and fx.membership_id = ${actor.membershipId ?? null}::uuid
      and fx.status = 'active' and fx.removed_at is null and fj.status <> 'draft' and fj.company_id = ${actor.companyId ?? null}::uuid)`;
}

/** Whether the caller is an active member of the job's team on a job that has left draft (see loadFieldJob). */
export async function isActiveFieldMember(tx: Tx, actor: Actor, jobId: string): Promise<boolean> {
  if (actor.surface !== 'field' || !actor.membershipId || !actor.companyId) return false;
  return !!firstRow<{ ok: boolean }>(await tx.execute(sql`select ${activeFieldMemberSql(actor, jobId)} as ok`))?.ok;
}

/** Ids of the jobs the caller is actively assigned to (job lists, home). */
export async function assignedJobIds(tx: Tx, actor: Actor): Promise<string[]> {
  assertFieldSession(actor);
  return rowsOf<{ job_id: string }>(
    await tx.execute(sql`select distinct x.job_id from job_team x join jobs j on j.id = x.job_id
      where x.user_id = ${actor.userId} and x.membership_id = ${actor.membershipId!} and x.status = 'active' and x.removed_at is null
        and j.company_id = ${actor.companyId!} and j.status <> 'draft'`),
  ).map((r) => r.job_id);
}

/** Display name of a user ("Leo Chen"). */
export async function userName(tx: Tx, userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null;
  const row = firstRow<{ name: string }>(await tx.execute(sql`select btrim(first_name || ' ' || last_name) as name from users where id = ${userId}`));
  return row?.name ?? null;
}

/** Display name of a membership's user. */
export async function memberName(tx: Tx, membershipId: string | null | undefined): Promise<{ userId: string; name: string } | null> {
  if (!membershipId) return null;
  const row = firstRow<{ user_id: string; name: string }>(
    await tx.execute(sql`select u.id as user_id, btrim(u.first_name || ' ' || u.last_name) as name from memberships m join users u on u.id = m.user_id where m.id = ${membershipId}`),
  );
  return row ? { userId: row.user_id, name: row.name } : null;
}

/**
 * Active members of the company holding a permission at any scope (reviewers notified of site reviews
 * and field submissions). Reads role grants; never invents recipients.
 */
export async function membersWithPermission(tx: Tx, companyId: string, permission: string): Promise<Array<{ membershipId: string; userId: string }>> {
  return rowsOf<{ membership_id: string; user_id: string }>(
    await tx.execute(sql`select distinct m.id as membership_id, m.user_id from memberships m
      join membership_roles mr on mr.membership_id = m.id
      join role_permissions rp on rp.role_id = mr.role_id
      where m.company_id = ${companyId} and m.status = 'active' and rp.permission = ${permission}`),
  ).map((r) => ({ membershipId: r.membership_id, userId: r.user_id }));
}
