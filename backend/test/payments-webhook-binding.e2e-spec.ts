/**
 * Payments webhook environment binding (review finding): a signing key authenticates only the environment it
 * was configured for. A body signed with the Stripe test-mode key that claims `livemode: true` is refused (401,
 * stored as rejected) and never applied as a live payment; the same key still verifies its own test events.
 */
import { eq } from 'drizzle-orm';
import { auditLogs, integrationSettings, paymentWebhookEvents } from '../src/database/schema';
import { AuthModule } from '../src/modules/auth/auth.module';
import { LedgerModule } from '../src/modules/ledger/ledger.module';
import { PaymentsModule } from '../src/modules/payments/payments.module';
import { signPayload } from '../src/modules/payments/providers/signature';
import { sealSecret } from '../src/modules/payments/secrets';
import { REJECTED_WEBHOOK_LIMIT } from '../src/modules/payments/webhook.service';
import { API, createTestApp, type TestApp } from './support/test-app';

const TEST_KEY = 'whsec_test_binding_e2e';

describe('payments webhook environment binding', () => {
  let t: TestApp;

  const deliver = (event: Record<string, unknown>, key = TEST_KEY) => {
    const raw = JSON.stringify(event);
    return t.http.post(`${API}/webhooks/payment`).set({ 'Stripe-Signature': signPayload(raw, key), 'Content-Type': 'application/json' }).send(raw);
  };
  const stripeEvent = (id: string, livemode: boolean) => ({
    id,
    type: 'checkout.session.completed',
    livemode,
    created: Math.floor(Date.now() / 1000),
    data: { object: { id: `cs_${id}`, payment_intent: `pi_${id}`, amount_total: 4800, currency: 'aud', payment_status: 'paid', metadata: {} } },
  });

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, LedgerModule, PaymentsModule] });
    // Only the test-mode (sandbox) Stripe environment holds a signing key.
    await t.db.systemTx((tx) =>
      tx.insert(integrationSettings).values({
        kind: 'payments',
        mode: 'sandbox',
        provider: 'stripe',
        config: { merchantId: 'acct_binding_test', currency: 'AUD' },
        secretRefs: { webhookSigningKey: sealSecret(TEST_KEY) },
      }),
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  it('refuses a live-mode event signed with the test-mode signing key', async () => {
    const res = await deliver(stripeEvent('evt_live_forged', true));
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('WEBHOOK_SIGNATURE_INVALID');
    const rows = await t.db.systemTx((tx) => tx.select().from(paymentWebhookEvents).where(eq(paymentWebhookEvents.provider, 'stripe')));
    expect(rows.every((r) => r.signatureValid === false && r.mode !== 'live')).toBe(true);
  });

  it('does not mark the webhook signature failing after a single forged delivery', async () => {
    const [row] = await t.db.systemTx((tx) => tx.select().from(integrationSettings).where(eq(integrationSettings.provider, 'stripe')));
    expect(row.webhookSignatureStatus).not.toBe('failing');
  });

  it('records repeats of one rejected body once in the audit trail, and answers 429 to a flood without writing', async () => {
    const forged = stripeEvent('evt_flood', false);
    const auditCount = async () =>
      (await t.db.systemTx((tx) => tx.select({ id: auditLogs.id }).from(auditLogs).where(eq(auditLogs.action, 'payments.webhook_rejected')))).length;
    const before = await auditCount();
    await deliver(forged, 'whsec_wrong').expect(401);
    await deliver(forged, 'whsec_wrong').expect(401);
    expect(await auditCount()).toBe(before + 1);
    let last = 401;
    for (let i = 0; i < REJECTED_WEBHOOK_LIMIT && last !== 429; i++) last = (await deliver(stripeEvent(`evt_flood_${i}`, false), 'whsec_wrong')).status;
    expect(last).toBe(429);
    const rejected = await t.db.systemTx((tx) => tx.select().from(paymentWebhookEvents).where(eq(paymentWebhookEvents.status, 'rejected')));
    expect(rejected.length).toBeLessThanOrEqual(REJECTED_WEBHOOK_LIMIT);
  });

  it('still verifies test-mode events with the same key', async () => {
    const res = await deliver(stripeEvent('evt_test_ok', false));
    expect(res.status).toBe(200);
    const [row] = await t.db.systemTx((tx) => tx.select().from(paymentWebhookEvents).where(eq(paymentWebhookEvents.providerEventId, 'evt_test_ok')));
    expect(row).toMatchObject({ mode: 'sandbox', signatureValid: true });
  });
});
