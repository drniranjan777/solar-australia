/**
 * Billing fixtures for e2e suites (wave 3c): an approved job with a verified estimate (as the jobs,
 * review and estimates modules leave it), a company on an active plan with optional credit price and
 * included units, the invoice issuer setting, and a changed job revision for delta billing.
 */
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { companySubscriptions, jobs, plans, planVersions, stcEstimates } from '../../src/database/schema';
import { seedJob } from './dashboard';
import { addDays, platformToday, subscribe, type TestPlan } from './plans';
import { setPlatformSetting } from './auth';
import type { TestApp } from './test-app';

export const TEST_ISSUER = {
  name: 'Solara Platform Pty Ltd',
  abn: '51824753556',
  address: '1 Test Street, Melbourne VIC 3000',
  email: 'billing@example.test',
  phone: null,
  footer: 'Test receipts. Platform service fees only.',
};

export async function configureInvoiceIssuer(t: TestApp, value: typeof TEST_ISSUER | null = TEST_ISSUER): Promise<void> {
  await setPlatformSetting(t, 'billing.invoiceIssuer', value);
}

export interface BillingPlanOptions {
  pvRateCents?: number;
  batteryRateCents?: number;
  creditUnitPriceCents?: number | null;
  creditExpiryMonths?: number | null;
  includedUnits?: number;
  overageAllowed?: boolean;
  userLimit?: number;
}

/** Active plan version (with optional credit price) and an active subscription of the company on it. */
export async function subscribeToBillingPlan(t: TestApp, companyId: string, options: BillingPlanOptions = {}): Promise<{ plan: TestPlan; subscriptionId: string }> {
  const planId = randomUUID();
  const versionId = randomUUID();
  const name = `Billing ${planId.slice(0, 6)}`;
  await t.db.systemTx(async (tx) => {
    await tx.insert(plans).values({ id: planId, code: `b_${planId.slice(0, 8)}`, name, status: 'active', sortOrder: 600 });
    await tx.insert(planVersions).values({
      id: versionId,
      planId,
      versionNo: 1,
      status: 'active',
      name,
      userLimit: options.userLimit ?? 25,
      pvRateCents: options.pvRateCents ?? 40,
      batteryRateCents: options.batteryRateCents ?? 40,
      creditUnitPriceCents: options.creditUnitPriceCents === undefined ? 40 : options.creditUnitPriceCents,
      creditExpiryMonths: options.creditExpiryMonths ?? null,
      includedUnits: options.includedUnits ?? 0,
      overageAllowed: options.overageAllowed ?? true,
      effectiveFrom: addDays(platformToday(), -30),
      changeNote: 'Billing test pricing.',
      publishedAt: new Date(),
      activatedAt: new Date(),
    });
  });
  const plan: TestPlan = { planId, versionId, name };
  const subscriptionId = await subscribe(t, companyId, plan);
  if (options.includedUnits) {
    await t.db.systemTx((tx) => tx.update(companySubscriptions).set({ unitsAllowance: options.includedUnits! }).where(eq(companySubscriptions.id, subscriptionId)));
  }
  return { plan, subscriptionId };
}

let snapshot = 0;

/** Inserts a verified current estimate for the job's material version and points the job at it. */
export async function setVerifiedEstimate(t: TestApp, companyId: string, jobId: string, pv: number, battery: number, options: { basis?: 'verified_rule' | 'example_only' } = {}): Promise<string> {
  const id = randomUUID();
  await t.db.systemTx(async (tx) => {
    const [job] = await tx.select({ materialVersion: jobs.materialVersion }).from(jobs).where(eq(jobs.id, jobId));
    await tx.update(stcEstimates).set({ status: 'superseded', supersededAt: new Date() }).where(and(eq(stcEstimates.jobId, jobId), eq(stcEstimates.status, 'current')));
    await tx.insert(stcEstimates).values({
      id,
      companyId,
      jobId,
      jobVersion: job.materialVersion,
      kind: 'job',
      status: 'current',
      basis: options.basis ?? 'verified_rule',
      snapshotNo: 1000 + ++snapshot,
      inputs: {},
      pvStcs: pv,
      batteryStcs: battery,
      totalStcs: pv + battery,
    });
    await tx.update(jobs).set({ currentEstimateId: id }).where(eq(jobs.id, jobId));
  });
  return id;
}

/** An approved PVB job (material version 1) with a verified estimate of pv + battery STCs. */
export async function createApprovedJob(
  t: TestApp,
  companyId: string,
  actorUserId: string,
  options: { pv?: number; battery?: number; basis?: 'verified_rule' | 'example_only' } = {},
): Promise<{ jobId: string; jobNumber: string }> {
  const job = await seedJob(t, companyId, actorUserId, { status: 'approved', jobType: 'PVB' });
  await setVerifiedEstimate(t, companyId, job.id, options.pv ?? 65, options.battery ?? 154, { basis: options.basis });
  return { jobId: job.id, jobNumber: job.jobNumber };
}

/** Simulates a material change re-approved as the next revision, with a new verified estimate. */
export async function reapproveWithUnits(t: TestApp, companyId: string, jobId: string, pv: number, battery: number): Promise<void> {
  await t.db.systemTx((tx) =>
    tx
      .update(jobs)
      .set({ materialVersion: sql`${jobs.materialVersion} + 1`, approvedMaterialVersion: sql`${jobs.materialVersion} + 1` })
      .where(eq(jobs.id, jobId)),
  );
  await setVerifiedEstimate(t, companyId, jobId, pv, battery);
}
