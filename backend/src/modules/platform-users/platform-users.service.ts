import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { likePattern, offsetOf, paged } from '../../common/http/pagination';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { memberships, platformMemberships, roles, sessions, users } from '../../database/schema';
import { AccountService } from '../auth/account.service';
import { maskEmail, maskMobile } from '../auth/auth.util';
import { InvitationsService, type InvitationState, type IssuedInvitation } from '../auth/invitations.service';
import { SessionService } from '../auth/session.service';
import {
  type AccessChangeDto,
  APPROVER_PERMISSIONS,
  type ChangePlatformRoleDto,
  type InvitePlatformUserDto,
  type ReasonDto,
  type UserAccessQueryDto,
} from './dto/platform-users.dto';
import type {
  ApproverResponse,
  CompanyAdminAccess,
  InvitationSentResponse,
  InvitationStateResponse,
  MfaResetResponse,
  PlatformRoleResponse,
  SessionsRevokedResponse,
  UserAccessDetail,
  UserAccessItem,
  UserAccessPage,
} from './dto/platform-users.response';

/** The permission whose last active holder may not be removed (UI-03 "at least one owner"). */
export const USERS_MANAGE = 'platform.users.manage';
const LAST_ADMIN_LOCK = 'platform_users.last_admin';

const iso = (v: string | Date | null | undefined): string | null => (v == null ? null : (v instanceof Date ? v : new Date(v)).toISOString());

/** A company administrator: a non-removed membership holding the company_admin system role, or the primary administrator. */
const COMPANY_ADMIN_SQL = sql.raw(`(
  exists (select 1 from membership_roles mr join roles r on r.id = mr.role_id
          where mr.membership_id = m.id and r.scope = 'company' and r.kind = 'system' and r.code = 'company_admin')
  or c.primary_admin_user_id = m.user_id)`);
const MFA_ENROLLED_SQL = sql.raw(`exists (select 1 from mfa_enrolments e where e.user_id = u.id and e.status = 'active')`);
const FULL_NAME_SQL = sql.raw(`btrim(u.first_name || ' ' || u.last_name)`);

interface PlatformRow {
  user_id: string;
  full_name: string;
  email: string | null;
  role_id: string;
  role_code: string | null;
  role_name: string;
  title: string | null;
  mfa_enrolled: boolean;
  last_login_at: string | Date | null;
  status: string;
}

interface CompanyAdminRow {
  user_id: string;
  full_name: string;
  email: string | null;
  membership_id: string;
  company_id: string;
  company_code: string;
  company_name: string;
  company_status: string;
  is_primary: boolean;
  role_names: string | null;
  suspension_source: string | null;
  suspended_reason: string | null;
  mfa_enrolled: boolean;
  last_login_at: string | Date | null;
  status: string;
}

/**
 * Platform users and access (UI-03): the Solara team's platform memberships and a read-mostly view of
 * every company's administrators. All writes run in platform scope, need platform.users.manage and a
 * recent step-up (controller), never target the caller, and keep at least one active holder of
 * platform.users.manage.
 */
