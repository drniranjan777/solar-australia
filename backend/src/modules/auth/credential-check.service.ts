import { Injectable } from '@nestjs/common';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import { AuthErrors } from './auth.errors';
import { SecuritySettings } from './auth-settings.service';
import { ThrottleService } from './throttle.service';

export type CredentialCheck = 'current_password' | 'mfa_code';

/**
 * Throttling and audit of password and code checks outside sign-in: password change, turning off MFA,
 * and accepting an invitation with an existing account. security.lockoutAttempts wrong answers within
 * security.lockoutMinutes lock these checks for the user (429), and every wrong answer is audited
 * (auth.credential_check_failed). Calls must be made outside an open transaction (own system scope).
 */
@Injectable()
export class CredentialCheckService {
  constructor(
    private readonly db: DbService,
    private readonly throttle: ThrottleService,
    private readonly audit: AuditService,
  ) {}

  /** 429 while the user's checks are locked. */
  async assertAllowed(userId: string): Promise<void> {
    const lockedFor = await this.throttle.lockedFor('password_check', [userId]);
    if (lockedFor > 0) throw AuthErrors.tooManyRequests(lockedFor);
  }

  /** Counts and audits a wrong answer, then throws `failure` (or 429 on the attempt that locks). */
  async failed(input: {
    userId: string;
    check: CredentialCheck;
    settings: SecuritySettings;
    failure: Error;
    /** Set for public flows (no session): the audit entry is written in system scope with this label. */
    publicActorLabel?: string;
  }): Promise<never> {
    const { settings } = input;
    const hit = await this.throttle.hit('password_check', [input.userId], {
      limit: settings.lockoutAttempts - 1,
      windowSeconds: settings.lockoutMinutes * 60,
      lockSeconds: settings.lockoutMinutes * 60,
      userId: input.userId,
    });
    const entry = {
      action: 'auth.credential_check_failed',
      entityType: 'user',
      entityId: input.userId,
      summary: input.check === 'current_password' ? 'Entered an incorrect password.' : 'Entered an incorrect verification code.',
      after: { check: input.check, locked: !hit.allowed },
    };
    if (input.publicActorLabel !== undefined) {
      const label = input.publicActorLabel;
      await this.db.systemTx((tx) => this.audit.record({ ...entry, companyId: null, actorType: 'user', actorUserId: input.userId, actorLabel: label }, tx));
    } else {
      await this.db.tx((tx) => this.audit.record(entry, tx));
    }
    if (!hit.allowed) throw AuthErrors.tooManyRequests(hit.retryAfterSeconds);
    throw input.failure;
  }
}
