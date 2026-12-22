import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { randomToken } from '../../common/utils/crypto';
import { AuditService } from '../../core/audit/audit.service';
import type { Tx } from '../../database/db.types';
import { authTokens, devices, memberships, platformMemberships, users, type AuthTokenMetadata, type AuthTokenPurpose, type SessionSurface } from '../../database/schema';
import { config } from '../../config/env';
import { AuthErrors } from './auth.errors';
import { SecuritySettings } from './auth-settings.service';
import {
  addSeconds,
  hashToken,
  HANDOFF_TTL_SECONDS,
  isWebSurface,
  portalUrl,
  prefixedToken,
  SELECTION_TTL_SECONDS,
  SURFACE_CLIENT_APP,
} from './auth.util';
import { EligibleMembership, MeService } from './me.service';
import type { AuthResultResponse, SelectCompanyChoiceResponse } from './responses/me.response';
import { SessionRow, SessionService } from './session.service';

export type ClientApp = 'super-admin' | 'company-admin' | 'website';

export interface FieldDevice {
  installationId: string;
  platform: 'ios' | 'android';
  model?: string;
  osVersion?: string;
  appVersion?: string;
  pushToken?: string;
}

/** Where a sign-in is heading. */
export interface SignInTarget {
  surface: SessionSurface;
  clientApp?: ClientApp | null;
  rememberMe?: boolean;
  device?: FieldDevice | null;
}

export type UserRow = typeof users.$inferSelect;

export type SignInOutcome =
  | { kind: 'authenticated'; session: SessionRow; refreshToken: string; firstRun?: boolean; recoveryCodes?: string[] }
  | { kind: 'select_company'; selectionToken: string; companies: SelectCompanyChoiceResponse[] }
  | { kind: 'mfa_required'; challengeToken: string; method: 'totp' | 'sms' }
  | { kind: 'handoff'; redirectUrl: string };

/**
 * The shared tail of every sign-in path (password + OTP, MFA challenge, company selection, handoff,
 * invitation acceptance, company switch): picks the workspace, creates the session (and field device),
 * records the audit entry and renders the AuthResult with the right refresh-token transport.
 */
