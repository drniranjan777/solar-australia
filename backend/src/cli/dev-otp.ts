/**
 * npm run dev:otp -- <email> [--db]
 *
 * Prints the current 6-digit TOTP code of a demo user (development and staging only). By default the code
 * is derived from the deterministic demo secret, so it works while the API holds the PGlite data directory.
 * With --db the secret is read from the user's active factor in the database (useful after re-enrolling).
 * The code is printed alone on stdout; details go to stderr.
 */
import { and, eq, sql } from 'drizzle-orm';
import { assertDemoAllowed } from '../database/seed/demo/guard';
import { hasFlag, loadEnv, print, printError, quietNestLogs, runCli } from './shared';

async function secretFromDb(email: string): Promise<string> {
  quietNestLogs();
  const [{ DbService }, { mfaEnrolments }, { rowsOf }, { decryptSecret }] = await Promise.all([
    import('../database/db.service'),
    import('../database/schema/identity'),
    import('../database/rows'),
    import('../common/utils/crypto'),
  ]);
  const db = new DbService();
  try {
    return await db.systemTx(async (tx) => {
      const userId = rowsOf<{ id: string | null }>(await tx.execute(sql`select find_user_id_by_email(${email}) as id`))[0]?.id;
      if (!userId) throw new Error(`No user with email ${email}.`);
      const [factor] = await tx
        .select({ secretEnc: mfaEnrolments.secretEnc })
        .from(mfaEnrolments)
        .where(and(eq(mfaEnrolments.userId, userId), eq(mfaEnrolments.status, 'active'), eq(mfaEnrolments.method, 'totp')))
        .limit(1);
      if (!factor?.secretEnc) throw new Error(`${email} has no active authenticator factor.`);
      return decryptSecret(factor.secretEnc);
    });
  } finally {
    await db.onModuleDestroy();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  assertDemoAllowed('dev:otp', process.env);
  const env = loadEnv();
  assertDemoAllowed('dev:otp', env);

  const email = args.find((a) => !a.startsWith('--'))?.trim().toLowerCase();
  if (!email) throw new Error('Usage: npm run dev:otp -- <email> [--db]');

  const { currentOtp, demoTotpSecret } = await import('../database/seed/demo/credentials');
  let secret: string;
  if (hasFlag(args, '--db')) {
    secret = await secretFromDb(email);
  } else {
    const { DEMO_COMPANIES, DEMO_PLATFORM_USERS } = await import('../database/seed/demo/data');
    const known = [...DEMO_PLATFORM_USERS.map((u) => u.email), ...DEMO_COMPANIES.flatMap((c) => c.members.map((m) => m.email))];
    if (!known.includes(email)) {
      throw new Error(`${email} is not a seeded demo user. Use --db to read the factor of another user from the database.`);
    }
    secret = demoTotpSecret(email, env);
  }
  const { code, secondsLeft } = currentOtp(secret);
  print(code);
  printError(`${email}: valid for ${secondsLeft} s (30 s window; the next code also works for a short time).`);
}

runCli(main);
