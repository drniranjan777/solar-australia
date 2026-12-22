import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { StepUpService } from '../../common/auth/step-up';
import { Actor, RequestContext } from '../../common/context/request-context';
import { ForbiddenError, NotFoundError, UnauthenticatedError, ValidationFailedError } from '../../common/errors/app-errors';
import { hashPassword, randomNumericCode, safeEqual, verifyPassword } from '../../common/utils/crypto';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import {
  authTokens,
  consentRecords,
  devices,
  membershipRoles,
  memberships,
  mfaEnrolments,
  mfaRecoveryCodes,
  platformMemberships,
  roles,
  sessions,
  users,
  type ConsentType,
  type DevicePermissions,
} from '../../database/schema';
import { AuthError, AuthErrors } from './auth.errors';
import { AuthFlowService, UserRow } from './auth-flow.service';
import { AuthSettingsService } from './auth-settings.service';
import {
  formatAuDateTime,
  hashCode,
  hashToken,
  initialsOf,
  isMobileUserAgent,
  maskEmail,
  normaliseLogin,
  portalUrl,
  SESSION_LIST_DAYS,
} from './auth.util';
import { isDeferredFailure, MfaService, StartedEnrolment } from './mfa.service';
import { consumeToken, countTokenAttempt } from './token-ops';
import { CredentialCheckService } from './credential-check.service';
import { assertPasswordPolicy } from './password-policy';
import type { ConsentResponse, SecuritySummaryResponse, SessionResponse } from './responses/account.response';
import { SessionService } from './session.service';
import { SignInService } from './sign-in.service';
import { ThrottleService } from './throttle.service';

/**
 * Account self-service (docs/contracts/auth.md; S01-R, C37, M24, M02): sessions, password reset and
 * change, the security summary, recovery email and link, MFA enrolment and recovery codes, the field
 * device and consent records. Authenticated work runs in the session's own scope (users, sessions and
 * MFA rows are user-scoped by RLS); public steps and password-reset tokens run in system scope.
 */
@Injectable()
export class AccountService {
  constructor(
    private readonly db: DbService,
    private readonly settings: AuthSettingsService,
    private readonly sessions: SessionService,
    private readonly flow: AuthFlowService,
    private readonly credentialChecks: CredentialCheckService,
    private readonly mfa: MfaService,
    private readonly signIn: SignInService,
    private readonly throttle: ThrottleService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly stepUp: StepUpService,
  ) {}

  // ------------------------------------------------------------------ sessions (C37, M24)
  async listSessions(actor: Actor): Promise<SessionResponse[]> {
    return this.db.tx(async (tx) => {
      const now = new Date();
      const rows = await this.sessions.listForUser(tx, actor.userId, new Date(now.getTime() - SESSION_LIST_DAYS * 86_400_000));
      return rows.map((s) => {
        const status: SessionResponse['status'] = s.revokedAt
          ? 'revoked'
          : s.expiresAt <= now || (s.idleExpiresAt && s.idleExpiresAt <= now)
            ? 'expired'
            : 'active';
        const deviceLabel = s.deviceLabel ?? (s.client === 'web' ? (isMobileUserAgent(s.userAgent) ? 'Mobile web' : 'Desktop') : s.client === 'ios' ? 'iOS app' : 'Android app');
        return {
          id: s.id,
          surface: s.surface,
          client: s.client,
          deviceLabel,
          approxLocation: s.approxLocation ?? null,
          current: s.id === actor.sessionId,
          status,
          createdAt: s.createdAt.toISOString(),
          lastSeenAt: s.lastSeenAt.toISOString(),
          expiresAt: s.expiresAt.toISOString(),
        };
      });
    });
  }

