/**
 * Platform report fixtures: settled export charges priced by a rate version, failed attempts and
 * certificate estimates of unbilled jobs, inserted in system scope as billing and payments write them.
 */
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { billingEvents, jobs, payments, stcEstimates } from '../../src/database/schema';
import { createJob } from './ledger';
import type { TestPlan } from './plans';
import type { TestApp } from './test-app';

let seq = 0;
const unique = () => `${Date.now().toString(36).slice(-4)}${(++seq).toString(36)}`.toUpperCase();

export interface ChargedExport {
  jobId: string;
  billingEventId: string;
  paymentId: string;
}

/** A billing event paid by a captured card payment, both on the plan's rate version. */
export async function createChargedExport(
  t: TestApp,
  companyId: string,
  plan: TestPlan,
  options: { pvUnits?: number; batteryUnits?: number; amountCents?: number; paidAt?: Date; jobType?: 'PV' | 'PVB'; installationDate?: string } = {},
): Promise<ChargedExport> {
  const job = await createJob(t, companyId);
  const pv = options.pvUnits ?? 65;
  const battery = options.batteryUnits ?? 154;
  const units = pv + battery;
  const amountCents = options.amountCents ?? units * 40;
  const paidAt = options.paidAt ?? new Date();
  const jobType = options.jobType ?? 'PVB';
  const billingEventId = randomUUID();
  const paymentId = randomUUID();
  await t.db.systemTx(async (tx) => {
    await tx.update(jobs).set({ jobType, installationDate: options.installationDate ?? null }).where(eq(jobs.id, job.id));
    await tx.insert(billingEvents).values({
      id: billingEventId,
      companyId,
      jobId: job.id,
      jobVersion: 1,
      jobType,
      kind: 'export',
      status: 'open',
      pvUnits: pv,
      batteryUnits: battery,
      totalUnits: units,
      planVersionId: plan.versionId,
    });
    await tx.insert(payments).values({
      id: paymentId,
      reference: `TX-R${unique()}`,
      companyId,
      purpose: 'export_fee',
      billingEventId,
      jobId: job.id,
      planVersionId: plan.versionId,
      method: 'hosted',
      units,
      provider: 'sandbox',
      mode: 'sandbox',
      providerPaymentId: `pi_rpt_${unique().toLowerCase()}`,
      amountCents,
      status: 'succeeded',
      verifiedVia: 'webhook',
      confirmedAt: paidAt,
      idempotencyKey: `test:${paymentId}`,
    });
    await tx
      .update(billingEvents)
      .set({ status: 'paid', settlement: 'gateway', paidUnits: units, feeCents: amountCents, paidPaymentId: paymentId, paidAt })
      .where(eq(billingEvents.id, billingEventId));
  });
  return { jobId: job.id, billingEventId, paymentId };
}

/** A failed checkout whose billing event is still unpaid (needs investigation). */
export async function createFailedAttempt(t: TestApp, companyId: string, plan: TestPlan, amountCents = 2600): Promise<string> {
  const job = await createJob(t, companyId);
  const billingEventId = randomUUID();
  const paymentId = randomUUID();
  await t.db.systemTx(async (tx) => {
    await tx.insert(billingEvents).values({
      id: billingEventId,
      companyId,
      jobId: job.id,
      jobVersion: 1,
      jobType: 'PV',
      kind: 'export',
      status: 'failed',
      pvUnits: amountCents / 40,
      totalUnits: amountCents / 40,
      planVersionId: plan.versionId,
    });
    await tx.insert(payments).values({
      id: paymentId,
      reference: `TX-F${unique()}`,
      companyId,
      purpose: 'export_fee',
      billingEventId,
      jobId: job.id,
      planVersionId: plan.versionId,
      method: 'hosted',
      units: amountCents / 40,
      provider: 'sandbox',
      mode: 'sandbox',
      amountCents,
      status: 'failed',
      failureCategory: 'card_declined',
      failedAt: new Date(),
      idempotencyKey: `test:${paymentId}`,
    });
  });
  return paymentId;
}

/** A current certificate estimate of a job that has not been billed (counted as "Estimated (not billed)"). */
export async function createUnbilledEstimate(t: TestApp, companyId: string, units: number): Promise<string> {
  const job = await createJob(t, companyId);
  await t.db.systemTx((tx) =>
    tx.insert(stcEstimates).values({
      companyId,
      jobId: job.id,
      jobVersion: 1,
      snapshotNo: 1,
      kind: 'job',
      status: 'current',
      basis: 'verified_rule',
      inputs: {},
      pvStcs: units,
      batteryStcs: 0,
      totalStcs: units,
    }),
  );
  return job.id;
}
