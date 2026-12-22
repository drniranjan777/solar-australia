/**
 * Demo jobs of Bayline Solar (AU-042) for C02 / C03–C06 / C09: a partner and a retailer, and three
 * drafts at different wizard steps for seeded customers (Amelia Park at 18 Linden Road with a confirmed
 * pin, James Reid and Olivia Ford). Numbers come from the company's job number sequence like any job.
 * Assigned and later statuses are seeded by the assignment, field and review modules, which own those
 * transitions; ./demo-lifecycle.ts adds a job in progress, one ready for approval and one approved, with
 * their evidence, signatures, documents and estimates. Idempotent: skipped when the company already has jobs.
 */
import { and, eq, sql } from 'drizzle-orm';
import { companyPartners, customers, jobStateHistory, jobs, sites } from '../../../database/schema';
import { firstRow } from '../../../database/rows';
import type { DemoSeeder } from '../../../database/seed/demo';
import { readJobSettings } from '../../customers/settings';
import { lifecycleSeeder } from './demo-lifecycle';

const COMPANY = 'AU-042';
const CREATOR = 'nina@example.test';

const DRAFTS = [
  { firstName: 'Amelia', lastName: 'Park', name: 'Linden Road solar and battery', jobType: 'PVB' as const, reference: 'BL-2041', step: 'equipment' as const, daysAhead: 8 },
  { firstName: 'James', lastName: 'Reid', name: 'Hill Street solar', jobType: 'PV' as const, reference: 'BL-2042', step: 'site' as const, daysAhead: 14 },
  { firstName: 'Olivia', lastName: 'Ford', name: null, jobType: 'PV' as const, reference: null, step: 'customer' as const, daysAhead: null },
];

export const demoSeeders: DemoSeeder[] = [
  {
    name: 'jobs.drafts',
    order: 1100,
    run: async (ctx) => {
      const { tx } = ctx;
      const companyId = await ctx.companyId(COMPANY);
      const existing = firstRow(await tx.execute(sql`select 1 from jobs where company_id = ${companyId} limit 1`));
      if (existing) {
        ctx.log('  jobs: company already has jobs, skipped');
        return;
      }
      const userId = await ctx.userId(CREATOR);
      const membershipId = await ctx.membershipId(COMPANY, CREATOR);
      const partnerId = await partner(tx, companyId, 'partner', 'Harbour Energy Partners');
      const retailerId = await partner(tx, companyId, 'retailer', 'Southern Solar Retail');
      const settings = await readJobSettings(tx);
      await tx.execute(sql`insert into job_number_sequences (company_id, prefix, next_value) values (${companyId}, ${settings.defaultNumberPrefix}, ${settings.firstNumber}) on conflict (company_id) do nothing`);
      const today = new Date();
      let created = 0;
      for (const d of DRAFTS) {
        const [customer] = await tx
          .select({ id: customers.id })
          .from(customers)
          .where(and(eq(customers.companyId, companyId), eq(customers.firstName, d.firstName), eq(customers.lastName, d.lastName)))
          .limit(1);
        if (!customer) continue;
        const [site] = d.step === 'customer' ? [] : await tx.select({ id: sites.id }).from(sites).where(eq(sites.customerId, customer.id)).limit(1);
        const row = firstRow<{ n: number; prefix: string }>(
          await tx.execute(sql`update job_number_sequences set next_value = next_value + 1, updated_at = now() where company_id = ${companyId} returning next_value - 1 as n, prefix`),
        )!;
        const installationDate = d.daysAhead === null ? null : new Date(today.getTime() + d.daysAhead * 86_400_000).toISOString().slice(0, 10);
        const [job] = await tx
          .insert(jobs)
          .values({
            companyId,
            jobNumber: `${row.prefix}-${row.n}`,
            jobSequenceNo: row.n,
            jobType: d.jobType,
            name: d.name,
            reference: d.reference,
            customerId: customer.id,
            siteId: site?.id ?? null,
            partnerId: d.step === 'customer' ? null : partnerId,
            retailerId: d.step === 'customer' ? null : retailerId,
            accountManagerMembershipId: membershipId,
            installationDate,
            clientType: 'individual',
            gridConnection: d.step === 'customer' ? null : d.jobType === 'PVB' ? 'grid_with_storage' : 'grid_connected',
            wizardStep: d.step,
            createdBy: userId,
            updatedBy: userId,
          })
          .returning({ id: jobs.id });
        await tx.insert(jobStateHistory).values({ companyId, jobId: job!.id, fromStatus: null, toStatus: 'draft', materialVersion: 1, actorUserId: userId, actorMembershipId: membershipId });
        created++;
      }
      ctx.log(`  jobs: ${created} drafts`);
    },
  },
  lifecycleSeeder,
];

async function partner(tx: Parameters<DemoSeeder['run']>[0]['tx'], companyId: string, kind: 'partner' | 'retailer', name: string): Promise<string> {
  const [found] = await tx
    .select({ id: companyPartners.id })
    .from(companyPartners)
    .where(and(eq(companyPartners.companyId, companyId), eq(companyPartners.kind, kind), eq(companyPartners.name, name)))
    .limit(1);
  if (found) return found.id;
  const [row] = await tx.insert(companyPartners).values({ companyId, kind, name }).returning({ id: companyPartners.id });
  return row!.id;
}
