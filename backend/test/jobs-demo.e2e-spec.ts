/**
 * Jobs demo seeder (src/modules/jobs/seed/demo.ts): drafts with numbers from the company sequence, a
 * partner and a retailer, and idempotent re-runs.
 */
import { eq } from 'drizzle-orm';
import { companyPartners, jobStateHistory, jobs } from '../src/database/schema';
import type { DemoSeedContext } from '../src/database/seed/demo';
import { AuthModule } from '../src/modules/auth/auth.module';
import { demoSeeders } from '../src/modules/jobs/seed/demo';
import { createCompanyWithAdmin } from './support/auth';
import { insertCustomer, insertSite } from './support/customers';
import { createTestApp, type TestApp } from './support/test-app';

describe('jobs demo seed', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule] });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('creates numbered drafts for the seeded customers, once', async () => {
    const { company, admin } = await createCompanyWithAdmin(t);
    for (const [firstName, lastName] of [['Amelia', 'Park'], ['James', 'Reid'], ['Olivia', 'Ford']]) {
      const c = await insertCustomer(t, company.id, { firstName, lastName });
      await insertSite(t, company.id, c.id);
    }
    const ctx = {
      companyId: async () => company.id,
      userId: async () => admin.userId,
      membershipId: async () => admin.membershipId,
      log: () => undefined,
    };
    const run = () => t.db.systemTx((tx) => demoSeeders[0]!.run({ ...ctx, tx } as unknown as DemoSeedContext));
    await run();
    await run();
    const rows = await t.db.systemTx((tx) => tx.select().from(jobs).where(eq(jobs.companyId, company.id)));
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.status === 'draft')).toBe(true);
    expect(rows.map((r) => r.jobSequenceNo).sort()).toEqual([rows[0]!.jobSequenceNo, rows[0]!.jobSequenceNo + 1, rows[0]!.jobSequenceNo + 2].sort());
    const history = await t.db.systemTx((tx) => tx.select().from(jobStateHistory).where(eq(jobStateHistory.companyId, company.id)));
    expect(history).toHaveLength(3);
    const partners = await t.db.systemTx((tx) => tx.select().from(companyPartners).where(eq(companyPartners.companyId, company.id)));
    expect(partners.map((p) => p.kind).sort()).toEqual(['partner', 'retailer']);
  });
});