@Injectable()
export class AuthFlowService {
  constructor(
    private readonly sessions: SessionService,
    private readonly me: MeService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Whether the identity can sign in to a web portal (platform membership, or a company membership with
   * web access). Run in system or platform scope: tenant scope sees only its own company's memberships.
   */
  async hasWebAccess(tx: Tx, userId: string): Promise<boolean> {
    const [pm] = await tx
      .select({ id: platformMemberships.id })
      .from(platformMemberships)
      .where(and(eq(platformMemberships.userId, userId), inArray(platformMemberships.status, ['active', 'invited'])))
      .limit(1);
    if (pm) return true;
    const [m] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.userId, userId), eq(memberships.webAccess, true), inArray(memberships.status, ['active', 'invited'])))
      .limit(1);
    return !!m;
  }

  /** Whether the surface uses a second factor at all: the web portals only while WEB_MFA_ENABLED is on. */
  usesMfa(surface: SessionSurface): boolean {
    return surface === 'field' || config().WEB_MFA_ENABLED;
  }

  /**
   * Web portal users need MFA while WEB_MFA_ENABLED and security.adminMfaRequired are on (platform staff
   * also per PLATFORM_MFA_REQUIRED).
   */
  async webMfaRequired(tx: Tx, userId: string, surface: SessionSurface, settings: SecuritySettings): Promise<boolean> {
    if (surface === 'field' || !this.usesMfa(surface)) return false;
    if (settings.adminMfaRequired) return true;
    if (surface === 'platform' && config().PLATFORM_MFA_REQUIRED) {
      const [pm] = await tx.select({ mfaRequired: platformMemberships.mfaRequired }).from(platformMemberships).where(eq(platformMemberships.userId, userId)).limit(1);
      return !!pm?.mfaRequired;
    }
    return false;
  }

  /** Issues a single-use sign-in step token (selection, challenge, handoff, enrolment link). */
  async issueStepToken(
    tx: Tx,
    input: {
      purpose: AuthTokenPurpose;
      userId: string;
      ttlSeconds: number;
      prefix?: string;
      surface?: SessionSurface | null;
      clientApp?: ClientApp | null;
      sessionId?: string | null;
      codeHash?: (tokenId: string) => string;
      metadata?: AuthTokenMetadata | null;
      companyId?: string | null;
      targetEmail?: string | null;
      channel?: 'email' | 'sms' | 'email_sms' | null;
      /** Code-only tokens (password reset by code) store no link token. */
      codeOnly?: boolean;
    },
  ): Promise<{ id: string; token: string; expiresAt: Date }> {
    const id = randomUUID();
    const token = input.prefix ? prefixedToken(input.prefix) : randomToken(32);
    const expiresAt = addSeconds(new Date(), input.ttlSeconds);
    await tx.insert(authTokens).values({
      id,
      purpose: input.purpose,
      userId: input.userId,
      companyId: input.companyId ?? null,
      surface: input.surface ?? null,
      clientApp: input.clientApp ?? null,
      sessionId: input.sessionId ?? null,
      tokenHash: input.codeOnly ? null : hashToken(token),
      codeHash: input.codeHash ? input.codeHash(id) : null,
      targetEmail: input.targetEmail ?? null,
      channel: input.channel ?? null,
      expiresAt,
      metadata: input.metadata ?? null,
    });
    return { id, token, expiresAt };
  }

  /** Revokes a user's open tokens of one purpose (one open token per user, contract). */
  async supersedeOpenTokens(tx: Tx, userId: string, purpose: AuthTokenPurpose): Promise<void> {
    await tx
      .update(authTokens)
      .set({ revokedAt: new Date(), revokedReason: 'superseded' })
      .where(and(eq(authTokens.userId, userId), eq(authTokens.purpose, purpose), isNull(authTokens.usedAt), isNull(authTokens.revokedAt)));
  }

  /** Answer MFA_ENROLMENT_REQUIRED with an enrolment link token (security.mfaEnrolmentMinutes). */
  async enrolmentRequired(tx: Tx, userId: string, settings: SecuritySettings): Promise<Error> {
    await this.supersedeOpenTokens(tx, userId, 'mfa_enrolment');
    const { token, expiresAt } = await this.issueStepToken(tx, {
      purpose: 'mfa_enrolment',
      userId,
      prefix: 'et',
      ttlSeconds: settings.mfaEnrolmentMinutes * 60,
    });
    return AuthErrors.mfaEnrolmentRequired({
      enrolmentToken: token,
      expiresAt: expiresAt.toISOString(),
      // Only web sign-in asks for enrolment, and the portals verify authenticator codes only.
      methods: ['totp'],
    });
  }

  /**
   * Registers (or refreshes) the field installation for a membership. An installation whose latest
   * registration was revoked stays signed out until recovery of its field work is authorised (M01).
   */
  async registerDevice(
    tx: Tx,
    input: { userId: string; companyId: string; membershipId: string; device: FieldDevice },
  ): Promise<{ deviceId: string } | { revoked: true }> {
    const now = new Date();
    const [latest] = await tx
      .select()
      .from(devices)
      .where(and(eq(devices.membershipId, input.membershipId), eq(devices.installationId, input.device.installationId)))
      .orderBy(desc(devices.registeredAt))
      .limit(1);
    if (latest && !latest.revokedAt) {
      await tx
        .update(devices)
        .set({
          platform: input.device.platform,
          model: input.device.model ?? latest.model,
          osVersion: input.device.osVersion ?? latest.osVersion,
          appVersion: input.device.appVersion ?? latest.appVersion,
          ...(input.device.pushToken ? { pushToken: input.device.pushToken, pushTokenUpdatedAt: now } : {}),
          lastSeenAt: now,
          updatedAt: now,
        })
        .where(eq(devices.id, latest.id));
      return { deviceId: latest.id };
    }
    if (latest?.revokedAt && !latest.recoveryAuthorisedAt) return { revoked: true };
    const deviceId = randomUUID();
    await tx.insert(devices).values({
      id: deviceId,
      userId: input.userId,
      companyId: input.companyId,
      membershipId: input.membershipId,
      installationId: input.device.installationId,
      platform: input.device.platform,
      model: input.device.model ?? null,
      osVersion: input.device.osVersion ?? null,
      appVersion: input.device.appVersion ?? null,
      pushToken: input.device.pushToken ?? null,
      pushTokenUpdatedAt: input.device.pushToken ? now : null,
      lastSeenAt: now,
    });
    await this.audit.record(
      {
        action: 'auth.device_registered',
        entityType: 'device',
        entityId: deviceId,
        companyId: input.companyId,
        actorType: 'user',
        actorUserId: input.userId,
        summary: `Registered ${input.device.model ?? (input.device.platform === 'ios' ? 'an iOS device' : 'an Android device')} for the field app.`,
        after: { platform: input.device.platform, model: input.device.model ?? null, appVersion: input.device.appVersion ?? null },
      },
      tx,
    );
    return { deviceId };
  }

  /**
   * Completes a sign-in once the password (and second factor, where needed) is verified: offers company
   * selection, hands off to the other portal, or creates the session. Returns an Error (to throw after
   * commit) when the field device is revoked.
   */
  async complete(
    tx: Tx,
    input: {
      user: UserRow;
      target: SignInTarget;
      eligible: EligibleMembership[];
      settings: SecuritySettings;
      mfaVerifiedAt: Date | null;
      familyId?: string;
      firstRun?: boolean;
      recoveryCodes?: string[];
    },
  ): Promise<SignInOutcome | Error> {
    const { user, target, settings } = input;
    if (target.surface !== 'platform' && input.eligible.length > 1) {
      const { token } = await this.issueStepToken(tx, {
        purpose: 'company_selection',
        userId: user.id,
        prefix: 'st',
        ttlSeconds: SELECTION_TTL_SECONDS,
        surface: target.surface,
        clientApp: target.clientApp ?? null,
        metadata: {
          membershipIds: input.eligible.map((e) => e.membershipId),
          ...(target.rememberMe === undefined ? {} : { rememberMe: target.rememberMe }),
          ...(target.device ? { device: target.device } : {}),
          ...(input.mfaVerifiedAt ? { mfaVerifiedAt: input.mfaVerifiedAt.toISOString() } : {}),
        },
      });
      return {
        kind: 'select_company',
        selectionToken: token,
        companies: input.eligible.map((e) => ({ companyId: e.companyId, code: e.code, tradingName: e.tradingName, status: e.status, roleNames: e.roleNames })),
      };
    }

    const membership = target.surface === 'platform' ? null : input.eligible[0];
    let deviceId: string | null = null;
    if (target.surface === 'field') {
      if (!membership || !target.device) return AuthErrors.workspaceDenied();
      const registered = await this.registerDevice(tx, { userId: user.id, companyId: membership.companyId, membershipId: membership.membershipId, device: target.device });
      if ('revoked' in registered) return AuthErrors.deviceRevoked();
      deviceId = registered.deviceId;
    }

    const { session, refreshToken } = await this.sessions.create(
      tx,
      {
        userId: user.id,
        surface: target.surface,
        companyId: membership?.companyId ?? null,
        membershipId: membership?.membershipId ?? null,
        deviceId,
        client: target.surface === 'field' ? target.device!.platform : 'web',
        familyId: input.familyId,
        // Web: kept in the browser after it closes unless the person chose otherwise (website "Keep me signed in").
        rememberMe: target.rememberMe ?? target.surface !== 'field',
        mfaVerifiedAt: input.mfaVerifiedAt,
        deviceLabel: target.surface === 'field' ? (target.device?.model ?? (target.device?.platform === 'ios' ? 'iOS app' : 'Android app')) : undefined,
      },
      settings,
    );
    const now = new Date();
    await tx.update(users).set({ lastLoginAt: now, failedLoginCount: 0, lockedUntil: null, updatedAt: now }).where(eq(users.id, user.id));
    await this.audit.record(
      {
        action: 'auth.signed_in',
        entityType: 'session',
        entityId: session.id,
        companyId: session.companyId,
        actorType: 'user',
        actorUserId: user.id,
        actorLabel: `${user.firstName} ${user.lastName}`.trim(),
        summary: `Signed in to the ${target.surface === 'platform' ? 'Super Admin portal' : target.surface === 'company' ? 'Company Admin portal' : 'field app'}.`,
        after: { surface: session.surface, client: session.client, deviceLabel: session.deviceLabel, mfa: !!input.mfaVerifiedAt },
      },
      tx,
    );

    // Signed in to the other portal: hand the session over with a single-use code (60 s).
    if (isWebSurface(target.surface) && target.clientApp && target.clientApp !== SURFACE_CLIENT_APP[target.surface]) {
      const app = SURFACE_CLIENT_APP[target.surface];
      const { token } = await this.issueStepToken(tx, {
        purpose: 'handoff',
        userId: user.id,
        ttlSeconds: HANDOFF_TTL_SECONDS,
        surface: target.surface,
        clientApp: app,
        sessionId: session.id,
      });
      // The refresh token is never revealed here; the handoff exchange issues a fresh one to the target portal.
      await this.sessions.reissueRefreshToken(tx, session.id);
      return { kind: 'handoff', redirectUrl: `${portalUrl(app)}/auth/handoff?code=${encodeURIComponent(token)}` };
    }
    return { kind: 'authenticated', session, refreshToken, firstRun: input.firstRun, recoveryCodes: input.recoveryCodes };
  }

  /** Renders an outcome as the AuthResult body; web sessions get their portal's refresh cookie. */
  async respond(outcome: SignInOutcome, res: Response): Promise<AuthResultResponse> {
    switch (outcome.kind) {
      case 'select_company':
        return { status: 'select_company', selectionToken: outcome.selectionToken, companies: outcome.companies };
      case 'mfa_required':
        return { status: 'mfa_required', challengeToken: outcome.challengeToken, method: outcome.method };
      case 'handoff':
        return { status: 'handoff', redirectUrl: outcome.redirectUrl };
      case 'authenticated': {
        const { session, refreshToken } = outcome;
        const access = await this.sessions.accessToken(session);
        const actor = await this.me.actorForSession(session);
        const me = await this.me.build(actor);
        const body: AuthResultResponse = { status: 'authenticated', accessToken: access.accessToken, expiresIn: access.expiresIn, me };
        if (isWebSurface(session.surface)) this.sessions.setRefreshCookie(res, session.surface, refreshToken, session);
        else body.refreshToken = refreshToken;
        if (outcome.firstRun) body.firstRun = true;
        if (outcome.recoveryCodes?.length) body.recoveryCodes = outcome.recoveryCodes;
        return body;
      }
    }
  }
}
