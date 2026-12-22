import { Injectable } from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { and, desc, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { AccessTokenClaims, InactiveSessionReason, SessionStateProbe } from '../../common/auth/tokens';
import { RequestContext } from '../../common/context/request-context';
import { config } from '../../config/env';
import { AuditService } from '../../core/audit/audit.service';
import { AccessTokenService, IssuedAccessToken } from '../../core/auth/access-token.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { affectedRows } from '../../database/rows';
import {
  companies,
  devices,
  memberships,
  platformMemberships,
  sessionRefreshRotations,
  sessions,
  users,
  type SessionClient,
  type SessionRevokeReason,
  type SessionSurface,
} from '../../database/schema';
import { AuthErrors } from './auth.errors';
import { SecuritySettings } from './auth-settings.service';
import { addDays, addHours, addMinutes, deviceLabelFromUserAgent, hashToken, isWebSurface, prefixedToken, REFRESH_COOKIE, WebSurface } from './auth.util';

export type SessionRow = typeof sessions.$inferSelect;

export interface CreateSessionInput {
  userId: string;
  surface: SessionSurface;
  companyId?: string | null;
  membershipId?: string | null;
  deviceId?: string | null;
  client: SessionClient;
  /** Sessions derived from one sign-in (company switch, handoff) share the family. */
  familyId?: string;
  rememberMe?: boolean;
  mfaVerifiedAt?: Date | null;
  deviceLabel?: string | null;
}

export interface CreatedSession {
  session: SessionRow;
  /** Plain refresh token (returned once: cookie for web, body for field). */
  refreshToken: string;
}

/** Company statuses whose members may sign in (suspended/expired run in restricted mode). */
export const SIGN_IN_COMPANY_STATUSES = ['invited', 'active', 'suspended', 'expired'] as const;

/** Seconds during which the immediately previous web refresh token still yields an access token (concurrent tabs). */
export const REFRESH_GRACE_SECONDS = 20;

type RefreshOutcome =
  | { ok: true; session: SessionRow; refreshToken: string | null }
  | { ok: false; reason: 'invalid' | 'expired' | 'device_revoked' | 'reuse' };

export interface RefreshResult {
  session: SessionRow;
  /** The new refresh token, or null in the web grace case (keep the cookie the concurrent refresh set). */
  refreshToken: string | null;
  access: IssuedAccessToken;
}

/**
 * Sessions per surface (docs/contracts/auth.md): creation, refresh-token rotation with family reuse
 * detection, idle and absolute expiry, revocation and the per-surface httpOnly refresh cookies.
 */
@Injectable()
export class SessionService implements SessionStateProbe {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly tokens: AccessTokenService,
  ) {}

  // ------------------------------------------------------------------ creation
  async create(tx: Tx, input: CreateSessionInput, settings: SecuritySettings): Promise<CreatedSession> {
    const now = new Date();
    const refreshToken = prefixedToken('rt');
    const web = isWebSurface(input.surface);
    const expiresAt = web
      ? addHours(now, settings.sessionAbsoluteHours)
      : input.rememberMe
        ? addDays(now, config().MOBILE_REFRESH_TTL_DAYS)
        : addHours(now, settings.fieldSessionHours);
    const idle = web ? addMinutes(now, settings.sessionIdleMinutes) : null;
    const ctx = RequestContext.current();
    const id = randomUUID();
    const values: typeof sessions.$inferInsert = {
      id,
      userId: input.userId,
      surface: input.surface,
      client: input.client,
      companyId: input.companyId ?? null,
      membershipId: input.membershipId ?? null,
      deviceId: input.deviceId ?? null,
      refreshTokenHash: hashToken(refreshToken),
      familyId: input.familyId ?? randomUUID(),
      rememberMe: input.rememberMe ?? false,
      mfaVerifiedAt: input.mfaVerifiedAt ?? null,
      ip: ctx?.ip ?? null,
      userAgent: ctx?.userAgent ?? null,
      deviceLabel: input.deviceLabel ?? (web ? deviceLabelFromUserAgent(ctx?.userAgent) : null),
      approxLocation: null,
      lastSeenAt: now,
      idleExpiresAt: idle && idle < expiresAt ? idle : web ? expiresAt : null,
      expiresAt,
    };
    await tx.insert(sessions).values(values);
    const [session] = await tx.select().from(sessions).where(eq(sessions.id, id)).limit(1);
    return { session, refreshToken };
  }

  /** Access token for a session. */
  async accessToken(session: SessionRow): Promise<IssuedAccessToken> {
    return this.tokens.issue(this.claimsOf(session));
  }

  claimsOf(session: SessionRow): Omit<AccessTokenClaims, 'typ'> {
    return {
      sub: session.userId,
      sid: session.id,
      srf: session.surface,
      ...(session.companyId ? { cid: session.companyId } : {}),
      ...(session.membershipId ? { mid: session.membershipId } : {}),
      ...(session.deviceId ? { did: session.deviceId } : {}),
    };
  }

  /** Replaces the refresh token of a session (handoff exchange) and returns the new plain token. */
  async reissueRefreshToken(tx: Tx, sessionId: string): Promise<string> {
    const refreshToken = prefixedToken('rt');
    const now = new Date();
    const [session] = await tx.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);
    if (session) await this.recordRotation(tx, session, session.refreshTokenHash, now);
    await tx.update(sessions).set({ refreshTokenHash: hashToken(refreshToken), lastRefreshedAt: now }).where(eq(sessions.id, sessionId));
    return refreshToken;
  }

  // ------------------------------------------------------------------ refresh
  /**
   * Rotates a refresh token. Every rotated token is kept (session_refresh_rotations): presenting any of
   * them again is replay and revokes every session of the family. One exception, web only: the token
   * rotated within the last {@link REFRESH_GRACE_SECONDS} by a concurrent refresh from another tab of the
   * same portal (the tabs share the httpOnly cookie) gets an access token without a new cookie, so the
   * cookie set by the winning request stays current. Idle or absolute expiry answers SESSION_EXPIRED.
   */
  async refresh(refreshToken: string, surface: SessionSurface): Promise<RefreshResult> {
    const hash = hashToken(refreshToken);
    const outcome = await this.db.systemTx(async (tx): Promise<RefreshOutcome> => {
      const now = new Date();
      const [current] = await tx.select().from(sessions).where(eq(sessions.refreshTokenHash, hash)).limit(1);
      if (!current) return this.rotatedTokenPresented(tx, hash, surface, now);
      const session = current;
      if (session.surface !== surface) return { ok: false, reason: 'invalid' };
      const usable = await this.usable(tx, session, now);
      if (usable !== 'ok') return { ok: false, reason: usable };

      const next = prefixedToken('rt');
      const patch: Partial<typeof sessions.$inferInsert> = {
        refreshTokenHash: hashToken(next),
        previousRefreshTokenHash: session.refreshTokenHash,
        lastRefreshedAt: now,
      };
      // Remember-me field sessions roll forward (MOBILE_REFRESH_TTL_DAYS rolling).
      if (session.surface === 'field' && session.rememberMe) patch.expiresAt = addDays(now, config().MOBILE_REFRESH_TTL_DAYS);
      // Conditional on the presented hash: of two concurrent refreshes with one token only one rotates.
      const rotated = await tx
        .update(sessions)
        .set(patch)
        .where(and(eq(sessions.id, session.id), eq(sessions.refreshTokenHash, hash), isNull(sessions.revokedAt)))
        .returning({ id: sessions.id });
      if (!rotated.length) return this.rotatedTokenPresented(tx, hash, surface, now);
      await this.recordRotation(tx, session, hash, now);
      const [updated] = await tx.select().from(sessions).where(eq(sessions.id, session.id)).limit(1);
      return { ok: true, session: updated, refreshToken: next };
    });
    if (!outcome.ok) {
      if (outcome.reason === 'expired') throw AuthErrors.sessionExpired();
      if (outcome.reason === 'device_revoked') throw AuthErrors.deviceRevoked();
      throw AuthErrors.refreshInvalid();
    }
    return { session: outcome.session, refreshToken: outcome.refreshToken, access: await this.accessToken(outcome.session) };
  }

  /** A token that is no longer current: the web grace case, otherwise replay (family revoked) or unknown. */
  private async rotatedTokenPresented(tx: Tx, hash: string, surface: SessionSurface, now: Date): Promise<RefreshOutcome> {
    const [rotation] = await tx.select().from(sessionRefreshRotations).where(eq(sessionRefreshRotations.tokenHash, hash)).limit(1);
    if (!rotation) return { ok: false, reason: 'invalid' };
    const [owner] = await tx.select().from(sessions).where(eq(sessions.id, rotation.sessionId)).limit(1);
    const graceful =
      owner &&
      isWebSurface(owner.surface) &&
      owner.surface === surface &&
      !owner.revokedAt &&
      owner.previousRefreshTokenHash === hash &&
      owner.lastRefreshedAt !== null &&
      now.getTime() - owner.lastRefreshedAt.getTime() <= REFRESH_GRACE_SECONDS * 1000;
    if (graceful) {
      const usable = await this.usable(tx, owner, now);
      if (usable !== 'ok') return { ok: false, reason: usable };
      return { ok: true, session: owner, refreshToken: null };
    }
    const revoked = await this.revokeFamily(tx, rotation.familyId, 'refresh_reuse');
    await this.audit.record(
      {
        action: 'auth.refresh_reuse_detected',
        entityType: 'session',
        entityId: rotation.sessionId,
        companyId: owner?.companyId ?? null,
        actorType: 'system',
        actorUserId: null,
        summary: 'A rotated refresh token was used again; every session of the sign-in was revoked.',
        after: { familyId: rotation.familyId, sessionsRevoked: revoked, surface: owner?.surface ?? null, rotatedAt: rotation.rotatedAt.toISOString() },
      },
      tx,
    );
    return { ok: false, reason: 'reuse' };
  }

  /** Not revoked, not expired, and the identity behind it may still sign in. */
  private async usable(tx: Tx, session: SessionRow, now: Date): Promise<'ok' | 'invalid' | 'expired' | 'device_revoked'> {
    if (session.revokedAt) return session.revokedReason === 'device_revoked' ? 'device_revoked' : 'invalid';
    if (session.expiresAt <= now || (session.idleExpiresAt && session.idleExpiresAt <= now)) return 'expired';
    return this.stillEligible(tx, session);
  }

  /** Remembers a rotated-away token so any later use of it is detected as replay. */
  private async recordRotation(tx: Tx, session: SessionRow, oldHash: string, now: Date): Promise<void> {
    await tx.insert(sessionRefreshRotations).values({ tokenHash: oldHash, sessionId: session.id, familyId: session.familyId, rotatedAt: now }).onConflictDoNothing();
  }

  /**
   * Deletes the rotation history of sessions that ended (revoked or expired) more than a day ago, and
   * entries older than the longest session lifetime. Called by the auth housekeeping job.
   */
  async purgeRotations(now = new Date()): Promise<number> {
    const ended = new Date(now.getTime() - 86_400_000);
    const oldest = addDays(now, -Math.max(config().MOBILE_REFRESH_TTL_DAYS, 1) - 1);
    return this.db.systemTx(async (tx) =>
      affectedRows(
        await tx.execute(sql`
          delete from session_refresh_rotations r
          where r.rotated_at < ${oldest}
             or exists (select 1 from sessions s where s.id = r.session_id and (s.revoked_at < ${ended} or s.expires_at < ${ended}))`),
      ),
    );
  }

  /** The identity, membership, company and device behind a session may still sign in. */
  private async stillEligible(tx: Tx, session: SessionRow): Promise<'ok' | 'invalid' | 'device_revoked'> {
    const now = new Date();
    const [user] = await tx.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (!user || user.status !== 'active' || (user.lockedUntil && user.lockedUntil > now)) return 'invalid';
    if (session.surface === 'platform') {
      const [pm] = await tx
        .select({ id: platformMemberships.id })
        .from(platformMemberships)
        .where(and(eq(platformMemberships.userId, user.id), eq(platformMemberships.status, 'active')))
        .limit(1);
      return pm ? 'ok' : 'invalid';
    }
    if (!session.membershipId || !session.companyId) return 'invalid';
    const [m] = await tx.select().from(memberships).where(eq(memberships.id, session.membershipId)).limit(1);
    if (!m || m.status !== 'active' || m.userId !== user.id) return 'invalid';
    if (session.surface === 'company' && !m.webAccess) return 'invalid';
    if (session.surface === 'field' && !m.appAccess) return 'invalid';
    const [company] = await tx.select({ status: companies.status }).from(companies).where(eq(companies.id, session.companyId)).limit(1);
    if (!company || !(SIGN_IN_COMPANY_STATUSES as readonly string[]).includes(company.status)) return 'invalid';
    if (session.surface === 'field') {
      if (!session.deviceId) return 'invalid';
      const [device] = await tx.select({ revokedAt: devices.revokedAt }).from(devices).where(eq(devices.id, session.deviceId)).limit(1);
      if (!device || device.revokedAt) return 'device_revoked';
    }
    return 'ok';
  }

  /** SessionStateProbe: why a token's session stopped resolving (guard error codes). */
  async explain(claims: AccessTokenClaims): Promise<InactiveSessionReason> {
    return this.db.systemTx(async (tx) => {
      const now = new Date();
      const [session] = await tx.select().from(sessions).where(eq(sessions.id, claims.sid)).limit(1);
      if (!session || session.userId !== claims.sub) return 'revoked';
      if (session.revokedAt) return session.revokedReason === 'device_revoked' ? 'device_revoked' : 'revoked';
      if (session.deviceId) {
        const [device] = await tx.select({ revokedAt: devices.revokedAt }).from(devices).where(eq(devices.id, session.deviceId)).limit(1);
        if (device?.revokedAt) return 'device_revoked';
      }
      if (session.expiresAt <= now || (session.idleExpiresAt && session.idleExpiresAt <= now)) return 'expired';
      return 'revoked';
    });
  }

  // ------------------------------------------------------------------ revocation
  async revoke(tx: Tx, sessionId: string, reason: SessionRevokeReason, by: string | null): Promise<boolean> {
    const rows = await tx
      .update(sessions)
      .set({ revokedAt: new Date(), revokedBy: by, revokedReason: reason })
      .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)))
      .returning({ id: sessions.id });
    return rows.length > 0;
  }

  async revokeFamily(tx: Tx, familyId: string, reason: SessionRevokeReason): Promise<number> {
    const rows = await tx
      .update(sessions)
      .set({ revokedAt: new Date(), revokedBy: null, revokedReason: reason })
      .where(and(eq(sessions.familyId, familyId), isNull(sessions.revokedAt)))
      .returning({ id: sessions.id });
    return rows.length;
  }

  /** Revokes every open session of a user, optionally keeping one. */
  async revokeAllForUser(tx: Tx, userId: string, reason: SessionRevokeReason, options: { except?: string; by?: string | null } = {}): Promise<number> {
    const conditions = [eq(sessions.userId, userId), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())];
    if (options.except) conditions.push(ne(sessions.id, options.except));
    const rows = await tx
      .update(sessions)
      .set({ revokedAt: new Date(), revokedBy: options.by ?? null, revokedReason: reason })
      .where(and(...conditions))
      .returning({ id: sessions.id });
    return rows.length;
  }

  /** The user's sessions of the last `days` days, most recent activity first. */
  async listForUser(tx: Tx, userId: string, since: Date): Promise<SessionRow[]> {
    return tx
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, userId), or(gt(sessions.lastSeenAt, since), gt(sessions.createdAt, since))))
      .orderBy(desc(sessions.lastSeenAt), desc(sessions.createdAt));
  }

  // ------------------------------------------------------------------ cookies
  cookieOptions(expires?: Date): CookieOptions {
    const cfg = config();
    const secure = cfg.COOKIE_SECURE || cfg.APP_ENV === 'staging' || cfg.APP_ENV === 'production';
    return {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      path: `/${cfg.API_PREFIX.replace(/^\/+|\/+$/g, '')}/auth`,
      ...(cfg.COOKIE_DOMAIN ? { domain: cfg.COOKIE_DOMAIN } : {}),
      ...(expires ? { expires } : {}),
    };
  }

  /** The cookie lasts as long as the session, or only until the browser closes when it is not remembered. */
  setRefreshCookie(res: Response, surface: WebSurface, refreshToken: string, session: Pick<SessionRow, 'expiresAt' | 'rememberMe'>): void {
    res.cookie(REFRESH_COOKIE[surface], refreshToken, this.cookieOptions(session.rememberMe ? session.expiresAt : undefined));
  }

  clearRefreshCookie(res: Response, surface: WebSurface): void {
    res.clearCookie(REFRESH_COOKIE[surface], this.cookieOptions());
  }
}
