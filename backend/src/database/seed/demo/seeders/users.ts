/**
 * Demo identities: an active user with the shared demo password and an active TOTP factor whose secret is
 * derived from the email (see ../credentials). Re-running restores the documented password and factor if a
 * developer changed them, so the README credentials always work after `db:seed:demo`.
 */
import { and, eq, sql } from 'drizzle-orm';
import { decryptSecret, encryptSecret, verifyPassword } from '../../../../common/utils/crypto';
import { mfaEnrolments, users } from '../../../schema/identity';
import { rowsOf } from '../../../rows';
import type { DemoSeedContext } from '../context';
import { assertPasswordAllowedFor, demoTotpSecret } from '../credentials';

export interface DemoIdentity {
  firstName: string;
  lastName: string;
  email: string;
  mobile?: string;
}

/** Creates or restores a demo user; returns its id. */
export async function ensureDemoUser(ctx: DemoSeedContext, person: DemoIdentity): Promise<string> {
  const { tx } = ctx;
  const email = person.email.trim().toLowerCase();
  assertPasswordAllowedFor(ctx.password, email);
  const now = new Date();
  const found = rowsOf<{ id: string | null }>(await tx.execute(sql`select find_user_id_by_email(${email}) as id`))[0]?.id;
  let userId: string;
  if (!found) {
    const [created] = await tx
      .insert(users)
      .values({
        email,
        emailVerifiedAt: now,
        mobile: person.mobile ?? null,
        mobileVerifiedAt: person.mobile ? now : null,
        firstName: person.firstName,
        lastName: person.lastName,
        passwordHash: await ctx.passwordHash(),
        passwordChangedAt: now,
        status: 'active',
        activatedAt: now,
      })
      .returning({ id: users.id });
    userId = created.id;
  } else {
    userId = found;
    const [current] = await tx
      .select({ passwordHash: users.passwordHash, status: users.status, failedLoginCount: users.failedLoginCount, lockedUntil: users.lockedUntil })
      .from(users)
      .where(eq(users.id, userId));
    const restore: Partial<typeof users.$inferInsert> = {};
    if (!(await verifyPassword(ctx.password, current.passwordHash))) {
      restore.passwordHash = await ctx.passwordHash();
      restore.passwordChangedAt = now;
    }
    if (current.status !== 'active') {
      restore.status = 'active';
      restore.activatedAt = now;
    }
    if (current.failedLoginCount !== 0 || current.lockedUntil) {
      restore.failedLoginCount = 0;
      restore.lockedUntil = null;
    }
    if (Object.keys(restore).length) await tx.update(users).set(restore).where(eq(users.id, userId));
  }
  await ensureDemoTotp(ctx, userId, email);
  return userId;
}

/** Keeps exactly one active TOTP factor whose secret is the deterministic demo secret. */
async function ensureDemoTotp(ctx: DemoSeedContext, userId: string, email: string): Promise<void> {
  const { tx } = ctx;
  const secret = demoTotpSecret(email, ctx.env);
  const now = new Date();
  const [active] = await tx
    .select({ id: mfaEnrolments.id, method: mfaEnrolments.method, secretEnc: mfaEnrolments.secretEnc })
    .from(mfaEnrolments)
    .where(and(eq(mfaEnrolments.userId, userId), eq(mfaEnrolments.status, 'active')))
    .limit(1);
  if (active) {
    let matches = false;
    try {
      matches = active.method === 'totp' && active.secretEnc !== null && decryptSecret(active.secretEnc) === secret;
    } catch {
      matches = false; // encrypted with another ENCRYPTION_KEY
    }
    if (matches) return;
    await tx.update(mfaEnrolments).set({ status: 'retired', retiredAt: now, retiredReason: 'admin_reset' }).where(eq(mfaEnrolments.id, active.id));
  }
  await tx.insert(mfaEnrolments).values({
    userId,
    method: 'totp',
    status: 'active',
    secretEnc: encryptSecret(secret),
    label: 'Demo authenticator',
    verifiedAt: now,
  });
}
