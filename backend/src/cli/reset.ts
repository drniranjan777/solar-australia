/**
 * npm run db:reset (development only): wipes the database, applies every migration, then seeds reference
 * and demo data. Pass --no-demo to stop after the reference seed.
 *
 * - PGlite (DATABASE_URL=pglite://<dir>): deletes the data directory. Refuses a directory that exists but
 *   does not look like a PGlite data directory (no PG_VERSION file), so a mistyped URL cannot delete code.
 * - PostgreSQL: drops and recreates the `public` schema and the `drizzle` migration journal schema.
 * - Refuses NODE_ENV=production and APP_ENV=production/staging.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from '../config/env';
import { assertResetAllowed } from '../database/seed/demo/guard';
import { hasFlag, loadEnv, print, quietNestLogs, runCli } from './shared';

function wipePglite(url: string): void {
  const target = url.slice('pglite://'.length);
  if (target === '' || target === 'memory') {
    print('DATABASE_URL is in-memory PGlite: nothing to wipe.');
    return;
  }
  const dir = resolve(process.cwd(), target);
  if (!existsSync(dir)) {
    print(`PGlite data directory ${dir} does not exist yet.`);
    return;
  }
  const empty = readdirSync(dir).length === 0;
  if (!empty && !existsSync(resolve(dir, 'PG_VERSION'))) {
    throw new Error(`Refusing to delete ${dir}: it is not a PGlite data directory (no PG_VERSION file).`);
  }
  rmSync(dir, { recursive: true, force: true });
  print(`Deleted PGlite data directory ${dir}.`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  assertResetAllowed(process.env);
  const env = loadEnv();
  assertResetAllowed(env);
  quietNestLogs();

  const url = config().DATABASE_URL;
  if (url.startsWith('pglite://')) wipePglite(url);

  const [{ DbService }, { runMigrations }, { seedReference }, { seedDemo }] = await Promise.all([
    import('../database/db.service'),
    import('../database/migrate'),
    import('../database/seed/reference'),
    import('../database/seed/demo'),
  ]);
  const db = new DbService();
  try {
    await db.connect();
    if (db.driver === 'postgres') {
      const raw = await db.raw();
      const { sql } = await import('drizzle-orm');
      await raw.execute(sql`drop schema if exists drizzle cascade`);
      await raw.execute(sql`drop schema if exists public cascade`);
      await raw.execute(sql`create schema public`);
      await raw.execute(sql`grant all on schema public to current_user`);
      print('Dropped and recreated the public schema.');
    }
    await runMigrations(db);
    print(`Migrations applied (${db.driver}).`);
    await seedReference(db);
    print('Reference data seeded.');
    if (!hasFlag(args, '--no-demo')) {
      await seedDemo(db, { env, log: print });
      print('Demo data seeded. Sign-in details: backend/README.md, "Seed data".');
    }
  } finally {
    await db.onModuleDestroy();
  }
}

runCli(main);
