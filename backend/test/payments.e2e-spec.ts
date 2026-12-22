/**
 * Payments (S15, S16, UI-05; BRD p12 hosted checkout, signed webhooks, reconciliation and refunds, p18-36
 * live-payment gate): gateway settings with write-only secrets and step-up, the sandbox simulator end to
 * end (checkout page → signed webhook → settlement), webhook signature checks and idempotency, unmatched
 * events and manual matching with server-side re-verification, second-person refunds through the ledger,
 * the transactions list / attention queue / export, the daily reconciliation run, and 403s.
 */
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { billingEvents, creditLedgerEntries, paymentWebhookEvents, payments, reconciliationItems, reconciliationRuns, refunds } from '../src/database/schema';
import { AuthModule } from '../src/modules/auth/auth.module';
import { LedgerModule } from '../src/modules/ledger/ledger.module';
import { PaymentsModule } from '../src/modules/payments/payments.module';
import { ProviderRegistry } from '../src/modules/payments/provider-registry';
import { ReconciliationService } from '../src/modules/payments/reconciliation.service';
import { auditActions, authHeader, createCompanyWithAdmin, createPlatformAdmin, signIn, stepUp, type SignedIn } from './support/auth';
import { createPaidExport } from './support/ledger';
import { configureSandbox, createQuotedEvent, deliverWebhook, SANDBOX_API_KEY, SANDBOX_SIGNING_KEY, signedSandboxEvent, startCheckout } from './support/payments';
import { platformToday } from './support/plans';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('payments (S15, S16, UI-05)', () => {
  let t: TestApp;
  let owner: SignedIn;
  let financeA: SignedIn;
  let financeB: SignedIn;
  let viewer: SignedIn;
  let support: SignedIn;
  let companyAdmin: SignedIn;
  let companyA: string;
  let companyB: string;

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown, s: SignedIn) =>
    t.http.post(`${API}${path}`).set(authHeader(s)).set('Idempotency-Key', randomUUID()).send(body as object);
  const paymentRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(payments).where(eq(payments.id, id))))[0];
  const eventRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(billingEvents).where(eq(billingEvents.id, id))))[0];

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, LedgerModule, PaymentsModule] });
    owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    financeA = await signIn(t, await createPlatformAdmin(t, { role: 'platform_finance', firstName: 'Ada', lastName: 'Finance' }), 'platform');
    financeB = await signIn(t, await createPlatformAdmin(t, { role: 'platform_finance', firstName: 'Ben', lastName: 'Approver' }), 'platform');
    viewer = await signIn(t, await createPlatformAdmin(t, { role: 'platform_viewer' }), 'platform');
    support = await signIn(t, await createPlatformAdmin(t, { role: 'platform_support' }), 'platform');
    const a = await createCompanyWithAdmin(t, { tradingName: 'Pay Alpha Solar' });
    const b = await createCompanyWithAdmin(t, { tradingName: 'Pay Beta Solar' });
    companyA = a.company.id;
    companyB = b.company.id;
    companyAdmin = await signIn(t, a.admin, 'company');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('permissions', () => {
    it('refuses platform users without payment permissions and company sessions', async () => {
      await get('/platform/transactions', support).expect(403);
      await get('/platform/transactions/attention', support).expect(403);
      await get('/platform/transactions/export', support).expect(403);
      await get('/platform/payments/health', support).expect(403);
      await get('/platform/payments/gateway/sandbox', support).expect(403);
      await get('/platform/transactions', companyAdmin).expect(403);
      await get('/platform/payments/health', companyAdmin).expect(403);
    });

    it('lets viewers read but not change settings, refund or reconcile', async () => {
      await get('/platform/transactions', viewer).expect(200);
      await get('/platform/payments/health', viewer).expect(200);
      await t.http
        .put(`${API}/platform/payments/gateway/sandbox`)
        .set(authHeader(viewer))
        .send({ providerKey: 'sandbox', merchantId: 'x_merchant', currency: 'AUD', rowVersion: 0 })
        .expect(403);
      await post('/platform/payments/live-mode', { enabled: true, reason: 'Go live now', releaseGateConfirmed: true }, viewer).expect(403);
    });

    it('does not let Finance change gateway settings (payments.manage)', async () => {
      await t.http
        .put(`${API}/platform/payments/gateway/sandbox`)
        .set(authHeader(financeA))
        .send({ providerKey: 'sandbox', merchantId: 'x_merchant', currency: 'AUD', rowVersion: 0 })
        .expect(403);
    });
  });

  describe('S15 gateway settings', () => {
    it('requires step-up to store keys and validates the merchant id', async () => {
      const res = await t.http
        .put(`${API}/platform/payments/gateway/sandbox`)
        .set(authHeader(owner))
        .send({ providerKey: 'sandbox', merchantId: 'demo_au_test', currency: 'AUD', apiKey: SANDBOX_API_KEY, webhookSigningKey: SANDBOX_SIGNING_KEY, rowVersion: 0 });
      expect(res.status).toBe(403);
      await stepUp(t, owner);
      const bad = await t.http
        .put(`${API}/platform/payments/gateway/sandbox`)
        .set(authHeader(owner))
        .send({ providerKey: 'sandbox', merchantId: 'x', currency: 'AUD', apiKey: SANDBOX_API_KEY, rowVersion: 0 });
      expect(bad.status).toBe(400);
      expect(bad.body.fieldErrors.merchantId).toBeDefined();
    });

    it('saves masked configuration, passes the connection test with a signed webhook and reports health', async () => {
      await configureSandbox(t, owner);
      const cfg = await get('/platform/payments/gateway/sandbox', owner).expect(200);
      expect(cfg.body).toMatchObject({ environment: 'sandbox', providerKey: 'sandbox', merchantId: 'demo_au_test', configStatus: 'connected', apiKeyLast4: '4821', isActive: true });
      expect(JSON.stringify(cfg.body)).not.toContain(SANDBOX_API_KEY);
      expect(JSON.stringify(cfg.body)).not.toContain(SANDBOX_SIGNING_KEY);
      const health = await get('/platform/payments/health', owner).expect(200);
      expect(health.body).toMatchObject({ configured: true, activeEnvironment: 'sandbox', configStatus: 'connected', webhookSignature: 'verified', liveEnabled: false });
      expect((await auditActions(t, { action: 'payments.gateway_tested' })).length).toBeGreaterThan(0);
    });

    it('rejects a stale row version', async () => {
      const res = await t.http
        .put(`${API}/platform/payments/gateway/sandbox`)
        .set(authHeader(owner))
        .send({ providerKey: 'sandbox', merchantId: 'demo_au_test', currency: 'AUD', rowVersion: 99 });
      expect(res.status).toBe(409);
    });

    it('keeps live payments off until a tested live configuration and the release gate exist (BRD p18-36)', async () => {
      await stepUp(t, owner);
      const res = await post('/platform/payments/live-mode', { enabled: true, reason: 'Pilot go-live', releaseGateConfirmed: true }, owner);
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('LIVE_CONFIG_NOT_TESTED');
      const live = await t.http
        .put(`${API}/platform/payments/gateway/live`)
        .set(authHeader(owner))
        .send({ providerKey: 'sandbox', merchantId: 'demo_au_test', currency: 'AUD', apiKey: SANDBOX_API_KEY, webhookSigningKey: SANDBOX_SIGNING_KEY, rowVersion: 0 });
      expect(live.status).toBe(422);
      expect(live.body.code).toBe('PROVIDER_NOT_LIVE_CAPABLE');
    });
  });

  describe('checkout, webhooks and settlement', () => {
    let paid: { paymentId: string; billingEventId: string; amountCents: number };

    beforeAll(async () => {
      await configureSandbox(t, owner);
    });

    it('settles a payment only from the signed webhook the sandbox page emits', async () => {
      const event = await createQuotedEvent(t, companyA, { units: 120 });
      const checkout = await startCheckout(t, companyA, event);
      expect(checkout.checkoutUrl).toContain('/webhooks/payment/sandbox/checkout/');
      expect((await paymentRow(checkout.paymentId)).status).toBe('pending');

      const page = await t.http.get(`${API}/webhooks/payment/sandbox/checkout/${checkout.sessionId}`).expect(200);
      expect(page.text).toContain('A$48.00');
      const done = await t.http.post(`${API}/webhooks/payment/sandbox/checkout/${checkout.sessionId}`).type('form').send({ outcome: 'pay' });
      expect(done.text).toContain('verified and applied');

      const payment = await paymentRow(checkout.paymentId);
      expect(payment).toMatchObject({ status: 'succeeded', verifiedVia: 'webhook' });
      const be = await eventRow(event.billingEventId);
      expect(be).toMatchObject({ status: 'paid', paidPaymentId: checkout.paymentId, paidUnits: 120 });
      paid = { paymentId: checkout.paymentId, billingEventId: event.billingEventId, amountCents: event.totalCents };
      const entries = await t.db.systemTx((tx) => tx.select().from(creditLedgerEntries).where(eq(creditLedgerEntries.paymentId, checkout.paymentId)));
      expect(entries.some((e) => e.entryType === 'paid_usage')).toBe(true);
    });

    it('rejects a webhook with a bad signature (401, stored as rejected, audited)', async () => {
      const delivery = signedSandboxEvent('checkout.completed', { paymentIntentId: 'pi_x', amountCents: 100, currency: 'AUD' }, { key: 'wrong-signing-key' });
      const res = await deliverWebhook(t, delivery);
      expect(res.status).toBe(401);
      expect(res.body.code).toBe('WEBHOOK_SIGNATURE_INVALID');
      expect((await auditActions(t, { action: 'payments.webhook_rejected' })).length).toBeGreaterThan(0);
      await deliverWebhook(t, { raw: delivery.raw, headers: { 'Content-Type': 'application/json' } }).expect(401);
    });

    it('is idempotent by provider event id', async () => {
      const event = await createQuotedEvent(t, companyA, { units: 50 });
      const checkout = await startCheckout(t, companyA, event);
      const payment = await paymentRow(checkout.paymentId);
      const delivery = signedSandboxEvent('checkout.completed', {
        sessionId: checkout.sessionId,
        paymentIntentId: payment.providerPaymentId,
        amountCents: event.totalCents,
        currency: 'AUD',
        metadata: { paymentId: checkout.paymentId },
      });
      const first = await deliverWebhook(t, delivery).expect(200);
      expect(first.body.status).toBe('processed');
      const second = await deliverWebhook(t, delivery).expect(200);
      expect(second.body.status).toBe('duplicate');
      const rows = await t.db.systemTx((tx) => tx.select().from(paymentWebhookEvents).where(eq(paymentWebhookEvents.providerEventId, delivery.event.id)));
      expect(rows).toHaveLength(1);
      expect(rows[0].deliveryCount).toBe(2);
    });

    it('never marks paid from a declined checkout and puts unretried failures in the attention queue', async () => {
      const event = await createQuotedEvent(t, companyA, { units: 65 });
      const checkout = await startCheckout(t, companyA, event);
      await t.http.post(`${API}/webhooks/payment/sandbox/checkout/${checkout.sessionId}`).type('form').send({ outcome: 'decline' }).expect(200);
      expect((await paymentRow(checkout.paymentId)).status).toBe('failed');
      expect((await eventRow(event.billingEventId)).status).not.toBe('paid');
      const attention = await get('/platform/transactions/attention', financeA).expect(200);
      expect(attention.body.items.some((i: { kind: string; id: string }) => i.kind === 'failed_payment' && i.id === checkout.paymentId)).toBe(true);
    });

    describe('unmatched provider events', () => {
      let itemId: string;
      let quoted: Awaited<ReturnType<typeof createQuotedEvent>>;

      it('queues an unmatched event for resolution', async () => {
        quoted = await createQuotedEvent(t, companyB, { units: 30 });
        const delivery = signedSandboxEvent('checkout.completed', { paymentIntentId: 'pi_sbx_unmatched_9832', amountCents: quoted.totalCents, currency: 'AUD' });
        const res = await deliverWebhook(t, delivery).expect(200);
        expect(res.body.status).toBe('unmatched');
        const [item] = await t.db.systemTx((tx) => tx.select().from(reconciliationItems).where(and(eq(reconciliationItems.providerReference, 'pi_sbx_unmatched_9832'), eq(reconciliationItems.status, 'open'))));
        expect(item.reason).toBe('unmatched');
        itemId = item.id;
        const attention = await get('/platform/transactions/attention', financeA).expect(200);
        expect(attention.body.items.some((i: { id: string }) => i.id === itemId)).toBe(true);
        const detail = await get(`/platform/reconciliation-items/${itemId}`, financeA).expect(200);
        expect(detail.body.allowedResolutions).toContain('matched_to_billing_event');
        expect(detail.body.signature).toBe('verified');
      });

      it('refuses resolution without the reconcile permission', async () => {
        await post(`/platform/reconciliation-items/${itemId}/resolve`, { resolution: 'investigated_no_action', reason: 'Checked it', rowVersion: 1 }, viewer).expect(403);
      });

      it('re-verifies the amount before matching to a billing event', async () => {
        const other = await createQuotedEvent(t, companyB, { units: 31 });
        const res = await post(`/platform/reconciliation-items/${itemId}/resolve`, { resolution: 'matched_to_billing_event', billingEventId: other.billingEventId, reason: 'Matched by finance', rowVersion: 1 }, financeA);
        expect(res.status).toBe(422);
        expect(res.body.code).toBe('AMOUNT_MISMATCH');
      });

      it('lists candidates and matches the payment, settling the billing event', async () => {
        const candidates = await get(`/platform/reconciliation-items/${itemId}/billing-events?companyId=${companyB}`, financeA).expect(200);
        expect(candidates.body.items.find((c: { id: string }) => c.id === quoted.billingEventId)).toMatchObject({ amountMatches: true });
        const res = await post(
          `/platform/reconciliation-items/${itemId}/resolve`,
          { resolution: 'matched_to_billing_event', billingEventId: quoted.billingEventId, reason: 'Customer paid from an old link', rowVersion: 1 },
          financeA,
        ).expect(200);
        expect(res.body).toMatchObject({ status: 'resolved', resolution: 'matched_to_billing_event' });
        const be = await eventRow(quoted.billingEventId);
        expect(be.status).toBe('paid');
        const payment = await paymentRow(be.paidPaymentId!);
        expect(payment).toMatchObject({ verifiedVia: 'manual_reconciliation', providerPaymentId: 'pi_sbx_unmatched_9832', status: 'succeeded' });
        await post(`/platform/reconciliation-items/${itemId}/resolve`, { resolution: 'investigated_no_action', reason: 'Again please', rowVersion: 2 }, financeA).expect(409);
      });

      it('records the company on the matched item and provider event once, and never moves it afterwards', async () => {
        const [item] = await t.db.systemTx((tx) => tx.select().from(reconciliationItems).where(eq(reconciliationItems.id, itemId)));
        expect(item.companyId).toBe(companyB);
        const [event] = await t.db.systemTx((tx) => tx.select().from(paymentWebhookEvents).where(eq(paymentWebhookEvents.id, item.webhookEventId!)));
        expect(event.companyId).toBe(companyB);
        const dbMessage = async (p: Promise<unknown>) => {
          try {
            await p;
          } catch (e) {
            const err = e as { cause?: { message?: string }; message?: string };
            return err.cause?.message ?? err.message ?? String(e);
          }
          return 'no error';
        };
        expect(
          await dbMessage(t.db.systemTx((tx) => tx.update(reconciliationItems).set({ companyId: companyA }).where(eq(reconciliationItems.id, itemId)))),
        ).toMatch(/cannot move to another company/);
        expect(
          await dbMessage(t.db.systemTx((tx) => tx.update(paymentWebhookEvents).set({ companyId: null }).where(eq(paymentWebhookEvents.id, event.id)))),
        ).toMatch(/cannot move to another company/);
      });
    });

    describe('S16 refunds with a second person', () => {
      let refundId: string;

      it('shows the transaction detail with its timeline and refundable amount', async () => {
        const res = await get(`/platform/transactions/${paid.paymentId}`, financeA).expect(200);
        expect(res.body).toMatchObject({ kind: 'payment', status: 'paid', amountCents: paid.amountCents, refundable: { refundable: true, maximumCents: paid.amountCents } });
        expect(res.body.timeline.map((i: { kind: string }) => i.kind)).toEqual(expect.arrayContaining(['checkout_started', 'payment_verified']));
        expect(res.body.viewer.canRequestRefund).toBe(true);
      });

      it('validates the request and lists approvers without the requester', async () => {
        const approvers = await get(`/platform/transactions/${paid.paymentId}/refund-approvers`, financeA).expect(200);
        const ids = approvers.body.items.map((a: { id: string }) => a.id);
        expect(ids).toContain(financeB.user.userId);
        expect(ids).not.toContain(financeA.user.userId);
        const tooMuch = await post(
          `/platform/transactions/${paid.paymentId}/refund-requests`,
          { amountCents: paid.amountCents + 1, unitsConcerned: 0, reasonCode: 'goodwill', approverId: financeB.user.userId, reference: 'CS-1942' },
          financeA,
        );
        expect(tooMuch.status).toBe(400);
        expect(tooMuch.body.fieldErrors.amountCents).toBeDefined();
        const self = await post(
          `/platform/transactions/${paid.paymentId}/refund-requests`,
          { amountCents: 800, unitsConcerned: 20, reasonCode: 'incorrect_quantity', approverId: financeA.user.userId, reference: 'CS-1942' },
          financeA,
        );
        expect(self.status).toBe(400);
        const badRef = await post(
          `/platform/transactions/${paid.paymentId}/refund-requests`,
          { amountCents: 800, unitsConcerned: 20, reasonCode: 'incorrect_quantity', approverId: financeB.user.userId, reference: 'case 1942' },
          financeA,
        );
        expect(badRef.status).toBe(400);
        expect(badRef.body.fieldErrors.reference).toBeDefined();
        await post(`/platform/transactions/${paid.paymentId}/refund-requests`, { amountCents: 800, reasonCode: 'goodwill', approverId: financeB.user.userId, reference: 'CS-1942' }, viewer).expect(403);
      });

      it('creates the request, blocks self-approval and requires step-up from the named approver', async () => {
        const res = await post(
          `/platform/transactions/${paid.paymentId}/refund-requests`,
          { amountCents: 800, unitsConcerned: 20, reasonCode: 'incorrect_quantity', approverId: financeB.user.userId, reference: 'CS-1942' },
          financeA,
        ).expect(201);
        refundId = res.body.id;
        expect(res.body).toMatchObject({ reference: 'CS-1942', status: 'awaiting_approval', approver: { id: financeB.user.userId } });
        const dup = await post(
          `/platform/transactions/${paid.paymentId}/refund-requests`,
          { amountCents: 100, unitsConcerned: 0, reasonCode: 'goodwill', approverId: financeB.user.userId, reference: 'CS-1942' },
          financeA,
        );
        expect(dup.status).toBe(409);
        await stepUp(t, financeA);
        const own = await post(`/platform/refund-requests/${refundId}/approve`, {}, financeA);
        expect(own.status).toBe(403);
        const noStepUp = await post(`/platform/refund-requests/${refundId}/approve`, {}, financeB);
        expect(noStepUp.status).toBe(403);
        const attention = await get('/platform/transactions/attention', financeB).expect(200);
        expect(attention.body.items.some((i: { kind: string; id: string }) => i.kind === 'refund_approval' && i.id === refundId)).toBe(true);
      });

      it('approves, refunds through the provider and posts the ledger reversal', async () => {
        await stepUp(t, financeB);
        const res = await post(`/platform/refund-requests/${refundId}/approve`, { note: 'Checked the job quantity' }, financeB).expect(200);
        expect(res.body.openRefund?.status ?? 'processing').toMatch(/approved|processing|succeeded/);
        await t.drainOutbox();
        const [refund] = await t.db.systemTx((tx) => tx.select().from(refunds).where(eq(refunds.id, refundId)));
        expect(refund.status).toBe('succeeded');
        expect(refund.transactionReference).toMatch(/^TX-\d+$/);
        const payment = await paymentRow(paid.paymentId);
        expect(payment).toMatchObject({ status: 'partially_refunded', refundedCents: 800 });
        const detail = await get(`/platform/transactions/${paid.paymentId}`, financeA).expect(200);
        expect(detail.body.refundable.maximumCents).toBe(paid.amountCents - 800);
        expect(detail.body.timeline.map((i: { kind: string }) => i.kind)).toEqual(expect.arrayContaining(['refund_requested', 'refund_approved', 'refund_confirmed']));
        const reversal = await get(`/platform/transactions/${refundId}`, financeA).expect(200);
        expect(reversal.body).toMatchObject({ kind: 'refund', amountCents: 800, original: { id: paid.paymentId } });
      });
    });
  });

  describe('UI-05 transactions', () => {
    it('lists payments and refunds with totals and filters by company', async () => {
      const res = await get('/platform/transactions', financeA).expect(200);
      expect(res.body.items.length).toBeGreaterThan(0);
      expect(res.body.totals.capturedCents).toBeGreaterThan(0);
      expect(res.body.totals.refundedCents).toBeGreaterThanOrEqual(800);
      expect(res.body.items.some((i: { type: string; amountCents: number }) => i.type === 'refund' && i.amountCents === -800)).toBe(true);
      const onlyB = await get(`/platform/transactions?companyId=${companyB}`, financeA).expect(200);
      expect(onlyB.body.items.every((i: { company: { id: string } }) => i.company.id === companyB)).toBe(true);
      const failed = await get('/platform/transactions?status=failed', financeA).expect(200);
      expect(failed.body.items.every((i: { status: string }) => i.status === 'failed')).toBe(true);
      await get('/platform/transactions?status=bogus', financeA).expect(400);
    });

    it('exports CSV with provider references only and audits it', async () => {
      const res = await get('/platform/transactions/export', financeA).expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.text).toContain('reference');
      expect(res.text).not.toContain(SANDBOX_API_KEY);
      expect((await auditActions(t, { action: 'transactions.exported' })).length).toBeGreaterThan(0);
    });

    it('checks a pending payment with the provider', async () => {
      const event = await createQuotedEvent(t, companyA, { units: 10 });
      const checkout = await startCheckout(t, companyA, event);
      const res = await post(`/platform/transactions/${checkout.paymentId}/verify`, {}, financeA).expect(200);
      expect(res.body.status).toBe('pending');
      const again = await post(`/platform/transactions/${checkout.paymentId}/verify`, {}, financeA);
      expect(again.status).toBe(429);
      await post(`/platform/transactions/${checkout.paymentId}/verify`, {}, viewer).expect(403);
    });

    it('sends a provider-check mismatch to reconciliation and the audit trail instead of applying it', async () => {
      const event = await createQuotedEvent(t, companyA, { units: 11 });
      const checkout = await startCheckout(t, companyA, event);
      const provider = t.app.get(ProviderRegistry).get('sandbox')!;
      const spy = jest.spyOn(provider, 'lookup').mockResolvedValue({
        state: 'succeeded',
        sessionId: checkout.sessionId,
        providerPaymentId: 'pi_mismatch_check',
        merchantId: null,
        amountCents: null,
        currency: 'AUD',
        paymentId: checkout.paymentId,
        occurredAt: new Date(),
      });
      try {
        const res = await post(`/platform/transactions/${checkout.paymentId}/verify`, {}, financeA).expect(422);
        expect(res.body.code).toBe('PROVIDER_MISMATCH');
        expect(res.body.details.reconciliationReference).toMatch(/^REC-\d{4,}$/);
      } finally {
        spy.mockRestore();
      }
      expect((await paymentRow(checkout.paymentId)).status).toBe('pending');
      const items = await t.db.systemTx((tx) => tx.select().from(reconciliationItems).where(eq(reconciliationItems.paymentId, checkout.paymentId)));
      expect(items).toEqual([expect.objectContaining({ reason: 'amount_mismatch', status: 'open' })]);
      expect((await auditActions(t, { entityId: checkout.paymentId })).map((a) => a.action)).toContain('payments.provider_mismatch');
    });
  });

  describe('daily reconciliation', () => {
    it('compares provider and local records once per day and queues differences', async () => {
      // A payment recorded locally that the sandbox provider never emitted.
      const local = await createPaidExport(t, companyA, { units: 12, amountCents: 480 });
      const service = t.app.get(ReconciliationService);
      const today = platformToday();
      const results = await service.runForDate(today);
      const sandbox = results.find((r) => r.provider === 'sandbox' && r.mode === 'sandbox')!;
      expect(sandbox.status).toBe('differences_found');
      const [item] = await t.db.systemTx((tx) =>
        tx.select().from(reconciliationItems).where(and(eq(reconciliationItems.paymentId, local.paymentId), eq(reconciliationItems.reason, 'missing_at_provider'))),
      );
      expect(item.status).toBe('open');
      const again = await service.runForDate(today, { rerunFailed: false });
      expect(again.find((r) => r.provider === 'sandbox')!.status).toBe('skipped');
      const runs = await t.db.systemTx((tx) => tx.select().from(reconciliationRuns).where(eq(reconciliationRuns.runDate, today)));
      expect(runs).toHaveLength(1);
    });
  });
});
