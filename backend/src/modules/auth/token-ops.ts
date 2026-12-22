import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Tx } from '../../database/db.types';
import { affectedRows } from '../../database/rows';
import { authTokens, mfaEnrolments, users } from '../../database/schema';
import { addMinutes } from './auth.util';

/**
 * Atomic single-use and attempt-counter updates. Each is one conditional UPDATE, so concurrent requests
 * at READ COMMITTED cannot both consume a token or both read the same counter value: the second
 * request blocks on the row lock and then re-evaluates the condition against the committed row.
 */

/** Marks a single-use auth token used; false when another request already used or revoked it. */
export async function consumeToken(tx: Tx, tokenId: string, now = new Date()): Promise<boolean> {
  const result = await tx
    .update(authTokens)
    .set({ usedAt: now })
    .where(and(eq(authTokens.id, tokenId), isNull(authTokens.usedAt), isNull(authTokens.revokedAt)));
  return affectedRows(result) > 0;
}

/** Counts one wrong code on an auth token (invitation, reset code, MFA challenge); locks it at `lockAt`. Returns the new count. */
export async function countTokenAttempt(tx: Tx, tokenId: string, lockAt: number, now = new Date()): Promise<number> {
  const [row] = await tx
    .update(authTokens)
    .set({
      attempts: sql`${authTokens.attempts} + 1`,
      lockedAt: sql`case when ${authTokens.attempts} + 1 >= ${lockAt} then coalesce(${authTokens.lockedAt}, ${now.toISOString()}::timestamptz) else ${authTokens.lockedAt} end`,
    })
    .where(eq(authTokens.id, tokenId))
    .returning({ attempts: authTokens.attempts });
  return row?.attempts ?? lockAt;
}

/**
 * Counts one failed sign-in on the account (users.failedLoginCount); at `lockAt` the counter resets and
 * the account locks for `lockMinutes`. Returns true when this failure locked the account.
 */
export async function countUserFailure(tx: Tx, userId: string, lockAt: number, lockMinutes: number, now = new Date()): Promise<boolean> {
  const next = sql`${users.failedLoginCount} + 1`;
  const until = addMinutes(now, lockMinutes).toISOString();
  const [row] = await tx
    .update(users)
    .set({
      failedLoginCount: sql`case when ${next} >= ${lockAt} then 0 else ${next} end`,
      lockedUntil: sql`case when ${next} >= ${lockAt} then ${until}::timestamptz else ${users.lockedUntil} end`,
      lastFailedLoginAt: now,
    })
    .where(eq(users.id, userId))
    .returning({ failed: users.failedLoginCount });
  return row !== undefined && row.failed === 0;
}

/** Counts one wrong code on a pending MFA enrolment; at `lockAt` it locks for `lockMinutes`. Returns the new count (0 = this attempt locked it). */
export async function countEnrolmentFailure(tx: Tx, enrolmentId: string, lockAt: number, lockMinutes: number, now = new Date()): Promise<number> {
  const next = sql`${mfaEnrolments.failedAttempts} + 1`;
  const until = addMinutes(now, lockMinutes).toISOString();
  const [row] = await tx
    .update(mfaEnrolments)
    .set({
      failedAttempts: sql`case when ${next} >= ${lockAt} then 0 else ${next} end`,
      lockedUntil: sql`case when ${next} >= ${lockAt} then ${until}::timestamptz else ${mfaEnrolments.lockedUntil} end`,
      updatedAt: now,
    })
    .where(eq(mfaEnrolments.id, enrolmentId))
    .returning({ failed: mfaEnrolments.failedAttempts });
  return row?.failed ?? 0;
}
