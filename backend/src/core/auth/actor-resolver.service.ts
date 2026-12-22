import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { Actor, PermissionScope } from '../../common/context/request-context';
import { PERMISSION_INDEX } from '../../common/auth/permissions';
import { AccessTokenClaims, ActorResolver } from '../../common/auth/tokens';
import { config } from '../../config/env';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { companies, devices, membershipRoles, memberships, platformMemberships, platformSettings, rolePermissions, roles, sessions, users } from '../../database/schema';
import { settingDefault } from '../../database/seed/reference/platform-settings';

/** Company statuses whose members may still sign in (suspended/expired run in restricted mode, BRD p5). */
const SIGN_IN_COMPANY_STATUSES = new Set(['invited', 'active', 'suspended', 'expired']);

/**
 * Turns a verified access token into an {@link Actor} by re-reading the
 * session, user, membership, company and role grants from the database on every
 * request. Suspending a user, removing a member, revoking a device or editing
 * a role therefore takes effect immediately rather than when a token expires
 * (BRD p4: permissions are checked by the API on every request).
 */
@Injectable()
export class ActorResolverService implements ActorResolver {
  constructor(private readonly db: DbService) {}

  async resolve(claims: AccessTokenClaims): Promise<Actor | null> {
    return this.db.systemTx(async (tx) => {
      const now = new Date();
      const [session] = await tx.select().from(sessions).where(eq(sessions.id, claims.sid)).limit(1);
      if (!session || session.revokedAt || session.expiresAt <= now) return null;
      // Web sessions also end after a period of inactivity (S01 idle timeout, auth contract SESSION_EXPIRED).
      if (session.idleExpiresAt && session.idleExpiresAt <= now) return null;
      if (session.userId !== claims.sub || session.surface !== claims.srf) return null;

      const [user] = await tx.select().from(users).where(eq(users.id, claims.sub)).limit(1);
      if (!user || user.status !== 'active') return null;
      if (user.lockedUntil && user.lockedUntil > now) return null;

      const name = `${user.firstName} ${user.lastName}`.trim();
      await this.touch(tx, session, now);

      if (claims.srf === 'platform') {
        const [pm] = await tx
          .select()
          .from(platformMemberships)
          .where(and(eq(platformMemberships.userId, user.id), eq(platformMemberships.status, 'active')))
          .limit(1);
        if (!pm) return null;
        if (pm.mfaRequired && config().WEB_MFA_ENABLED && config().PLATFORM_MFA_REQUIRED && !session.mfaVerifiedAt) return null;
        const [role] = await tx.select().from(roles).where(and(eq(roles.id, pm.roleId), isNull(roles.archivedAt))).limit(1);
        if (!role || role.scope !== 'platform') return null;
        const grants = await tx.select().from(rolePermissions).where(eq(rolePermissions.roleId, role.id));
        const permissions = new Map<string, PermissionScope>();
        for (const g of grants) if (g.permission.startsWith('platform.')) permissions.set(g.permission, 'company');
        return { userId: user.id, sessionId: session.id, surface: 'platform', email: user.email, name, permissions, platformRole: role.code ?? undefined };
      }

      if (!claims.cid || !claims.mid || session.companyId !== claims.cid || session.membershipId !== claims.mid) return null;
      const [membership] = await tx
        .select()
        .from(memberships)
        .where(and(eq(memberships.id, claims.mid), eq(memberships.userId, user.id), eq(memberships.companyId, claims.cid)))
        .limit(1);
      if (!membership || membership.status !== 'active') return null;
      if (claims.srf === 'company' && !membership.webAccess) return null;
      if (claims.srf === 'field' && !membership.appAccess) return null;

      const [company] = await tx.select().from(companies).where(eq(companies.id, claims.cid)).limit(1);
      if (!company || !SIGN_IN_COMPANY_STATUSES.has(company.status)) return null;

      if (claims.srf === 'field') {
        if (!claims.did || session.deviceId !== claims.did) return null;
        const [device] = await tx.select().from(devices).where(eq(devices.id, claims.did)).limit(1);
        if (!device || device.revokedAt || device.membershipId !== membership.id) return null;
      }

      const roleRows = await tx
        .select({ roleId: membershipRoles.roleId })
        .from(membershipRoles)
        .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
        .where(and(eq(membershipRoles.membershipId, membership.id), isNull(roles.archivedAt), eq(roles.scope, 'company')));
      const roleIds = roleRows.map((r) => r.roleId);
      const permissions = new Map<string, PermissionScope>();
      if (roleIds.length) {
        const grants = await tx.select().from(rolePermissions).where(inArray(rolePermissions.roleId, roleIds));
        for (const g of grants) {
          const def = PERMISSION_INDEX.get(g.permission);
          if (!def || def.surface === 'platform') continue;
          // Only grants usable on this surface are effective in this session.
          if (claims.srf === 'company' && (def.surface === 'app' || !g.webAccess)) continue;
          if (claims.srf === 'field' && (def.surface === 'web' || !g.appAccess)) continue;
          const current = permissions.get(g.permission);
          if (current !== 'company') permissions.set(g.permission, g.scope);
        }
      }

      return {
        userId: user.id,
        sessionId: session.id,
        surface: claims.srf,
        email: user.email,
        name,
        companyId: company.id,
        membershipId: membership.id,
        companyStatus: company.status,
        companyTimezone: company.timezone,
        permissions,
        deviceId: claims.did,
      };
    });
  }

  /**
   * Updates session.lastSeenAt at most once a minute (session list "last active") and, for web
   * sessions, slides the idle expiry forward by security.sessionIdleMinutes (never past expiresAt).
   */
  private async touch(tx: Tx, session: typeof sessions.$inferSelect, now: Date): Promise<void> {
    if (now.getTime() - session.lastSeenAt.getTime() < 60_000) return;
    const patch: Partial<typeof sessions.$inferInsert> = { lastSeenAt: now };
    if (session.surface !== 'field') {
      const idleMinutes = await this.sessionIdleMinutes(tx);
      const idle = new Date(now.getTime() + idleMinutes * 60_000);
      patch.idleExpiresAt = idle < session.expiresAt ? idle : session.expiresAt;
    }
    await tx.update(sessions).set(patch).where(eq(sessions.id, session.id));
  }

  private async sessionIdleMinutes(tx: Tx): Promise<number> {
    const [row] = await tx
      .select({ value: platformSettings.value })
      .from(platformSettings)
      .where(eq(platformSettings.key, 'security.sessionIdleMinutes'))
      .limit(1);
    const value = row?.value;
    return typeof value === 'number' && value > 0 ? value : settingDefault<number>('security.sessionIdleMinutes');
  }
}
