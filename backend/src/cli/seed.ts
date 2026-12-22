/**
 * npm run db:seed        → applies pending migrations, then the reference seed (production-safe).
 * npm run db:seed:demo   → the same, then the demo seed (development and staging only).
 *
 * Flags: --demo (add demo data), --no-migrate (skip migrations).
 * Both seeds are idempotent: re-running creates only what is missing.
 */
import { assertDemoAllowed } from '../database/seed/demo/guard';
import { hasFlag, loadEnv, print, quietNestLogs, runCli } from './shared';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const demo = hasFlag(args, '--demo');
  // Check the raw environment first, then the effective one (backend/.env included).
  if (demo) assertDemoAllowed('The demo seed', process.env);
  const env = loadEnv();
  if (demo) assertDemoAllowed('The demo seed', env);
  quietNestLogs();

  const [{ DbService }, { runMigrations }, { seedReference }, { seedDemo }] = await Promise.all([
    import('../database/db.service'),
    import('../database/migrate'),
    import('../database/seed/reference'),
    import('../database/seed/demo'),
  ]);
  const db = new DbService();
  try {
    await db.connect();
    if (!hasFlag(args, '--no-migrate')) {
      await runMigrations(db);
      print(`Migrations applied (${db.driver}).`);
    }
    await seedReference(db);
    print('Reference data seeded.');
    if (demo) {
      await seedDemo(db, { env, log: print });
      print('Demo data seeded. Sign-in details: backend/README.md, "Seed data".');
    }
  } finally {
    await db.onModuleDestroy();
  }
}

runCli(main);