  async revokeSession(actor: Actor, sessionId: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const [session] = await tx
        .select({ id: sessions.id, surface: sessions.surface, companyId: sessions.companyId })
        .from(sessions)
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, actor.userId)))
        .limit(1);
      if (!session) throw new AuthError(404, 'NOT_FOUND', 'Session was not found.');
      const revoked = await this.sessions.revoke(tx, session.id, 'user_revoked', actor.userId);
      if (revoked) {
        await this.audit.record(
          {
            action: 'auth.session_revoked',
            entityType: 'session',
            entityId: session.id,
            summary: session.id === actor.sessionId ? 'Signed out of this session.' : 'Signed out of another session.',
            after: { surface: session.surface },
          },
          tx,
        );
      }
    });
  }

  async revokeOtherSessions(actor: Actor): Promise<number> {
    return this.db.tx(async (tx) => {
      const revoked = await this.sessions.revokeAllForUser(tx, actor.userId, 'user_revoked', { except: actor.sessionId, by: actor.userId });
      if (revoked) {
        await this.audit.record(
          { action: 'auth.session_revoked', entityType: 'session', entityId: actor.sessionId, summary: `Signed out of ${revoked} other session${revoked === 1 ? '' : 's'}.`, after: { revoked } },
          tx,
        );
      }
      return revoked;
    });
  }

  // ------------------------------------------------------------------ password reset (S01-R, M01)
  /** Always succeeds from the caller's view (202): never reveals whether the account exists. */
  async forgotPassword(input: { login: string; delivery: 'link' | 'code'; clientApp?: 'super-admin' | 'company-admin' | 'website' }): Promise<void> {
    const settings = await this.settings.load();
    await this.signIn.limitByIp(settings);
    const login = normaliseLogin(input.login);
    if (login.kind === 'invalid') return;
    const hit = await this.throttle.hit('password_reset', [login.value], {
      limit: settings.passwordResetCodeAttempts,
      windowSeconds: settings.passwordResetCodeMinutes * 60,
    });
    if (!hit.allowed) return;
    await this.db.systemTx(async (tx) => {
      const [user] = await tx
        .select()
        .from(users)
        .where(login.kind === 'email' ? eq(users.email, login.value) : eq(users.mobile, login.value))
        .limit(1);
      if (!user || user.status !== 'active' || !user.passwordHash) return;
      await this.flow.supersedeOpenTokens(tx, user.id, 'password_reset');
      // A link goes by email; mobile-only identities (or a mobile login asking for a code) get an SMS code.
      const useLink = input.delivery === 'link' && !!user.email;
      if (useLink) {
        const app = input.clientApp ?? (await this.defaultPortal(tx, user.id));
        const { token, id } = await this.flow.issueStepToken(tx, {
          purpose: 'password_reset',
          userId: user.id,
          ttlSeconds: settings.passwordResetLinkMinutes * 60,
          channel: 'email',
        });
        await this.notifier.message(
          {
            channel: 'email',
            to: { userId: user.id, email: user.email!, name: `${user.firstName} ${user.lastName}`.trim() },
            templateKey: 'auth.password_reset_link',
            variables: {
              firstName: user.firstName,
              resetUrl: `${portalUrl(app)}/reset-password?token=${encodeURIComponent(token)}`,
              expiresInMinutes: settings.passwordResetLinkMinutes,
            },
            relatedEntityType: 'auth_token',
            relatedEntityId: id,
          },
          tx,
        );
      } else {
        const channel: 'email' | 'sms' = (login.kind === 'mobile' || !user.email) && user.mobile ? 'sms' : 'email';
        const code = randomNumericCode(6);
        const { id } = await this.flow.issueStepToken(tx, {
          purpose: 'password_reset',
          userId: user.id,
          ttlSeconds: settings.passwordResetCodeMinutes * 60,
          codeOnly: true,
          codeHash: (tokenId) => hashCode(tokenId, code),
          channel,
        });
        await this.notifier.message(
          {
            channel,
            to: channel === 'sms' ? { userId: user.id, mobile: user.mobile! } : { userId: user.id, email: user.email!, name: `${user.firstName} ${user.lastName}`.trim() },
            templateKey: 'auth.password_reset_code',
            variables: { firstName: user.firstName, code, expiresInMinutes: settings.passwordResetCodeMinutes },
            relatedEntityType: 'auth_token',
            relatedEntityId: id,
          },
          tx,
        );
      }
      await this.audit.record(
        {
          action: 'auth.password_reset_requested',
          entityType: 'user',
          entityId: user.id,
          companyId: null,
          actorType: 'user',
          actorUserId: user.id,
          actorLabel: `${user.firstName} ${user.lastName}`.trim(),
          summary: useLink ? 'Requested a password reset link.' : 'Requested a password reset code.',
          after: { delivery: useLink ? 'link' : 'code' },
        },
        tx,
      );
    });
  }

  /** Whose password an open reset link sets. The link was sent to that mailbox, so its holder may see the address. */
  async checkResetToken(plainToken: string): Promise<{ email: string | null }> {
    await this.signIn.limitByIp();
    return this.db.systemTx(async (tx) => {
      const [row] = await tx
        .select({ token: authTokens, email: users.email, status: users.status })
        .from(authTokens)
        .innerJoin(users, eq(users.id, authTokens.userId))
        .where(and(eq(authTokens.tokenHash, hashToken(plainToken)), eq(authTokens.purpose, 'password_reset')))
        .limit(1);
      const t = row?.token;
      if (!t || t.usedAt || t.revokedAt || t.lockedAt || t.expiresAt <= new Date() || row.status !== 'active') throw AuthErrors.resetInvalid();
      return { email: row.email };
    });
  }

  async resetPassword(input: { token?: string; login?: string; code?: string; newPassword: string }): Promise<void> {
    const settings = await this.settings.load();
    await this.signIn.limitByIp(settings);
    if (!input.token && !(input.login && input.code)) {
      throw new ValidationFailedError({ token: ['Open the reset link again, or enter your email or mobile and the code.'] });
    }
    const result = await this.db.systemTx(async (tx): Promise<{ failure: Error } | { user: UserRow }> => {
      const now = new Date();
      let token: typeof authTokens.$inferSelect | undefined;
      if (input.token) {
        [token] = await tx
          .select()
          .from(authTokens)
          .where(and(eq(authTokens.tokenHash, hashToken(input.token)), eq(authTokens.purpose, 'password_reset')))
          .limit(1);
      } else {
        const login = normaliseLogin(input.login!);
        if (login.kind === 'invalid') return { failure: AuthErrors.resetInvalid() };
        const [user] = await tx
          .select({ id: users.id })
          .from(users)
          .where(login.kind === 'email' ? eq(users.email, login.value) : eq(users.mobile, login.value))
          .limit(1);
        if (!user) return { failure: AuthErrors.resetInvalid() };
        const [open] = await tx
          .select()
          .from(authTokens)
          .where(and(eq(authTokens.userId, user.id), eq(authTokens.purpose, 'password_reset'), isNull(authTokens.usedAt), isNull(authTokens.revokedAt)))
          .orderBy(desc(authTokens.createdAt))
          .limit(1);
        if (!open?.codeHash || open.lockedAt || open.expiresAt <= now) return { failure: AuthErrors.resetInvalid() };
        if (!safeEqual(open.codeHash, hashCode(open.id, input.code!.trim()))) {
          await countTokenAttempt(tx, open.id, settings.passwordResetCodeAttempts, now);
          return { failure: AuthErrors.resetInvalid() };
        }
        token = open;
      }
      if (!token || token.usedAt || token.revokedAt || token.lockedAt || token.expiresAt <= now) return { failure: AuthErrors.resetInvalid() };
      const [user] = await tx.select().from(users).where(eq(users.id, token.userId)).limit(1);
      if (!user || user.status !== 'active') return { failure: AuthErrors.resetInvalid() };
      assertPasswordPolicy(input.newPassword, 'newPassword', { email: user.email, minLength: settings.passwordMinLength });
      // Single use even under concurrent requests: only the request that marks the token used goes on.
      if (!(await consumeToken(tx, token.id, now))) return { failure: AuthErrors.resetInvalid() };

      await tx
        .update(users)
        .set({ passwordHash: await hashPassword(input.newPassword), passwordChangedAt: now, failedLoginCount: 0, lockedUntil: null, updatedAt: now })
        .where(eq(users.id, user.id));
      const revoked = await this.sessions.revokeAllForUser(tx, user.id, 'password_reset');
      await this.audit.record(
        {
          action: 'auth.password_reset',
          entityType: 'user',
          entityId: user.id,
          companyId: null,
          actorType: 'user',
          actorUserId: user.id,
          actorLabel: `${user.firstName} ${user.lastName}`.trim(),
          summary: 'Reset their password; every session was signed out.',
          after: { sessionsRevoked: revoked },
        },
        tx,
      );
      await this.securityChange(tx, user, 'Your password was reset');
      return { user };
    });
    if ('failure' in result) throw result.failure;
  }

  async changePassword(actor: Actor, input: { currentPassword: string; newPassword: string }): Promise<void> {
    const settings = await this.settings.load();
    await this.credentialChecks.assertAllowed(actor.userId);
    const failed = await this.db.tx(async (tx): Promise<Error | null> => {
      const [user] = await tx.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      if (!user) throw AuthErrors.sessionRevoked();
      if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
        return ValidationFailedError.field('currentPassword', 'Your current password is incorrect.');
      }
      assertPasswordPolicy(input.newPassword, 'newPassword', { email: user.email, minLength: settings.passwordMinLength });
      const now = new Date();
      await tx.update(users).set({ passwordHash: await hashPassword(input.newPassword), passwordChangedAt: now, updatedAt: now }).where(eq(users.id, user.id));
      const revoked = await this.sessions.revokeAllForUser(tx, user.id, 'password_changed', { except: actor.sessionId, by: user.id });
      await this.audit.record(
        { action: 'auth.password_changed', entityType: 'user', entityId: user.id, summary: 'Changed their password; other sessions were signed out.', after: { sessionsRevoked: revoked } },
        tx,
      );
      await this.securityChange(tx, user, 'Your password was changed');
      return null;
    });
    if (failed) await this.credentialChecks.failed({ userId: actor.userId, check: 'current_password', settings, failure: failed });
  }


  /**
   * Confirms the signed-in person's password without changing anything (field-app-1 M17: leaving Customer
   * mode). Wrong answers count towards the same lockout as a password change; it grants no step-up.
   */
  async confirmPassword(actor: Actor, password: string): Promise<void> {
    const settings = await this.settings.load();
    await this.credentialChecks.assertAllowed(actor.userId);
    const failed = await this.db.tx(async (tx): Promise<Error | null> => {
      const [user] = await tx.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, actor.userId)).limit(1);
      if (!user) throw AuthErrors.sessionRevoked();
      return (await verifyPassword(password, user.passwordHash)) ? null : ValidationFailedError.field('password', 'Your password is incorrect.');
    });
    if (failed) await this.credentialChecks.failed({ userId: actor.userId, check: 'current_password', settings, failure: failed });
  }

  // ------------------------------------------------------------------ security summary and recovery (C37)
  async securitySummary(actor: Actor): Promise<SecuritySummaryResponse> {
    const settings = await this.settings.load();
    return this.db.tx(async (tx) => {
      const [user] = await tx.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      if (!user) throw AuthErrors.sessionRevoked();
      const factor = await this.mfa.activeFactor(tx, user.id);
      let primaryRoleName: string | null = null;
      let webUser = actor.surface !== 'field';
      if (actor.surface === 'platform') {
        const [pm] = await tx
          .select({ name: roles.name })
          .from(platformMemberships)
          .innerJoin(roles, eq(roles.id, platformMemberships.roleId))
          .where(eq(platformMemberships.userId, user.id))
          .limit(1);
        primaryRoleName = pm?.name ?? null;
      } else if (actor.membershipId) {
        const [m] = await tx.select({ webAccess: memberships.webAccess }).from(memberships).where(eq(memberships.id, actor.membershipId)).limit(1);
        webUser = webUser || !!m?.webAccess;
        const [role] = await tx
          .select({ name: roles.name })
          .from(membershipRoles)
          .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
          .where(and(eq(membershipRoles.membershipId, actor.membershipId), isNull(roles.archivedAt)))
          .orderBy(asc(roles.name))
          .limit(1);
        primaryRoleName = role?.name ?? null;
      }
      const required = webUser && (await this.flow.webMfaRequired(tx, user.id, actor.surface === 'field' ? 'company' : actor.surface, settings));
      return {
        user: { fullName: `${user.firstName} ${user.lastName}`.trim(), initials: initialsOf(user.firstName, user.lastName), email: user.email, primaryRoleName },
        mfa: {
          method: factor && factor.method !== 'passkey' ? factor.method : null,
          required,
          enrolledAt: factor?.verifiedAt ? factor.verifiedAt.toISOString() : null,
          // The web portals verify authenticator codes only, so web users are not offered SMS.
          smsAvailable: settings.smsMfaEnabled && !webUser,
        },
        recoveryEmailMasked: user.recoveryEmailVerifiedAt ? maskEmail(user.recoveryEmail) : null,
        passwordChangedAt: user.passwordChangedAt ? user.passwordChangedAt.toISOString() : null,
      };
    });
  }

  /** Sends a verification link to the new recovery address; it replaces the old one only once verified. */
  async requestRecoveryEmail(actor: Actor, email: string): Promise<void> {
    const settings = await this.settings.load();
    await this.db.tx(async (tx) => {
      const [user] = await tx.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      if (!user) throw AuthErrors.sessionRevoked();
      await this.flow.supersedeOpenTokens(tx, user.id, 'recovery_email_verification');
      const { token, id } = await this.flow.issueStepToken(tx, {
        purpose: 'recovery_email_verification',
        userId: user.id,
        ttlSeconds: settings.passwordResetLinkMinutes * 60,
        targetEmail: email,
        channel: 'email',
      });
      const app = actor.surface === 'platform' ? 'super-admin' : 'company-admin';
      await this.notifier.message(
        {
          channel: 'email',
          to: { userId: user.id, email, name: `${user.firstName} ${user.lastName}`.trim() },
          templateKey: 'auth.recovery_email_verify',
          variables: { firstName: user.firstName, verifyUrl: `${portalUrl(app)}/verify-email?token=${encodeURIComponent(token)}` },
          relatedEntityType: 'auth_token',
          relatedEntityId: id,
        },
        tx,
      );
      await this.audit.record(
        { action: 'auth.recovery_email_requested', entityType: 'user', entityId: user.id, summary: 'Asked to change the recovery email (verification sent).', after: { recoveryEmail: maskEmail(email) } },
        tx,
      );
    });
  }

  async verifyRecoveryEmail(token: string): Promise<void> {
    await this.signIn.limitByIp();
    const result = await this.db.systemTx(async (tx): Promise<{ failure: Error } | { ok: true }> => {
      const now = new Date();
      const [row] = await tx
        .select()
        .from(authTokens)
        .where(and(eq(authTokens.tokenHash, hashToken(token)), eq(authTokens.purpose, 'recovery_email_verification')))
        .limit(1);
      if (!row || !row.targetEmail || row.usedAt || row.revokedAt || row.expiresAt <= now) return { failure: AuthErrors.verificationInvalid() };
      const [user] = await tx.select().from(users).where(eq(users.id, row.userId)).limit(1);
      if (!user || user.status !== 'active') return { failure: AuthErrors.verificationInvalid() };
      if (!(await consumeToken(tx, row.id, now))) return { failure: AuthErrors.verificationInvalid() };
      await tx.update(users).set({ recoveryEmail: row.targetEmail, recoveryEmailVerifiedAt: now, updatedAt: now }).where(eq(users.id, user.id));
      await this.audit.record(
        {
          action: 'auth.recovery_email_changed',
          entityType: 'user',
          entityId: user.id,
          companyId: null,
          actorType: 'user',
          actorUserId: user.id,
          actorLabel: `${user.firstName} ${user.lastName}`.trim(),
          summary: 'Verified a new recovery email.',
          before: { recoveryEmail: maskEmail(user.recoveryEmail) },
          after: { recoveryEmail: maskEmail(row.targetEmail) },
        },
        tx,
      );
      await this.securityChange(tx, user, 'Your recovery email was changed');
      return { ok: true };
    });
    if ('failure' in result) throw result.failure;
  }

  /** One-time recovery link (password reset token, 30 minutes) to the recovery address, else the account email. */
  async sendRecoveryLink(actor: Actor): Promise<void> {
    const settings = await this.settings.load();
    // Password reset tokens are issued in system scope only (auth_tokens_tenant_guard).
    await this.db.systemTx(async (tx) => {
      const [user] = await tx.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      if (!user) throw AuthErrors.sessionRevoked();
      const to = user.recoveryEmailVerifiedAt && user.recoveryEmail ? user.recoveryEmail : user.email;
      if (!to) throw new AuthError(422, 'NO_EMAIL_ADDRESS', 'Add an email address to your account before requesting a recovery link.');
      await this.flow.supersedeOpenTokens(tx, user.id, 'password_reset');
      const { token, id } = await this.flow.issueStepToken(tx, {
        purpose: 'password_reset',
        userId: user.id,
        ttlSeconds: settings.passwordResetLinkMinutes * 60,
        channel: 'email',
      });
      const app = actor.surface === 'platform' ? 'super-admin' : 'company-admin';
      await this.notifier.message(
        {
          channel: 'email',
          to: { userId: user.id, email: to, name: `${user.firstName} ${user.lastName}`.trim() },
          templateKey: 'auth.recovery_link',
          variables: {
            firstName: user.firstName,
            recoveryUrl: `${portalUrl(app)}/reset-password?token=${encodeURIComponent(token)}`,
            expiresInMinutes: settings.passwordResetLinkMinutes,
          },
          relatedEntityType: 'auth_token',
          relatedEntityId: id,
        },
        tx,
      );
      await this.audit.record(
        { action: 'auth.recovery_link_sent', entityType: 'user', entityId: user.id, summary: 'Sent a one-time recovery link.', after: { sentTo: maskEmail(to) } },
        tx,
      );
      await this.securityChange(tx, user, 'A recovery link was sent');
    });
  }

  // ------------------------------------------------------------------ MFA (C37, M24)
  /** POST /auth/mfa/enrolments: signed in (step-up when replacing a factor) or with an enrolment link token. */
  async startEnrolment(actor: Actor | null, input: { method?: 'totp' | 'sms'; enrolmentToken?: string }): Promise<StartedEnrolment> {
    const settings = await this.settings.load();
    const method = input.method ?? 'totp';
    if (actor && method === 'sms') await this.signIn.limitSmsSends(actor.userId);
    if (!actor) {
      if (!input.enrolmentToken) throw new UnauthenticatedError();
      await this.signIn.limitByIp(settings);
      return this.db.systemTx(async (tx) => {
        const token = await this.enrolmentToken(tx, input.enrolmentToken!);
        const webAccess = await this.flow.hasWebAccess(tx, token.userId);
        return this.mfa.startEnrolment(tx, { userId: token.userId, method, authTokenId: token.id, settings, companyId: null, webAccess });
      });
    }
    return this.db.tx(async (tx) => {
      if (await this.mfa.activeFactor(tx, actor.userId)) await this.stepUp.assert(actor);
      return this.mfa.startEnrolment(tx, { userId: actor.userId, method, settings, webAccess: await this.actorWebAccess(tx, actor) });
    });
  }

  /** A web session, or a field session whose membership also has web access (same rule as the security summary). */
  private async actorWebAccess(tx: Tx, actor: Actor): Promise<boolean> {
    if (actor.surface !== 'field') return true;
    if (!actor.membershipId) return false;
    const [m] = await tx.select({ webAccess: memberships.webAccess }).from(memberships).where(eq(memberships.id, actor.membershipId)).limit(1);
    return !!m?.webAccess;
  }

  async verifyEnrolment(actor: Actor | null, enrolmentId: string, input: { code: string; enrolmentToken?: string }): Promise<string[]> {
    const settings = await this.settings.load();
    const run = async (tx: Tx, userId: string, authTokenId: string | null) => {
      const result = await this.mfa.verifyEnrolment(tx, { enrolmentId, userId, code: input.code.trim(), settings, authTokenId });
      if (isDeferredFailure(result)) return result;
      if (authTokenId) await tx.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, authTokenId));
      const [user] = await tx.select().from(users).where(eq(users.id, userId)).limit(1);
      await this.audit.record(
        {
          action: 'auth.mfa_enrolled',
          entityType: 'mfa_enrolment',
          entityId: result.enrolment.id,
          ...(actor ? {} : { companyId: null, actorType: 'user' as const, actorUserId: userId, actorLabel: `${user.firstName} ${user.lastName}`.trim() }),
          summary: result.enrolment.method === 'sms' ? 'Turned on two-step verification by text message.' : 'Turned on two-step verification with an authenticator app.',
          after: { method: result.enrolment.method },
        },
        tx,
      );
      await this.securityChange(tx, user, 'Two-step verification was set up');
      return result;
    };
    const result = actor
      ? await this.db.tx((tx) => run(tx, actor.userId, null))
      : await this.db.systemTx(async (tx) => {
          if (!input.enrolmentToken) throw new UnauthenticatedError();
          const token = await this.enrolmentToken(tx, input.enrolmentToken);
          return run(tx, token.userId, token.id);
        });
    if (isDeferredFailure(result)) throw result.failure;
    return result.recoveryCodes;
  }

  private async enrolmentToken(tx: Tx, raw: string): Promise<typeof authTokens.$inferSelect> {
    const [token] = await tx.select().from(authTokens).where(and(eq(authTokens.tokenHash, hashToken(raw)), eq(authTokens.purpose, 'mfa_enrolment'))).limit(1);
    if (!token || token.usedAt || token.revokedAt || token.expiresAt <= new Date()) throw AuthErrors.enrolmentTokenInvalid();
    return token;
  }

  async regenerateRecoveryCodes(actor: Actor): Promise<string[]> {
    return this.db.tx(async (tx) => {
      const factor = await this.mfa.activeFactor(tx, actor.userId);
      if (!factor) throw AuthErrors.mfaNotEnabled();
      const codes = await this.mfa.generateRecoveryCodes(tx, actor.userId, factor.id);
      await this.audit.record({ action: 'auth.mfa_recovery_codes_regenerated', entityType: 'mfa_enrolment', entityId: factor.id, summary: 'Generated new recovery codes.' }, tx);
      const [user] = await tx.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      await this.securityChange(tx, user, 'New recovery codes were generated');
      return codes;
    });
  }

  async disableMfa(actor: Actor, input: { password: string; otp: string }): Promise<void> {
    const settings = await this.settings.load();
    if (await this.isWebUser(actor.userId)) {
      const required = await this.db.tx((tx) => this.flow.webMfaRequired(tx, actor.userId, actor.surface === 'platform' ? 'platform' : 'company', settings));
      if (required) throw AuthErrors.mfaRequiredByPolicy();
    }
    await this.credentialChecks.assertAllowed(actor.userId);
    const failed = await this.db.tx(async (tx): Promise<{ error: Error; check: 'current_password' | 'mfa_code' } | null> => {
      const [user] = await tx.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      const factor = await this.mfa.activeFactor(tx, actor.userId);
      if (!user || !factor) throw AuthErrors.mfaNotEnabled();
      if (!(await verifyPassword(input.password, user.passwordHash))) {
        return { error: ValidationFailedError.field('password', 'Your password is incorrect.'), check: 'current_password' };
      }
      const ok = factor.method === 'totp' ? await this.mfa.checkTotp(tx, factor, input.otp.trim()) : await this.checkSessionSmsCode(tx, actor, input.otp.trim());
      if (!ok) return { error: AuthErrors.mfaCodeInvalid(), check: 'mfa_code' };
      await this.mfa.retire(tx, factor.id, 'disabled', actor.userId);
      await this.audit.record(
        { action: 'auth.mfa_disabled', entityType: 'mfa_enrolment', entityId: factor.id, summary: 'Turned off two-step verification.', before: { method: factor.method } },
        tx,
      );
      await this.securityChange(tx, user, 'Two-step verification was turned off');
      return null;
    });
    if (failed) await this.credentialChecks.failed({ userId: actor.userId, check: failed.check, settings, failure: failed.error });
  }

  /**
   * Administrator reset of a lost authenticator (contract "A lost authenticator is reset by an
   * administrator"; C25 team, UI-03 platform users). Exported for the team and platform-users modules,
   * which check their own permission (and, for team, that the person is a member) first.
   *
   * - Company scope: runs reset_member_mfa(), which only allows a person who belongs to the calling
   *   company alone (otherwise 403 MFA_RESET_NOT_ALLOWED; a platform administrator must reset them).
   * - Platform scope: retires the factors directly.
   *
   * Retires active and pending factors (reason admin_reset), revokes unused recovery codes and every
   * open session of the person (reason mfa_reset), audits auth.mfa_reset with the reason and emails a
   * "Security changes" notice. At the next web sign-in the API answers MFA_ENROLMENT_REQUIRED with a
   * fresh enrolment token, which is the person's way to set up a new factor.
   */
  async resetMfa(input: { userId: string; reason: string }, tx?: Tx): Promise<{ factorsRetired: number; sessionsRevoked: number }> {
    const actor = RequestContext.requireActor();
    if (input.userId === actor.userId) {
      throw new ForbiddenError('You can’t reset your own two-step verification. Ask another administrator.', 'MFA_RESET_SELF');
    }
    const reason = input.reason.trim();
    if (!reason) throw ValidationFailedError.field('reason', 'Enter a reason.');
    const run = async (t: Tx) => {
      let factorsRetired: number;
      if (actor.surface === 'platform') {
        const now = new Date();
        const factors = await t
          .update(mfaEnrolments)
          .set({ status: 'retired', retiredAt: now, retiredBy: actor.userId, retiredReason: 'admin_reset', codeHash: null, updatedAt: now })
          .where(and(eq(mfaEnrolments.userId, input.userId), inArray(mfaEnrolments.status, ['active', 'pending'])))
          .returning({ id: mfaEnrolments.id });
        await t
          .update(mfaRecoveryCodes)
          .set({ revokedAt: now })
          .where(and(eq(mfaRecoveryCodes.userId, input.userId), isNull(mfaRecoveryCodes.usedAt), isNull(mfaRecoveryCodes.revokedAt)));
        factorsRetired = factors.length;
      } else {
        if (!actor.companyId) throw AuthErrors.companySessionOnly();
        const [allowed] = rowsOf<{ ok: boolean }>(await t.execute(sql`select tenant_may_manage_identity(${input.userId}::uuid) as ok`));
        if (!allowed?.ok) {
          throw new ForbiddenError(
            'This person also belongs to another company or the platform. Ask the Solara support team to reset their two-step verification.',
            'MFA_RESET_NOT_ALLOWED',
          );
        }
        const [result] = rowsOf<{ n: number }>(await t.execute(sql`select reset_member_mfa(${input.userId}::uuid) as n`));
        factorsRetired = Number(result?.n ?? 0);
      }
      const sessionsRevoked = await this.sessions.revokeAllForUser(t, input.userId, 'mfa_reset', { by: actor.userId });
      const [user] = await t.select().from(users).where(eq(users.id, input.userId)).limit(1);
      if (!user) throw new NotFoundError('User');
      await this.audit.record(
        {
          action: 'auth.mfa_reset',
          entityType: 'user',
          entityId: input.userId,
          summary: `Reset two-step verification for ${`${user.firstName} ${user.lastName}`.trim()}.`,
          after: { factorsRetired, sessionsRevoked },
          reason,
        },
        t,
      );
      await this.securityChange(t, user, 'An administrator reset your two-step verification. Sign in to set it up again');
      return { factorsRetired, sessionsRevoked };
    };
    const target = tx ?? this.db.currentTx();
    return target ? run(target) : this.db.tx(run);
  }

  private async checkSessionSmsCode(tx: Tx, actor: Actor, code: string): Promise<boolean> {
    const [challenge] = await tx
      .select()
      .from(authTokens)
      .where(and(eq(authTokens.sessionId, actor.sessionId), eq(authTokens.purpose, 'mfa_challenge'), isNull(authTokens.usedAt), isNull(authTokens.revokedAt)))
      .orderBy(desc(authTokens.createdAt))
      .limit(1);
    if (!challenge?.codeHash || challenge.expiresAt <= new Date() || !safeEqual(challenge.codeHash, hashCode(challenge.id, code))) return false;
    return consumeToken(tx, challenge.id);
  }

  /** Platform staff or a member with web access anywhere (a self-read across the user's own memberships). */
  private async isWebUser(userId: string): Promise<boolean> {
    return this.db.systemTx(async (tx) => {
      const [pm] = await tx.select({ id: platformMemberships.id }).from(platformMemberships).where(eq(platformMemberships.userId, userId)).limit(1);
      if (pm) return true;
      const [m] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.userId, userId), eq(memberships.webAccess, true), inArray(memberships.status, ['active', 'invited', 'suspended'])))
        .limit(1);
      return !!m;
    });
  }

  // ------------------------------------------------------------------ field device and consent (M02)
  async updateDevice(
    actor: Actor,
    input: { pushToken?: string; appVersion?: string; osVersion?: string; permissions?: DevicePermissions },
  ): Promise<void> {
    if (actor.surface !== 'field' || !actor.deviceId) throw AuthErrors.fieldOnly();
    await this.db.tx(async (tx) => {
      const [device] = await tx.select().from(devices).where(eq(devices.id, actor.deviceId!)).limit(1);
      if (!device || device.revokedAt) throw AuthErrors.deviceRevoked();
      const now = new Date();
      const patch: Partial<typeof devices.$inferInsert> = { lastSeenAt: now, updatedAt: now };
      if (input.pushToken !== undefined) Object.assign(patch, { pushToken: input.pushToken, pushTokenUpdatedAt: now });
      if (input.appVersion !== undefined) patch.appVersion = input.appVersion;
      if (input.osVersion !== undefined) patch.osVersion = input.osVersion;
      if (input.permissions) Object.assign(patch, { permissions: { ...(device.permissions ?? {}), ...input.permissions }, permissionsUpdatedAt: now });
      await tx.update(devices).set(patch).where(eq(devices.id, device.id));
      await this.audit.record(
        {
          action: 'auth.device_updated',
          entityType: 'device',
          entityId: device.id,
          summary: 'Updated field app device details.',
          after: { appVersion: patch.appVersion ?? device.appVersion, osVersion: patch.osVersion ?? device.osVersion, permissions: input.permissions ?? null, pushTokenChanged: input.pushToken !== undefined },
        },
        tx,
      );
    });
  }

  async recordConsent(
    actor: Actor,
    input: { type: ConsentType; version: string; outcome: 'accepted' | 'declined'; clientRecordedAt?: string; clientRequestId?: string },
  ): Promise<ConsentResponse> {
    if (!actor.companyId || !actor.membershipId) throw AuthErrors.companySessionOnly();
    return this.db.tx(async (tx) => {
      if (input.clientRequestId) {
        const [existing] = await tx
          .select()
          .from(consentRecords)
          .where(and(eq(consentRecords.userId, actor.userId), eq(consentRecords.clientRequestId, input.clientRequestId)))
          .limit(1);
        if (existing) return toConsent(existing);
      }
      let permissions: DevicePermissions | undefined;
      let appVersion: string | undefined;
      if (actor.deviceId) {
        const [device] = await tx.select({ permissions: devices.permissions, appVersion: devices.appVersion }).from(devices).where(eq(devices.id, actor.deviceId)).limit(1);
        permissions = device?.permissions ?? undefined;
        appVersion = device?.appVersion ?? undefined;
      }
      const id = randomUUID();
      await tx.insert(consentRecords).values({
        id,
        companyId: actor.companyId!,
        userId: actor.userId,
        membershipId: actor.membershipId!,
        deviceId: actor.deviceId ?? null,
        type: input.type,
        version: input.version,
        outcome: input.outcome,
        details: { ...(permissions ? { permissions } : {}), ...(appVersion ? { appVersion } : {}), locale: 'en-AU' },
        clientRecordedAt: input.clientRecordedAt ? new Date(input.clientRecordedAt) : null,
        clientRequestId: input.clientRequestId ?? null,
      });
      const [row] = await tx.select().from(consentRecords).where(eq(consentRecords.id, id)).limit(1);
      await this.audit.record(
        {
          action: 'auth.consent_recorded',
          entityType: 'consent_record',
          entityId: id,
          summary: `${input.outcome === 'accepted' ? 'Accepted' : 'Declined'} the ${input.type === 'location_notice' ? 'location notice' : 'electronic signature consent'} (version ${input.version}).`,
          after: { type: input.type, version: input.version, outcome: input.outcome },
        },
        tx,
      );
      return toConsent(row);
    });
  }

  // ------------------------------------------------------------------ helpers
  /** The portal a password reset link opens when the request does not say. */
  private async defaultPortal(tx: Tx, userId: string): Promise<'super-admin' | 'company-admin'> {
    const [pm] = await tx.select({ id: platformMemberships.id }).from(platformMemberships).where(eq(platformMemberships.userId, userId)).limit(1);
    return pm ? 'super-admin' : 'company-admin';
  }

  /** "Security changes" email (template auth.security_change) to the account address. */
  async securityChange(tx: Tx, user: UserRow, change: string): Promise<void> {
    if (!user.email) return;
    await this.notifier.message(
      {
        channel: 'email',
        to: { userId: user.id, email: user.email, name: `${user.firstName} ${user.lastName}`.trim() },
        templateKey: 'auth.security_change',
        variables: { firstName: user.firstName, change, occurredAt: formatAuDateTime(new Date()) },
        relatedEntityType: 'user',
        relatedEntityId: user.id,
      },
      tx,
    );
  }
}

function toConsent(row: typeof consentRecords.$inferSelect): ConsentResponse {
  return { id: row.id, type: row.type, version: row.version, outcome: row.outcome, recordedAt: row.recordedAt.toISOString() };
}
