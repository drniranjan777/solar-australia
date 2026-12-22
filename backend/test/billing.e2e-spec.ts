/**
 * Company billing (wave 3c; C21, C22, C23, C35, C36, C46, C47, C49, UI-11; BRD p5, p11, p12, BRD-p12-20):
 * the summary and fee estimator, export billing events and quotes, hosted checkout through the sandbox
 * provider (verified only by the signed event), credits-only settlement, failures releasing credits,
 * credit purchases, receipts (invoice, lines, PDF, resend limit, CSV), changed-job deltas and credits,
 * the "issuer not configured" hold, restricted companies, tenant isolation (404) and permissions (403).
 */
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { billingEvents, creditReservations, invoices, notifications, payments } from '../src/database/schema';
import { rowsOf } from '../src/database/rows';
import { AuthModule } from '../src/modules/auth/auth.module';
import { BillingModule } from '../src/modules/billing/billing.module';
import { BillingGateService } from '../src/modules/billing/billing-gate.service';
import { BillingSettlementService } from '../src/modules/billing/billing-settlement.service';
import { LedgerModule } from '../src/modules/ledger/ledger.module';
import { LedgerService } from '../src/modules/ledger/ledger.service';
import { PaymentsModule } from '../src/modules/payments/payments.module';
import { auditActions, authHeader, createCompanyWithAdmin, createMember, createPlatformAdmin, setPlatformSetting, signIn, stepUp, type SignedIn } from './support/auth';
import { configureInvoiceIssuer, createApprovedJob, reapproveWithUnits, subscribeToBillingPlan } from './support/billing';
import { grantCredits } from './support/ledger';
import { configureSandbox } from './support/payments';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('billing (wave 3c)', () => {
  let t: TestApp;
  let adminA: SignedIn;
  let adminB: SignedIn;
  let viewerA: SignedIn;
  let outsiderA: SignedIn;
  let companyA: string;
  let companyB: string;
  let companyCode: string;
  let adminAUserId: string;
  let adminBUserId: string;

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown, s: SignedIn, key: string = randomUUID()) =>
    t.http.post(`${API}${path}`).set(authHeader(s)).set('Idempotency-Key', key).send(body as object);
  const balance = (companyId: string) => t.db.systemTx(() => t.app.get(LedgerService).balance(companyId));
  const paymentRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(payments).where(eq(payments.id, id))))[0];
  const eventRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(billingEvents).where(eq(billingEvents.id, id))))[0];
  const sessionOf = (redirectUrl: string) => redirectUrl.split('/sandbox/checkout/')[1];
  const sandbox = (redirectUrl: string, outcome: 'pay' | 'decline' | 'cancel') =>
    t.http.post(`${API}/webhooks/payment/sandbox/checkout/${sessionOf(redirectUrl)}`).type('form').send({ outcome });
  const checkoutBody = (quoteId: string, method: 'hosted' | 'credits') => ({ quoteId, method, billingName: 'Alpha Billing Pty Ltd', receiptEmail: 'accounts@example.test' });

  /** Approved job → export event → fresh quote. */
  async function quotedExport(units: { pv?: number; battery?: number } = {}): Promise<{ jobId: string; jobNumber: string; eventId: string; quote: Record<string, any> }> {
    const job = await createApprovedJob(t, companyA, adminAUserId, units);
    const gate = await post(`/billing/jobs/${job.jobId}/export-event`, {}, adminA).expect(200);
    expect(gate.body.state).toBe('payment_required');
    const quoted = await post(`/billing/events/${gate.body.billingEventId}/quotes`, {}, adminA).expect(201);
    return { ...job, eventId: gate.body.billingEventId, quote: quoted.body.quote };
  }

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, LedgerModule, PaymentsModule, BillingModule] });
    const owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    await configureSandbox(t, owner);
    await configureInvoiceIssuer(t);
    const a = await createCompanyWithAdmin(t, { tradingName: 'Bill Alpha Solar' });
    const b = await createCompanyWithAdmin(t, { tradingName: 'Bill Beta Solar' });
    companyA = a.company.id;
    companyB = b.company.id;
    companyCode = (await t.db.systemTx((tx) => tx.execute(sql`select code from companies where id = ${companyA}`)).then((r) => rowsOf<{ code: string }>(r)))[0].code;
    adminAUserId = a.admin.userId;
    adminBUserId = b.admin.userId;
    adminA = await signIn(t, a.admin, 'company');
    adminB = await signIn(t, b.admin, 'company');
    await stepUp(t, adminA);
    await stepUp(t, adminB);
    viewerA = await signIn(t, await createMember(t, companyA, [{ permissions: ['billing.read'], webAccess: true }]), 'company');
    outsiderA = await signIn(t, await createMember(t, companyA, [{ permissions: ['jobs.read'], webAccess: true }]), 'company');
    await subscribeToBillingPlan(t, companyA, { creditUnitPriceCents: 40, creditExpiryMonths: 12 });
    await subscribeToBillingPlan(t, companyB, { creditUnitPriceCents: null });
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('summary and fee estimate (C21, UI-11)', () => {
    it('shows plan, rate, seats, credits and purchase options from the plan version', async () => {
      const res = await get('/billing/summary', adminA).expect(200);
      expect(res.body.plan.rate).toMatchObject({ pvRateCents: 40, batteryRateCents: 40 });
      expect(res.body.plan.creditUnitPriceCents).toBe(40);
      expect(res.body.credits).toEqual({ available: 0, reserved: 0, used: 0 });
      expect(res.body.creditPurchase).toMatchObject({ enabled: true, unitPriceCents: 40, minUnits: 1, maxUnits: 100000, pendingPaymentId: null, blockers: [] });
      expect(res.body.taxPolicy).toBe('to_be_confirmed');
      expect(res.body.invoicing.issuerConfigured).toBe(true);
      expect(res.body.seats.used).toBeGreaterThanOrEqual(3);
      expect(res.body.gatewayAvailable).toBe(true);
    });

    it('blocks buying credits when the plan offers none', async () => {
      const res = await get('/billing/summary', adminB).expect(200);
      expect(res.body.creditPurchase.enabled).toBe(false);
      expect(res.body.creditPurchase.blockers.map((b: { code: string }) => b.code)).toContain('credits_not_offered');
      await post('/billing/credit-purchases/preview', { units: 10 }, adminB).expect(422);
    });

    it('estimates fees in integer cents from the published rate (BRD worked example)', async () => {
      const res = await post('/billing/fee-estimate', { pvUnits: 65, batteryUnits: 154, externalValuePerUnitCents: 3700 }, viewerA).expect(200);
      expect(res.body).toMatchObject({ pvFeeCents: 2600, batteryFeeCents: 6160, totalFeeCents: 8760, totalUnits: 219, externalValueCents: 810300 });
      await post('/billing/fee-estimate', { pvUnits: 1.5, batteryUnits: 0 }, viewerA).expect(400);
    });
  });

  describe('permissions', () => {
    it('refuses members without billing permissions and read-only members on money routes', async () => {
      const id = randomUUID();
      await get('/billing/summary', outsiderA).expect(403);
      await get('/billing/invoices', outsiderA).expect(403);
      await get(`/billing/events/${id}`, outsiderA).expect(403);
      await get(`/billing/payments/${id}`, outsiderA).expect(403);
      await post('/billing/fee-estimate', { pvUnits: 1, batteryUnits: 1 }, outsiderA).expect(403);
      await get(`/billing/jobs/${id}/export-gate`, outsiderA).expect(403);

      await post(`/billing/events/${id}/quotes`, {}, viewerA).expect(403);
      await post(`/billing/events/${id}/checkout`, checkoutBody(id, 'hosted'), viewerA).expect(403);
      await post(`/billing/events/${id}/agreement`, { rowVersion: 1 }, viewerA).expect(403);
      await post(`/billing/jobs/${id}/export-event`, {}, viewerA).expect(403);
      await post('/billing/credit-purchases/preview', { units: 10 }, viewerA).expect(403);
      await post('/billing/credit-purchases', { units: 10 }, viewerA).expect(403);
      await get('/billing/invoices/export', viewerA).expect(403);
      await post(`/billing/invoices/${id}/download-url`, {}, viewerA).expect(403);
      await post(`/billing/invoices/${id}/resend`, {}, viewerA).expect(403);
    });

    it('needs a recent step-up to pay', async () => {
      const fresh = await signIn(t, await createMember(t, companyA, ['finance']), 'company');
      const { eventId, quote } = await quotedExport();
      const res = await post(`/billing/events/${eventId}/checkout`, checkoutBody(quote.id, 'hosted'), fresh).expect(403);
      expect(res.body.code).toBe('STEP_UP_REQUIRED');
    });
  });

  describe('hosted checkout (C22, C47, C23, C35)', () => {
    let jobId: string;
    let eventId: string;
    let paymentId: string;
    let invoiceId: string;

    it('quotes the approved revision: units × rate, no tax line while tax is to be confirmed', async () => {
      const q = await quotedExport();
      jobId = q.jobId;
      eventId = q.eventId;
      expect(q.quote).toMatchObject({ pvUnits: 65, batteryUnits: 154, pvAmountCents: 2600, batteryAmountCents: 6160, feeCents: 8760, taxCents: 0, totalCents: 8760, status: 'active' });
      expect(q.quote.number).toMatch(/^Q-\d{4,}$/);
      const view = await get(`/billing/events/${eventId}`, viewerA).expect(200);
      expect(view.body.canCheckout).toBe(false);
      expect(view.body.blockers).toEqual([]);
      expect(view.body.defaults.billingName).toBeTruthy();
      expect(view.body.event.triggerLabel).toBe('First approved export');
    });

    it('opens a sandbox session for the quote and replays the same Idempotency-Key', async () => {
      const view = await get(`/billing/events/${eventId}`, adminA).expect(200);
      const key = randomUUID();
      const res = await post(`/billing/events/${eventId}/checkout`, checkoutBody(view.body.quote.id, 'hosted'), adminA, key).expect(201);
      expect(res.body.status).toBe('pending');
      expect(res.body.redirectUrl).toContain('/webhooks/payment/sandbox/checkout/');
      paymentId = res.body.paymentId;
      const again = await post(`/billing/events/${eventId}/checkout`, checkoutBody(view.body.quote.id, 'hosted'), adminA, key).expect(201);
      expect(again.body.paymentId).toBe(paymentId);
      expect((await paymentRow(paymentId)).amountCents).toBe(8760);
      expect((await eventRow(eventId)).status).toBe('pending_payment');
      expect((await auditActions(t, { entityId: paymentId })).map((a) => a.action)).toEqual(expect.arrayContaining(['billing.checkout.started', 'payments.checkout_started']));
    });

    it('stays pending until the provider confirms; never starts a second payment', async () => {
      const view = await get(`/billing/payments/${paymentId}`, viewerA).expect(200);
      expect(view.body.payment).toMatchObject({ status: 'pending', purpose: 'export_fee', amountCents: 8760, currency: 'AUD' });
      expect(view.body.steps).toEqual({ checkoutStarted: true, providerResponded: false, verified: false });
      expect(view.body.quote.number).toMatch(/^Q-/);
      const conflict = await post(`/billing/events/${eventId}/quotes`, {}, adminA).expect(409);
      expect(conflict.body.code).toBe('PAYMENT_PENDING');
      const gate = await get(`/billing/jobs/${jobId}/export-gate`, viewerA).expect(200);
      expect(gate.body).toMatchObject({ state: 'pending_payment', pendingPaymentId: paymentId });
    });

    it('checks with the provider at most once per cooldown', async () => {
      const first = await post(`/billing/payments/${paymentId}/refresh`, {}, viewerA).expect(200);
      expect(first.body.payment.status).toBe('pending');
      expect(first.body.payment.refreshAvailableAt).toBeTruthy();
      await post(`/billing/payments/${paymentId}/refresh`, {}, viewerA).expect(429);
    });

    it('marks the export paid only from the verified provider event and issues the receipt', async () => {
      await sandbox((await paymentRow(paymentId)).checkoutUrl!, 'pay').expect(200);
      expect((await paymentRow(paymentId)).status).toBe('succeeded');
      expect((await eventRow(eventId)).status).toBe('paid');
      const gate = await get(`/billing/jobs/${jobId}/export-gate`, viewerA).expect(200);
      expect(gate.body).toMatchObject({ state: 'paid', paidPaymentId: paymentId });

      await t.drainOutbox();
      const view = await get(`/billing/payments/${paymentId}`, viewerA).expect(200);
      expect(view.body.payment.status).toBe('succeeded');
      expect(view.body.steps.verified).toBe(true);
      expect(view.body.invoice.number).toMatch(/^INV-\d{3,}$/);
      expect(view.body.invoice.pdfStatus).toBe('ready');
      invoiceId = view.body.invoice.id;

      const detail = await get(`/billing/invoices/${invoiceId}`, viewerA).expect(200);
      expect(detail.body).toMatchObject({ kind: 'service_fee', status: 'issued', billedToName: 'Alpha Billing Pty Ltd', totalCents: 8760, amountReceivedCents: 8760, balanceCents: 0, taxCents: 0 });
      expect(detail.body.lines.map((l: { component: string; amountCents: number }) => [l.component, l.amountCents])).toEqual([
        ['pv', 2600],
        ['battery', 6160],
      ]);
      expect(detail.body.payment.reference).toMatch(/^TX-/);
      expect(detail.body.delivery).toMatchObject({ channel: 'email', recipient: 'a•••@example.test' });
      expect((await auditActions(t, { entityId: invoiceId })).map((a) => a.action)).toContain('invoice.issued');

      const notified = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, adminAUserId), eq(notifications.type, 'billing.payment_succeeded'))));
      expect(notified.length).toBeGreaterThanOrEqual(1);
      const again = await post(`/billing/events/${eventId}/quotes`, {}, adminA).expect(409);
      expect(again.body.code).toBe('ALREADY_PAID');
    });

    it('lists, exports, downloads and resends receipts (limited per hour)', async () => {
      const list = await get('/billing/invoices', viewerA).expect(200);
      const row = list.body.items.find((i: { id: string }) => i.id === invoiceId);
      expect(row).toMatchObject({ units: 219, unitPriceCents: 40, totalCents: 8760, status: 'issued' });

      const csv = await get('/billing/invoices/export', adminA).expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.headers['content-disposition']).toContain(`invoices_${companyCode.toLowerCase()}-`);
      expect(csv.text).toContain('Payment reference');

      const link = await post(`/billing/invoices/${invoiceId}/download-url`, {}, adminA).expect(200);
      expect(link.body.url).toBeTruthy();
      expect((await auditActions(t, { entityId: invoiceId })).map((a) => a.action)).toContain('invoice.downloaded');

      for (let i = 0; i < 3; i++) await post(`/billing/invoices/${invoiceId}/resend`, {}, adminA).expect(202);
      await post(`/billing/invoices/${invoiceId}/resend`, { recipient: 'other@example.test' }, adminA).expect(429);
    });

    it('returns 404 for another company’s billing records', async () => {
      await get(`/billing/events/${eventId}`, adminB).expect(404);
      await post(`/billing/events/${eventId}/quotes`, {}, adminB).expect(404);
      await post(`/billing/events/${eventId}/checkout`, checkoutBody(randomUUID(), 'hosted'), adminB).expect(404);
      await post(`/billing/events/${eventId}/agreement`, { rowVersion: 1 }, adminB).expect(404);
      await get(`/billing/payments/${paymentId}`, adminB).expect(404);
      await post(`/billing/payments/${paymentId}/refresh`, {}, adminB).expect(404);
      await get(`/billing/invoices/${invoiceId}`, adminB).expect(404);
      await post(`/billing/invoices/${invoiceId}/download-url`, {}, adminB).expect(404);
      await post(`/billing/invoices/${invoiceId}/resend`, {}, adminB).expect(404);
      await get(`/billing/jobs/${jobId}/export-gate`, adminB).expect(404);
      await post(`/billing/jobs/${jobId}/export-event`, {}, adminB).expect(404);
      await get('/billing/events/not-a-uuid', adminA).expect(404);
      const listB = await get('/billing/invoices', adminB).expect(200);
      expect(listB.body.items.map((i: { id: string }) => i.id)).not.toContain(invoiceId);
    });

    it('charges only the increase when the job changes after payment (BRD-p12-20)', async () => {
      await reapproveWithUnits(t, companyA, jobId, 70, 154);
      const gate = await post(`/billing/jobs/${jobId}/export-event`, {}, adminA).expect(200);
      expect(gate.body).toMatchObject({ state: 'payment_required', kind: 'delta', jobVersion: 2 });
      const quoted = await post(`/billing/events/${gate.body.billingEventId}/quotes`, {}, adminA).expect(201);
      expect(quoted.body.event).toMatchObject({ kind: 'delta', pvUnits: 5, batteryUnits: 0, priorPaidUnits: 219, triggerLabel: 'Changed job export' });
      expect(quoted.body.quote).toMatchObject({ totalUnits: 5, feeCents: 200, totalCents: 200 });
    });
  });

  describe('prepaid credits (C22 "Use prepaid units", C36)', () => {
    let coveredJobId: string;

    it('settles with credits alone: no provider, reservation consumed, A$0.00 receipt', async () => {
      await grantCredits(t, companyA, 300);
      const { jobId, eventId, quote } = await quotedExport();
      coveredJobId = jobId;
      expect(quote).toMatchObject({ creditBalanceUnits: 300, creditsApplied: 219, creditsValueCents: 8760 });
      const res = await post(`/billing/events/${eventId}/checkout`, checkoutBody(quote.id, 'credits'), adminA).expect(201);
      expect(res.body).toMatchObject({ status: 'succeeded', redirectUrl: null });
      const payment = await paymentRow(res.body.paymentId);
      expect(payment).toMatchObject({ method: 'credits', status: 'succeeded', verifiedVia: 'credits_only', amountCents: 0, creditsAppliedUnits: 219 });
      expect(await eventRow(eventId)).toMatchObject({ status: 'covered', settlement: 'prepaid_credits', creditsAppliedUnits: 219, feeCents: 8760 });
      expect(await balance(companyA)).toMatchObject({ availableUnits: 81, reservedUnits: 0, usedUnits: 219 });
      const gate = await get(`/billing/jobs/${jobId}/export-gate`, viewerA).expect(200);
      expect(gate.body).toMatchObject({ state: 'covered', paidPaymentId: res.body.paymentId });

      await t.drainOutbox();
      const view = await get(`/billing/payments/${res.body.paymentId}`, viewerA).expect(200);
      const detail = await get(`/billing/invoices/${view.body.invoice.id}`, viewerA).expect(200);
      expect(detail.body).toMatchObject({ totalCents: 0, amountReceivedCents: 0, creditsAppliedUnits: 219, payment: { method: 'credits' } });
      expect(detail.body.lines.find((l: { component: string }) => l.component === 'credits_applied')).toMatchObject({ units: 219, amountCents: -8760 });
    });

    it('reserves credits for the balance and releases them when the card is declined', async () => {
      const { eventId, quote } = await quotedExport();
      expect(quote.creditsApplied).toBe(81);
      const res = await post(`/billing/events/${eventId}/checkout`, checkoutBody(quote.id, 'credits'), adminA).expect(201);
      const payment = await paymentRow(res.body.paymentId);
      expect(payment).toMatchObject({ method: 'credits_and_hosted', amountCents: (219 - 81) * 40, creditsAppliedUnits: 81 });
      expect(await balance(companyA)).toMatchObject({ availableUnits: 0, reservedUnits: 81 });

      await sandbox(res.body.redirectUrl, 'decline').expect(200);
      expect((await paymentRow(res.body.paymentId)).status).toBe('failed');
      expect(await balance(companyA)).toMatchObject({ availableUnits: 81, reservedUnits: 0 });
      const held = await t.db.systemTx((tx) => tx.select().from(creditReservations).where(eq(creditReservations.billingEventId, eventId)));
      expect(held.every((r) => r.status === 'released')).toBe(true);
      const view = await get(`/billing/payments/${res.body.paymentId}`, viewerA).expect(200);
      expect(view.body.payment).toMatchObject({ status: 'failed', failureCategory: 'card_declined' });
      expect(view.body.billingEvent.status).toBe('failed');
      const notice = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.userId, adminAUserId), eq(notifications.type, 'billing.payment_failed'))));
      expect(notice[0].title).toMatch(/^Payment unsuccessful • SL-/);
      // Retry: a fresh quote and checkout are allowed after a failure.
      await post(`/billing/events/${eventId}/quotes`, {}, adminA).expect(201);
    });

    it('rejects a stale quote and a credits checkout after the balance changed', async () => {
      const { eventId, quote } = await quotedExport({ pv: 200, battery: 0 });
      expect(quote.creditsApplied).toBeLessThan(200);
      await grantCredits(t, companyA, 5);
      const conflict = await post(`/billing/events/${eventId}/checkout`, checkoutBody(quote.id, 'credits'), adminA).expect(409);
      expect(conflict.body.code).toBe('CREDITS_CHANGED');
      const fresh = await post(`/billing/events/${eventId}/quotes`, {}, adminA).expect(201);
      const expired = await post(`/billing/events/${eventId}/checkout`, checkoutBody(quote.id, 'hosted'), adminA).expect(409);
      expect(expired.body.code).toBe('QUOTE_EXPIRED');
      expect(fresh.body.quote.id).not.toBe(quote.id);
    });

    it('credits a reduction after the company agrees it (BRD-p12-20)', async () => {
      const before = (await balance(companyA)).availableUnits;
      await reapproveWithUnits(t, companyA, coveredJobId, 60, 150);
      const gate = await post(`/billing/jobs/${coveredJobId}/export-event`, {}, adminA).expect(200);
      expect(gate.body.state).toBe('agreement_required');
      const view = await get(`/billing/events/${gate.body.billingEventId}`, adminA).expect(200);
      expect(view.body.event).toMatchObject({ kind: 'delta', totalUnits: 0, creditUnits: 9, creditValueCents: 360 });
      const conflict = await post(`/billing/events/${gate.body.billingEventId}/quotes`, {}, adminA).expect(409);
      expect(conflict.body.code).toBe('AGREEMENT_REQUIRED');
      await post(`/billing/events/${gate.body.billingEventId}/agreement`, { rowVersion: view.body.event.rowVersion + 5 }, adminA).expect(409);
      const agreed = await post(`/billing/events/${gate.body.billingEventId}/agreement`, { rowVersion: view.body.event.rowVersion }, adminA).expect(200);
      expect(agreed.body.event).toMatchObject({ status: 'covered', settlement: 'no_charge' });
      await t.drainOutbox();
      expect((await balance(companyA)).availableUnits).toBe(before + 9);
      const after = await get(`/billing/jobs/${coveredJobId}/export-gate`, viewerA).expect(200);
      expect(after.body.state).toBe('not_required');
    });

    it('settles a changed job with no extra units at no charge', async () => {
      const { jobId, eventId, quote } = await quotedExport({ pv: 12, battery: 0 });
      await post(`/billing/events/${eventId}/checkout`, checkoutBody(quote.id, 'credits'), adminA).expect(201);
      await reapproveWithUnits(t, companyA, jobId, 12, 0);
      const gate = await post(`/billing/jobs/${jobId}/export-event`, {}, adminA).expect(200);
      expect(gate.body).toMatchObject({ state: 'not_required', kind: 'delta' });
    });

    it('never charges zero when the rule is unverified (BRD p11)', async () => {
      const job = await createApprovedJob(t, companyA, adminAUserId, { basis: 'example_only' });
      const res = await post(`/billing/jobs/${job.jobId}/export-event`, {}, adminA).expect(422);
      expect(res.body.code).toBe('ESTIMATE_UNAVAILABLE');
    });
  });

  describe('credit purchases (C46, C49)', () => {
    it('previews from the plan price and buys through hosted checkout once verified', async () => {
      const before = (await balance(companyA)).availableUnits;
      const preview = await post('/billing/credit-purchases/preview', { units: 500 }, adminA).expect(200);
      expect(preview.body).toMatchObject({ units: 500, unitPriceCents: 40, amountCents: 20000, taxCents: 0, totalCents: 20000, balanceBefore: before, balanceAfter: before + 500 });
      expect(preview.body.expiresOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const bad = await post('/billing/credit-purchases/preview', { units: 100001 }, adminA).expect(400);
      expect(bad.body.fieldErrors.units[0]).toContain('Enter between');

      const res = await post('/billing/credit-purchases', { units: 500 }, adminA).expect(201);
      expect(res.body.number).toMatch(/^CR-\d{3,}$/);
      const dup = await post('/billing/credit-purchases', { units: 20 }, adminA).expect(409);
      expect(dup.body.code).toBe('PURCHASE_PENDING');
      const summary = await get('/billing/summary', adminA).expect(200);
      expect(summary.body.creditPurchase.pendingPaymentId).toBe(res.body.paymentId);

      await sandbox(res.body.redirectUrl, 'pay').expect(200);
      expect((await balance(companyA)).availableUnits).toBe(before + 500);
      await t.drainOutbox();
      const view = await get(`/billing/payments/${res.body.paymentId}`, viewerA).expect(200);
      expect(view.body.creditPurchase).toMatchObject({ number: res.body.number, units: 500, openingBalance: before, closingBalance: before + 500, status: 'paid' });
      expect(view.body.invoice.number).toMatch(/^INV-/);
      const detail = await get(`/billing/invoices/${view.body.invoice.id}`, viewerA).expect(200);
      expect(detail.body).toMatchObject({ kind: 'credit_purchase', totalCents: 20000, creditPurchase: { number: res.body.number } });
      await get(`/billing/payments/${res.body.paymentId}`, adminB).expect(404);
    });

    it('lets a cancelled checkout be retried', async () => {
      const res = await post('/billing/credit-purchases', { units: 25 }, adminA).expect(201);
      await sandbox(res.body.redirectUrl, 'cancel').expect(200);
      const view = await get(`/billing/payments/${res.body.paymentId}`, adminA).expect(200);
      expect(view.body.payment.status).toBe('cancelled');
      expect(view.body.creditPurchase.status).toBe('cancelled');
      await post('/billing/credit-purchases', { units: 25 }, adminA).expect(201);
    });
  });

  describe('restricted companies and governance', () => {
    it('blocks quotes, checkout and purchases for a suspended company (COMPANY_RESTRICTED)', async () => {
      const c = await createCompanyWithAdmin(t, { tradingName: 'Bill Gamma Solar', status: 'suspended' });
      await subscribeToBillingPlan(t, c.company.id);
      const admin = await signIn(t, c.admin, 'company');
      const summary = await get('/billing/summary', admin).expect(200);
      expect(summary.body.company.restricted).toBe(true);
      expect(summary.body.creditPurchase.blockers.map((b: { code: string }) => b.code)).toContain('company_restricted');
      const id = randomUUID();
      expect((await post(`/billing/events/${id}/quotes`, {}, admin).expect(403)).body.code).toBe('COMPANY_RESTRICTED');
      expect((await post('/billing/credit-purchases/preview', { units: 5 }, admin).expect(403)).body.code).toBe('COMPANY_RESTRICTED');
    });

    it('holds receipts while the invoice issuer is not configured, then issues them', async () => {
      await configureInvoiceIssuer(t, null);
      const { eventId, quote } = await quotedExport({ pv: 3, battery: 0 });
      await grantCredits(t, companyA, 3);
      const fresh = await post(`/billing/events/${eventId}/quotes`, {}, adminA).expect(201);
      const res = await post(`/billing/events/${eventId}/checkout`, checkoutBody(fresh.body.quote.id, 'credits'), adminA).expect(201);
      expect(quote.id).not.toBe(fresh.body.quote.id);
      await t.drainOutbox();
      expect(await t.db.systemTx((tx) => tx.select().from(invoices).where(eq(invoices.paymentId, res.body.paymentId)))).toHaveLength(0);
      const summary = await get('/billing/summary', adminA).expect(200);
      expect(summary.body.invoicing).toMatchObject({ issuerConfigured: false });
      expect(summary.body.invoicing.awaitingReceipt).toBeGreaterThanOrEqual(1);

      await configureInvoiceIssuer(t);
      await t.app.get(BillingSettlementService).sweepNow();
      await t.drainOutbox();
      expect(await t.db.systemTx((tx) => tx.select().from(invoices).where(eq(invoices.paymentId, res.body.paymentId)))).toHaveLength(1);
    });

    it('blocks charging when a tax policy has no rate', async () => {
      await setPlatformSetting(t, 'billing.taxPolicy', 'gst_exclusive');
      const job = await createApprovedJob(t, companyA, adminAUserId, { pv: 2, battery: 0 });
      const gate = await post(`/billing/jobs/${job.jobId}/export-event`, {}, adminA).expect(200);
      const res = await post(`/billing/events/${gate.body.billingEventId}/quotes`, {}, adminA).expect(422);
      expect(res.body.code).toBe('TAX_NOT_CONFIGURED');
      await setPlatformSetting(t, 'billing.taxRateBp', 1000);
      const ok = await post(`/billing/events/${gate.body.billingEventId}/quotes`, {}, adminA).expect(201);
      expect(ok.body.quote).toMatchObject({ feeCents: 80, taxCents: 8, totalCents: 88, taxPolicy: 'gst_exclusive' });
      await setPlatformSetting(t, 'billing.taxPolicy', 'to_be_confirmed');
      await setPlatformSetting(t, 'billing.taxRateBp', null);
    });

    it('exposes the export gate to other modules', async () => {
      const job = await createApprovedJob(t, companyB, adminBUserId, { pv: 1, battery: 1 });
      const gate = t.app.get(BillingGateService);
      const seen: string[] = [];
      gate.registerSettledListener(async (e) => {
        seen.push(e.billingEventId);
      });
      const created = await t.db.systemTx(() => gate.ensureExportEvent(companyB, job.jobId, adminBUserId));
      expect(created.state).toBe('payment_required');
      expect(await t.db.systemTx(() => gate.isExportSettled(companyB, job.jobId, 1))).toBe(false);
      expect(seen).toEqual([]);
    });
  });
});
