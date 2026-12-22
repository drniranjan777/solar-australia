import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { RequestContext } from '../../common/context/request-context';
import { NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { hashPassword, randomNumericCode, randomToken, safeEqual, verifyPassword } from '../../common/utils/crypto';
import { normaliseAuMobile } from '../../common/validation/au';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { affectedRows } from '../../database/rows';
import {
  authTokens,
  companies,
  companyStatusHistory,
  memberships,
  platformMemberships,
  roles,
  users,
  type AuthTokenChannel,
  type AuthTokenRevokeReason,
  type InvitationStatus,
  type SessionSurface,
} from '../../database/schema';
import { AuthError, AuthErrors } from './auth.errors';
import { AuthFlowService, ClientApp, FieldDevice, SignInOutcome, UserRow } from './auth-flow.service';
import { AuthSettingsService, SecuritySettings } from './auth-settings.service';
import { formatAuDateTime, hashCode, hashToken, maskEmail, maskMobile, mobileAppLinkBase, normaliseLogin, portalUrl } from './auth.util';
import { MeService } from './me.service';
import { isDeferredFailure, MfaService, StartedEnrolment } from './mfa.service';
import { assertPasswordPolicy } from './password-policy';
import type { InvitationSummaryResponse } from './responses/account.response';
import { ThrottleService } from './throttle.service';
import { CredentialCheckService, type CredentialCheck } from './credential-check.service';
import { consumeToken, countTokenAttempt } from './token-ops';
import { outstandingTerms, TERMS_ENFORCED_SURFACES, TermsAcceptanceService, termsRequiredError, toDocument } from './terms-acceptance.service';

export type InvitationKind = 'company' | 'platform';
type TokenRow = typeof authTokens.$inferSelect;

/** Who is being invited. The identity and its invited membership are created by the calling module first. */
export interface IssueInvitationInput {
  kind: InvitationKind;
  /** The invitee (users.id). */
  userId: string;
  /** company: the invited membership (status `invited`). */
  membershipId?: string;
  /** company: accepting makes the invitee the company's primary administrator (S04, S22; platform scope only). */
  primaryAdmin?: boolean;
  /** Optional personal message from the inviter (UI-03, at most 300 characters). */
  message?: string;
}

export interface InvitationRef {
  kind: InvitationKind;
  /** company invitations */
  membershipId?: string;
  /** platform invitations */
  userId?: string;
}

export interface IssuedInvitation {
  /** auth_tokens.id of the invitation. */
  id: string;
  kind: InvitationKind;
  userId: string;
  companyId: string | null;
  membershipId: string | null;
  expiresAt: Date;
  /** Where the link and code were sent. */
  channel: AuthTokenChannel;
  sentTo: { email: string | null; mobile: string | null };
}

export interface InvitationState {
  id: string;
  status: InvitationStatus;
  channel: AuthTokenChannel | null;
  sentAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  attempts: number;
  /** Invitations sent in the last 24 hours (original plus resends). */
  sentToday: number;
  resendsLeftToday: number;
}

export interface AcceptInvitationInput {
  token?: string;
  login?: string;
  code: string;
  mode?: 'activate' | 'accept';
  password?: string;
  firstName?: string;
  lastName?: string;
  mobile?: string;
  mfa?: { enrolmentId?: string; code: string };
  surface: SessionSurface;
  clientApp?: ClientApp;
  device?: FieldDevice;
  /** BRD p2-52: the terms versions the invitee accepted on the invitation page. */
  acceptTerms?: Array<{ documentId: string; bodySha256: string }>;
}

const PURPOSE = { company: 'invitation', platform: 'platform_invitation' } as const;

/**
 * Invitations (docs/contracts/auth.md "Invitations"): a single-use link token plus a 6-digit code, both
 * hashed at rest, valid security.invitationTtlHours (72 h; primary administrators and platform staff have
 * their own TTL settings). Exported for team, platform-users and platform-companies:
 *
 *   await invitations.issue({ kind: 'company', userId, membershipId });
 *   await invitations.resend({ kind: 'company', membershipId });
 *   await invitations.revoke({ kind: 'company', membershipId }, 'member_removed');
 *
 * issue/resend/revoke run in the caller's transaction (company scope for team, platform scope for the
 * platform modules). Acceptance and the public look-ups run in system scope: no identity exists yet.
 */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly db: DbService,
    private readonly settings: AuthSettingsService,
    private readonly flow: AuthFlowService,
    private readonly mfa: MfaService,
    private readonly me: MeService,
    private readonly throttle: ThrottleService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly credentialChecks: CredentialCheckService,
    private readonly terms: TermsAcceptanceService,
  ) {}

  // ------------------------------------------------------------------ issuing (team, platform-users, platform-companies)
  /** Issues (or re-issues) an invitation and queues the auth.invitation email/SMS. Revokes any open one first. */
  async issue(input: IssueInvitationInput, tx?: Tx): Promise<IssuedInvitation> {
    const run = async (t: Tx) => this.issueIn(t, input, 'auth.invitation_issued');
    const target = tx ?? this.db.currentTx();
    return target ? run(target) : this.db.tx(run);
  }

  /**
   * Resends an invitation: the previous link and code stop working. Limited to
   * security.invitationResendsPerDay resends in 24 hours (429 RESEND_LIMIT_REACHED).
   */
  async resend(ref: InvitationRef, tx?: Tx): Promise<IssuedInvitation> {
    const run = async (t: Tx) => {
      const settings = await this.settings.load(t);
      const latest = await this.latestToken(t, ref);
      if (!latest) throw new NotFoundError('Invitation');
      if (latest.usedAt) throw AuthErrors.alreadyActive();
      const sentToday = await this.sentSince(t, ref, new Date(Date.now() - 86_400_000));
      if (sentToday > settings.invitationResendsPerDay) throw AuthErrors.resendLimit();
      return this.issueIn(
        t,
        {
          kind: ref.kind,
          userId: latest.userId,
          membershipId: latest.membershipId ?? undefined,
          primaryAdmin: latest.primaryAdmin,
          message: latest.metadata?.message,
        },
        'auth.invitation_resent',
      );
    };
    const target = tx ?? this.db.currentTx();
    return target ? run(target) : this.db.tx(run);
  }

  /** Withdraws the open invitation (e.g. DELETE /team/invitations/:id, member removed). Returns the number revoked. */
  async revoke(ref: InvitationRef, reason: AuthTokenRevokeReason = 'cancelled', tx?: Tx): Promise<number> {
    const run = async (t: Tx) => {
      const rows = await t
        .update(authTokens)
        .set({ revokedAt: new Date(), revokedBy: RequestContext.actor()?.userId ?? null, revokedReason: reason })
        .where(and(this.refCondition(ref), isNull(authTokens.usedAt), isNull(authTokens.revokedAt)));
      const count = affectedRows(rows);
      if (count) {
        await this.audit.record(
          {
            action: 'auth.invitation_revoked',
            entityType: ref.kind === 'company' ? 'membership' : 'user',
            entityId: ref.kind === 'company' ? ref.membershipId : ref.userId,
            summary: 'Withdrew an invitation.',
            after: { reason },
          },
          t,
        );
      }
      return count;
    };
    const target = tx ?? this.db.currentTx();
    return target ? run(target) : this.db.tx(run);
  }

  /** Current invitation of a membership or platform user, for team and platform screens (C24, UI-03). */
  async state(ref: InvitationRef, tx?: Tx): Promise<InvitationState | null> {
    const run = async (t: Tx) => {
      const settings = await this.settings.load(t);
      const latest = await this.latestToken(t, ref);
      if (!latest) return null;
      const sentToday = await this.sentSince(t, ref, new Date(Date.now() - 86_400_000));
      return {
        id: latest.id,
        status: invitationStatus(latest),
        channel: latest.channel,
        sentAt: latest.createdAt,
        expiresAt: latest.expiresAt,
        acceptedAt: latest.usedAt,
        attempts: latest.attempts,
        sentToday,
        resendsLeftToday: Math.max(0, settings.invitationResendsPerDay + 1 - sentToday),
      };
    };
    const target = tx ?? this.db.currentTx();
    return target ? run(target) : this.db.tx(run);
  }

  private refCondition(ref: InvitationRef) {
    if (ref.kind === 'company') {
      if (!ref.membershipId) throw new Error('InvitationRef.membershipId is required for company invitations');
      return and(eq(authTokens.purpose, 'invitation'), eq(authTokens.membershipId, ref.membershipId));
    }
    if (!ref.userId) throw new Error('InvitationRef.userId is required for platform invitations');
    return and(eq(authTokens.purpose, 'platform_invitation'), eq(authTokens.userId, ref.userId));
  }

  private async latestToken(tx: Tx, ref: InvitationRef): Promise<TokenRow | undefined> {
    const [row] = await tx.select().from(authTokens).where(this.refCondition(ref)).orderBy(desc(authTokens.createdAt)).limit(1);
    return row;
  }

  private async sentSince(tx: Tx, ref: InvitationRef, since: Date): Promise<number> {
    const [row] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(authTokens)
      .where(and(this.refCondition(ref), gt(authTokens.createdAt, since)));
    return Number(row?.n ?? 0);
  }

  private async issueIn(tx: Tx, input: IssueInvitationInput, action: string): Promise<IssuedInvitation> {
    const settings = await this.settings.load(tx);
    const [user] = await tx.select().from(users).where(eq(users.id, input.userId)).limit(1);
    if (!user) throw new NotFoundError('User');
    const actor = RequestContext.actor();

    let companyId: string | null = null;
    let companyName = settings.platformDisplayName;
    let roleNames: string[] = [];
    let webAccess = true;
    let appAccess = false;
    if (input.kind === 'company') {
      if (!input.membershipId) throw new Error('membershipId is required for company invitations');
      const [m] = await tx.select().from(memberships).where(and(eq(memberships.id, input.membershipId), eq(memberships.userId, user.id))).limit(1);
      if (!m) throw new NotFoundError('Member');
      if (m.status === 'active') throw AuthErrors.alreadyActive();
      if (m.status !== 'invited') throw new AuthError(409, 'MEMBER_NOT_INVITED', 'Only invited members can receive an invitation.');
      const [c] = await tx.select({ tradingName: companies.tradingName, status: companies.status }).from(companies).where(eq(companies.id, m.companyId)).limit(1);
      if (!c) throw new NotFoundError('Company');
      if (c.status === 'archived') throw AuthErrors.companyArchived();
      companyId = m.companyId;
      companyName = c.tradingName;
      roleNames = (await this.me.roleNamesByMembership(tx, [m.id])).get(m.id) ?? [];
      webAccess = m.webAccess;
      appAccess = m.appAccess;
    } else {
      const [pm] = await tx
        .select({ status: platformMemberships.status, roleName: roles.name })
        .from(platformMemberships)
        .innerJoin(roles, eq(roles.id, platformMemberships.roleId))
        .where(eq(platformMemberships.userId, user.id))
        .limit(1);
      if (!pm) throw new NotFoundError('Platform user');
      if (pm.status === 'active') throw AuthErrors.alreadyActive();
      if (pm.status !== 'invited') throw new AuthError(409, 'MEMBER_NOT_INVITED', 'Only invited administrators can receive an invitation.');
      roleNames = [pm.roleName];
    }

    const hasEmail = !!user.email;
    const useSms = !!user.mobile && (appAccess || !hasEmail);
    if (!hasEmail && !useSms) throw ValidationFailedError.field('email', 'Add an email address or mobile number to send the invitation.');
    const channel: AuthTokenChannel = hasEmail && useSms ? 'email_sms' : hasEmail ? 'email' : 'sms';

    await tx
      .update(authTokens)
      .set({ revokedAt: new Date(), revokedBy: actor?.userId ?? null, revokedReason: 'superseded' })
      .where(
        and(
          input.kind === 'company' ? eq(authTokens.membershipId, input.membershipId!) : eq(authTokens.userId, user.id),
          eq(authTokens.purpose, PURPOSE[input.kind]),
          isNull(authTokens.usedAt),
          isNull(authTokens.revokedAt),
        ),
      );

    const ttlHours =
      input.kind === 'platform' ? settings.platformInvitationTtlHours : input.primaryAdmin ? settings.primaryAdminInvitationTtlHours : settings.invitationTtlHours;
    const id = randomUUID();
    const token = randomToken(32);
    const code = randomNumericCode(6);
    const expiresAt = new Date(Date.now() + ttlHours * 3_600_000);
    await tx.insert(authTokens).values({
      id,
      purpose: PURPOSE[input.kind],
      userId: user.id,
      companyId,
      membershipId: input.membershipId ?? null,
      tokenHash: hashToken(token),
      codeHash: hashCode(id, code),
      channel,
      primaryAdmin: input.kind === 'company' && !!input.primaryAdmin,
      expiresAt,
      createdBy: actor?.userId ?? null,
      metadata: input.message ? { message: input.message.slice(0, 300) } : null,
    });

    const webUrl = webAccess ? `${portalUrl(input.kind === 'platform' ? 'super-admin' : 'company-admin')}/invitations/${encodeURIComponent(token)}` : null;
    const appUrl = appAccess ? `${mobileAppLinkBase()}/activate?token=${encodeURIComponent(token)}` : null;
    const variables = {
      firstName: user.firstName,
      inviterName: actor?.name ?? settings.platformDisplayName,
      companyName,
      roleNames: roleNames.join(', '),
      code,
      webUrl,
      appUrl,
      expiresAt: formatAuDateTime(expiresAt),
    };
    const name = `${user.firstName} ${user.lastName}`.trim();
    if (hasEmail) {
      await this.notifier.message(
        {
          channel: 'email',
          to: { userId: user.id, email: user.email!, name },
          templateKey: 'auth.invitation',
          variables,
          companyId,
          relatedEntityType: 'auth_token',
          relatedEntityId: id,
          dedupeKey: `auth.invitation:${id}:email`,
        },
        tx,
      );
    }
    if (useSms) {
      await this.notifier.message(
        {
          channel: 'sms',
          to: { userId: user.id, mobile: user.mobile!, name },
          templateKey: 'auth.invitation',
          variables,
          companyId,
          relatedEntityType: 'auth_token',
          relatedEntityId: id,
          dedupeKey: `auth.invitation:${id}:sms`,
        },
        tx,
      );
    }
    await this.audit.record(
      {
        action,
        entityType: input.kind === 'company' ? 'membership' : 'user',
        entityId: input.kind === 'company' ? input.membershipId! : user.id,
        companyId,
        summary: `${action === 'auth.invitation_resent' ? 'Resent' : 'Sent'} an invitation to ${name}.`,
        after: { channel, expiresAt: expiresAt.toISOString(), primaryAdmin: !!input.primaryAdmin },
      },
      tx,
    );
    return {
      id,
      kind: input.kind,
      userId: user.id,
      companyId,
      membershipId: input.membershipId ?? null,
      expiresAt,
      channel,
      sentTo: { email: hasEmail ? maskEmail(user.email) : null, mobile: useSms ? maskMobile(user.mobile) : null },
    };
  }

  // ------------------------------------------------------------------ public look-up (invitation pages, M32)
  /**
   * security.invitationAttemptsPerHour look-ups and acceptances per IP, and separately per field
   * installation. Both are counted and either over its limit refuses the request, so a client cannot
   * get a fresh allowance by sending a new installation id.
   */
  private async limit(settings: SecuritySettings, installationId?: string): Promise<void> {
    const ip = RequestContext.current()?.ip ?? 'unknown';
    const options = { limit: settings.invitationAttemptsPerHour, windowSeconds: 3600 };
    const byIp = await this.throttle.hit('invitation_ip', [ip], options);
    const byDevice = installationId ? await this.throttle.hit('invitation_device', [installationId], { ...options, installationId }) : null;
    if (!byIp.allowed) throw AuthErrors.tooManyRequests(byIp.retryAfterSeconds);
    if (byDevice && !byDevice.allowed) throw AuthErrors.tooManyRequests(byDevice.retryAfterSeconds);
  }

  private async findByToken(tx: Tx, token: string): Promise<TokenRow | undefined> {
    const [row] = await tx
      .select()
      .from(authTokens)
      .where(and(eq(authTokens.tokenHash, hashToken(token)), inArray(authTokens.purpose, ['invitation', 'platform_invitation'])))
      .limit(1);
    return row;
  }

  /** Contract errors for a link token's state (or null when it can still be accepted). */
  private stateError(row: TokenRow, now = new Date()): Error | null {
    if (row.usedAt) return AuthErrors.alreadyActive();
    if (row.revokedAt) return AuthErrors.invitationRevoked();
    if (row.lockedAt) return AuthErrors.invitationLocked();
    if (row.expiresAt <= now) return AuthErrors.invitationExpired();
    return null;
  }

  private async context(tx: Tx, row: TokenRow) {
    const [user] = await tx.select().from(users).where(eq(users.id, row.userId)).limit(1);
    if (!user) throw AuthErrors.invitationNotFound();
    if (row.purpose === 'platform_invitation') {
      const [pm] = await tx
        .select({ id: platformMemberships.id, status: platformMemberships.status, invitedBy: platformMemberships.invitedBy, roleName: roles.name })
        .from(platformMemberships)
        .innerJoin(roles, eq(roles.id, platformMemberships.roleId))
        .where(eq(platformMemberships.userId, user.id))
        .limit(1);
      return { kind: 'platform' as const, user, platformMembership: pm ?? null, membership: null, company: null, roleNames: pm ? [pm.roleName] : [], webAccess: true, appAccess: false };
    }
    const [membership] = row.membershipId ? await tx.select().from(memberships).where(eq(memberships.id, row.membershipId)).limit(1) : [];
    const [company] = row.companyId ? await tx.select().from(companies).where(eq(companies.id, row.companyId)).limit(1) : [];
    const roleNames = membership ? ((await this.me.roleNamesByMembership(tx, [membership.id])).get(membership.id) ?? []) : [];
    return {
      kind: 'company' as const,
      user,
      platformMembership: null,
      membership: membership ?? null,
      company: company ?? null,
      roleNames,
      webAccess: membership?.webAccess ?? false,
      appAccess: membership?.appAccess ?? false,
    };
  }

  /** Membership or company states that end an invitation. */
  private contextError(ctx: Awaited<ReturnType<InvitationsService['context']>>): Error | null {
    if (ctx.kind === 'platform') {
      if (!ctx.platformMembership) return AuthErrors.invitationRevoked();
      if (ctx.platformMembership.status === 'active') return AuthErrors.alreadyActive();
      if (ctx.platformMembership.status !== 'invited') return AuthErrors.invitationRevoked();
      return null;
    }
    if (!ctx.membership || !ctx.company) return AuthErrors.invitationRevoked();
    if (ctx.membership.status === 'active') return AuthErrors.alreadyActive();
    if (ctx.membership.status !== 'invited') return AuthErrors.invitationRevoked();
    if (ctx.company.status === 'archived') return AuthErrors.companyArchived();
    return null;
  }

  async summary(token: string): Promise<InvitationSummaryResponse> {
    const settings = await this.settings.load();
    await this.limit(settings);
    return this.db.systemTx(async (tx) => {
      const row = await this.findByToken(tx, token);
      if (!row) throw AuthErrors.invitationNotFound();
      const error = this.stateError(row);
      if (error) throw error;
      const ctx = await this.context(tx, row);
      const ctxError = this.contextError(ctx);
      if (ctxError) throw ctxError;
      const inviterId = row.createdBy ?? ctx.membership?.invitedBy ?? ctx.platformMembership?.invitedBy ?? null;
      const [inviter] = inviterId ? await tx.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, inviterId)).limit(1) : [];
      const requiresMfa = ctx.webAccess && (await this.requiresMfaEnrolment(tx, ctx.user.id, ctx.kind, settings));
      // BRD p2-52: the current terms are accepted together with the invitation on the web portals.
      const termsSurface = ctx.kind === 'platform' ? 'platform' : ctx.webAccess ? 'company' : 'field';
      const termsDocs = await outstandingTerms(tx, ctx.user.id, termsSurface);
      return {
        kind: ctx.kind,
        firstName: ctx.user.firstName,
        lastName: ctx.user.lastName,
        companyName: ctx.company?.tradingName ?? settings.platformDisplayName,
        roleNames: ctx.roleNames,
        invitedByName: inviter ? `${inviter.firstName} ${inviter.lastName}`.trim() : null,
        expiresAt: row.expiresAt.toISOString(),
        loginAccess: ctx.webAccess && ctx.appAccess ? 'web_and_mobile' : ctx.appAccess ? 'mobile' : 'web',
        codeChannel: row.channel === 'sms' ? 'sms' : 'email',
        requiresMfa,
        webMfaEnabled: this.flow.usesMfa('company'),
        existingAccount: !!ctx.user.passwordHash,
        // Present only while there are terms to accept (additive; older clients ignore it).
        ...(termsDocs.length
          ? { terms: { documents: termsDocs.map((d) => toDocument(d, false, null)), required: TERMS_ENFORCED_SURFACES.has(termsSurface) } }
          : {}),
      };
    });
  }

  /** Web access needs MFA (policy) and the invitee has no factor yet. */
  private async requiresMfaEnrolment(tx: Tx, userId: string, kind: InvitationKind, settings: SecuritySettings): Promise<boolean> {
    const required = await this.flow.webMfaRequired(tx, userId, kind === 'platform' ? 'platform' : 'company', settings);
    if (!required) return false;
    return !(await this.mfa.activeFactor(tx, userId));
  }

  /** POST /auth/invitations/:token/mfa: a pending TOTP enrolment bound to the invitation. */
  async startMfa(token: string): Promise<StartedEnrolment> {
    const settings = await this.settings.load();
    await this.limit(settings);
    return this.db.systemTx(async (tx) => {
      const row = await this.findByToken(tx, token);
      if (!row) throw AuthErrors.invitationNotFound();
      const error = this.stateError(row);
      if (error) throw error;
      const ctx = await this.context(tx, row);
      const ctxError = this.contextError(ctx);
      if (ctxError) throw ctxError;
      if (!ctx.webAccess || !(await this.requiresMfaEnrolment(tx, ctx.user.id, ctx.kind, settings))) {
        throw new AuthError(409, 'MFA_NOT_REQUIRED', 'This invitation does not need two-step verification to be set up.');
      }
      return this.mfa.startEnrolment(tx, { userId: ctx.user.id, method: 'totp', authTokenId: row.id, settings, companyId: null });
    });
  }

  // ------------------------------------------------------------------ acceptance (web invitation pages, M32)
  async accept(input: AcceptInvitationInput): Promise<SignInOutcome> {
    const settings = await this.settings.load();
    await this.limit(settings, input.device?.installationId);
    if (input.surface === 'field' && !input.device) throw ValidationFailedError.field('device', 'Device details are required to activate the field app.');
    if (!input.token && !input.login) throw ValidationFailedError.field('token', 'Open the invitation link again, or enter your email or mobile.');
    const manual = !input.token;
    const code = input.code.trim();

    const result = await this.db.systemTx(
      async (tx): Promise<{ value: SignInOutcome } | { failure: Error; credentialCheck?: { userId: string; check: CredentialCheck; label: string } }> => {
      const now = new Date();
      let row: TokenRow | undefined;
      if (!manual) {
        row = await this.findByToken(tx, input.token!);
        if (!row) return { failure: AuthErrors.invitationNotFound() };
        const error = this.stateError(row, now);
        if (error) return { failure: error };
        if (!row.codeHash || !safeEqual(row.codeHash, hashCode(row.id, code))) {
          const attempts = await countTokenAttempt(tx, row.id, settings.invitationCodeAttempts, now);
          const lock = attempts >= settings.invitationCodeAttempts;
          return { failure: lock ? AuthErrors.invitationLocked() : AuthErrors.invalidCode(settings.invitationCodeAttempts - attempts) };
        }
      } else {
        // Manual mode (M32): login + code. Every failure answers the same generic error (no enumeration).
        const login = normaliseLogin(input.login!);
        if (login.kind === 'invalid') return { failure: AuthErrors.invalidDetails() };
        const [user] = await tx
          .select({ id: users.id })
          .from(users)
          .where(login.kind === 'email' ? eq(users.email, login.value) : eq(users.mobile, login.value))
          .limit(1);
        if (!user) return { failure: AuthErrors.invalidDetails() };
        const open = await tx
          .select()
          .from(authTokens)
          .where(
            and(
              eq(authTokens.userId, user.id),
              inArray(authTokens.purpose, ['invitation', 'platform_invitation']),
              isNull(authTokens.usedAt),
              isNull(authTokens.revokedAt),
              isNull(authTokens.lockedAt),
              gt(authTokens.expiresAt, now),
            ),
          )
          .orderBy(asc(authTokens.createdAt));
        row = open.find((t) => !!t.codeHash && safeEqual(t.codeHash, hashCode(t.id, code)));
        if (!row) {
          for (const t of open) await countTokenAttempt(tx, t.id, settings.invitationCodeAttempts, now);
          return { failure: AuthErrors.invalidDetails() };
        }
      }

      const ctx = await this.context(tx, row);
      const ctxError = this.contextError(ctx);
      if (ctxError) return { failure: manual ? AuthErrors.invalidDetails() : ctxError };

      // The surface must match the access the invitation grants.
      if (ctx.kind === 'platform' && input.surface !== 'platform') return { failure: AuthErrors.workspaceDenied() };
      if (ctx.kind === 'company') {
        if (input.surface === 'platform') return { failure: AuthErrors.workspaceDenied() };
        if (input.surface === 'field' && !ctx.appAccess) return { failure: AuthErrors.noAppAccess() };
        if (input.surface === 'company' && !ctx.webAccess) return { failure: AuthErrors.noWebAccess() };
      }

      const user = ctx.user;
      if (user.status === 'disabled') return { failure: AuthErrors.accountDeactivated() };
      const mode = input.mode ?? 'activate';
      const existingAccount = !!user.passwordHash;
      if (mode === 'activate') {
        if (existingAccount) return { failure: AuthErrors.accountExists() };
        if (!input.password) return { failure: ValidationFailedError.field('password', 'Create a password.') };
        assertPasswordPolicy(input.password, 'password', { email: user.email, minLength: settings.passwordMinLength });
      } else {
        if (!existingAccount) return { failure: new AuthError(409, 'NO_EXISTING_ACCOUNT', 'Create a password to activate your account.') };
        const checksLocked = await this.throttle.lockedForIn(tx, 'password_check', [user.id]);
        if (checksLocked > 0) return { failure: AuthErrors.tooManyRequests(checksLocked) };
        if (!input.password || !(await verifyPassword(input.password, user.passwordHash))) {
          return { failure: AuthErrors.invalidCredentials(), credentialCheck: { userId: user.id, check: 'current_password', label: `${user.firstName} ${user.lastName}`.trim() } };
        }
      }

      // BRD p2-52: web activation needs the current terms accepted (checked before anything is written).
      const termsOutstanding = await outstandingTerms(tx, user.id, input.surface, now);
      const termsAccepted = input.acceptTerms ?? [];
      if (TERMS_ENFORCED_SURFACES.has(input.surface)) {
        const missing = termsOutstanding.filter((d) => !termsAccepted.some((a) => a.documentId === d.id));
        if (missing.length) {
          const err = termsRequiredError(missing);
          return { failure: new AuthError(422, 'TERMS_ACCEPTANCE_REQUIRED', 'Read and accept the terms of use to activate your account.', err.details) };
        }
      }
      for (const a of termsAccepted) {
        const doc = termsOutstanding.find((d) => d.id === a.documentId);
        if (doc && doc.bodySha256 !== a.bodySha256.toLowerCase()) {
          return { failure: new AuthError(409, 'TERMS_CHANGED', 'These terms have been updated. Reload the page to read the current version.', { documentId: doc.id }) };
        }
      }

      // Second factor (field app, and the web portals while WEB_MFA_ENABLED): an existing factor is always
      // confirmed; web access enrols one when policy requires.
      let mfaVerifiedAt: Date | null = null;
      let recoveryCodes: string[] | undefined;
      const factor = this.flow.usesMfa(input.surface) ? await this.mfa.activeFactor(tx, user.id) : null;
      if (factor) {
        if (!input.mfa?.code) return { failure: ValidationFailedError.field('mfa.code', 'Enter the 6-digit code from your authenticator app.') };
        if (!(await this.mfa.checkTotp(tx, factor, input.mfa.code.trim()))) {
          return { failure: AuthErrors.mfaCodeInvalid(), credentialCheck: { userId: user.id, check: 'mfa_code', label: `${user.firstName} ${user.lastName}`.trim() } };
        }
        mfaVerifiedAt = now;
      } else if (input.surface !== 'field' && (await this.requiresMfaEnrolment(tx, user.id, ctx.kind, settings))) {
        if (!input.mfa?.enrolmentId) return { failure: AuthErrors.mfaEnrolmentRequired() };
        const enrolled = await this.mfa.verifyEnrolment(tx, {
          enrolmentId: input.mfa.enrolmentId,
          userId: user.id,
          code: input.mfa.code.trim(),
          settings,
          authTokenId: row.id,
        });
        if (isDeferredFailure(enrolled)) return enrolled;
        recoveryCodes = enrolled.recoveryCodes;
        mfaVerifiedAt = now;
        await this.audit.record(
          {
            action: 'auth.mfa_enrolled',
            entityType: 'mfa_enrolment',
            entityId: enrolled.enrolment.id,
            companyId: null,
            actorType: 'user',
            actorUserId: user.id,
            actorLabel: `${user.firstName} ${user.lastName}`.trim(),
            summary: 'Turned on two-step verification while accepting an invitation.',
            after: { method: enrolled.enrolment.method },
          },
          tx,
        );
      }

      // Activate the identity and the membership.
      const userPatch: Partial<typeof users.$inferInsert> = { status: 'active', updatedAt: now, failedLoginCount: 0, lockedUntil: null };
      if (!user.activatedAt) userPatch.activatedAt = now;
      if (mode === 'activate') {
        userPatch.passwordHash = await hashPassword(input.password!);
        userPatch.passwordChangedAt = now;
        if (input.firstName) userPatch.firstName = input.firstName.trim();
        if (input.lastName) userPatch.lastName = input.lastName.trim();
        if (input.mobile) {
          const mobile = normaliseAuMobile(input.mobile);
          if (mobile && mobile !== user.mobile) userPatch.mobile = mobile;
        }
      }
      if ((row.channel === 'email' || row.channel === 'email_sms') && user.email && !user.emailVerifiedAt) userPatch.emailVerifiedAt = now;
      // The code went to the stored mobile: only that number is verified, never a new one entered now.
      if ((row.channel === 'sms' || row.channel === 'email_sms') && user.mobile && !user.mobileVerifiedAt && userPatch.mobile === undefined) userPatch.mobileVerifiedAt = now;
      if (userPatch.mobile !== undefined) userPatch.mobileVerifiedAt = null;
      await tx.update(users).set(userPatch).where(eq(users.id, user.id));

      if (ctx.kind === 'platform') {
        await tx.update(platformMemberships).set({ status: 'active', activatedAt: now, updatedAt: now }).where(eq(platformMemberships.userId, user.id));
      } else {
        await tx.update(memberships).set({ status: 'active', activatedAt: now, updatedAt: now }).where(eq(memberships.id, ctx.membership!.id));
        if (row.primaryAdmin) await this.makePrimaryAdmin(tx, ctx.company!, user.id, now);
      }
      // Single use under concurrency: a request that loses the race rolls back everything it wrote.
      if (!(await consumeToken(tx, row.id, now))) throw AuthErrors.alreadyActive();

      const [activated] = await tx.select().from(users).where(eq(users.id, user.id)).limit(1);
      const eligible =
        ctx.kind === 'platform'
          ? []
          : (await this.me.eligibleMemberships(tx, user.id, input.surface === 'field' ? 'field' : 'company')).filter((e) => e.membershipId === ctx.membership!.id);
      if (ctx.kind === 'company' && !eligible.length) return { failure: AuthErrors.workspaceDenied() };
      const outcome = await this.flow.complete(tx, {
        user: activated as UserRow,
        target: { surface: input.surface, clientApp: input.surface === 'field' ? null : (input.clientApp ?? null), rememberMe: false, device: input.device ?? null },
        eligible,
        settings,
        mfaVerifiedAt,
        firstRun: input.surface === 'field',
        recoveryCodes,
      });
      if (outcome instanceof Error) return { failure: outcome };
      if (outcome.kind === 'authenticated' && outcome.session.deviceId) {
        await tx.update(authTokens).set({ acceptedDeviceId: outcome.session.deviceId }).where(eq(authTokens.id, row.id));
      }
      if (termsAccepted.length) {
        await this.terms.record(tx, termsAccepted, termsOutstanding, {
          userId: user.id,
          surface: input.surface,
          companyId: ctx.kind === 'company' ? ctx.company!.id : null,
          membershipId: ctx.kind === 'company' ? ctx.membership!.id : null,
          deviceId: outcome.kind === 'authenticated' ? (outcome.session.deviceId ?? null) : null,
          actorLabel: `${activated.firstName} ${activated.lastName}`.trim(),
        });
      }

      const name = `${activated.firstName} ${activated.lastName}`.trim();
      const companyName = ctx.company?.tradingName ?? settings.platformDisplayName;
      await this.audit.record(
        {
          action: 'auth.invitation_accepted',
          entityType: ctx.kind === 'company' ? 'membership' : 'user',
          entityId: ctx.kind === 'company' ? ctx.membership!.id : user.id,
          companyId: ctx.company?.id ?? null,
          actorType: 'user',
          actorUserId: user.id,
          actorLabel: name,
          summary: `${name} accepted the invitation to ${companyName}.`,
          after: { mode, surface: input.surface, primaryAdmin: row.primaryAdmin },
        },
        tx,
      );
      const inviterId = row.createdBy ?? ctx.membership?.invitedBy ?? ctx.platformMembership?.invitedBy ?? null;
      if (inviterId && inviterId !== user.id) {
        await this.notifier.notify(
          {
            userIds: [inviterId],
            companyId: ctx.company?.id ?? null,
            type: 'auth.invitation_accepted',
            title: 'Invitation accepted',
            body: `${name} accepted the invitation to ${companyName}.`,
            severity: 'success',
            entityType: ctx.kind === 'company' ? 'membership' : 'user',
            entityId: ctx.kind === 'company' ? ctx.membership!.id : user.id,
            channels: ['email'],
            templateKey: 'auth.invitation_accepted',
            variables: { inviteeName: name, companyName },
          },
          tx,
        );
      }
      return { value: outcome };
      },
    );
    if ('failure' in result) {
      if (result.credentialCheck) {
        const { userId, check, label } = result.credentialCheck;
        await this.credentialChecks.failed({ userId, check, settings, failure: result.failure, publicActorLabel: label });
      }
      throw result.failure;
    }
    return result.value;
  }

  /** Accepting a primary-admin invitation hands the company over and activates an invited company (S04, S22). */
  private async makePrimaryAdmin(tx: Tx, company: typeof companies.$inferSelect, userId: string, now: Date): Promise<void> {
    const activate = company.status === 'invited';
    await tx
      .update(companies)
      .set({
        primaryAdminUserId: userId,
        ...(activate ? { status: 'active' as const, activatedAt: now, statusChangedAt: now } : {}),
        updatedAt: now,
      })
      .where(eq(companies.id, company.id));
    if (activate) {
      await tx.insert(companyStatusHistory).values({
        id: randomUUID(),
        companyId: company.id,
        fromStatus: 'invited',
        toStatus: 'active',
        reasonCode: 'primary_admin_activated',
        reason: 'The primary administrator accepted the invitation.',
        actorType: 'system',
        correlationId: RequestContext.requestId() ?? null,
      });
    }
  }
}

/** Status shown to people (derived; `bounced` is set by the communications log, not here). */
export function invitationStatus(row: Pick<TokenRow, 'usedAt' | 'revokedAt' | 'lockedAt' | 'expiresAt'>, now = new Date()): InvitationStatus {
  if (row.usedAt) return 'accepted';
  if (row.revokedAt) return 'revoked';
  if (row.lockedAt) return 'locked';
  if (row.expiresAt <= now) return 'expired';
  return 'pending';
}