@Injectable()
export class PlatformUsersService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly invitations: InvitationsService,
    private readonly account: AccountService,
    private readonly sessionsService: SessionService,
  ) {}

  // ------------------------------------------------------------------ reads

  async list(actor: Actor, query: UserAccessQueryDto): Promise<UserAccessPage> {
    return this.db.tx(async (tx) => {
      const counts = await this.counts(tx);
      const { limit, offset } = offsetOf(query);
      if ((query.tab ?? 'platform') === 'platform') {
        const where = this.platformWhere(query);
        const order = this.orderBy(query.sort, { name: 'full_name', lastSignInAt: 'last_login_at', role: 'role_name', status: 'status' });
        const rows = rowsOf<PlatformRow>(
          await tx.execute(sql`select * from (${this.platformSelect()}) x where ${where} order by ${order} limit ${limit} offset ${offset}`),
        );
        const [total] = rowsOf<{ n: number }>(await tx.execute(sql`select count(*)::int as n from (${this.platformSelect()}) x where ${where}`));
        const items: UserAccessItem[] = rows.map((r) => ({
          userId: r.user_id,
          fullName: r.full_name,
          email: r.email,
          roleId: r.role_id,
          roleCode: r.role_code,
          roleName: r.role_name,
          title: r.title,
          membershipId: null,
          companyId: null,
          companyCode: null,
          companyName: null,
          isPrimaryAdmin: false,
          suspensionSource: null,
          mfaEnrolled: Boolean(r.mfa_enrolled),
          lastSignInAt: iso(r.last_login_at),
          status: r.status,
          isSelf: r.user_id === actor.userId,
        }));
        return { ...paged(items, Number(total?.n ?? 0), query), counts };
      }
      const where = this.companyWhere(query);
      const order = this.orderBy(query.sort, { name: 'full_name', lastSignInAt: 'last_login_at', company: 'company_name', status: 'status' });
      const rows = rowsOf<CompanyAdminRow>(
        await tx.execute(sql`select * from (${this.companyAdminSelect()}) x where ${where} order by ${order} limit ${limit} offset ${offset}`),
      );
      const [total] = rowsOf<{ n: number }>(await tx.execute(sql`select count(*)::int as n from (${this.companyAdminSelect()}) x where ${where}`));
      const items: UserAccessItem[] = rows.map((r) => ({
        userId: r.user_id,
        fullName: r.full_name,
        email: r.email,
        roleId: null,
        roleCode: 'company_admin',
        roleName: r.role_names || 'Company Admin',
        title: null,
        membershipId: r.membership_id,
        companyId: r.company_id,
        companyCode: r.company_code,
        companyName: r.company_name,
        isPrimaryAdmin: Boolean(r.is_primary),
        suspensionSource: r.suspension_source,
        mfaEnrolled: Boolean(r.mfa_enrolled),
        lastSignInAt: iso(r.last_login_at),
        status: r.status,
        isSelf: r.user_id === actor.userId,
      }));
      return { ...paged(items, Number(total?.n ?? 0), query), counts };
    });
  }

  private platformSelect(): SQL {
    return sql`
      select u.id as user_id, ${FULL_NAME_SQL} as full_name, u.email, pm.role_id, r.code as role_code, r.name as role_name, pm.title,
        ${MFA_ENROLLED_SQL} as mfa_enrolled, u.last_login_at,
        (case when u.status in ('disabled', 'locked') then u.status else pm.status end) as status
      from platform_memberships pm
      join users u on u.id = pm.user_id
      join roles r on r.id = pm.role_id
      where pm.status <> 'removed'`;
  }

  private companyAdminSelect(): SQL {
    return sql`
      select u.id as user_id, ${FULL_NAME_SQL} as full_name, u.email, m.id as membership_id, c.id as company_id, c.code as company_code,
        c.trading_name as company_name, c.status as company_status, (c.primary_admin_user_id = m.user_id) as is_primary,
        (select string_agg(r2.name, ', ' order by r2.name) from membership_roles mr2 join roles r2 on r2.id = mr2.role_id where mr2.membership_id = m.id) as role_names,
        m.suspension_source, m.suspended_reason,
        ${MFA_ENROLLED_SQL} as mfa_enrolled, u.last_login_at,
        (case when u.status in ('disabled', 'locked') then u.status else m.status end) as status
      from memberships m
      join users u on u.id = m.user_id
      join companies c on c.id = m.company_id
      where m.status <> 'removed' and c.status <> 'archived' and ${COMPANY_ADMIN_SQL}`;
  }

  private platformWhere(query: UserAccessQueryDto): SQL {
    const where: SQL[] = [sql`true`];
    if (query.q?.trim()) where.push(sql`(x.full_name ilike ${likePattern(query.q)} or x.email ilike ${likePattern(query.q)} or x.title ilike ${likePattern(query.q)})`);
    if (query.roleId) where.push(sql`x.role_id = ${query.roleId}::uuid`);
    if (query.status) where.push(sql`x.status = ${query.status}`);
    if (query.mfa) where.push(query.mfa === 'enrolled' ? sql`x.mfa_enrolled` : sql`not x.mfa_enrolled`);
    return sql.join(where, sql` and `);
  }

  private companyWhere(query: UserAccessQueryDto): SQL {
    const where: SQL[] = [sql`true`];
    if (query.q?.trim()) {
      const p = likePattern(query.q);
      where.push(sql`(x.full_name ilike ${p} or x.email ilike ${p} or x.company_name ilike ${p} or x.company_code ilike ${p})`);
    }
    if (query.companyId) where.push(sql`x.company_id = ${query.companyId}::uuid`);
    if (query.status) where.push(sql`x.status = ${query.status}`);
    if (query.mfa) where.push(query.mfa === 'enrolled' ? sql`x.mfa_enrolled` : sql`not x.mfa_enrolled`);
    return sql.join(where, sql` and `);
  }

  private orderBy(sort: string | undefined, columns: Record<string, string>): SQL {
    if (!sort) return sql.raw('x.full_name asc, x.user_id asc');
    const [field, dir] = sort.split(':');
    const column = columns[field];
    if (!column) throw ValidationFailedError.field('sort', `Sorting by "${field}" is not supported.`);
    return sql.raw(`x.${column} ${dir === 'desc' ? 'desc nulls last' : 'asc nulls last'}, x.user_id asc`);
  }

  private async counts(tx: Tx) {
    const [row] = rowsOf<{ platform: number; platform_active: number; company_admins: number }>(
      await tx.execute(sql`
        select
          (select count(*)::int from (${this.platformSelect()}) p) as platform,
          (select count(*)::int from (${this.platformSelect()}) p where p.status = 'active') as platform_active,
          (select count(*)::int from (${this.companyAdminSelect()}) a) as company_admins`),
    );
    return { platform: Number(row?.platform ?? 0), platformActive: Number(row?.platform_active ?? 0), companyAdmins: Number(row?.company_admins ?? 0) };
  }

  async detail(actor: Actor, userId: string): Promise<UserAccessDetail> {
    return this.db.tx((tx) => this.detailIn(tx, actor, userId));
  }

  private async detailIn(tx: Tx, actor: Actor, userId: string): Promise<UserAccessDetail> {
    const [user] = rowsOf<{
      id: string;
      full_name: string;
      email: string | null;
      status: string;
      last_login_at: string | Date | null;
      mfa_method: string | null;
      mfa_verified_at: string | Date | null;
      active_sessions: number;
    }>(
      await tx.execute(sql`
        select u.id, ${FULL_NAME_SQL} as full_name, u.email, u.status, u.last_login_at,
          (select e.method from mfa_enrolments e where e.user_id = u.id and e.status = 'active' order by e.verified_at desc nulls last limit 1) as mfa_method,
          (select e.verified_at from mfa_enrolments e where e.user_id = u.id and e.status = 'active' order by e.verified_at desc nulls last limit 1) as mfa_verified_at,
          (select count(*)::int from sessions s where s.user_id = u.id and s.revoked_at is null and s.expires_at > now()) as active_sessions
        from users u where u.id = ${userId}::uuid`),
    );
    if (!user) throw new NotFoundError('User');

    const [pm] = rowsOf<{
      id: string;
      status: string;
      role_id: string;
      role_code: string | null;
      role_name: string;
      title: string | null;
      invited_at: string | Date | null;
      invited_by: string | null;
      invited_by_name: string | null;
      activated_at: string | Date | null;
      suspended_at: string | Date | null;
      suspended_reason: string | null;
      row_version: number;
    }>(
      await tx.execute(sql`
        select pm.id, pm.status, pm.role_id, r.code as role_code, r.name as role_name, pm.title, pm.invited_at, pm.invited_by,
          btrim(ib.first_name || ' ' || ib.last_name) as invited_by_name, pm.activated_at, pm.suspended_at, pm.suspended_reason, pm.row_version
        from platform_memberships pm join roles r on r.id = pm.role_id left join users ib on ib.id = pm.invited_by
        where pm.user_id = ${userId}::uuid and pm.status <> 'removed'`),
    );
    const admins = rowsOf<CompanyAdminRow>(await tx.execute(sql`select * from (${this.companyAdminSelect()}) x where x.user_id = ${userId}::uuid order by x.company_name`));
    if (!pm && !admins.length) throw new NotFoundError('User', 'This person is not a platform user or a company administrator.');

    const platform = pm
      ? {
          membershipId: pm.id,
          status: pm.status,
          roleId: pm.role_id,
          roleCode: pm.role_code,
          roleName: pm.role_name,
          title: pm.title,
          invitedAt: iso(pm.invited_at),
          invitedBy: pm.invited_by ? { id: pm.invited_by, name: pm.invited_by_name ?? 'Unknown user' } : null,
          activatedAt: iso(pm.activated_at),
          suspendedAt: iso(pm.suspended_at),
          suspendedReason: pm.suspended_reason,
          invitation: pm.status === 'invited' ? stateOf(await this.invitations.state({ kind: 'platform', userId }, tx)) : null,
          rowVersion: Number(pm.row_version),
        }
      : null;
    const companyAdminships: CompanyAdminAccess[] = [];
    for (const a of admins) {
      companyAdminships.push({
        membershipId: a.membership_id,
        companyId: a.company_id,
        companyCode: a.company_code,
        companyName: a.company_name,
        companyStatus: a.company_status,
        isPrimaryAdmin: Boolean(a.is_primary),
        status: a.status,
        suspensionSource: a.suspension_source,
        suspendedReason: a.suspended_reason,
        roleNames: a.role_names || 'Company Admin',
        invitation: a.status === 'invited' ? stateOf(await this.invitations.state({ kind: 'company', membershipId: a.membership_id }, tx)) : null,
      });
    }
    return {
      userId: user.id,
      fullName: user.full_name,
      email: user.email,
      userStatus: user.status,
      lastSignInAt: iso(user.last_login_at),
      mfa: { enrolled: !!user.mfa_method, method: user.mfa_method, enrolledAt: iso(user.mfa_verified_at) },
      activeSessions: Number(user.active_sessions ?? 0),
      isSelf: user.id === actor.userId,
      platform,
      companyAdminships,
    };
  }

  /** GET /platform/roles: platform roles with permissions and member counts (UI-03 role picker). */
  async roles(): Promise<PlatformRoleResponse[]> {
    return this.db.tx(async (tx) => {
      const rows = rowsOf<{ id: string; code: string | null; name: string; description: string | null; permissions: string[] | null; member_count: number }>(
        await tx.execute(sql`
          select r.id, r.code, r.name, r.description,
            coalesce((select array_agg(rp.permission order by rp.permission) from role_permissions rp where rp.role_id = r.id), '{}') as permissions,
            (select count(*)::int from platform_memberships pm where pm.role_id = r.id and pm.status <> 'removed') as member_count
          from roles r
          where r.scope = 'platform' and r.archived_at is null
          order by (r.kind = 'system') desc, r.name`),
      );
      return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, description: r.description, permissions: r.permissions ?? [], memberCount: Number(r.member_count) }));
    });
  }

  /** GET /platform/users/approvers: second people who can approve a request (BRD p5 two-person rule). */
  async approvers(actor: Actor, permission: string): Promise<ApproverResponse[]> {
    const requestCodes = APPROVER_PERMISSIONS[permission];
    if (!requestCodes) throw ValidationFailedError.field('permission', 'Choose a supported approval permission.');
    if (!requestCodes.some((code) => can(actor, code))) {
      throw new ForbiddenError('You can only list approvers for requests you are allowed to make.', 'FORBIDDEN');
    }
    return this.db.tx(async (tx) => {
      const rows = rowsOf<{ id: string; full_name: string; role_name: string; title: string | null }>(
        await tx.execute(sql`
          select u.id, ${FULL_NAME_SQL} as full_name, r.name as role_name, pm.title
          from platform_memberships pm
          join users u on u.id = pm.user_id
          join roles r on r.id = pm.role_id
          where pm.status = 'active' and u.status = 'active' and u.id <> ${actor.userId}::uuid
            and exists (select 1 from role_permissions rp where rp.role_id = pm.role_id and rp.permission = ${permission})
          order by full_name`),
      );
      return rows.map((r) => ({ id: r.id, fullName: r.full_name, roleName: r.role_name, title: r.title }));
    });
  }

  // ------------------------------------------------------------------ writes

  /** UI-03 "Send invite": creates (or links) the identity and an invited platform membership, then sends the invitation. */
  async invite(actor: Actor, dto: InvitePlatformUserDto): Promise<InvitationSentResponse> {
    return this.db.tx(async (tx) => {
      const role = await this.platformRole(tx, dto.platformRoleId);
      const [found] = rowsOf<{ id: string | null }>(await tx.execute(sql`select find_user_id_by_email(${dto.email}) as id`));
      let userId = found?.id ?? null;
      if (userId) {
        const [existing] = await tx.select({ id: platformMemberships.id, status: platformMemberships.status }).from(platformMemberships).where(eq(platformMemberships.userId, userId));
        if (existing && existing.status !== 'removed') {
          throw new ConflictError('EMAIL_IN_USE', 'This person already has platform access.', { field: 'email' });
        }
        const [u] = await tx.select({ status: users.status }).from(users).where(eq(users.id, userId));
        if (u?.status === 'disabled') throw new BusinessRuleError('USER_DISABLED', 'This identity is disabled. Re-enable it before inviting the person.');
        if (existing) {
          await tx
            .update(platformMemberships)
            .set({
              roleId: role.id,
              status: 'invited',
              title: dto.title || null,
              invitedBy: actor.userId,
              invitedAt: new Date(),
              activatedAt: null,
              suspendedAt: null,
              suspendedBy: null,
              suspendedReason: null,
              removedAt: null,
              removedBy: null,
              removedReason: null,
              updatedAt: new Date(),
              rowVersion: sql`${platformMemberships.rowVersion} + 1`,
            })
            .where(eq(platformMemberships.id, existing.id));
        }
        if (!existing) await this.insertMembership(tx, userId, role.id, dto.title, actor.userId);
      } else {
        userId = randomUUID();
        await tx.insert(users).values({ id: userId, email: dto.email, firstName: dto.firstName, lastName: dto.lastName, status: 'invited' });
        await this.insertMembership(tx, userId, role.id, dto.title, actor.userId);
      }

      const issued = await this.invitations.issue({ kind: 'platform', userId, message: dto.message || undefined }, tx);
      await this.audit.record(
        {
          action: 'platform_user.invited',
          entityType: 'platform_membership',
          entityId: userId,
          companyId: null,
          summary: `Invited ${dto.firstName} ${dto.lastName} as ${role.name}`,
          after: { email: dto.email, role: role.code ?? role.name, title: dto.title ?? null },
        },
        tx,
      );
      return sent(issued);
    });
  }

  private async insertMembership(tx: Tx, userId: string, roleId: string, title: string | undefined, invitedBy: string): Promise<void> {
    await tx.insert(platformMemberships).values({ id: randomUUID(), userId, roleId, status: 'invited', title: title || null, invitedBy, invitedAt: new Date() });
  }

  /** UI-03 "Resend invite" for a platform invitation or a company administrator's invitation. */
  async resend(userId: string, membershipId?: string): Promise<InvitationSentResponse> {
    return this.db.tx(async (tx) => {
      let issued: IssuedInvitation;
      if (membershipId) {
        await this.companyAdminMembership(tx, userId, membershipId);
        issued = await this.invitations.resend({ kind: 'company', membershipId }, tx);
      } else {
        const pm = await this.platformMembership(tx, userId);
        if (pm.status !== 'invited') throw new ConflictError('ALREADY_ACTIVE', 'This person has already accepted the invitation.');
        issued = await this.invitations.resend({ kind: 'platform', userId }, tx);
      }
      return sent(issued);
    });
  }

  /** UI-03 "Save role". */
  async changeRole(actor: Actor, userId: string, dto: ChangePlatformRoleDto): Promise<UserAccessDetail> {
    this.assertNotSelf(actor, userId, 'You can’t change your own role. Ask another administrator.');
    return this.db.tx(async (tx) => {
      await this.lockAdmins(tx);
      const pm = await this.platformMembership(tx, userId);
      if (pm.rowVersion !== dto.rowVersion) throw ConflictError.stale('platform user');
      const role = await this.platformRole(tx, dto.platformRoleId);
      const title = dto.title === undefined ? pm.title : dto.title || null;
      if (role.id === pm.roleId && title === pm.title) throw ValidationFailedError.field('platformRoleId', 'Choose a different role or title.');
      if (role.id !== pm.roleId && pm.status === 'active' && (await this.roleGrants(tx, pm.roleId, USERS_MANAGE)) && !(await this.roleGrants(tx, role.id, USERS_MANAGE))) {
        await this.assertAnotherAdmin(tx, userId);
      }
      const before = { role: pm.roleCode ?? pm.roleName, title: pm.title };
      const updated = await tx
        .update(platformMemberships)
        .set({ roleId: role.id, title, updatedAt: new Date(), rowVersion: sql`${platformMemberships.rowVersion} + 1` })
        .where(and(eq(platformMemberships.id, pm.id), eq(platformMemberships.rowVersion, dto.rowVersion)))
        .returning({ id: platformMemberships.id });
      if (!updated.length) throw ConflictError.stale('platform user');
      // Permissions are evaluated per request, so open sessions pick up the new role immediately.
      await this.audit.record(
        {
          action: 'platform_user.role_changed',
          entityType: 'platform_membership',
          entityId: userId,
          companyId: null,
          summary: `Changed ${pm.fullName}’s platform role to ${role.name}`,
          before,
          after: { role: role.code ?? role.name, title },
          reason: dto.reason,
        },
        tx,
      );
      await this.notifier.notify(
        {
          userIds: [userId],
          companyId: null,
          type: 'platform_user.role_changed',
          title: 'Your platform role changed',
          body: `Your role is now ${role.name}.`,
          severity: 'info',
          link: '/account',
        },
        tx,
      );
      return this.detailIn(tx, actor, userId);
    });
  }

  /** UI-03 "Reset MFA" (platform members and company administrators). */
  async resetMfa(actor: Actor, userId: string, dto: ReasonDto): Promise<MfaResetResponse> {
    this.assertNotSelf(actor, userId, 'You can’t reset your own two-step verification. Ask another administrator.', 'MFA_RESET_SELF');
    return this.db.tx(async (tx) => {
      await this.assertManaged(tx, userId);
      return this.account.resetMfa({ userId, reason: dto.reason }, tx);
    });
  }

  /** UI-03 "Revoke sessions": signs the person out everywhere. */
  async revokeSessions(actor: Actor, userId: string, dto: ReasonDto): Promise<SessionsRevokedResponse> {
    this.assertNotSelf(actor, userId, 'Use your own account settings to sign out your other sessions.');
    return this.db.tx(async (tx) => {
      const name = await this.assertManaged(tx, userId);
      const revoked = await this.sessionsService.revokeAllForUser(tx, userId, 'admin_revoked', { by: actor.userId });
      await this.audit.record(
        {
          action: 'platform_user.sessions_revoked',
          entityType: 'user',
          entityId: userId,
          companyId: null,
          summary: `Revoked ${revoked} session${revoked === 1 ? '' : 's'} of ${name}`,
          after: { revoked },
          reason: dto.reason,
        },
        tx,
      );
      return { revoked };
    });
  }

  /** UI-03 "Suspend": platform access, or one company administrator membership (security). */
  async suspend(actor: Actor, userId: string, dto: AccessChangeDto): Promise<UserAccessDetail> {
    this.assertNotSelf(actor, userId, 'You can’t suspend your own access. Ask another administrator.');
    return this.db.tx(async (tx) => {
      const now = new Date();
      if (dto.membershipId) {
        const m = await this.companyAdminMembership(tx, userId, dto.membershipId);
        if (m.status === 'suspended') throw new ConflictError('ALREADY_SUSPENDED', 'This administrator is already suspended.');
        if (m.status !== 'active') throw new BusinessRuleError('NOT_ACTIVE', 'Only an active administrator can be suspended. Cancel the invitation from the company instead.');
        await tx
          .update(memberships)
          .set({
            status: 'suspended',
            suspendedAt: now,
            suspendedBy: actor.userId,
            suspendedReason: dto.reason,
            suspensionSource: 'platform',
            updatedAt: now,
            rowVersion: sql`${memberships.rowVersion} + 1`,
          })
          .where(eq(memberships.id, m.id));
        await tx
          .update(sessions)
          .set({ revokedAt: now, revokedBy: actor.userId, revokedReason: 'member_suspended' })
          .where(and(eq(sessions.membershipId, m.id), isNull(sessions.revokedAt)));
        await this.audit.record(
          {
            action: 'company_admin.suspended',
            entityType: 'membership',
            entityId: m.id,
            companyId: m.companyId,
            summary: `Solara suspended administrator ${m.fullName}`,
            before: { status: 'active' },
            after: { status: 'suspended', suspensionSource: 'platform' },
            reason: dto.reason,
          },
          tx,
        );
        await this.notifyCompanyAdmins(tx, m.companyId, m.id, 'company_admin.suspended', 'An administrator was suspended', `Solara suspended ${m.fullName}’s access for security reasons.`, 'warning');
        return this.detailIn(tx, actor, userId);
      }

      await this.lockAdmins(tx);
      const pm = await this.platformMembership(tx, userId);
      if (pm.status === 'suspended') throw new ConflictError('ALREADY_SUSPENDED', 'This person is already suspended.');
      if (pm.status !== 'active') throw new BusinessRuleError('NOT_ACTIVE', 'Only an active platform user can be suspended.');
      if (await this.roleGrants(tx, pm.roleId, USERS_MANAGE)) await this.assertAnotherAdmin(tx, userId);
      await tx
        .update(platformMemberships)
        .set({ status: 'suspended', suspendedAt: now, suspendedBy: actor.userId, suspendedReason: dto.reason, updatedAt: now, rowVersion: sql`${platformMemberships.rowVersion} + 1` })
        .where(eq(platformMemberships.id, pm.id));
      await tx
        .update(sessions)
        .set({ revokedAt: now, revokedBy: actor.userId, revokedReason: 'member_suspended' })
        .where(and(eq(sessions.userId, userId), eq(sessions.surface, 'platform'), isNull(sessions.revokedAt)));
      await this.audit.record(
        {
          action: 'platform_user.suspended',
          entityType: 'platform_membership',
          entityId: userId,
          companyId: null,
          summary: `Suspended platform access of ${pm.fullName}`,
          before: { status: 'active' },
          after: { status: 'suspended' },
          reason: dto.reason,
        },
        tx,
      );
      return this.detailIn(tx, actor, userId);
    });
  }

  /** UI-03 "Reactivate". A company administrator is reactivated here only when Solara suspended them. */
  async reactivate(actor: Actor, userId: string, dto: AccessChangeDto): Promise<UserAccessDetail> {
    this.assertNotSelf(actor, userId, 'You can’t reactivate your own access. Ask another administrator.');
    return this.db.tx(async (tx) => {
      const now = new Date();
      if (dto.membershipId) {
        const m = await this.companyAdminMembership(tx, userId, dto.membershipId);
        if (m.status !== 'suspended') throw new ConflictError('NOT_SUSPENDED', 'This administrator is not suspended.');
        if (m.suspensionSource !== 'platform') {
          throw new BusinessRuleError('COMPANY_SUSPENSION', 'The company suspended this administrator. Only the company can reactivate them.');
        }
        await tx
          .update(memberships)
          .set({ status: 'active', suspendedAt: null, suspendedBy: null, suspendedReason: null, suspensionSource: null, updatedAt: now, rowVersion: sql`${memberships.rowVersion} + 1` })
          .where(eq(memberships.id, m.id));
        await this.audit.record(
          {
            action: 'company_admin.reactivated',
            entityType: 'membership',
            entityId: m.id,
            companyId: m.companyId,
            summary: `Solara reactivated administrator ${m.fullName}`,
            before: { status: 'suspended' },
            after: { status: 'active' },
            reason: dto.reason,
          },
          tx,
        );
        await this.notifyCompanyAdmins(tx, m.companyId, m.id, 'company_admin.reactivated', 'An administrator was reactivated', `Solara restored ${m.fullName}’s access.`, 'info');
        return this.detailIn(tx, actor, userId);
      }

      const pm = await this.platformMembership(tx, userId);
      if (pm.status !== 'suspended') throw new ConflictError('NOT_SUSPENDED', 'This person is not suspended.');
      await tx
        .update(platformMemberships)
        .set({ status: 'active', suspendedAt: null, suspendedBy: null, suspendedReason: null, updatedAt: now, rowVersion: sql`${platformMemberships.rowVersion} + 1` })
        .where(eq(platformMemberships.id, pm.id));
      await this.audit.record(
        {
          action: 'platform_user.reactivated',
          entityType: 'platform_membership',
          entityId: userId,
          companyId: null,
          summary: `Reactivated platform access of ${pm.fullName}`,
          before: { status: 'suspended' },
          after: { status: 'active' },
          reason: dto.reason,
        },
        tx,
      );
      return this.detailIn(tx, actor, userId);
    });
  }

  // ------------------------------------------------------------------ helpers

  private assertNotSelf(actor: Actor, userId: string, message: string, code = 'SELF_CHANGE'): void {
    if (actor.userId === userId) throw new ForbiddenError(message, code);
  }

  private async platformRole(tx: Tx, roleId: string) {
    const [role] = await tx
      .select({ id: roles.id, code: roles.code, name: roles.name })
      .from(roles)
      .where(and(eq(roles.id, roleId), eq(roles.scope, 'platform'), isNull(roles.archivedAt)));
    if (!role) throw ValidationFailedError.field('platformRoleId', 'Choose a platform role.');
    return role;
  }

  private async platformMembership(tx: Tx, userId: string) {
    const [row] = rowsOf<{ id: string; status: string; role_id: string; role_code: string | null; role_name: string; title: string | null; row_version: number; full_name: string }>(
      await tx.execute(sql`
        select pm.id, pm.status, pm.role_id, r.code as role_code, r.name as role_name, pm.title, pm.row_version, ${FULL_NAME_SQL} as full_name
        from platform_memberships pm join roles r on r.id = pm.role_id join users u on u.id = pm.user_id
        where pm.user_id = ${userId}::uuid and pm.status <> 'removed'
        for update of pm`),
    );
    if (!row) throw new NotFoundError('Platform user');
    return { id: row.id, status: row.status, roleId: row.role_id, roleCode: row.role_code, roleName: row.role_name, title: row.title, rowVersion: Number(row.row_version), fullName: row.full_name };
  }

  private async companyAdminMembership(tx: Tx, userId: string, membershipId: string) {
    const [row] = rowsOf<{ id: string; status: string; company_id: string; suspension_source: string | null; full_name: string }>(
      await tx.execute(sql`
        select m.id, m.status, m.company_id, m.suspension_source, ${FULL_NAME_SQL} as full_name
        from memberships m join users u on u.id = m.user_id join companies c on c.id = m.company_id
        where m.id = ${membershipId}::uuid and m.user_id = ${userId}::uuid and m.status <> 'removed' and ${COMPANY_ADMIN_SQL}
        for update of m`),
    );
    if (!row) throw new NotFoundError('Company administrator');
    return { id: row.id, status: row.status, companyId: row.company_id, suspensionSource: row.suspension_source, fullName: row.full_name };
  }

  /** The person must be a platform member or a company administrator; returns their name. */
  private async assertManaged(tx: Tx, userId: string): Promise<string> {
    const [row] = rowsOf<{ full_name: string; managed: boolean }>(
      await tx.execute(sql`
        select ${FULL_NAME_SQL} as full_name,
          (exists (select 1 from platform_memberships pm where pm.user_id = u.id and pm.status <> 'removed')
           or exists (select 1 from memberships m join companies c on c.id = m.company_id where m.user_id = u.id and m.status <> 'removed' and ${COMPANY_ADMIN_SQL})) as managed
        from users u where u.id = ${userId}::uuid`),
    );
    if (!row?.managed) throw new NotFoundError('User', 'This person is not a platform user or a company administrator.');
    return row.full_name;
  }

  private async roleGrants(tx: Tx, roleId: string, permission: string): Promise<boolean> {
    const [row] = rowsOf<{ ok: boolean }>(await tx.execute(sql`select exists (select 1 from role_permissions where role_id = ${roleId}::uuid and permission = ${permission}) as ok`));
    return Boolean(row?.ok);
  }

  /** Serialises changes that could remove the last administrator (two owners demoting each other). */
  private async lockAdmins(tx: Tx): Promise<void> {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${LAST_ADMIN_LOCK}))`);
  }

  private async assertAnotherAdmin(tx: Tx, exceptUserId: string): Promise<void> {
    const [row] = rowsOf<{ n: number }>(
      await tx.execute(sql`
        select count(*)::int as n
        from platform_memberships pm join users u on u.id = pm.user_id
        where pm.status = 'active' and u.status = 'active' and pm.user_id <> ${exceptUserId}::uuid
          and exists (select 1 from role_permissions rp where rp.role_id = pm.role_id and rp.permission = ${USERS_MANAGE})`),
    );
    if (Number(row?.n ?? 0) === 0) {
      throw new ConflictError('LAST_PLATFORM_ADMIN', 'At least one active platform user must be able to manage users. Give someone else that role first.');
    }
  }

  private async notifyCompanyAdmins(tx: Tx, companyId: string, exceptMembershipId: string, type: string, title: string, body: string, severity: 'info' | 'warning'): Promise<void> {
    const rows = rowsOf<{ user_id: string }>(
      await tx.execute(sql`
        select distinct m.user_id from memberships m join companies c on c.id = m.company_id
        where m.company_id = ${companyId}::uuid and m.status = 'active' and m.id <> ${exceptMembershipId}::uuid and ${COMPANY_ADMIN_SQL}`),
    );
    if (!rows.length) return;
    await this.notifier.notify({ userIds: rows.map((r) => r.user_id), companyId, type, title, body, severity, link: '/team' }, tx);
  }
}

function stateOf(state: InvitationState | null): InvitationStateResponse | null {
  if (!state) return null;
  return { status: state.status, sentAt: state.sentAt.toISOString(), expiresAt: state.expiresAt.toISOString(), resendsLeftToday: state.resendsLeftToday };
}

function sent(issued: IssuedInvitation): InvitationSentResponse {
  return {
    userId: issued.userId,
    status: 'invited',
    expiresAt: issued.expiresAt.toISOString(),
    channel: issued.channel,
    sentToEmail: maskEmail(issued.sentTo.email),
    sentToMobile: maskMobile(issued.sentTo.mobile),
  };
}
