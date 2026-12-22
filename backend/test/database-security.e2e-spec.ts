/**
 * Database-level isolation and integrity safeguards (BRD p13-p15).
 * Runs against in-memory PGlite with the real migrations, so the SQL policies,
 * triggers and the solara_app role are exercised exactly as deployed.
 */
import 'reflect-metadata';
import { sql } from 'drizzle-orm';
import { RequestContext } from '../src/common/context/request-context';
import { overrideConfig } from '../src/config/env';
import { DbService } from '../src/database/db.service';
import { runMigrations } from '../src/database/migrate';
import { rowsOf } from '../src/database/rows';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const rows = (r: unknown) => rowsOf(r);
const pgMessage = (e: unknown): string => {
  const err = e as { cause?: { message?: string }; message?: string };
  return err.cause?.message ?? err.message ?? String(e);
};
/** Awaits a promise that must reject with a database error matching pattern. */
async function expectDbError(p: Promise<unknown>, pattern: RegExp): Promise<void> {
  let error: unknown;
  try {
    await p;
  } catch (e) {
    error = e;
  }
  expect(error).toBeDefined();
  expect(pgMessage(error)).toMatch(pattern);
}

describe('database security (RLS, append-only, app role)', () => {
  let db: DbService;

  beforeAll(async () => {
    overrideConfig({ DATABASE_URL: 'pglite://memory' });
    db = new DbService();
    await runMigrations(db);
    const raw = await db.raw();
    await raw.execute(
      sql`insert into companies (id, code, legal_name, trading_name, status, timezone) values (${A}, 'SUN', 'Sun Pty Ltd', 'SunCo', 'active', 'Australia/Melbourne'), (${B}, 'BRT', 'Bright Pty Ltd', 'Bright', 'active', 'Australia/Sydney')`,
    );
  });

  afterAll(async () => {
    await db.onModuleDestroy();
  });

  it('runs scoped transactions as the non-privileged application role', async () => {
    const r = rows(await db.tenantTx(A, (tx) => tx.execute(sql`select current_user as u`)));
    expect(r[0].u).toBe('solara_app');
  });

  it('shows a tenant only its own company', async () => {
    const r = rows(await db.tenantTx(A, (tx) => tx.execute(sql`select id from companies`)));
    expect(r.map((x) => x.id)).toEqual([A]);
  });

  it('lets platform scope see every company', async () => {
    const actor = {
      userId: '77777777-7777-4777-8777-777777777777',
      sessionId: 'session-1',
      surface: 'platform' as const,
      email: 'ops@solara.example',
      name: 'Platform operator',
      permissions: new Map(),
    };
    const r = rows(await RequestContext.run({ actor }, () => db.platformTx((tx) => tx.execute(sql`select code from companies order by code`))));
    expect(r.map((x) => x.code)).toEqual(['BRT', 'SUN']);
  });

  it('cannot update another tenant', async () => {
    const r = rows(await db.tenantTx(A, (tx) => tx.execute(sql`update companies set trading_name = 'x' where id = ${B} returning id`)));
    expect(r).toHaveLength(0);
  });

  it('rejects tenant writes to platform master data', async () => {
    await expectDbError(
      db.tenantTx(A, (tx) => tx.execute(sql`insert into companies (code, legal_name, trading_name, status, timezone) values ('ZZZ', 'Z', 'Z', 'active', 'Australia/Melbourne')`)),
      /row-level security/,
    );
  });

  it('fails closed when no tenant context is set', async () => {
    const raw = await db.raw();
    const r = await raw.transaction(async (tx) => {
      await tx.execute(sql`select set_config('role', 'solara_app', true)`);
      return rows(await tx.execute(sql`select id from companies`));
    });
    expect(r).toHaveLength(0);
  });

  it('keeps audit logs append-only', async () => {
    await db.systemTx((tx) =>
      tx.execute(sql`insert into audit_logs (company_id, actor_type, action, entity_type, entity_id) values (${A}, 'system', 'test.action', 'company', ${A})`),
    );
    await expectDbError(db.systemTx((tx) => tx.execute(sql`update audit_logs set action = 'tampered'`)), /append-only/);
    await expectDbError(db.systemTx((tx) => tx.execute(sql`delete from audit_logs`)), /append-only/);
  });

  it('hides another tenant’s audit entries', async () => {
    await db.systemTx((tx) =>
      tx.execute(sql`insert into audit_logs (company_id, actor_type, action, entity_type, entity_id) values (${B}, 'system', 'other.action', 'company', ${B})`),
    );
    const r = rows(await db.tenantTx(A, (tx) => tx.execute(sql`select company_id from audit_logs`)));
    expect(r.every((x) => x.company_id === A)).toBe(true);
  });

  it('shows a tenant only the user identities of its own members', async () => {
    const u1 = '33333333-3333-4333-8333-333333333333';
    const u2 = '44444444-4444-4444-8444-444444444444';
    // Identity fixtures are written in system scope (the tenant guards fail closed for unscoped sessions).
    await db.systemTx(async (tx) => {
      await tx.execute(sql`insert into users (id, email, first_name, last_name, status) values (${u1}, 'ava@sunco.example', 'Ava', 'Nguyen', 'active'), (${u2}, 'ben@bright.example', 'Ben', 'Ross', 'active')`);
      await tx.execute(sql`insert into memberships (company_id, user_id, status) values (${A}, ${u1}, 'active'), (${B}, ${u2}, 'active')`);
    });
    const visible = rows(await db.tenantTx(A, (tx) => tx.execute(sql`select email from users order by email`)));
    expect(visible.map((x) => x.email)).toEqual(['ava@sunco.example']);
    // Invitation lookups learn only whether an identity exists, never its row.
    const found = rows(await db.tenantTx(A, (tx) => tx.execute(sql`select find_user_id_by_email(${'BEN@bright.example'}) as id`)));
    expect(found[0].id).toBe(u2);
    const updated = rows(await db.tenantTx(A, (tx) => tx.execute(sql`update users set first_name = 'X' where id = ${u2} returning id`)));
    expect(updated).toHaveLength(0);
  });

  it('blocks a cross-tenant scope inside an open tenant transaction', async () => {
    await expect(db.tenantTx(A, () => db.tenantTx(B, async () => 1))).rejects.toMatchObject({ code: 'CROSS_TENANT' });
  });
});
