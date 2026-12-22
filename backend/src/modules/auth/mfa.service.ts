import { Injectable } from '@nestjs/common';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { decryptSecret, encryptSecret, randomNumericCode, safeEqual } from '../../common/utils/crypto';
import { generateTotpSecret, otpauthUri, verifyTotp } from '../../common/utils/totp';
import { config } from '../../config/env';
import { NotifierService } from '../../core/notifications/notifier.service';
import type { Tx } from '../../database/db.types';
import { affectedRows } from '../../database/rows';
import { mfaEnrolments, mfaRecoveryCodes, users, type MfaMethod, type MfaRetireReason } from '../../database/schema';
import { AuthErrors } from './auth.errors';
import { SecuritySettings } from './auth-settings.service';
import { countEnrolmentFailure } from './token-ops';
import { addMinutes, hashCode, maskMobile, RECOVERY_CODE_COUNT, RECOVERY_CODE_PATTERN, recoveryCode } from './auth.util';

export type EnrolmentRow = typeof mfaEnrolments.$inferSelect;

export interface StartedEnrolment {
  enrolmentId: string;
  method: 'totp' | 'sms';
  secret?: string;
  otpauthUri?: string;
  maskedMobile?: string;
}

/** A failed check whose side effects (attempt counters) must commit before the error is thrown. */
export interface DeferredFailure {
  failure: Error;
}

/**
 * Second factors (docs/contracts/auth.md): TOTP (RFC 6238, 6 digits, 30 s, ±1 step, replay-protected via
 * lastUsedStep), SMS codes while security.smsMfaEnabled, and 10 single-use recovery codes. Methods take
 * the caller's transaction: authenticated flows run in the session scope (MFA rows are user-scoped by
 * RLS), invitation and enrolment-link flows in system scope.
 */
@Injectable()
export class MfaService {
  constructor(private readonly notifier: NotifierService) {}

  async activeFactor(tx: Tx, userId: string): Promise<EnrolmentRow | null> {
    const [row] = await tx
      .select()
      .from(mfaEnrolments)
      .where(and(eq(mfaEnrolments.userId, userId), eq(mfaEnrolments.status, 'active')))
      .limit(1);
    return row ?? null;
  }

  async pendingEnrolment(tx: Tx, userId: string): Promise<EnrolmentRow | null> {
    const [row] = await tx
      .select()
      .from(mfaEnrolments)
      .where(and(eq(mfaEnrolments.userId, userId), eq(mfaEnrolments.status, 'pending')))
      .limit(1);
    return row ?? null;
  }

  /** Verifies a TOTP code against a factor and records the step so the same code cannot be replayed. */
  async checkTotp(tx: Tx, enrolment: EnrolmentRow, code: string): Promise<boolean> {
    if (enrolment.method !== 'totp' || !enrolment.secretEnc) return false;
    const step = verifyTotp(decryptSecret(enrolment.secretEnc), code);
    if (step === null) return false;
    if (enrolment.lastUsedStep !== null && step <= enrolment.lastUsedStep) return false;
    // Conditional on the stored step, so two concurrent requests cannot both use the same code.
    const result = await tx
      .update(mfaEnrolments)
      .set({ lastUsedStep: step, lastUsedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(mfaEnrolments.id, enrolment.id), or(isNull(mfaEnrolments.lastUsedStep), lt(mfaEnrolments.lastUsedStep, step))));
    return affectedRows(result) > 0;
  }

