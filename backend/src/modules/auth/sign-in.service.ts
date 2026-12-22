import { Injectable } from '@nestjs/common';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { Actor, RequestContext } from '../../common/context/request-context';
import { ValidationFailedError } from '../../common/errors/app-errors';
import { hashPassword, safeEqual, sha256Hex, verifyPassword } from '../../common/utils/crypto';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { authTokens, devices, platformMemberships, sessions, users, type SessionSurface } from '../../database/schema';
import { AuthErrors } from './auth.errors';
import { AuthFlowService, ClientApp, FieldDevice, SignInOutcome, SignInTarget, UserRow } from './auth-flow.service';
import { AuthSettingsService, SecuritySettings } from './auth-settings.service';
import { addMinutes, CHALLENGE_TTL_SECONDS, hashCode, hashToken, maskMobile, normaliseLogin, portalUrl, RECOVERY_CODE_PATTERN } from './auth.util';
import { EligibleMembership, MeService, workspaceError } from './me.service';
import { MfaService } from './mfa.service';
import { SessionService } from './session.service';
import { ThrottleService } from './throttle.service';
import { consumeToken, countTokenAttempt, countUserFailure } from './token-ops';

export interface LoginInput {
  login: string;
  password: string;
  otp?: string;
  surface: SessionSurface;
  clientApp?: ClientApp;
  companyId?: string;
  rememberMe?: boolean;
  device?: FieldDevice;
}

/** SMS codes a signed-in user may request in 15 minutes (step-up, SMS enrolment). */
export const SMS_SENDS_PER_WINDOW = 5;

/** Result of a transaction whose failure side effects must commit before the error is raised. */
type Deferred<T> = { value: T } | { failure: Error; signInFailure?: { userId: string | null; reason: string } };

let dummyHash: Promise<string> | undefined;
/** Hash checked for unknown logins so the response time does not reveal whether an account exists. */
function timingHash(): Promise<string> {
  dummyHash ??= hashPassword('solara-timing-equaliser-password');
  return dummyHash;
}

/**
 * Sign-in, second factor, company selection, cross-portal handoff, company switch, step-up and sign-out
 * (docs/contracts/auth.md). Public steps run in system scope because no identity exists yet; every query
 * is filtered by the identity being signed in.
 */
@Injectable()
export class SignInService {
  constructor(
    private readonly db: DbService,
    private readonly settings: AuthSettingsService,
    private readonly throttle: ThrottleService,
    private readonly flow: AuthFlowService,
    private readonly mfa: MfaService,
    private readonly me: MeService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
  ) {}

  /** Credential endpoints: security.signInAttemptsPerMinute requests per client IP. */
  async limitByIp(settings?: SecuritySettings): Promise<void> {
    const s = settings ?? (await this.settings.load());
    const ip = RequestContext.current()?.ip ?? 'unknown';
    const hit = await this.throttle.hit('sign_in_ip', [ip], { limit: s.signInAttemptsPerMinute, windowSeconds: 60 });
    if (!hit.allowed) throw AuthErrors.tooManyRequests(hit.retryAfterSeconds);
  }

