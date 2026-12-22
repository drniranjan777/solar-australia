/**
 * Seed framework: reference + demo seeds against in-memory PGlite with every migration (and therefore every
 * security trigger) applied. Covers idempotency (two full runs leave identical row counts), expected
 * volumes, a usable demo company admin (password + TOTP), the illustrative STC fixtures and the production
 * guards.
 */
import 'reflect-metadata';
import { sql } from 'drizzle-orm';
import { overrideConfig } from '../src/config/env';
import { decryptSecret, verifyPassword } from '../src/common/utils/crypto';
import { verifyTotp } from '../src/common/utils/totp';
import { DbService } from '../src/database/db.service';
import { runMigrations } from '../src/database/migrate';
import { rowsOf } from '../src/database/rows';
import { seedReference } from '../src/database/seed/reference';
import { demoSeeders, registerDemoSeeder, seedDemo } from '../src/database/seed/demo';
import { currentOtp, DEFAULT_DEMO_PASSWORD, demoTotpSecret } from '../src/database/seed/demo/credentials';
import { DEMO_COMPANIES, DEMO_PLATFORM_USERS, syntheticAbn } from '../src/database/seed/demo/data';
import { assertDemoAllowed, assertResetAllowed, DevToolRefusedError, isDemoAllowed } from '../src/database/seed/demo/guard';
import { BRD_WORKED_EXAMPLE, DEMO_RULE_VERSIONS } from '../src/database/seed/demo/stc-data';
import { isValidAbn } from '../src/common/validation/au';

const DEV_ENV = { NODE_ENV: 'test', APP_ENV: 'test' };

const COUNTED_TABLES = [
  'job_types',
  'message_templates',
  'message_template_versions',
  'notification_rules',
  'declaration_templates',
  'task_library_items',
  'task_templates',
  'template_versions',
  'task_definitions',
  'task_dependencies',
  'task_assignment_groups',
  'users',
  'mfa_enrolments',
  'platform_memberships',
  'companies',
  'company_status_history',
  'company_partners',
  'memberships',
  'membership_roles',
  'credentials',
  'plans',
  'plan_versions',
  'company_subscriptions',
  'customers',
  'sites',
  'site_pin_history',
  'products',
  'product_versions',
  'product_verifications',
  'stc_reference_sources',
  'stc_rule_sets',
  'stc_rule_versions',
  'stc_rule_test_cases',
  'master_approvals',
  'company_credit_balances',
  'credit_ledger_entries',
  'credit_adjustments',
  'notifications',
] as const;

async function counts(db: DbService): Promise<Record<string, number>> {
  return db.systemTx(async (tx) => {
    const out: Record<string, number> = {};
    for (const table of COUNTED_TABLES) {
      const rows = rowsOf<{ n: number }>(await tx.execute(sql.raw(`select count(*)::int as n from ${table}`)));
      out[table] = Number(rows[0].n);
    }
    return out;
  });
}

async function query<T>(db: DbService, q: ReturnType<typeof sql>): Promise<T[]> {
  return db.systemTx(async (tx) => rowsOf<T>(await tx.execute(q)));
}

