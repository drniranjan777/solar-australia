import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { hmacSha256Hex } from '../../common/utils/crypto';
import { config } from '../../config/env';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import { authThrottles, type AuthThrottleScope } from '../../database/schema';

export interface ThrottleHit {
  /** False when this hit went over the limit (or the key is locked). */
  allowed: boolean;
  count: number;
  /** Seconds until the window resets or the lock ends. */
  retryAfterSeconds: number;
}

export interface HitOptions {
  limit: number;
  windowSeconds: number;
  /** When set, going over the limit locks the key for this long. */
  lockSeconds?: number;
  userId?: string | null;
  installationId?: string | null;
}

/**
 * Database-backed counters (auth_throttles) shared by every API instance: per-IP request limits,
 * per-login-and-device sign-in failures, invitation look-ups and step-up failures. Keys are HMACs of
 * the scope and identifiers, never the raw login or IP. The table is platform-only, so every call runs
 * in its own system-scope transaction and commits even when the request then fails.
 */
@Injectable()
export class ThrottleService {
  constructor(private readonly db: DbService) {}

  key(scope: AuthThrottleScope, parts: Array<string | null | undefined>): string {
    return hmacSha256Hex(config().ENCRYPTION_KEY, `${scope}:${parts.map((p) => p ?? '').join('|')}`);
  }

  /** Counts one event; returns whether it is still within the limit. */
  async hit(scope: AuthThrottleScope, parts: Array<string | null | undefined>, options: HitOptions): Promise<ThrottleHit> {
    const key = this.key(scope, parts);
    const window = `${Math.max(1, Math.floor(options.windowSeconds))} seconds`;
    return this.db.systemTx(async (tx) => {
      const row = firstRow<{ count: number; window_started_at: string | Date; locked_until: string | Date | null }>(
        await tx.execute(sql`
          insert into auth_throttles (key, scope, user_id, installation_id, count, window_started_at, last_attempt_at)
          values (${key}, ${scope}, ${options.userId ?? null}, ${options.installationId ?? null}, 1, now(), now())
          on conflict (key) do update set
            count = case when auth_throttles.window_started_at < now() - ${window}::interval
                          and (auth_throttles.locked_until is null or auth_throttles.locked_until <= now())
                         then 1 else auth_throttles.count + 1 end,
            window_started_at = case when auth_throttles.window_started_at < now() - ${window}::interval
                          and (auth_throttles.locked_until is null or auth_throttles.locked_until <= now())
                         then now() else auth_throttles.window_started_at end,
            locked_until = case when auth_throttles.locked_until <= now() then null else auth_throttles.locked_until end,
            user_id = coalesce(excluded.user_id, auth_throttles.user_id),
            installation_id = coalesce(excluded.installation_id, auth_throttles.installation_id),
            last_attempt_at = now(),
            updated_at = now()
          returning count, window_started_at, locked_until`),
      );
      const now = Date.now();
      const count = Number(row?.count ?? 1);
      const lockedUntil = row?.locked_until ? new Date(row.locked_until) : null;
      if (lockedUntil && lockedUntil.getTime() > now) {
        return { allowed: false, count, retryAfterSeconds: Math.ceil((lockedUntil.getTime() - now) / 1000) };
      }
      const windowEnds = new Date(row?.window_started_at ?? now).getTime() + options.windowSeconds * 1000;
      if (count > options.limit) {
        if (options.lockSeconds) {
          const until = new Date(now + options.lockSeconds * 1000);
          await tx.update(authThrottles).set({ lockedUntil: until, updatedAt: new Date() }).where(eq(authThrottles.key, key));
          return { allowed: false, count, retryAfterSeconds: options.lockSeconds };
        }
        return { allowed: false, count, retryAfterSeconds: Math.max(1, Math.ceil((windowEnds - now) / 1000)) };
      }
      return { allowed: true, count, retryAfterSeconds: Math.max(0, Math.ceil((windowEnds - now) / 1000)) };
    });
  }

  /** Seconds the key stays locked, or 0. */
  async lockedFor(scope: AuthThrottleScope, parts: Array<string | null | undefined>): Promise<number> {
    return this.db.systemTx((tx) => this.lockedForIn(tx, scope, parts));
  }

  /** {@link lockedFor} inside an open system-scope transaction. */
  async lockedForIn(tx: Tx, scope: AuthThrottleScope, parts: Array<string | null | undefined>): Promise<number> {
    const key = this.key(scope, parts);
    const [row] = await tx.select({ lockedUntil: authThrottles.lockedUntil }).from(authThrottles).where(eq(authThrottles.key, key)).limit(1);
    const until = row?.lockedUntil?.getTime() ?? 0;
    return until > Date.now() ? Math.ceil((until - Date.now()) / 1000) : 0;
  }

  /** Clears a counter (successful sign-in, step-up). */
  async reset(scope: AuthThrottleScope, parts: Array<string | null | undefined>): Promise<void> {
    const key = this.key(scope, parts);
    await this.db.systemTx((tx) => tx.delete(authThrottles).where(eq(authThrottles.key, key)));
  }
}