  /** Uses one recovery code of the user's active factor. */
  async consumeRecoveryCode(tx: Tx, userId: string, code: string): Promise<boolean> {
    const clean = code.trim().toLowerCase();
    if (!RECOVERY_CODE_PATTERN.test(clean)) return false;
    const factor = await this.activeFactor(tx, userId);
    if (!factor) return false;
    const rows = await tx
      .update(mfaRecoveryCodes)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(mfaRecoveryCodes.enrolmentId, factor.id),
          eq(mfaRecoveryCodes.codeHash, hashCode(factor.id, clean)),
          isNull(mfaRecoveryCodes.usedAt),
          isNull(mfaRecoveryCodes.revokedAt),
        ),
      )
      .returning({ id: mfaRecoveryCodes.id });
    if (rows.length) await tx.update(mfaEnrolments).set({ lastUsedAt: new Date(), updatedAt: new Date() }).where(eq(mfaEnrolments.id, factor.id));
    return rows.length > 0;
  }

  /** Revokes unused codes and issues RECOVERY_CODE_COUNT new ones (returned once, stored hashed). */
  async generateRecoveryCodes(tx: Tx, userId: string, enrolmentId: string): Promise<string[]> {
    await tx
      .update(mfaRecoveryCodes)
      .set({ revokedAt: new Date() })
      .where(and(eq(mfaRecoveryCodes.userId, userId), isNull(mfaRecoveryCodes.usedAt), isNull(mfaRecoveryCodes.revokedAt)));
    const codes = new Set<string>();
    while (codes.size < RECOVERY_CODE_COUNT) codes.add(recoveryCode());
    const list = [...codes];
    await tx.insert(mfaRecoveryCodes).values(list.map((code) => ({ id: randomUUID(), userId, enrolmentId, codeHash: hashCode(enrolmentId, code) })));
    return list;
  }

  /** Queues a 6-digit SMS code (template auth.mfa_code) and returns its hash bound to `owner`. */
  async sendSmsCode(tx: Tx, input: { userId: string; mobile: string; owner: string; companyId?: string | null }): Promise<string> {
    const code = randomNumericCode(6);
    await this.notifier.message(
      {
        channel: 'sms',
        to: { userId: input.userId, mobile: input.mobile },
        templateKey: 'auth.mfa_code',
        variables: { code },
        ...(input.companyId !== undefined ? { companyId: input.companyId } : {}),
        relatedEntityType: 'user',
        relatedEntityId: input.userId,
      },
      tx,
    );
    return hashCode(input.owner, code);
  }

  /** Starts a pending enrolment (replacing an unlocked pending one). */
  async startEnrolment(
    tx: Tx,
    input: {
      userId: string;
      method: 'totp' | 'sms';
      authTokenId?: string | null;
      settings: SecuritySettings;
      companyId?: string | null;
      /** The user can sign in to a web portal: the portals verify authenticator codes only, so SMS is refused. */
      webAccess?: boolean;
    },
  ): Promise<StartedEnrolment> {
    const now = new Date();
    const [user] = await tx.select().from(users).where(eq(users.id, input.userId)).limit(1);
    if (!user) throw AuthErrors.enrolmentTokenInvalid();
    if (input.method === 'sms') {
      if (!input.settings.smsMfaEnabled) throw AuthErrors.smsMfaDisabled();
      if (input.webAccess) throw AuthErrors.smsMfaWebUnavailable();
      if (!user.mobile) throw AuthErrors.mobileRequired();
    }
    const pending = await this.pendingEnrolment(tx, user.id);
    if (pending) {
      if (pending.lockedUntil && pending.lockedUntil > now) {
        throw AuthErrors.enrolmentLocked(Math.ceil((pending.lockedUntil.getTime() - now.getTime()) / 1000));
      }
      await this.retire(tx, pending.id, 'expired', null);
    }
    const id = randomUUID();
    const expiresAt = addMinutes(now, input.settings.mfaEnrolmentMinutes);
    if (input.method === 'totp') {
      const secret = generateTotpSecret();
      await tx.insert(mfaEnrolments).values({
        id,
        userId: user.id,
        method: 'totp',
        status: 'pending',
        authTokenId: input.authTokenId ?? null,
        secretEnc: encryptSecret(secret),
        label: 'Authenticator app',
        expiresAt,
      });
      const account = user.email ?? user.mobile ?? user.id;
      return { enrolmentId: id, method: 'totp', secret, otpauthUri: otpauthUri(secret, account, config().MFA_ISSUER) };
    }
    await tx.insert(mfaEnrolments).values({
      id,
      userId: user.id,
      method: 'sms',
      status: 'pending',
      authTokenId: input.authTokenId ?? null,
      phone: user.mobile,
      label: 'Text message',
      expiresAt,
    });
    const codeHash = await this.sendSmsCode(tx, { userId: user.id, mobile: user.mobile!, owner: id, companyId: input.companyId });
    await tx.update(mfaEnrolments).set({ codeHash }).where(eq(mfaEnrolments.id, id));
    return { enrolmentId: id, method: 'sms', maskedMobile: maskMobile(user.mobile) ?? undefined };
  }

  /**
   * Verifies a pending enrolment. On success the factor becomes active, replaces any previous factor and
   * new recovery codes are returned. A wrong code counts an attempt (returned as a deferred failure so
   * the counter commits); security.mfaEnrolmentAttempts wrong codes lock it for mfaEnrolmentLockMinutes.
   */
  async verifyEnrolment(
    tx: Tx,
    input: { enrolmentId: string; userId: string; code: string; settings: SecuritySettings; authTokenId?: string | null },
  ): Promise<{ recoveryCodes: string[]; enrolment: EnrolmentRow } | DeferredFailure> {
    const now = new Date();
    const [enrolment] = await tx
      .select()
      .from(mfaEnrolments)
      .where(and(eq(mfaEnrolments.id, input.enrolmentId), eq(mfaEnrolments.userId, input.userId)))
      .limit(1);
    if (!enrolment || enrolment.status !== 'pending') return { failure: AuthErrors.enrolmentExpired() };
    if (input.authTokenId !== undefined && input.authTokenId !== null && enrolment.authTokenId !== input.authTokenId) {
      return { failure: AuthErrors.enrolmentExpired() };
    }
    if (enrolment.lockedUntil && enrolment.lockedUntil > now) {
      return { failure: AuthErrors.enrolmentLocked(Math.ceil((enrolment.lockedUntil.getTime() - now.getTime()) / 1000)) };
    }
    if (!enrolment.expiresAt || enrolment.expiresAt <= now) {
      await this.retire(tx, enrolment.id, 'expired', null);
      return { failure: AuthErrors.enrolmentExpired() };
    }

    let step: number | null = null;
    let valid = false;
    if (enrolment.method === 'totp' && enrolment.secretEnc) {
      step = verifyTotp(decryptSecret(enrolment.secretEnc), input.code);
      valid = step !== null;
    } else if (enrolment.method === 'sms' && enrolment.codeHash) {
      valid = /^\d{6}$/.test(input.code.trim()) && safeEqual(enrolment.codeHash, hashCode(enrolment.id, input.code.trim()));
    }
    if (!valid) {
      const max = input.settings.mfaEnrolmentAttempts;
      const attempts = await countEnrolmentFailure(tx, enrolment.id, max, input.settings.mfaEnrolmentLockMinutes, now);
      const lock = attempts === 0;
      return {
        failure: lock ? AuthErrors.enrolmentLocked(input.settings.mfaEnrolmentLockMinutes * 60) : AuthErrors.enrolmentCodeInvalid(max - attempts),
      };
    }

    const previous = await this.activeFactor(tx, input.userId);
    if (previous) await this.retire(tx, previous.id, 'replaced', input.userId);
    await tx
      .update(mfaEnrolments)
      .set({ status: 'active', verifiedAt: now, lastUsedAt: now, lastUsedStep: step, failedAttempts: 0, lockedUntil: null, codeHash: null, updatedAt: now })
      .where(eq(mfaEnrolments.id, enrolment.id));
    const recoveryCodes = await this.generateRecoveryCodes(tx, input.userId, enrolment.id);
    const [active] = await tx.select().from(mfaEnrolments).where(eq(mfaEnrolments.id, enrolment.id)).limit(1);
    return { recoveryCodes, enrolment: active };
  }

  /** Retires a factor and revokes its unused recovery codes. */
  async retire(tx: Tx, enrolmentId: string, reason: MfaRetireReason, by: string | null): Promise<void> {
    const now = new Date();
    await tx
      .update(mfaEnrolments)
      .set({ status: 'retired', retiredAt: now, retiredBy: by, retiredReason: reason, codeHash: null, updatedAt: now })
      .where(eq(mfaEnrolments.id, enrolmentId));
    await tx
      .update(mfaRecoveryCodes)
      .set({ revokedAt: now })
      .where(and(eq(mfaRecoveryCodes.enrolmentId, enrolmentId), isNull(mfaRecoveryCodes.usedAt), isNull(mfaRecoveryCodes.revokedAt)));
  }

  methodOf(enrolment: EnrolmentRow | null): MfaMethod | null {
    return enrolment ? enrolment.method : null;
  }
}

export function isDeferredFailure(value: unknown): value is DeferredFailure {
  return !!value && typeof value === 'object' && 'failure' in value && (value as DeferredFailure).failure instanceof Error;
}
