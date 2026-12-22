/**
 * Estimate test helpers: a job with the inputs the C20 estimate reads (site state and postcode,
 * installation date, PV capacity, deeming period, battery usable capacity and a battery line whose
 * snapshot carries the supported configuration). The BRD worked example values are a test fixture only.
 */
import { randomUUID } from 'node:crypto';
import { desc, eq, sql } from 'drizzle-orm';
import { jobEquipment, jobs, productVersions } from '../../src/database/schema';
import { insertCustomer, insertSite } from './customers';
import type { TestApp } from './test-app';

let seq = 0;

export interface EstimateJobOptions {
  jobType?: 'PV' | 'PVB';
  installationDate?: string | null;
  dcKw?: string | null;
  batteryUsableKwh?: string | null;
  deemingPeriodYears?: number | null;
  state?: 'NSW' | 'VIC' | 'QLD' | 'SA' | 'WA' | 'TAS' | 'NT' | 'ACT';
  postcode?: string;
  /** Battery catalogue product for the battery line (PVB). */
  batteryProductId?: string;
  batteryConfiguration?: string;
}

export async function createEstimateJob(t: TestApp, companyId: string, options: EstimateJobOptions = {}): Promise<{ jobId: string; jobNumber: string }> {
  const customer = await insertCustomer(t, companyId);
  const site = await insertSite(t, companyId, customer.id, { state: options.state ?? 'VIC', postcode: options.postcode ?? '3186', streetNumber: String(100 + ++seq) });
  const jobId = randomUUID();
  const n = 8600 + seq;
  const jobNumber = `SL-${n}`;
  const jobType = options.jobType ?? 'PVB';
  await t.db.systemTx(async (tx) => {
    await tx.insert(jobs).values({
      id: jobId,
      companyId,
      jobNumber,
      jobSequenceNo: n,
      jobType,
      name: `Estimate test ${n}`,
      customerId: customer.id,
      siteId: site.id,
      installationDate: options.installationDate === undefined ? '2026-12-17' : options.installationDate,
      dcKw: options.dcKw === undefined ? '11' : options.dcKw,
      panelCount: 25,
      deemingPeriodMode: 'specified',
      deemingPeriodYears: options.deemingPeriodYears === undefined ? 5 : options.deemingPeriodYears,
      batteryUsableKwh: jobType === 'PVB' ? (options.batteryUsableKwh === undefined ? '30' : options.batteryUsableKwh) : null,
    });
    if (jobType === 'PVB' && options.batteryProductId) {
      const [version] = await tx
        .select({ id: productVersions.id })
        .from(productVersions)
        .where(eq(productVersions.productId, options.batteryProductId))
        .orderBy(desc(productVersions.versionNo))
        .limit(1);
      await tx.insert(jobEquipment).values({
        companyId,
        jobId,
        lineNo: 1,
        category: 'battery',
        productId: options.batteryProductId,
        productVersionId: version!.id,
        snapshot: { supportedConfiguration: options.batteryConfiguration ?? 'ac_coupled' } as never,
        quantity: 1,
      });
    }
  });
  return { jobId, jobNumber };
}

/** Simulates the jobs module's material-change handling on a draft (estimate flagged out of date). */
export async function markEstimateInvalidated(t: TestApp, jobId: string, set: Partial<typeof jobs.$inferInsert> = {}): Promise<void> {
  await t.db.systemTx((tx) =>
    tx
      .update(jobs)
      .set({ ...set, estimateStatus: 'invalidated', estimatedStcs: null, estimatedPvStcs: null, estimatedBatteryStcs: null, estimateUpdatedAt: sql`now()` })
      .where(eq(jobs.id, jobId)),
  );
}
