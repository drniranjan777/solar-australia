/*
 * Database reads shared by the assignments and schedule modules: crew members with their job roles,
 * current credentials and availability; installation bookings; the company’s time zone and business
 * hours; the job-role credential requirements setting. Every query runs on the caller’s tenant-scoped
 * transaction (RLS) and filters by company explicitly as well.
 */
import { sql } from 'drizzle-orm';
import type { AuState } from '../../common/validation/au';
import { DEFAULT_TIMEZONE } from '../../common/utils/dates';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import type { CredentialScope, CredentialStatus, CredentialType, JobRole, JobRoleCredentialRequirements, MembershipAvailability } from '../../database/schema';
import { readSetting } from '../checklists/checklist-support';
import { type Booking, type CredentialInput, eligibleJobRoles, type MemberRoleInfo, parseHm } from './assignment-rules';

export interface CrewMember {
  memberId: string;
  userId: string;
  firstName: string;
  name: string;
  email: string | null;
  status: 'invited' | 'active' | 'suspended' | 'removed';
  appAccess: boolean;
  webAccess: boolean;
  availability: MembershipAvailability | null;
  jobRoles: JobRole[];
  credentials: CredentialInput[];
}

const json = <T>(v: unknown): T | null => (v == null ? null : typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));
const isoDate = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** Members of the company (not removed unless asked), optionally limited to ids. */
export async function loadCrew(tx: Tx, companyId: string, options: { ids?: readonly string[]; includeRemoved?: boolean } = {}): Promise<CrewMember[]> {
  if (options.ids && !options.ids.length) return [];
  const idFilter = options.ids ? sql`and m.id in (${sql.join(options.ids.map((id) => sql`${id}::uuid`), sql`, `)})` : sql``;
  const statusFilter = options.includeRemoved ? sql`` : sql`and m.status <> 'removed'`;
  const rows = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`
      select m.id, m.user_id, m.status, m.app_access, m.web_access, m.availability, u.first_name, u.last_name, u.email
      from memberships m join users u on u.id = m.user_id
      where m.company_id = ${companyId} ${statusFilter} ${idFilter}
      order by lower(u.first_name), lower(u.last_name)`),
  );
  if (!rows.length) return [];
  const ids = rows.map((r) => String(r.id));
  const idList = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
  const roleRows = rowsOf<{ membership_id: string; kind: 'system' | 'custom'; code: string | null; permissions: string[] | null }>(
    await tx.execute(sql`
      select mr.membership_id, r.kind, r.code,
        coalesce((select array_agg(rp.permission) from role_permissions rp where rp.role_id = r.id), '{}') as permissions
      from membership_roles mr join roles r on r.id = mr.role_id
      where mr.membership_id in (${idList}) and r.archived_at is null`),
  );
  const credRows = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`
      select id, membership_id, type, number, issuer, state, scope, valid_from, expires_on, status, superseded_by_id
      from credentials where company_id = ${companyId} and membership_id in (${idList}) and superseded_by_id is null
      order by expires_on desc nulls last, created_at desc`),
  );
  const rolesBy = new Map<string, MemberRoleInfo[]>();
  for (const r of roleRows) {
    const list = rolesBy.get(r.membership_id) ?? [];
    list.push({ kind: r.kind, code: r.code, permissions: r.permissions ?? [] });
    rolesBy.set(r.membership_id, list);
  }
  const credsBy = new Map<string, CredentialInput[]>();
  for (const c of credRows) {
    const key = String(c.membership_id);
    const list = credsBy.get(key) ?? [];
    list.push({
      id: String(c.id),
      type: c.type as CredentialType,
      number: String(c.number),
      issuer: (c.issuer as string | null) ?? null,
      state: (c.state as AuState | null) ?? null,
      scope: (c.scope as CredentialScope | null) ?? null,
      validFrom: isoDate(c.valid_from),
      expiresOn: isoDate(c.expires_on),
      status: c.status as CredentialStatus,
      supersededById: (c.superseded_by_id as string | null) ?? null,
    });
    credsBy.set(key, list);
  }
  return rows.map((r) => {
    const id = String(r.id);
    const first = String(r.first_name ?? '');
    const name = `${first} ${String(r.last_name ?? '')}`.trim() || 'Team member';
    return {
      memberId: id,
      userId: String(r.user_id),
      firstName: first,
      name,
      email: (r.email as string | null) ?? null,
      status: r.status as CrewMember['status'],
      appAccess: r.app_access === true,
      webAccess: r.web_access === true,
      availability: json<MembershipAvailability>(r.availability),
      jobRoles: eligibleJobRoles(rolesBy.get(id) ?? []),
      credentials: credsBy.get(id) ?? [],
    };
  });
}

/** Scheduled installation visits of the members overlapping [from, to), excluding one job. */
export async function loadBookings(tx: Tx, companyId: string, memberIds: readonly string[], from: Date, to: Date, excludeJobId?: string): Promise<Map<string, Booking[]>> {
  const out = new Map<string, Booking[]>();
  if (!memberIds.length) return out;
  const rows = rowsOf<{ membership_id: string; job_id: string; job_number: string; starts_at: string | Date; ends_at: string | Date }>(
    await tx.execute(sql`
      select vm.membership_id, v.job_id, j.job_number, v.starts_at, v.ends_at
      from job_visit_members vm
      join job_visits v on v.id = vm.visit_id
      join jobs j on j.id = v.job_id
      where vm.company_id = ${companyId} and vm.removed_at is null and v.status in ('scheduled', 'in_progress')
        and j.status not in ('cancelled', 'draft')
        and vm.membership_id in (${sql.join(memberIds.map((id) => sql`${id}::uuid`), sql`, `)})
        and v.starts_at < ${to.toISOString()}::timestamptz and v.ends_at > ${from.toISOString()}::timestamptz
        ${excludeJobId ? sql`and v.job_id <> ${excludeJobId}` : sql``}
      order by v.starts_at`),
  );
  for (const r of rows) {
    const list = out.get(r.membership_id) ?? [];
    list.push({ jobId: r.job_id, jobNumber: r.job_number, startsAt: new Date(r.starts_at), endsAt: new Date(r.ends_at) });
    out.set(r.membership_id, list);
  }
  return out;
}

export interface CompanyContext {
  name: string;
  timezone: string;
  /** Company business hours ("HH:mm"), null when the company has not set them. */
  businessHours: { start: string; end: string } | null;
}

export async function companyContext(tx: Tx, companyId: string): Promise<CompanyContext> {
  const row = firstRow<{ trading_name: string; timezone: string; settings: unknown }>(
    await tx.execute(sql`select trading_name, timezone, settings from companies where id = ${companyId}`),
  );
  const settings = json<{ businessHours?: { start?: unknown; end?: unknown } }>(row?.settings) ?? {};
  const start = typeof settings.businessHours?.start === 'string' ? settings.businessHours.start : null;
  const end = typeof settings.businessHours?.end === 'string' ? settings.businessHours.end : null;
  const s = parseHm(start);
  const e = parseHm(end);
  return {
    name: row?.trading_name ?? '',
    timezone: row?.timezone || DEFAULT_TIMEZONE,
    businessHours: s !== null && e !== null && e > s ? { start: start!, end: end! } : null,
  };
}

export async function credentialRequirements(tx: Tx): Promise<JobRoleCredentialRequirements> {
  const value = await readSetting<JobRoleCredentialRequirements>(tx, 'team.jobRoleCredentialRequirements');
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
