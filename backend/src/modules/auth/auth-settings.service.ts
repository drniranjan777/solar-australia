import { Injectable } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { platformSettings } from '../../database/schema';
import { settingDefault } from '../../database/seed/reference/platform-settings';

/** The platform settings the auth module reads (S21; docs/contracts/auth.md). */
export interface SecuritySettings {
  adminMfaRequired: boolean;
  smsMfaEnabled: boolean;
  sessionIdleMinutes: number;
  sessionAbsoluteHours: number;
  fieldSessionHours: number;
  stepUpMinutes: number;
  lockoutAttempts: number;
  lockoutMinutes: number;
  signInAttemptsPerMinute: number;
  invitationTtlHours: number;
  primaryAdminInvitationTtlHours: number;
  platformInvitationTtlHours: number;
  invitationResendsPerDay: number;
  invitationCodeAttempts: number;
  invitationAttemptsPerHour: number;
  passwordMinLength: number;
  passwordResetLinkMinutes: number;
  signInLinkMinutes: number;
  passwordResetCodeMinutes: number;
  passwordResetCodeAttempts: number;
  mfaEnrolmentMinutes: number;
  mfaEnrolmentAttempts: number;
  mfaEnrolmentLockMinutes: number;
  platformDisplayName: string;
}

const KEYS: Record<keyof SecuritySettings, string> = {
  adminMfaRequired: 'security.adminMfaRequired',
  smsMfaEnabled: 'security.smsMfaEnabled',
  sessionIdleMinutes: 'security.sessionIdleMinutes',
  sessionAbsoluteHours: 'security.sessionAbsoluteHours',
  fieldSessionHours: 'security.fieldSessionHours',
  stepUpMinutes: 'security.stepUpMinutes',
  lockoutAttempts: 'security.lockoutAttempts',
  lockoutMinutes: 'security.lockoutMinutes',
  signInAttemptsPerMinute: 'security.signInAttemptsPerMinute',
  invitationTtlHours: 'security.invitationTtlHours',
  primaryAdminInvitationTtlHours: 'security.primaryAdminInvitationTtlHours',
  platformInvitationTtlHours: 'security.platformInvitationTtlHours',
  invitationResendsPerDay: 'security.invitationResendsPerDay',
  invitationCodeAttempts: 'security.invitationCodeAttempts',
  invitationAttemptsPerHour: 'security.invitationAttemptsPerHour',
  passwordMinLength: 'security.passwordMinLength',
  passwordResetLinkMinutes: 'security.passwordResetLinkMinutes',
  signInLinkMinutes: 'security.signInLinkMinutes',
  passwordResetCodeMinutes: 'security.passwordResetCodeMinutes',
  passwordResetCodeAttempts: 'security.passwordResetCodeAttempts',
  mfaEnrolmentMinutes: 'security.mfaEnrolmentMinutes',
  mfaEnrolmentAttempts: 'security.mfaEnrolmentAttempts',
  mfaEnrolmentLockMinutes: 'security.mfaEnrolmentLockMinutes',
  platformDisplayName: 'platform.displayName',
};

/**
 * Reads the security settings stored in platform_settings (falling back to the registry defaults)
 * so thresholds are tuned by operators in S21 rather than hardcoded. platform_settings is master data:
 * every scope may read it.
 */
@Injectable()
export class AuthSettingsService {
  constructor(private readonly db: DbService) {}

  async load(tx?: Tx): Promise<SecuritySettings> {
    const run = async (t: Tx) => {
      const rows = await t
        .select({ key: platformSettings.key, value: platformSettings.value })
        .from(platformSettings)
        .where(inArray(platformSettings.key, Object.values(KEYS)));
      const stored = new Map(rows.map((r) => [r.key, r.value]));
      const out = {} as Record<keyof SecuritySettings, unknown>;
      for (const [name, key] of Object.entries(KEYS) as Array<[keyof SecuritySettings, string]>) {
        const fallback = settingDefault(key as Parameters<typeof settingDefault>[0]);
        const value = stored.get(key);
        out[name] = value === undefined || value === null || typeof value !== typeof fallback ? fallback : value;
      }
      return out as unknown as SecuritySettings;
    };
    const target = tx ?? this.db.currentTx();
    return target ? run(target) : this.db.tx(run);
  }
}
