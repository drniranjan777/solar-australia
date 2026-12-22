import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DbService } from './db.service';

/** Location of the SQL migrations (the repository's /database/migrations folder). */
export function migrationsFolder(): string {
  if (process.env.MIGRATIONS_DIR) return resolve(process.env.MIGRATIONS_DIR);
  // src/database -> backend -> repo root (dist/database mirrors src/database)
  const candidates = [resolve(__dirname, '../../../database/migrations'), resolve(process.cwd(), '../database/migrations'), resolve(process.cwd(), 'database/migrations')];
  const found = candidates.find((c) => existsSync(resolve(c, 'meta/_journal.json')));
  if (!found) throw new Error(`Migrations folder not found. Looked in: ${candidates.join(', ')}`);
  return found;
}

/** Applies all pending migrations using the driver-appropriate drizzle migrator. */
export async function runMigrations(db: DbService): Promise<void> {
  const handle = await db.raw();
  const folder = migrationsFolder();
  if (db.driver === 'pglite') {
    const { migrate } = await import('drizzle-orm/pglite/migrator');
    await migrate(handle as never, { migrationsFolder: folder });
  } else {
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    await migrate(handle as never, { migrationsFolder: folder });
  }
}