describe('Seed data (reference + demo)', () => {
  let db: DbService;
  let firstRun: Record<string, number>;

  beforeAll(async () => {
    overrideConfig({ NODE_ENV: 'test', APP_ENV: 'test', DATABASE_URL: 'pglite://memory', LOG_LEVEL: 'error' });
    db = new DbService();
    await runMigrations(db);
    await seedReference(db);
    await seedDemo(db, { env: DEV_ENV, discover: false });
    firstRun = await counts(db);
  });

  afterAll(async () => {
    await db.onModuleDestroy();
  });

  it('is idempotent: a second reference + demo run changes no row counts', async () => {
    await seedReference(db);
    await seedDemo(db, { env: DEV_ENV, discover: false });
    expect(await counts(db)).toEqual(firstRun);
  });

  it('creates the expected volumes', () => {
    const people = DEMO_PLATFORM_USERS.length + DEMO_COMPANIES.reduce((n, c) => n + c.members.length, 0);
    expect(firstRun).toMatchObject({
      job_types: 5,
      message_templates: 40,
      message_template_versions: 40,
      notification_rules: 32,
      declaration_templates: 4,
      task_library_items: 25,
      task_templates: 2,
      template_versions: 2,
      task_definitions: 46,
      users: people,
      mfa_enrolments: people,
      platform_memberships: 3,
      companies: 7,
      memberships: 15,
      membership_roles: 15,
      credentials: 8,
      plans: 4,
      plan_versions: 6,
      company_subscriptions: 6,
      customers: 6,
      sites: 6,
      site_pin_history: 1,
      products: 9,
      product_versions: 11,
      product_verifications: 6,
      stc_rule_sets: 2,
      stc_rule_versions: 2,
      stc_rule_test_cases: 2,
      master_approvals: 2,
      company_credit_balances: 7,
      credit_ledger_entries: 4,
      credit_adjustments: 2,
      notifications: 6,
    });
    expect(people).toBe(18);
  });

  it('seeds a usable demo company admin (Nina Patel, Bayline Solar) with the shared password and a deterministic TOTP', async () => {
    const [nina] = await query<{ user_id: string; password_hash: string; status: string; secret_enc: string; role: string; company_status: string; primary_admin: boolean }>(
      db,
      sql`select u.id as user_id, u.password_hash, m.status, e.secret_enc, r.code as role, c.status as company_status,
                 (c.primary_admin_user_id = u.id) as primary_admin
            from users u
            join memberships m on m.user_id = u.id
            join companies c on c.id = m.company_id and c.code = 'AU-042'
            join membership_roles mr on mr.membership_id = m.id
            join roles r on r.id = mr.role_id
            join mfa_enrolments e on e.user_id = u.id and e.status = 'active'
           where u.email = 'nina@example.test'`,
    );
    expect(nina).toMatchObject({ status: 'active', role: 'company_admin', company_status: 'active', primary_admin: true });
    expect(await verifyPassword(DEFAULT_DEMO_PASSWORD, nina.password_hash)).toBe(true);
    const secret = decryptSecret(nina.secret_enc);
    expect(secret).toBe(demoTotpSecret('nina@example.test', DEV_ENV));
    const { code } = currentOtp(secret);
    expect(verifyTotp(secret, code)).not.toBeNull();
  });

  it('seeds the platform team with their roles', async () => {
    const rows = await query<{ email: string; role: string }>(
      db,
      sql`select u.email, r.code as role from platform_memberships pm join users u on u.id = pm.user_id join roles r on r.id = pm.role_id where pm.status = 'active' order by u.email`,
    );
    expect(rows).toEqual([
      { email: 'ava@example.test', role: 'platform_owner' },
      { email: 'morgan@example.test', role: 'platform_compliance' },
      { email: 'rory@example.test', role: 'platform_finance' },
    ]);
  });

  it('keeps credit balances consistent with the ledger (Bayline Solar: 80 available)', async () => {
    const rows = await query<{ code: string; available_units: number; ledger: number }>(
      db,
      sql`select c.code, b.available_units, coalesce((select sum(l.available_delta) from credit_ledger_entries l where l.company_id = c.id), 0)::int as ledger
            from companies c join company_credit_balances b on b.company_id = c.id order by c.code`,
    );
    for (const r of rows) expect(Number(r.available_units)).toBe(Number(r.ledger));
    expect(Number(rows.find((r) => r.code === 'AU-042')!.available_units)).toBe(80);
    const adjustments = await query<{ reference: string; status: string }>(db, sql`select reference, status from credit_adjustments order by reference`);
    expect(adjustments).toEqual([
      { reference: 'CS-1799', status: 'approved' },
      { reference: 'CS-1834', status: 'pending' },
    ]);
  });

  it('stores plan rates in cents and one active version per plan', async () => {
    const rows = await query<{ code: string; version_no: number; status: string; pv_rate_cents: number | null }>(
      db,
      sql`select p.code, v.version_no, v.status, v.pv_rate_cents from plan_versions v join plans p on p.id = v.plan_id order by p.code, v.version_no`,
    );
    expect(rows.filter((r) => r.code === 'growth').map((r) => [r.version_no, r.status, r.pv_rate_cents])).toEqual([
      [2, 'archived', 45],
      [3, 'active', 40],
      [4, 'scheduled', 40],
    ]);
    expect(rows.find((r) => r.code === 'trial')).toMatchObject({ status: 'draft', pv_rate_cents: null });
  });

  it('publishes only illustrative STC rule versions whose parameters live in jsonb', async () => {
    const rows = await query<{ code: string; status: string; is_illustrative: boolean; parameters: unknown; verified_by: string; created_by: string }>(
      db,
      sql`select s.code, v.status, v.is_illustrative, v.parameters, v.verified_by, v.created_by from stc_rule_versions v join stc_rule_sets s on s.id = v.rule_set_id order by s.code`,
    );
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r).toMatchObject({ status: 'published', is_illustrative: true });
      expect(r.verified_by).not.toBe(r.created_by);
      expect(r.parameters).toBeTruthy();
    }
  });

  it('keeps jobs, evidence and signatures to the modules (none seeded)', async () => {
    for (const table of ['jobs', 'evidence_items', 'signatures']) {
      const exists = await query<{ t: string | null }>(db, sql`select to_regclass(${table})::text as t`);
      if (!exists[0].t) continue;
      const [row] = await query<{ n: number }>(db, sql.raw(`select count(*)::int as n from ${table}`));
      expect(Number(row.n)).toBe(0);
    }
  });

  it('runs appended module seeders after the core seeders', async () => {
    const seen: string[] = [];
    registerDemoSeeder({ name: 'test.module-demo', run: async (ctx) => void seen.push(await ctx.companyId('AU-042')) });
    expect(demoSeeders().map((s) => s.name).at(-1)).toBe('test.module-demo');
    await seedDemo(db, { env: DEV_ENV, discover: false, only: ['test.module-demo'] });
    expect(seen).toHaveLength(1);
  });

  describe('production guard', () => {
    it('refuses the demo seed in production and writes nothing', async () => {
      const before = await counts(db);
      await expect(seedDemo(db, { env: { NODE_ENV: 'production' }, discover: false })).rejects.toBeInstanceOf(DevToolRefusedError);
      await expect(seedDemo(db, { env: { NODE_ENV: 'development', APP_ENV: 'production' }, discover: false })).rejects.toBeInstanceOf(DevToolRefusedError);
      expect(await counts(db)).toEqual(before);
    });

    it('allows development, test and staging; db:reset only development and test', () => {
      expect(isDemoAllowed({ NODE_ENV: 'development' })).toBe(true);
      expect(isDemoAllowed({ NODE_ENV: 'production', APP_ENV: 'staging' })).toBe(true);
      expect(isDemoAllowed({ NODE_ENV: 'production' })).toBe(false);
      expect(() => assertDemoAllowed('dev:otp', { NODE_ENV: 'production' })).toThrow(DevToolRefusedError);
      expect(() => assertResetAllowed({ NODE_ENV: 'development' })).not.toThrow();
      expect(() => assertResetAllowed({ NODE_ENV: 'production', APP_ENV: 'staging' })).toThrow(DevToolRefusedError);
      expect(() => assertResetAllowed({ NODE_ENV: 'development', APP_ENV: 'staging' })).toThrow(DevToolRefusedError);
    });

    it('refuses staging with the public default demo password or TOTP seed', async () => {
      const staging = { NODE_ENV: 'production', APP_ENV: 'staging' };
      const own = { DEMO_PASSWORD: 'Staging-Only-Pass-4821!', DEMO_TOTP_SEED: 'staging-seed-7f3a' };
      expect(() => assertDemoAllowed('The demo seed', staging)).toThrow(/DEMO_PASSWORD and DEMO_TOTP_SEED/);
      expect(() => assertDemoAllowed('The demo seed', { ...staging, DEMO_PASSWORD: own.DEMO_PASSWORD })).toThrow(/DEMO_TOTP_SEED/);
      expect(() => assertDemoAllowed('The demo seed', { ...staging, ...own, DEMO_PASSWORD: 'Solara-Demo-2026!' })).toThrow(/DEMO_PASSWORD/);
      expect(() => assertDemoAllowed('dev:otp', { APP_ENV: 'staging', ...own })).not.toThrow();
      expect(() => assertDemoAllowed('dev:otp', { NODE_ENV: 'development' })).not.toThrow();
      const before = await counts(db);
      await expect(seedDemo(db, { env: staging, discover: false })).rejects.toBeInstanceOf(DevToolRefusedError);
      expect(await counts(db)).toEqual(before);
    });
  });
});

