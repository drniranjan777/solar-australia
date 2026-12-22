/*
 * Loads company members with what C24 and C25 show: identity, roles, the permissions their roles grant,
 * current credentials and the latest invitation. Runs on the caller's company-scoped transaction (RLS).
 */
import { sql } from 'drizzle-orm';
import { localIsoDate } from '../../common/utils/dates';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import type { CredentialStatus, CredentialType, JobRoleCredentialRequirements } from '../../database/schema';
import { invitationStatus } from '../auth/invitations.service';
import { rolesRequiredCredentialTypes } from '../roles/role-catalogue';
import {
  type CredentialLike,
  initialsOf,
  loginAccessOf,
  memberCredentialSummary,
  type MemberCredentialStatus,
  memberDisplayStatus,
} from './credential-status';
import type { TeamMemberItem } from './dto/team.response';

export const COMPANY_ADMIN_CODE = 'company_admin';

export interface MemberRoleRow {
  id: string;
  name: string;
  code: string | null;
  kind: 'system' | 'custom';
}

export interface MemberInvitationRow {
  id: string;
  usedAt: string | null;
  revokedAt: string | null;
  lockedAt: string | null;
  expiresAt: string;
  createdAt: string;
  bounced: boolean;
}

export interface MemberRow {
  id: string;
  userId: string;
  status: 'invited' | 'active' | 'suspended' | 'removed';
  webAccess: boolean;
  appAccess: boolean;
  jobTitle: string | null;
  invitedAt: Date | null;
  invitedBy: { id: string; name: string } | null;
  activatedAt: Date | null;
  suspendedAt: Date | null;
  suspendedReason: string | null;
  suspensionSource: 'company' | 'platform' | null;
  rowVersion: number;
  firstName: string;
  lastName: string;
  email: string | null;
  mobile: string | null;
  userStatus: string;
  roles: MemberRoleRow[];
  /** Permission codes of each role (credential requirements). */
  rolePermissions: Map<string, string[]>;
  /** Permission → widest scope across the member's roles (any channel). */
  grants: Map<string, 'company' | 'assigned'>;
  credentials: Array<CredentialLike & { number: string }>;
  invitation: MemberInvitationRow | null;
}

const toDate = (v: unknown): Date | null => (v == null ? null : v instanceof Date ? v : new Date(String(v)));
const json = <T>(v: unknown, fallback: T): T => (v == null ? fallback : typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));

