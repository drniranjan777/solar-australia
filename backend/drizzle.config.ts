import { defineConfig } from 'drizzle-kit';

/**
 * Migrations are generated from src/database/schema into /database/migrations
 * (the repository's database folder). Custom SQL (row-level security, triggers)
 * lives in hand-written migrations created with `npm run db:custom`.
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema/index.ts',
  out: '../database/migrations',
  casing: 'snake_case',
  strict: true,
  verbose: true,
});