describe('Demo fixtures', () => {
  it('generates checksum-valid synthetic ABNs', () => {
    for (const c of DEMO_COMPANIES) {
      const abn = syntheticAbn(c.abnSuffix);
      expect(abn.endsWith(c.abnSuffix)).toBe(true);
      expect(isValidAbn(abn)).toBe(true);
    }
  });

  it('illustrative parameters reproduce the BRD worked example (65 + 154 = 219 STCs, A$8,103, A$87.60 fee)', () => {
    // Independent re-computation of the seeded parameters (exact decimal arithmetic in integer ten-thousandths).
    const pv = DEMO_RULE_VERSIONS.find((v) => v.ruleSetCode === 'PV')!.parameters;
    const zone = pv.postcodeZones!.find((z) => z.postcodeFrom <= BRD_WORKED_EXAMPLE.postcode && z.postcodeTo >= BRD_WORKED_EXAMPLE.postcode)!.zone;
    const rating = pv.zoneRatings!.find((r) => r.zone === zone)!.rating;
    const years = pv.deemingPeriods!.find((d) => d.installedFrom <= BRD_WORKED_EXAMPLE.installationDate && (d.installedTo ?? '9999') >= BRD_WORKED_EXAMPLE.installationDate)!.years;
    const toUnits = (s: string) => Math.round(Number(s) * 10_000);
    const pvStcs = Math.floor((Number(BRD_WORKED_EXAMPLE.pvCapacityKw) * toUnits(rating) * years) / 10_000);
    expect(pvStcs).toBe(BRD_WORKED_EXAMPLE.pvStcs);

    const battery = DEMO_RULE_VERSIONS.find((v) => v.ruleSetCode === 'BATTERY')!.parameters;
    const usable = toUnits(BRD_WORKED_EXAMPLE.batteryUsableKwh);
    let effective = 0; // ten-thousandths of kWh × ten-thousandths of share
    for (const band of battery.capacityBands!) {
      const lower = toUnits(band.lowerKwh);
      const upper = toUnits(band.upperKwh!);
      const inBand = Math.max(0, Math.min(usable, upper) - lower);
      effective += inBand * toUnits(band.factorShare);
    }
    const factor = toUnits(battery.dateBands![0].factor);
    const batteryStcs = Math.floor((effective * factor) / 10_000 ** 3);
    expect(batteryStcs).toBe(BRD_WORKED_EXAMPLE.batteryStcs);

    const total = pvStcs + batteryStcs;
    expect(total).toBe(BRD_WORKED_EXAMPLE.totalStcs);
    expect(total * BRD_WORKED_EXAMPLE.referenceValueCents).toBe(BRD_WORKED_EXAMPLE.totalValueCents);
    expect(total * BRD_WORKED_EXAMPLE.serviceFeeRateCents).toBe(BRD_WORKED_EXAMPLE.serviceFeeCents);
    expect(BRD_WORKED_EXAMPLE.installationPriceCents - BRD_WORKED_EXAMPLE.totalValueCents).toBe(BRD_WORKED_EXAMPLE.customerBalanceCents);
  });

  it('derives a stable TOTP secret per email and honours DEMO_TOTP_SEED', () => {
    const a = demoTotpSecret('Nina@Example.test', {});
    expect(a).toBe(demoTotpSecret('nina@example.test', {}));
    expect(a).not.toBe(demoTotpSecret('leo@example.test', {}));
    expect(demoTotpSecret('nina@example.test', { DEMO_TOTP_SEED: 'other' })).not.toBe(a);
  });
});