/** Members of the company that are not removed (or the given ids, including removed when asked). */
export async function loadMembers(tx: Tx, companyId: string, options: { ids?: string[]; includeRemoved?: boolean } = {}): Promise<MemberRow[]> {
  if (options.ids && !options.ids.length) return [];
  const idFilter = options.ids ? sql`and m.id in (${sql.join(options.ids.map((id) => sql`${id}::uuid`), sql`, `)})` : sql``;
  const statusFilter = options.includeRemoved ? sql`` : sql`and m.status <> 'removed'`;
  const rows = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`
      select m.id, m.user_id, m.status, m.web_access, m.app_access, m.job_title, m.invited_at, m.invited_by,
        btrim(ib.first_name || ' ' || ib.last_name) as invited_by_name,
        m.activated_at, m.suspended_at, m.suspended_reason, m.suspension_source, m.row_version,
        u.first_name, u.last_name, u.email, u.mobile, u.status as user_status,
        coalesce((select json_agg(json_build_object('id', r.id, 'name', r.name, 'code', r.code, 'kind', r.kind,
                    'permissions', coalesce((select json_agg(rp.permission) from role_permissions rp where rp.role_id = r.id), '[]'::json)) order by mr.assigned_at, r.name)
                  from membership_roles mr join roles r on r.id = mr.role_id where mr.membership_id = m.id), '[]'::json) as roles,
        coalesce((select json_agg(json_build_object('permission', rp.permission, 'scope', rp.scope))
                  from membership_roles mr join role_permissions rp on rp.role_id = mr.role_id
                  join roles r on r.id = mr.role_id and r.archived_at is null
                  where mr.membership_id = m.id), '[]'::json) as grants,
        coalesce((select json_agg(json_build_object('type', c.type, 'status', c.status, 'expiresOn', c.expires_on, 'number', c.number))
                  from credentials c where c.membership_id = m.id and c.superseded_by_id is null), '[]'::json) as credentials,
        (select json_build_object('id', t.id, 'usedAt', t.used_at, 'revokedAt', t.revoked_at, 'lockedAt', t.locked_at,
                  'expiresAt', t.expires_at, 'createdAt', t.created_at,
                  'bounced', exists (select 1 from message_deliveries d where d.related_entity_type = 'auth_token' and d.related_entity_id = t.id and d.status in ('bounced', 'failed')))
           from auth_tokens t where t.membership_id = m.id and t.purpose = 'invitation' order by t.created_at desc limit 1) as invitation
      from memberships m
      join users u on u.id = m.user_id
      left join users ib on ib.id = m.invited_by
      where m.company_id = ${companyId}::uuid ${statusFilter} ${idFilter}
      order by lower(u.last_name), lower(u.first_name), m.id`),
  );
  return rows.map((r) => {
    const grants = new Map<string, 'company' | 'assigned'>();
    for (const g of json<Array<{ permission: string; scope: 'company' | 'assigned' }>>(r.grants, [])) {
      if (g.permission.startsWith('platform.')) continue;
      if (grants.get(g.permission) !== 'company') grants.set(g.permission, g.scope);
    }
    return {
      id: String(r.id),
      userId: String(r.user_id),
      status: r.status as MemberRow['status'],
      webAccess: Boolean(r.web_access),
      appAccess: Boolean(r.app_access),
      jobTitle: (r.job_title as string | null) ?? null,
      invitedAt: toDate(r.invited_at),
      invitedBy: r.invited_by ? { id: String(r.invited_by), name: String(r.invited_by_name ?? '') } : null,
      activatedAt: toDate(r.activated_at),
      suspendedAt: toDate(r.suspended_at),
      suspendedReason: (r.suspended_reason as string | null) ?? null,
      suspensionSource: (r.suspension_source as MemberRow['suspensionSource']) ?? null,
      rowVersion: Number(r.row_version),
      firstName: String(r.first_name),
      lastName: String(r.last_name),
      email: (r.email as string | null) ?? null,
      mobile: (r.mobile as string | null) ?? null,
      userStatus: String(r.user_status),
      roles: json<Array<MemberRoleRow & { permissions?: string[] }>>(r.roles, []).map(({ id, name, code, kind }) => ({ id, name, code, kind })),
      rolePermissions: new Map(json<Array<{ id: string; permissions?: string[] }>>(r.roles, []).map((x) => [x.id, x.permissions ?? []])),
      grants,
      credentials: json<Array<{ type: CredentialType; status: CredentialStatus; expiresOn: string | null; number: string }>>(r.credentials, []).map((c) => ({
        type: c.type,
        number: String(c.number ?? ''),
        status: c.status,
        expiresOn: c.expiresOn ? String(c.expiresOn).slice(0, 10) : null,
      })),
      invitation: json<MemberInvitationRow | null>(r.invitation, null),
    };
  });
}

export function memberInvitationStatus(m: MemberRow, now = new Date()): string | null {
  const inv = m.invitation;
  if (!inv) return null;
  const status = invitationStatus({
    usedAt: toDate(inv.usedAt),
    revokedAt: toDate(inv.revokedAt),
    lockedAt: toDate(inv.lockedAt),
    expiresAt: toDate(inv.expiresAt)!,
  }, now);
  return status === 'pending' && inv.bounced ? 'bounced' : status;
}

export interface MemberContext {
  today: string;
  warningDays: number;
  requirements: JobRoleCredentialRequirements;
  openJobs: Map<string, number>;
  selfMembershipId: string | undefined;
}