  // ------------------------------------------------------------------ login
  async login(input: LoginInput): Promise<SignInOutcome> {
    const settings = await this.settings.load();
    await this.limitByIp(settings);
    if (input.surface === 'field' && !input.device) {
      throw ValidationFailedError.field('device', 'Device details are required to sign in to the field app.');
    }
    const target: SignInTarget = {
      surface: input.surface,
      clientApp: input.surface === 'field' ? null : (input.clientApp ?? null),
      rememberMe: input.rememberMe,
      device: input.surface === 'field' ? input.device : null,
    };
    const login = normaliseLogin(input.login);
    const lockKey = [login.value, input.surface === 'field' ? `device:${input.device!.installationId}` : `web:${input.surface}`];

    // Per-login lock on every surface and device, kept for unknown logins too, so a locked login answers
    // ACCOUNT_LOCKED whether or not an account exists (no enumeration through users.lockedUntil).
    const lockedFor = Math.max(await this.throttle.lockedFor('sign_in_login', [login.value]), await this.throttle.lockedFor('sign_in_device', lockKey));
    if (lockedFor > 0) throw AuthErrors.accountLocked(lockedFor);

    const user = login.kind === 'invalid' ? undefined : await this.findUser(login.kind, login.value);
    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      throw AuthErrors.accountLocked(Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000));
    }
    const passwordOk = await verifyPassword(input.password, user?.passwordHash ?? (await timingHash()));
    if (!user || !user.passwordHash || !passwordOk) {
      throw await this.recordFailure(user ?? null, login.value, lockKey, user ? 'wrong_password' : 'unknown_login', settings, input.device?.installationId);
    }
    if (user.status === 'disabled') {
      await this.recordSignInFailure(user, login.value, 'deactivated');
      throw AuthErrors.accountDeactivated();
    }
    if (user.status === 'locked') {
      await this.recordSignInFailure(user, login.value, 'locked_by_administrator');
      throw AuthErrors.accountLocked();
    }
    if (user.status === 'invited') throw AuthErrors.invitationPending();

    const result = await this.db.systemTx(async (tx): Promise<Deferred<SignInOutcome>> => {
      const workspace = await this.resolveWorkspace(tx, user, input.surface, input.companyId);
      if ('denial' in workspace) return { failure: workspaceError(workspace.denial) };
      const mfaRequired = await this.isMfaRequired(tx, user, input.surface, settings);
      let mfaVerifiedAt: Date | null = null;
      if (mfaRequired) {
        const factor = await this.mfa.activeFactor(tx, user.id);
        if (!factor) return { failure: await this.flow.enrolmentRequired(tx, user.id, settings) };
        const otp = input.otp?.trim();
        if (otp) {
          const ok = RECOVERY_CODE_PATTERN.test(otp) ? await this.mfa.consumeRecoveryCode(tx, user.id, otp) : await this.mfa.checkTotp(tx, factor, otp);
          if (!ok) return { failure: AuthErrors.invalidCredentials(), signInFailure: { userId: user.id, reason: 'wrong_second_factor' } };
          mfaVerifiedAt = new Date();
        } else {
          return { value: await this.challenge(tx, user, target, workspace.eligible, factor.method === 'sms' ? 'sms' : 'totp') };
        }
      }
      const outcome = await this.flow.complete(tx, { user, target, eligible: workspace.eligible, settings, mfaVerifiedAt });
      return outcome instanceof Error ? { failure: outcome } : { value: outcome };
    });
    if ('failure' in result) {
      if (result.signInFailure) throw await this.recordFailure(user, login.value, lockKey, result.signInFailure.reason, settings, input.device?.installationId);
      await this.recordDenial(user, input.surface, result.failure);
      throw result.failure;
    }
    await this.throttle.reset('sign_in_device', lockKey);
    await this.throttle.reset('sign_in_login', [login.value]);
    return result.value;
  }

  private async findUser(kind: 'email' | 'mobile', value: string): Promise<UserRow | undefined> {
    return this.db.systemTx(async (tx) => {
      const [row] = await tx
        .select()
        .from(users)
        .where(kind === 'email' ? eq(users.email, value) : eq(users.mobile, value))
        .limit(1);
      return row;
    });
  }

  private async isMfaRequired(tx: Tx, user: UserRow, surface: SessionSurface, settings: SecuritySettings): Promise<boolean> {
    if (!this.flow.usesMfa(surface)) return false;
    if (await this.flow.webMfaRequired(tx, user.id, surface, settings)) return true;
    // Optional for field-only users, but once enrolled the factor is always asked for.
    return !!(await this.mfa.activeFactor(tx, user.id));
  }

  /** Workspaces of the surface the user may enter (optionally one company). */
  private async resolveWorkspace(
    tx: Tx,
    user: UserRow,
    surface: SessionSurface,
    companyId?: string,
    onlyMembershipIds?: string[],
  ): Promise<{ eligible: EligibleMembership[] } | { denial: Parameters<typeof workspaceError>[0] }> {
    if (surface === 'platform') {
      const [pm] = await tx
        .select({ id: platformMemberships.id })
        .from(platformMemberships)
        .where(and(eq(platformMemberships.userId, user.id), eq(platformMemberships.status, 'active')))
        .limit(1);
      return pm ? { eligible: [] } : { denial: await this.me.denialFor(tx, user.id, surface) };
    }
    let eligible = await this.me.eligibleMemberships(tx, user.id, surface);
    if (companyId) eligible = eligible.filter((e) => e.companyId === companyId);
    if (onlyMembershipIds) eligible = eligible.filter((e) => onlyMembershipIds.includes(e.membershipId));
    if (!eligible.length) return { denial: await this.me.denialFor(tx, user.id, surface, companyId) };
    return { eligible };
  }

  /** mfa_required: a single-use challenge token (and an SMS code for an SMS factor). */
  private async challenge(tx: Tx, user: UserRow, target: SignInTarget, eligible: EligibleMembership[], method: 'totp' | 'sms'): Promise<SignInOutcome> {
    await this.flow.supersedeOpenTokens(tx, user.id, 'mfa_challenge');
    if (method === 'sms' && user.mobile) {
      // The code is bound to the token id, so the token is created first and the hash attached after.
      const issued = await this.flow.issueStepToken(tx, {
        purpose: 'mfa_challenge',
        userId: user.id,
        prefix: 'ct',
        ttlSeconds: CHALLENGE_TTL_SECONDS,
        surface: target.surface,
        clientApp: target.clientApp ?? null,
        metadata: this.challengeMetadata(target, eligible),
      });
      const codeHash = await this.mfa.sendSmsCode(tx, { userId: user.id, mobile: user.mobile, owner: issued.id, companyId: null });
      await tx.update(authTokens).set({ codeHash }).where(eq(authTokens.id, issued.id));
      return { kind: 'mfa_required', challengeToken: issued.token, method: 'sms' };
    }
    const issued = await this.flow.issueStepToken(tx, {
      purpose: 'mfa_challenge',
      userId: user.id,
      prefix: 'ct',
      ttlSeconds: CHALLENGE_TTL_SECONDS,
      surface: target.surface,
      clientApp: target.clientApp ?? null,
      metadata: this.challengeMetadata(target, eligible),
    });
    return { kind: 'mfa_required', challengeToken: issued.token, method: 'totp' };
  }

  private challengeMetadata(target: SignInTarget, eligible: EligibleMembership[]) {
    return {
      ...(target.rememberMe === undefined ? {} : { rememberMe: target.rememberMe }),
      membershipIds: eligible.map((e) => e.membershipId),
      ...(target.device ? { device: target.device } : {}),
    };
  }

  // ------------------------------------------------------------------ emailed sign-in link (website)
  /** Emails a link that signs a Company Admin user in once. Unknown and ineligible addresses get no email and the same answer. */
  async requestSignInLink(input: { email: string; rememberMe?: boolean }): Promise<void> {
    const settings = await this.settings.load();
    await this.limitByIp(settings);
    const email = input.email.trim().toLowerCase();
    const hit = await this.throttle.hit('sign_in_link', [email], {
      limit: settings.passwordResetCodeAttempts,
      windowSeconds: settings.signInLinkMinutes * 60,
    });
    if (!hit.allowed) return;
    await this.db.systemTx(async (tx) => {
      const [user] = await tx.select().from(users).where(eq(users.email, email)).limit(1);
      if (!user || user.status !== 'active' || !user.passwordHash) return;
      const workspace = await this.resolveWorkspace(tx, user, 'company');
      if ('denial' in workspace) return;
      await this.flow.supersedeOpenTokens(tx, user.id, 'sign_in_link');
      const { token, id } = await this.flow.issueStepToken(tx, {
        purpose: 'sign_in_link',
        userId: user.id,
        prefix: 'sl',
        ttlSeconds: settings.signInLinkMinutes * 60,
        surface: 'company',
        clientApp: 'website',
        channel: 'email',
        metadata: input.rememberMe === undefined ? null : { rememberMe: input.rememberMe },
      });
      await this.notifier.message(
        {
          channel: 'email',
          to: { userId: user.id, email, name: `${user.firstName} ${user.lastName}`.trim() },
          templateKey: 'auth.sign_in_link',
          variables: {
            firstName: user.firstName,
            signInUrl: `${portalUrl('website')}/login/link?token=${encodeURIComponent(token)}`,
            expiresInMinutes: settings.signInLinkMinutes,
          },
          relatedEntityType: 'auth_token',
          relatedEntityId: id,
        },
        tx,
      );
    });
  }

  /** Completes an emailed link: the same workspace, second-factor and company-choice steps as a password sign-in. */
  async exchangeSignInLink(plainToken: string): Promise<SignInOutcome> {
    const settings = await this.settings.load();
    await this.limitByIp(settings);
    const result = await this.db.systemTx(async (tx): Promise<Deferred<SignInOutcome>> => {
      const now = new Date();
      const [token] = await tx
        .select()
        .from(authTokens)
        .where(and(eq(authTokens.tokenHash, hashToken(plainToken)), eq(authTokens.purpose, 'sign_in_link')))
        .limit(1);
      if (!token || token.usedAt || token.revokedAt || token.expiresAt <= now) return { failure: AuthErrors.signInLinkInvalid() };
      const [user] = await tx.select().from(users).where(eq(users.id, token.userId)).limit(1);
      if (!user || user.status !== 'active') return { failure: AuthErrors.signInLinkInvalid() };
      const target: SignInTarget = { surface: 'company', clientApp: 'website', rememberMe: token.metadata?.rememberMe };
      const workspace = await this.resolveWorkspace(tx, user, target.surface);
      if ('denial' in workspace) return { failure: workspaceError(workspace.denial) };
      if (!(await consumeToken(tx, token.id, now))) return { failure: AuthErrors.signInLinkInvalid() };
      if (await this.isMfaRequired(tx, user, target.surface, settings)) {
        const factor = await this.mfa.activeFactor(tx, user.id);
        if (!factor) return { failure: await this.flow.enrolmentRequired(tx, user.id, settings) };
        return { value: await this.challenge(tx, user, target, workspace.eligible, factor.method === 'sms' ? 'sms' : 'totp') };
      }
      const outcome = await this.flow.complete(tx, { user, target, eligible: workspace.eligible, settings, mfaVerifiedAt: null });
      return outcome instanceof Error ? { failure: outcome } : { value: outcome };
    });
    if ('failure' in result) throw result.failure;
    return result.value;
  }

  // ------------------------------------------------------------------ MFA verify
  async verifyMfa(input: { challengeToken: string; code?: string; recoveryCode?: string }): Promise<SignInOutcome> {
    const settings = await this.settings.load();
    await this.limitByIp(settings);
    if (!input.code && !input.recoveryCode) throw ValidationFailedError.field('code', 'Enter the 6-digit code.');
    const failed: { user?: UserRow } = {};
    const result = await this.db.systemTx(async (tx): Promise<Deferred<SignInOutcome>> => {
      const now = new Date();
      const [token] = await tx
        .select()
        .from(authTokens)
        .where(and(eq(authTokens.tokenHash, hashToken(input.challengeToken)), eq(authTokens.purpose, 'mfa_challenge'), isNull(authTokens.sessionId)))
        .limit(1);
      if (!token || token.usedAt || token.revokedAt || token.lockedAt || token.expiresAt <= now || !token.surface) {
        return { failure: AuthErrors.challengeExpired() };
      }
      const [user] = await tx.select().from(users).where(eq(users.id, token.userId)).limit(1);
      if (!user || user.status !== 'active') return { failure: AuthErrors.challengeExpired() };
      if (user.lockedUntil && user.lockedUntil > now) return { failure: AuthErrors.accountLocked(Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000)) };
      const factor = await this.mfa.activeFactor(tx, user.id);
      if (!factor) return { failure: AuthErrors.challengeExpired() };

      let ok = false;
      if (input.recoveryCode) ok = await this.mfa.consumeRecoveryCode(tx, user.id, input.recoveryCode);
      else if (input.code && factor.method === 'totp') ok = await this.mfa.checkTotp(tx, factor, input.code.trim());
      else if (input.code && factor.method === 'sms' && token.codeHash) ok = safeEqual(token.codeHash, hashCode(token.id, input.code.trim()));
      if (!ok) {
        await countTokenAttempt(tx, token.id, settings.lockoutAttempts, now);
        failed.user = user;
        return { failure: AuthErrors.mfaCodeInvalid() };
      }
      if (!(await consumeToken(tx, token.id, now))) return { failure: AuthErrors.challengeExpired() };

      const metadata = token.metadata ?? {};
      const target: SignInTarget = {
        surface: token.surface,
        clientApp: token.clientApp ?? null,
        rememberMe: metadata.rememberMe,
        device: metadata.device ?? null,
      };
      const workspace = await this.resolveWorkspace(tx, user, token.surface, undefined, token.surface === 'platform' ? undefined : (metadata.membershipIds ?? []));
      if ('denial' in workspace) return { failure: workspaceError(workspace.denial) };
      const outcome = await this.flow.complete(tx, { user, target, eligible: workspace.eligible, settings, mfaVerifiedAt: now });
      return outcome instanceof Error ? { failure: outcome } : { value: outcome };
    });
    if ('failure' in result) {
      if (failed.user) {
        const locked = await this.countUserFailure(failed.user, settings);
        await this.recordSignInFailure(failed.user, failed.user.email ?? failed.user.mobile ?? '', 'wrong_second_factor');
        if (locked) throw AuthErrors.accountLocked(settings.lockoutMinutes * 60);
      }
      throw result.failure;
    }
    return result.value;
  }

  // ------------------------------------------------------------------ select company
  async selectCompany(input: { selectionToken: string; companyId: string }): Promise<SignInOutcome> {
    const settings = await this.settings.load();
    await this.limitByIp(settings);
    const result = await this.db.systemTx(async (tx): Promise<Deferred<SignInOutcome>> => {
      const now = new Date();
      const [token] = await tx
        .select()
        .from(authTokens)
        .where(and(eq(authTokens.tokenHash, hashToken(input.selectionToken)), eq(authTokens.purpose, 'company_selection')))
        .limit(1);
      if (!token || token.usedAt || token.revokedAt || token.expiresAt <= now || !token.surface || token.surface === 'platform') {
        return { failure: AuthErrors.selectionExpired() };
      }
      const [user] = await tx.select().from(users).where(eq(users.id, token.userId)).limit(1);
      if (!user || user.status !== 'active') return { failure: AuthErrors.selectionExpired() };
      const metadata = token.metadata ?? {};
      const workspace = await this.resolveWorkspace(tx, user, token.surface, input.companyId, metadata.membershipIds ?? []);
      if ('denial' in workspace) return { failure: workspaceError(workspace.denial) };
      if (!(await consumeToken(tx, token.id, now))) return { failure: AuthErrors.selectionExpired() };
      const outcome = await this.flow.complete(tx, {
        user,
        target: { surface: token.surface, clientApp: token.clientApp ?? null, rememberMe: metadata.rememberMe, device: metadata.device ?? null },
        eligible: workspace.eligible.slice(0, 1),
        settings,
        mfaVerifiedAt: metadata.mfaVerifiedAt ? new Date(metadata.mfaVerifiedAt) : null,
      });
      return outcome instanceof Error ? { failure: outcome } : { value: outcome };
    });
    if ('failure' in result) throw result.failure;
    return result.value;
  }

  // ------------------------------------------------------------------ handoff
  async exchangeHandoff(code: string): Promise<SignInOutcome> {
    await this.limitByIp();
    const result = await this.db.systemTx(async (tx): Promise<Deferred<SignInOutcome>> => {
      const now = new Date();
      const [token] = await tx
        .select()
        .from(authTokens)
        .where(and(eq(authTokens.tokenHash, hashToken(code)), eq(authTokens.purpose, 'handoff')))
        .limit(1);
      if (!token || token.usedAt || token.revokedAt || token.expiresAt <= now || !token.sessionId) return { failure: AuthErrors.handoffInvalid() };
      if (!(await consumeToken(tx, token.id, now))) return { failure: AuthErrors.handoffInvalid() };
      const [session] = await tx.select().from(sessions).where(eq(sessions.id, token.sessionId)).limit(1);
      if (!session || session.revokedAt || session.expiresAt <= now) return { failure: AuthErrors.handoffInvalid() };
      const refreshToken = await this.sessions.reissueRefreshToken(tx, session.id);
      const [fresh] = await tx.select().from(sessions).where(eq(sessions.id, session.id)).limit(1);
      return { value: { kind: 'authenticated', session: fresh, refreshToken } };
    });
    if ('failure' in result) throw result.failure;
    return result.value;
  }

  // ------------------------------------------------------------------ switch company
  async switchCompany(actor: Actor, companyId: string): Promise<SignInOutcome> {
    if (actor.surface === 'platform' || !actor.companyId) throw AuthErrors.companySessionOnly();
    const surface = actor.surface;
    const settings = await this.settings.load();
    const result = await this.db.systemTx(async (tx): Promise<Deferred<SignInOutcome>> => {
      const [user] = await tx.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      const [current] = await tx.select().from(sessions).where(eq(sessions.id, actor.sessionId)).limit(1);
      if (!user || !current) return { failure: AuthErrors.sessionRevoked() };
      const workspace = await this.resolveWorkspace(tx, user, surface, companyId);
      if ('denial' in workspace) return { failure: workspaceError(workspace.denial) };
      let device: FieldDevice | null = null;
      if (surface === 'field' && current.deviceId) {
        const [d] = await tx.select().from(devices).where(eq(devices.id, current.deviceId)).limit(1);
        if (d) {
          device = {
            installationId: d.installationId,
            platform: d.platform === 'ios' ? 'ios' : 'android',
            model: d.model ?? undefined,
            osVersion: d.osVersion ?? undefined,
            appVersion: d.appVersion ?? undefined,
            pushToken: d.pushToken ?? undefined,
          };
        }
      }
      const outcome = await this.flow.complete(tx, {
        user,
        target: { surface, rememberMe: current.rememberMe, device },
        eligible: workspace.eligible.slice(0, 1),
        settings,
        mfaVerifiedAt: current.mfaVerifiedAt,
        familyId: current.familyId,
      });
      if (outcome instanceof Error) return { failure: outcome };
      await this.sessions.revoke(tx, current.id, 'company_switched', user.id);
      await this.audit.record(
        {
          action: 'auth.company_switched',
          entityType: 'session',
          entityId: current.id,
          companyId: workspace.eligible[0].companyId,
          actorType: 'user',
          actorUserId: user.id,
          actorLabel: actor.name,
          summary: `Switched to ${workspace.eligible[0].tradingName}.`,
          before: { companyId: actor.companyId },
          after: { companyId: workspace.eligible[0].companyId },
        },
        tx,
      );
      return { value: outcome };
    });
    if ('failure' in result) throw result.failure;
    return result.value;
  }

  // ------------------------------------------------------------------ step-up
  /** Confirms a code or, on the web portals while WEB_MFA_ENABLED is off, the account password. */
  async stepUp(actor: Actor, input: { otp?: string; password?: string }): Promise<{ stepUpUntil: string | null; codeSent?: boolean; maskedMobile?: string }> {
    const settings = await this.settings.load();
    const lockedFor = await this.throttle.lockedFor('step_up', [actor.userId]);
    if (lockedFor > 0) throw AuthErrors.tooManyRequests(lockedFor);
    const byPassword = !this.flow.usesMfa(actor.surface);
    const otp = input.otp;
    if (byPassword && !input.password) throw ValidationFailedError.field('password', 'Enter your password.');
    // A request without a code sends a new SMS code for an SMS factor: limit the sends (SMS pumping and cost).
    if (!byPassword && !otp) await this.limitSmsSends(actor.userId);
    const result = await this.db.tx(async (tx): Promise<Deferred<{ stepUpUntil: string | null; codeSent?: boolean; maskedMobile?: string }>> => {
      const factor = byPassword ? null : await this.mfa.activeFactor(tx, actor.userId);
      if (!byPassword && !factor) return { failure: AuthErrors.mfaEnrolmentRequired() };
      const now = new Date();
      let ok = false;
      if (!factor) {
        const [user] = await tx.select().from(users).where(eq(users.id, actor.userId)).limit(1);
        ok = !!user?.passwordHash && (await verifyPassword(input.password!, user.passwordHash));
      } else if (factor.method === 'sms') {
        const [user] = await tx.select().from(users).where(eq(users.id, actor.userId)).limit(1);
        if (!otp) {
          await tx
            .update(authTokens)
            .set({ revokedAt: now, revokedReason: 'superseded' })
            .where(and(eq(authTokens.sessionId, actor.sessionId), eq(authTokens.purpose, 'mfa_challenge'), isNull(authTokens.usedAt), isNull(authTokens.revokedAt)));
          const issued = await this.flow.issueStepToken(tx, {
            purpose: 'mfa_challenge',
            userId: actor.userId,
            prefix: 'ct',
            ttlSeconds: CHALLENGE_TTL_SECONDS,
            sessionId: actor.sessionId,
            surface: actor.surface,
          });
          const codeHash = await this.mfa.sendSmsCode(tx, { userId: actor.userId, mobile: factor.phone ?? user.mobile!, owner: issued.id });
          await tx.update(authTokens).set({ codeHash }).where(eq(authTokens.id, issued.id));
          return { value: { stepUpUntil: null, codeSent: true, maskedMobile: maskMobile(factor.phone ?? user.mobile) ?? undefined } };
        }
        const [challenge] = await tx
          .select()
          .from(authTokens)
          .where(and(eq(authTokens.sessionId, actor.sessionId), eq(authTokens.purpose, 'mfa_challenge'), isNull(authTokens.usedAt), isNull(authTokens.revokedAt)))
          .orderBy(desc(authTokens.createdAt))
          .limit(1);
        if (challenge?.codeHash && challenge.expiresAt > now && safeEqual(challenge.codeHash, hashCode(challenge.id, otp.trim()))) {
          ok = await consumeToken(tx, challenge.id, now);
        }
      } else {
        if (!otp) return { failure: ValidationFailedError.field('otp', 'Enter the 6-digit code.') };
        ok = await this.mfa.checkTotp(tx, factor, otp.trim());
      }
      if (!ok) {
        const failure = byPassword ? AuthErrors.invalidCredentials() : AuthErrors.mfaCodeInvalid();
        return { failure, signInFailure: { userId: actor.userId, reason: 'step_up' } };
      }
      await tx.update(sessions).set({ stepUpAt: now }).where(eq(sessions.id, actor.sessionId));
      await this.audit.record({ action: 'auth.step_up', entityType: 'session', entityId: actor.sessionId, summary: 'Confirmed identity for a sensitive action.' }, tx);
      return { value: { stepUpUntil: addMinutes(now, settings.stepUpMinutes).toISOString() } };
    });
    if ('failure' in result) {
      if (result.signInFailure) {
        const hit = await this.throttle.hit('step_up', [actor.userId], {
          limit: settings.lockoutAttempts - 1,
          windowSeconds: settings.lockoutMinutes * 60,
          lockSeconds: settings.lockoutMinutes * 60,
          userId: actor.userId,
        });
        if (!hit.allowed) throw AuthErrors.tooManyRequests(hit.retryAfterSeconds);
      }
      throw result.failure;
    }
    await this.throttle.reset('step_up', [actor.userId]);
    return result.value;
  }

  /** SMS one-time codes a user may request: SMS_SENDS_PER_WINDOW per 15 minutes. */
  async limitSmsSends(userId: string): Promise<void> {
    const hit = await this.throttle.hit('sms_send', [userId], { limit: SMS_SENDS_PER_WINDOW, windowSeconds: 15 * 60, userId });
    if (!hit.allowed) throw AuthErrors.tooManyRequests(hit.retryAfterSeconds);
  }

  // ------------------------------------------------------------------ sign out
  async logout(actor: Actor): Promise<void> {
    await this.db.tx(async (tx) => {
      await this.sessions.revoke(tx, actor.sessionId, 'sign_out', actor.userId);
      await this.audit.record({ action: 'auth.signed_out', entityType: 'session', entityId: actor.sessionId, summary: 'Signed out.' }, tx);
    });
  }

  // ------------------------------------------------------------------ failures
  /**
   * A wrong password or second factor: counts toward the account lockout (users) and the per-login and
   * device lockout (auth_throttles, also for unknown logins so lockout never reveals an account), audits
   * auth.sign_in_failed and returns the error to throw (ACCOUNT_LOCKED on the attempt that locks).
   */
  private async recordFailure(
    user: UserRow | null,
    login: string,
    lockKey: string[],
    reason: string,
    settings: SecuritySettings,
    installationId?: string,
  ): Promise<Error> {
    const lock = { limit: settings.lockoutAttempts - 1, windowSeconds: settings.lockoutMinutes * 60, lockSeconds: settings.lockoutMinutes * 60 };
    const hit = await this.throttle.hit('sign_in_device', lockKey, { ...lock, userId: user?.id ?? null, installationId: installationId ?? null });
    const loginHit = await this.throttle.hit('sign_in_login', [login], { ...lock, userId: user?.id ?? null });
    const userLocked = user ? await this.countUserFailure(user, settings) : false;
    await this.recordSignInFailure(user, login, reason);
    if (!hit.allowed || !loginHit.allowed || userLocked) return AuthErrors.accountLocked(settings.lockoutMinutes * 60);
    return AuthErrors.invalidCredentials();
  }

  /** Increments users.failedLoginCount; locks for security.lockoutMinutes at security.lockoutAttempts. */
  private async countUserFailure(user: UserRow, settings: SecuritySettings): Promise<boolean> {
    return this.db.systemTx((tx) => countUserFailure(tx, user.id, settings.lockoutAttempts, settings.lockoutMinutes));
  }

  private async recordSignInFailure(user: UserRow | null, login: string, reason: string): Promise<void> {
    await this.db.systemTx((tx) =>
      this.audit.record(
        {
          action: 'auth.sign_in_failed',
          entityType: 'user',
          entityId: user?.id ?? null,
          companyId: null,
          actorType: user ? 'user' : 'system',
          actorUserId: user?.id ?? null,
          actorLabel: user ? `${user.firstName} ${user.lastName}`.trim() : 'Unknown sign-in',
          summary: 'Sign-in failed.',
          after: { loginHash: sha256Hex(login.trim().toLowerCase()), reason },
        },
        tx,
      ),
    );
  }

  /** Audits workspace denials (auth.workspace_denied) after a correct password. */
  private async recordDenial(user: UserRow, surface: SessionSurface, error: Error): Promise<void> {
    const code = (error as { code?: string }).code ?? 'UNKNOWN';
    if (!['WORKSPACE_DENIED', 'NO_WEB_ACCESS', 'NO_APP_ACCESS', 'COMPANY_ARCHIVED', 'USER_SUSPENDED', 'INVITATION_PENDING', 'DEVICE_REVOKED'].includes(code)) return;
    await this.db.systemTx((tx) =>
      this.audit.record(
        {
          action: 'auth.workspace_denied',
          entityType: 'user',
          entityId: user.id,
          companyId: null,
          actorType: 'user',
          actorUserId: user.id,
          actorLabel: `${user.firstName} ${user.lastName}`.trim(),
          summary: `Sign-in to the ${surface} workspace was refused (${code}).`,
          after: { surface, reason: code },
        },
        tx,
      ),
    );
  }
}
