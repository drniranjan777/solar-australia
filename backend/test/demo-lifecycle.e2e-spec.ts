/**
 * Full demo seed with module seeders (jobs lifecycle, billing, catalogue licence): the Company Admin of
 * Bayline Solar gets a job in progress, one ready for approval and one approved, each complete job with
 * accepted evidence and serials, signed declarations, reviewed documents and a current estimate; a paid
 * credit purchase whose receipt is queued for the billing worker; and a second run changes nothing.
 */
import 'reflect-metadata';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { overrideConfig } from '../src/config/env';
import { DbService } from '../src/database/db.service';
import { runMigrations } from '../src/database/migrate';
import { rowsOf } from '../src/database/rows';
import { seedReference } from '../src/database/seed/reference';
import { seedDemo } from '../src/database/seed/demo';

const DEV_ENV = { NODE_ENV: 'test', APP_ENV: 'test' };

describe('demo seed with module seeders (Company Admin populated)', () => {
  let db: DbService;
  let storageDir: string;
  const q = async <T>(query: ReturnType<typeof sql>) => db.systemTx(async (tx) => rowsOf<T>(await tx.execute(query)));

  beforeAll(async () => {
    storageDir = mkdtempSync(join(tmpdir(), 'solara-demo-'));
    overrideConfig({ NODE_ENV: 'test', APP_ENV: 'test', DATABASE_URL: 'pglite://memory', LOG_LEVEL: 'error', STORAGE_LOCAL_DIR: storageDir });
    db = new DbService();
    await runMigrations(db);
    await seedReference(db);
    await seedDemo(db, { env: DEV_ENV });
  });

  afterAll(async () => {
    await db?.onModuleDestroy();
    rmSync(storageDir, { recursive: true, force: true });
  });

  it('seeds Bayline jobs across statuses', async () => {
    const rows = await q<{ status: string; n: number }>(
      sql`select j.status, count(*)::int as n from jobs j join companies c on c.id = j.company_id where c.code = 'AU-042' group by j.status order by j.status`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]))).toEqual({ draft: 3, in_progress: 1, in_review: 1, approved: 1 });
  });

  it('gives the complete jobs accepted evidence, serials, signatures, documents and a current estimate', async () => {
    const rows = await q<{ status: string; open_tasks: number; assets: number; serials: number; signatures: number; docs: number; estimate: string; basis: string }>(sql`
      select j.status,
             (select count(*)::int from job_tasks t where t.job_id = j.id and t.applicability = 'required' and t.status <> 'accepted') as open_tasks,
             (select count(*)::int from evidence_assets a where a.job_id = j.id and a.review_status = 'accepted') as assets,
             (select count(*)::int from serial_records s where s.job_id = j.id and s.status = 'accepted') as serials,
             (select count(*)::int from signatures s where s.job_id = j.id) as signatures,
             (select count(*)::int from job_documents d where d.job_id = j.id and d.review_status = 'accepted' and d.scan_status = 'clean') as docs,
             j.estimate_status as estimate,
             (select e.basis from stc_estimates e where e.id = j.current_estimate_id) as basis
        from jobs j where j.status in ('in_review', 'approved') order by j.status`);
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(Number(r.open_tasks)).toBe(0);
      expect(Number(r.assets)).toBeGreaterThan(10);
      expect(Number(r.serials)).toBe(12); // one per panel slot required by the PV checklist
      expect(Number(r.signatures)).toBe(4);
      expect(Number(r.docs)).toBe(1); // COES (DOC-01); the STC form task is not required until company documents are configured
      expect(r).toMatchObject({ estimate: 'current', basis: 'manual_reconciliation' });
    }
  });

  it('records a paid credit purchase in the ledger and queues its receipt', async () => {
    const [p] = await q<{ number: string; status: string; units: number }>(sql`select number, status, units from credit_purchases`);
    expect(p).toMatchObject({ status: 'paid', units: 100 });
    const [b] = await q<{ available: number; ledger: number }>(sql`
      select b.available_units as available, (select sum(l.available_delta) from credit_ledger_entries l where l.company_id = c.id)::int as ledger
        from companies c join company_credit_balances b on b.company_id = c.id where c.code = 'AU-042'`);
    expect(Number(b.available)).toBe(180);
    expect(Number(b.ledger)).toBe(180);
    const [o] = await q<{ n: number }>(sql`select count(*)::int as n from outbox_events where topic = 'billing.invoice.issue'`);
    expect(Number(o.n)).toBe(1);
    const [l] = await q<{ n: number }>(sql`select count(*)::int as n from product_data_licences where status = 'active' and usage_rights`);
    expect(Number(l.n)).toBe(1);
  });

  it('is idempotent', async () => {
    const before = await q<{ jobs: number; payments: number; assets: number }>(
      sql`select (select count(*)::int from jobs) as jobs, (select count(*)::int from payments) as payments, (select count(*)::int from evidence_assets) as assets`,
    );
    await seedDemo(db, { env: DEV_ENV, discover: false });
    const after = await q<{ jobs: number; payments: number; assets: number }>(
      sql`select (select count(*)::int from jobs) as jobs, (select count(*)::int from payments) as payments, (select count(*)::int from evidence_assets) as assets`,
    );
    expect(after).toEqual(before);
  });
});
