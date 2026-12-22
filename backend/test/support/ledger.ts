/**
 * Ledger fixtures for e2e suites: a job, a settled billing event with its card payment, a confirmed
 * refund and prepaid credits posted through LedgerService. Everything is inserted in system scope, as the
 * payment webhooks and workers would.
 */
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { billingEvents, jobs, payments, refunds } from '../../src/database/schema';
import { LedgerService, type PostedEntry } from '../../src/modules/ledger/ledger.service';
import type { TestApp } from './test-app';

let seq = 0;
const unique = () => `${Date.now().toString(36).slice(-4)}${(++seq).toString(36)}`.toUpperCase();

export async function createJob(t: TestApp, companyId: string): Promise<{ id: string; jobNumber: string }> {
  const id = randomUUID();
  const n = 5000 + ++seq;
  const jobNumber = `SL-${n}`;
  await t.db.systemTx((tx) => tx.insert(jobs).values({ id, companyId, jobNumber, jobSequenceNo: n, jobType: 'PVB' }));
  return { id, jobNumber };
}

export interface PaidExport {
  jobId: string;
  jobNumber: string;
  billingEventId: string;
  paymentId: string;
  paymentReference: string;
}

/** A billing event settled by a hosted card payment (units × rate, cents). */
export async function createPaidExport(t: TestApp, companyId: string, options: { units?: number; amountCents?: number; paidAt?: Date } = {}): Promise<PaidExport> {
  const job = await createJob(t, companyId);
  const units = options.units ?? 219;
  const amountCents = options.amountCents ?? units * 40;
  const paidAt = options.paidAt ?? new Date();
  const billingEventId = randomUUID();
  const paymentId = randomUUID();
  const paymentReference = `TX-${unique()}`;
  await t.db.systemTx(async (tx) => {
    await tx.insert(billingEvents).values({
      id: billingEventId,
      companyId,
      jobId: job.id,
      jobVersion: 1,
      jobType: 'PVB',
      kind: 'export',
      status: 'open',
      pvUnits: Math.min(65, units),
      batteryUnits: units - Math.min(65, units),
      totalUnits: units,
    });
    await tx.insert(payments).values({
      id: paymentId,
      reference: paymentReference,
      companyId,
      purpose: 'export_fee',
      billingEventId,
      jobId: job.id,
      method: 'hosted',
      units,
      provider: 'sandbox',
      mode: 'sandbox',
      providerPaymentId: `pi_${unique().toLowerCase()}`,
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
  return { jobId: job.id, jobNumber: job.jobNumber, billingEventId, paymentId, paymentReference };
}

/** An open billing event (for credit reservations). */
export async function createOpenBillingEvent(t: TestApp, companyId: string, units = 40): Promise<{ billingEventId: string; jobId: string }> {
  const job = await createJob(t, companyId);
  const billingEventId = randomUUID();
  await t.db.systemTx((tx) =>
    tx.insert(billingEvents).values({ id: billingEventId, companyId, jobId: job.id, jobVersion: 1, jobType: 'PVB', kind: 'export', status: 'open', pvUnits: units, totalUnits: units }),
  );
  return { billingEventId, jobId: job.id };
}

/** A confirmed refund of part of a payment. */
export async function createConfirmedRefund(
  t: TestApp,
  companyId: string,
  paymentId: string,
  people: { requestedBy: string; approverId: string },
  options: { units?: number; amountCents?: number } = {},
): Promise<{ id: string; transactionReference: string }> {
  const id = randomUUID();
  const transactionReference = `RF-${unique()}`;
  const now = new Date();
  await t.db.systemTx((tx) =>
    tx.insert(refunds).values({
      id,
      reference: `CS-${unique()}`,
      paymentId,
      companyId,
      amountCents: options.amountCents ?? 4200,
      unitsConcerned: options.units ?? 120,
      reasonCode: 'incorrect_quantity',
      status: 'succeeded',
      requestedBy: people.requestedBy,
      approverId: people.approverId,
      approvedBy: people.approverId,
      decidedAt: now,
      transactionReference,
      confirmedAt: now,
    }),
  );
  return { id, transactionReference };
}

/** Prepaid credits granted in system scope (posted through LedgerService). */
export async function grantCredits(t: TestApp, companyId: string, units: number, key = `test-grant:${randomUUID()}`): Promise<PostedEntry> {
  const ledger = t.app.get(LedgerService);
  return t.db.systemTx(() => ledger.credit({ companyId, entryType: 'grant', units, idempotencyKey: key, description: 'Test grant', createdBy: null }));
}
