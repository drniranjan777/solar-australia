import { and, desc, eq, sql } from 'drizzle-orm';
import type { Tx } from '../../database/db.types';
import { affectedRows, rowsOf } from '../../database/rows';
import { supportAccessEvents, users } from '../../database/schema';
import type { SupportAccessEventView } from './dto/support-access.response';

export const SCOPE_LABELS: Record<string, string> = {
  upload_event: 'One upload event',
  delivery_log: 'Delivery log',
  invoice_check: 'Invoice check',
  job_record: 'Job record (read-only)',
  user_access: 'User access check',
};

/** C51 "Reason" label per scope; the free-text purpose is the detail. */
export const SCOPE_REASON_LABELS: Record<string, string> = {
  upload_event: 'Upload error investigation',
  delivery_log: 'Message delivery check',
  invoice_check: 'Invoice check',
  job_record: 'Job record review',
  user_access: 'User access check',
};

export const JOB_SCOPES = new Set(['upload_event', 'job_record']);

export const SUPPORT_DECIDED_TOPIC = 'support_access.decided';

/** Company-facing status (C51): active is "granted"; a lapsed request shows as expired. */
export function companyStatusOf(status: string): string {
  if (status === 'active') return 'granted';
  if (status === 'lapsed') return 'expired';
  return status;
}

export const RESULT_LABELS: Record<string, string> = {
  pending: 'Pending',
  active: 'Granted',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  lapsed: 'Not answered',
  revoked: 'Revoked',
  ended: 'Ended',
  expired: 'Expired',
};

export function durationLabel(minutes: number): string {
  if (minutes % 60 === 0) return `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}`;
  return `${minutes} minutes`;
}

/**
 * Pending requests past their decision window lapse; active grants past their expiry expire
 * (auto-revoke on expiry, BRD p5). Run before every read and by the minute sweep. RLS limits a
 * tenant-scope transaction to its own grants.
 */
export async function sweepSupportGrants(tx: Tx, now = new Date()): Promise<number> {
  const lapsed = affectedRows(
    await tx.execute(
      sql`update support_grants set status = 'lapsed', updated_at = now(), row_version = row_version + 1 where status = 'pending' and request_expires_at <= ${now}`,
    ),
  );
  const expired = affectedRows(
    await tx.execute(
      sql`update support_grants set status = 'expired', updated_at = now(), row_version = row_version + 1 where status = 'active' and expires_at <= ${now}`,
    ),
  );
  return lapsed + expired;
}

export async function accessLog(tx: Tx, grantId: string): Promise<SupportAccessEventView[]> {
  const rows = await tx
    .select({ e: supportAccessEvents, first: users.firstName, last: users.lastName })
    .from(supportAccessEvents)
    .leftJoin(users, eq(users.id, supportAccessEvents.actorUserId))
    .where(and(eq(supportAccessEvents.supportGrantId, grantId)))
    .orderBy(desc(supportAccessEvents.occurredAt))
    .limit(200);
  return rows.map(({ e, first, last }) => ({
    id: e.id,
    occurredAt: e.occurredAt.toISOString(),
    actorName: first ? `${first} ${last ?? ''}`.trim() : 'Platform support',
    action: e.action,
    objectType: e.objectType,
    objectId: e.objectId ?? null,
    result: e.result,
    denialCode: e.denialCode ?? null,
  }));
}

/** Active web members of a company holding support.approve (C51 approvers). */
export async function approverUserIds(tx: Tx, companyId: string): Promise<string[]> {
  const rows = await tx.execute(sql`select distinct m.user_id from memberships m
    join membership_roles mr on mr.membership_id = m.id
    join roles r on r.id = mr.role_id and r.archived_at is null and r.scope = 'company'
    join role_permissions rp on rp.role_id = r.id and rp.permission = 'support.approve' and rp.web_access
    where m.company_id = ${companyId} and m.status = 'active' and m.web_access`);
  return rowsOf<{ user_id: string }>(rows).map((r) => r.user_id);
}

/**
 * Names of the company roles that can approve support access (support.approve with web access),
 * with how many active web members hold them. Used for the S20 "Approver" line instead of a fixed label.
 */
export async function approverRoles(tx: Tx, companyId: string): Promise<{ names: string[]; approverCount: number }> {
  const rows = await tx.execute(sql`select r.name, count(distinct m.user_id) filter (where m.status = 'active' and m.web_access)::int as holders
    from roles r
    join role_permissions rp on rp.role_id = r.id and rp.permission = 'support.approve' and rp.web_access
    left join membership_roles mr on mr.role_id = r.id
    left join memberships m on m.id = mr.membership_id and m.company_id = ${companyId}
    where r.archived_at is null and r.scope = 'company' and (r.company_id is null or r.company_id = ${companyId})
    group by r.name
    order by r.name`);
  const list = rowsOf<{ name: string; holders: number }>(rows);
  const held = list.filter((r) => Number(r.holders) > 0);
  return { names: (held.length ? held : list).map((r) => r.name), approverCount: (await approverUserIds(tx, companyId)).length };
}

/** "Company Admin" / "Company Admin or Operations Manager". */
export function approverLabelOf(names: string[]): string {
  if (!names.length) return 'No approver role';
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}
