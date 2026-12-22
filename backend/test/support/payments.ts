/**
 * Payments fixtures for e2e suites: a quoted billing event (job, certificate estimate, rate version and
 * fee quote), a created hosted payment for it, the sandbox gateway saved through the API, and signed
 * sandbox webhook deliveries. Rows are inserted in system scope, as billing would create them.
 */
import { eq as sqlEq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { billingEvents, feeQuotes, payments, stcEstimates } from '../../src/database/schema';
import { CheckoutService } from '../../src/modules/payments/checkout.service';
import { sandboxEvent, type SandboxEventBody, type SandboxEventType } from '../../src/modules/payments/providers/sandbox.provider';
import { signPayload } from '../../src/modules/payments/providers/signature';
import { authHeader, stepUp, type SignedIn } from './auth';
import { createJob } from './ledger';
import { createActivePlan, type TestPlan } from './plans';
import { API, type TestApp } from './test-app';

export const SANDBOX_MERCHANT = 'demo_au_test';
export const SANDBOX_API_KEY = 'sbx_test_key_4821';
export const SANDBOX_SIGNING_KEY = 'whsec_sandbox_test_2026';

let seq = 0;
const unique = () => `${Date.now().toString(36).slice(-4)}${(++seq).toString(36)}`.toUpperCase();

/** Saves and tests the sandbox gateway through S15 (step-up included). */
export async function configureSandbox(t: TestApp, owner: SignedIn): Promise<void> {
  await stepUp(t, owner);
  const current = await t.http.get(`${API}/platform/payments/gateway/sandbox`).set(authHeader(owner));
  const res = await t.http
    .put(`${API}/platform/payments/gateway/sandbox`)
    .set(authHeader(owner))
    .send({
      providerKey: 'sandbox',
      merchantId: SANDBOX_MERCHANT,
      currency: 'AUD',
      apiKey: SANDBOX_API_KEY,
      webhookSigningKey: SANDBOX_SIGNING_KEY,
      rowVersion: current.body.rowVersion ?? 0,
    });
  if (res.status !== 200) throw new Error(`configureSandbox failed: ${res.status} ${JSON.stringify(res.body)}`);
  const test = await t.http.post(`${API}/platform/payments/gateway/sandbox/test`).set(authHeader(owner)).send({});
  if (test.status !== 200 || test.body.result !== 'passed') throw new Error(`sandbox test failed: ${test.status} ${JSON.stringify(test.body)}`);
}

export interface QuotedEvent {
  billingEventId: string;
  quoteId: string;
  quoteNumber: string;
  jobId: string;
  jobNumber: string;
  totalCents: number;
  units: number;
  plan: TestPlan;
}

/** An unpaid billing event with an active fee quote (units × 40 c). */
export async function createQuotedEvent(t: TestApp, companyId: string, options: { units?: number; plan?: TestPlan } = {}): Promise<QuotedEvent> {
  const units = options.units ?? 120;
  const plan = options.plan ?? (await createActivePlan(t));
  const job = await createJob(t, companyId);
  const billingEventId = randomUUID();
  const estimateId = randomUUID();
  const quoteId = randomUUID();
  const quoteNumber = `Q-${unique()}`;
  const totalCents = units * 40;
  await t.db.systemTx(async (tx) => {
    await tx.insert(billingEvents).values({
      id: billingEventId,
      companyId,
      jobId: job.id,
      jobVersion: 1,
      jobType: 'PVB',
      kind: 'export',
      status: 'quoted',
      pvUnits: units,
      batteryUnits: 0,
      totalUnits: units,
      planVersionId: plan.versionId,
    });
    await tx.insert(stcEstimates).values({
      id: estimateId,
      companyId,
      jobId: job.id,
      jobVersion: 1,
      kind: 'job',
      status: 'current',
      basis: 'verified_rule',
      snapshotNo: 1,
      inputs: {},
      pvStcs: units,
      batteryStcs: 0,
      totalStcs: units,
    });
    await tx.insert(feeQuotes).values({
      id: quoteId,
      number: quoteNumber,
      companyId,
      billingEventId,
      jobId: job.id,
      jobVersion: 1,
      estimateId,
      planVersionId: plan.versionId,
      pvUnits: units,
      batteryUnits: 0,
      totalUnits: units,
      pvRateCents: 40,
      batteryRateCents: 40,
      chargeablePvUnits: units,
      chargeableBatteryUnits: 0,
      pvAmountCents: totalCents,
      batteryAmountCents: 0,
      feeCents: totalCents,
      totalCents,
      status: 'active',
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    await tx.update(billingEvents).set({ currentQuoteId: quoteId }).where(sqlEq(billingEvents.id, billingEventId));
  });
  return { billingEventId, quoteId, quoteNumber, jobId: job.id, jobNumber: job.jobNumber, totalCents, units, plan };
}

/** A created hosted payment for a quoted event, with its sandbox checkout session opened. */
export async function startCheckout(t: TestApp, companyId: string, event: QuotedEvent): Promise<{ paymentId: string; reference: string; sessionId: string; checkoutUrl: string }> {
  const paymentId = randomUUID();
  const reference = `TX-${unique()}`;
  await t.db.systemTx((tx) =>
    tx.insert(payments).values({
      id: paymentId,
      reference,
      companyId,
      purpose: 'export_fee',
      billingEventId: event.billingEventId,
      quoteId: event.quoteId,
      jobId: event.jobId,
      planVersionId: event.plan.versionId,
      method: 'hosted',
      units: event.units,
      provider: 'sandbox',
      mode: 'sandbox',
      amountCents: event.totalCents,
      status: 'created',
      idempotencyKey: `test:${paymentId}`,
    }),
  );
  const session = await t.db.systemTx(() =>
    t.app.get(CheckoutService).openSession(paymentId, {
      successUrl: 'http://localhost:5173/billing/return?status=success',
      cancelUrl: 'http://localhost:5173/billing/return?status=cancel',
      description: `Export fee ${event.jobNumber}`,
    }),
  );
  return { paymentId, reference, sessionId: session.sessionId, checkoutUrl: session.checkoutUrl };
}

/** Builds and signs a sandbox event; returns the raw body and headers for POST /webhooks/payment. */
export function signedSandboxEvent(
  type: SandboxEventType,
  data: SandboxEventBody['data'],
  options: { merchantId?: string | null; key?: string; event?: SandboxEventBody } = {},
): { event: SandboxEventBody; raw: string; headers: Record<string, string> } {
  const event = options.event ?? sandboxEvent(type, options.merchantId === undefined ? SANDBOX_MERCHANT : options.merchantId, data);
  const raw = JSON.stringify(event);
  return { event, raw, headers: { 'Solara-Sandbox-Signature': signPayload(Buffer.from(raw), options.key ?? SANDBOX_SIGNING_KEY), 'Content-Type': 'application/json' } };
}

export function deliverWebhook(t: TestApp, delivery: { raw: string; headers: Record<string, string> }) {
  return t.http.post(`${API}/webhooks/payment`).set(delivery.headers).send(delivery.raw);
}