export function requiredTypesOf(m: MemberRow, requirements: JobRoleCredentialRequirements): CredentialType[] {
  return rolesRequiredCredentialTypes(
    m.roles.map((r) => ({ kind: r.kind, code: r.code, permissions: m.rolePermissions.get(r.id) ?? [] })),
    requirements,
  );
}

export function credentialSummaryOf(m: MemberRow, ctx: Pick<MemberContext, 'today' | 'warningDays' | 'requirements'>): { status: MemberCredentialStatus; expiresOn: string | null } {
  return memberCredentialSummary(requiredTypesOf(m, ctx.requirements), m.credentials, ctx.today, ctx.warningDays);
}

export function toItem(m: MemberRow, ctx: MemberContext): TeamMemberItem {
  const cred = credentialSummaryOf(m, ctx);
  return {
    id: m.id,
    userId: m.userId,
    firstName: m.firstName,
    lastName: m.lastName,
    fullName: `${m.firstName} ${m.lastName}`.trim(),
    initials: initialsOf(m.firstName, m.lastName),
    email: m.email,
    mobile: m.mobile,
    jobTitle: m.jobTitle,
    roles: m.roles,
    loginAccess: loginAccessOf(m.webAccess, m.appAccess),
    status: m.status,
    displayStatus: memberDisplayStatus(m.status, memberInvitationStatus(m), cred.status),
    invitedAt: m.invitedAt?.toISOString() ?? null,
    credentialStatus: cred.status,
    credentialExpiresOn: cred.expiresOn,
    openJobs: ctx.openJobs.get(m.id) ?? 0,
    isSelf: m.id === ctx.selfMembershipId,
  };
}

export function companyToday(timeZone: string | undefined): string {
  return localIsoDate(new Date(), timeZone);
}

/** Days before expiry a credential shows as Expiring: the company's override, else the platform setting. */
export async function warningDaysFor(tx: Tx, companyId: string, platformDefault: number): Promise<{ days: number; timezone: string }> {
  const [row] = rowsOf<{ settings: unknown; timezone: string }>(
    await tx.execute(sql`select c.settings, c.timezone from companies c where c.id = ${companyId}::uuid`),
  );
  const settings = json<{ credentialExpiryWarningDays?: unknown }>(row?.settings, {});
  const override = settings?.credentialExpiryWarningDays;
  const days = typeof override === 'number' && Number.isInteger(override) && override > 0 && override <= 365 ? override : platformDefault;
  return { days, timezone: row?.timezone ?? 'Australia/Melbourne' };
}

/** Active and invited members against the plan or negotiated user limit (C24 seats pill). */
export async function seatUsage(tx: Tx, companyId: string): Promise<{ used: number; limit: number | null }> {
  const [used] = rowsOf<{ n: number }>(
    await tx.execute(sql`select count(*)::int as n from memberships m where m.company_id = ${companyId}::uuid and m.status in ('active', 'invited')`),
  );
  const [limit] = rowsOf<{ seat_limit: number | null; user_limit: number | null }>(
    await tx.execute(sql`
      select s.seat_limit, v.user_limit
      from company_subscriptions s left join plan_versions v on v.id = s.plan_version_id
      where s.company_id = ${companyId}::uuid and s.status = 'active'
      order by s.starts_on desc limit 1`),
  );
  const value = limit?.seat_limit ?? limit?.user_limit ?? null;
  return { used: Number(used?.n ?? 0), limit: value == null ? null : Number(value) };
}

/** Active members who hold the Company Admin system role. */
export async function activeAdminIds(tx: Tx, companyId: string): Promise<string[]> {
  const rows = rowsOf<{ id: string }>(
    await tx.execute(sql`
      select distinct m.id from memberships m
      join membership_roles mr on mr.membership_id = m.id
      join roles r on r.id = mr.role_id and r.kind = 'system' and r.code = ${COMPANY_ADMIN_CODE}
      where m.company_id = ${companyId}::uuid and m.status = 'active'`),
  );
  return rows.map((r) => r.id);
}

/** Serialises access changes within a company (last-admin and seat checks). */
export async function lockCompanyAccess(tx: Tx, companyId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`team.access:${companyId}`}))`);
}
