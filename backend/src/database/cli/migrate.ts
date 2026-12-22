/* Applies pending migrations: npm run db:migrate */
import 'reflect-metadata';
import { DbService } from '../db.service';
import { runMigrations } from '../migrate';

async function main(): Promise<void> {
  const db = new DbService();
  await db.connect();
  await runMigrations(db);
  // eslint-disable-next-line no-console
  console.log(`Migrations applied (${db.driver}).`);
  await db.onModuleDestroy();
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
