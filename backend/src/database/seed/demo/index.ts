/**
 * Demo seed: illustrative people, companies, customers, plans, catalogue, STC rules, credits and
 * notifications for development and staging (`npm run db:seed:demo`). Refuses to run in production.
 *
 * Ordered registry. Core seeders use orders 10–900. Feature modules append their own demo data (jobs,
 * evidence, signatures ...) without touching this folder, in either of two ways:
 *
 *  1. Convention (preferred): export `demoSeeders: DemoSeeder[]` from
 *     `backend/src/modules/<module>/seed/demo.ts`. `seedDemo()` discovers and loads these files.
 *  2. Programmatic: call `registerDemoSeeder({ name, order, run })` before `seedDemo()` runs.
 *
 * Module seeders default to order 1000 (after all core data) and receive the same DemoSeedContext:
 * `ctx.companyId('AU-042')`, `ctx.userId('leo@example.test')`, `ctx.membershipId(...)`, `ctx.roleId(...)`.
 * They must be idempotent (look records up by natural key first) and respect the database guards.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import type { DbService } from '../../db.service';
import { orderSeeders, type Seeder, type SeedLogger, silentLogger } from '../support';
import { createDemoContext, type DemoSeedContext } from './context';
import { demoPassword } from './credentials';
import { assertDemoAllowed, type EnvLike } from './guard';
import { seedCatalogue } from './seeders/catalogue';
import { seedCompanies } from './seeders/companies';
import { seedCustomers } from './seeders/customers';
import { seedLedger } from './seeders/ledger';
import { seedNotifications } from './seeders/notifications';
import { seedPlans } from './seeders/plans';
import { seedPlatformUsers } from './seeders/platform-users';
import { seedStcRules } from './seeders/stc-rules';

export type { DemoSeedContext } from './context';
export type DemoSeeder = Seeder<DemoSeedContext>;

/** Core demo seeders. Jobs, evidence and signatures are added by their modules. */
export const CORE_DEMO_SEEDERS: readonly DemoSeeder[] = [
  { name: 'demo.platform-users', order: 10, run: seedPlatformUsers },
  { name: 'demo.plans', order: 20, run: seedPlans },
  { name: 'demo.catalogue', order: 30, run: seedCatalogue },
  { name: 'demo.stc-rules', order: 40, run: seedStcRules },
  { name: 'demo.companies', order: 50, run: seedCompanies },
  { name: 'demo.customers', order: 60, run: seedCustomers },
  { name: 'demo.ledger', order: 70, run: seedLedger },
  { name: 'demo.notifications', order: 80, run: seedNotifications },
];

const extraSeeders: DemoSeeder[] = [];

/** Appends a demo seeder (ignored when one with the same name is already registered). */
export function registerDemoSeeder(seeder: DemoSeeder): void {
  if (CORE_DEMO_SEEDERS.some((s) => s.name === seeder.name) || extraSeeders.some((s) => s.name === seeder.name)) return;
  extraSeeders.push(seeder);
}

/** Every registered seeder in run order. */
export function demoSeeders(): DemoSeeder[] {
  return orderSeeders([...CORE_DEMO_SEEDERS, ...extraSeeders]);
}

/**
 * Loads `modules/<module>/seed/demo.{ts,js}` files and registers their `demoSeeders` (or `demoSeeder`).
 * Returns the module names that contributed.
 */
export function discoverModuleDemoSeeders(modulesDir = resolve(__dirname, '../../../modules')): string[] {
  if (!existsSync(modulesDir)) return [];
  const ext = extname(__filename) === '.ts' ? '.ts' : '.js';
  const found: string[] = [];
  for (const name of readdirSync(modulesDir).sort()) {
    const dir = join(modulesDir, name);
    if (!statSync(dir).isDirectory()) continue;
    const file = join(dir, 'seed', `demo${ext}`);
    if (!existsSync(file)) continue;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as { demoSeeders?: DemoSeeder[]; demoSeeder?: DemoSeeder; default?: DemoSeeder | DemoSeeder[] };
    const list = mod.demoSeeders ?? (mod.demoSeeder ? [mod.demoSeeder] : mod.default ? ([] as DemoSeeder[]).concat(mod.default) : []);
    for (const s of list) registerDemoSeeder(s);
    if (list.length) found.push(name);
  }
  return found;
}

export interface SeedDemoOptions {
  /** Environment checked by the production guard and read for DEMO_PASSWORD / DEMO_TOTP_SEED. */
  env?: EnvLike;
  log?: SeedLogger;
  /** Load module seeders by convention (default true). */
  discover?: boolean;
  /** Run only these seeder names (all when omitted). */
  only?: string[];
}

/**
 * Runs every demo seeder in one system-scope transaction (all or nothing). Requires the reference seed
 * (system roles). Throws DevToolRefusedError in production before touching the database.
 */
export async function seedDemo(db: DbService, options: SeedDemoOptions = {}): Promise<void> {
  const env = options.env ?? process.env;
  const log = options.log ?? silentLogger;
  assertDemoAllowed('The demo seed', env);
  const password = demoPassword(env);
  if (options.discover !== false) {
    const modules = discoverModuleDemoSeeders();
    if (modules.length) log(`Module demo seeders: ${modules.join(', ')}`);
  }
  const seeders = demoSeeders().filter((s) => !options.only || options.only.includes(s.name));
  await db.systemTx(async (tx) => {
    const ctx = createDemoContext(tx, env, log, password);
    for (const seeder of seeders) {
      log(`- ${seeder.name}`);
      await seeder.run(ctx);
    }
  });
}
