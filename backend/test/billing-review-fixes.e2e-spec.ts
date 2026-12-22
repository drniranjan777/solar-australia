/**
 * Wave 3c review fixes (billing and exports):
 * - included units are held from checkout start, so two open hosted checkouts can never both draw the
 *   same allowance; a failure frees them; a late success after another checkout drew them is not applied;
 * - a decline followed by a success (Stripe Checkout retries in the same session) re-holds and consumes
 *   the prepaid credits the charge was reduced by, or leaves the capture unapplied when they are gone;
 * - a fully refunded export no longer counts as paid: the re-approved job is charged as a fresh export;
 * - restricted companies cannot generate or retry packs, and a payment settled while restricted does not
 *   queue the pack, but packs already paid for can still be downloaded (BRD p5).
 * Each route used here also has tenant isolation (404) and permission (403) coverage.
 */
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { billingEvents, companies, companySubscriptions, creditReservations, payments, reportExports, type ReportCover } from '../src/database/schema';
import { AuthModule } from '../src/modules/auth/auth.module';
import { BillingModule } from '../src/modules/billing/billing.module';
import { LedgerModule } from '../src/modules/ledger/ledger.module';
import { LedgerService } from '../src/modules/ledger/ledger.service';
import { PaymentsModule } from '../src/modules/payments/payments.module';
import { SettlementService } from '../src/modules/payments/settlement.service';
import { ReportsModule } from '../src/modules/reports/reports.module';
import { authHeader, createCompanyWithAdmin, createMember, createPlatformAdmin, signIn, stepUp, type SignedIn } from './support/auth';
import { configureInvoiceIssuer, createApprovedJob, reapproveWithUnits, subscribeToBillingPlan } from './support/billing';
import { grantCredits } from './support/ledger';
import { configureSandbox } from './support/payments';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('billing review fixes (wave 3c)', () => {
  let t: TestApp;

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown, s: SignedIn, key: string = randomUUID()) =>
    t.http.post(`${API}${path}`).set(authHeader(s)).set('Idempotency-Key', key).send(body as object);
  const sessionOf = (redirectUrl: string) => redirectUrl.split('/sandbox/checkout/')[1];
  const sandbox = (redirectUrl: string, outcome: 'pay' | 'decline' | 'cancel') =>
    t.http.post(`${API}/webhooks/payment/sandbox/checkout/${sessionOf(redirectUrl)}`).type('form').send({ outcome });
  const checkoutBody = (quoteId: string, method: 'hosted' | 'credits') => ({ quoteId, method, billingName: 'Review Fix Pty Ltd', receiptEmail: 'accounts@example.test' });
  const paymentRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(payments).where(eq(payments.id, id))))[0];
  const eventRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(billingEvents).where(eq(billingEvents.id, id))))[0];
  const subRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(companySubscriptions).where(eq(companySubscriptions.id, id))))[0];
  const balance = (companyId: string) => t.db.systemTx(() => t.app.get(LedgerService).balance(companyId));

  async function company(name: string, plan: Parameters<typeof subscribeToBillingPlan>[2] = {}) {
    const c = await createCompanyWithAdmin(t, { tradingName: name });
    const admin = await signIn(t, c.admin, 'company');
    await stepUp(t, admin);
    const { subscriptionId } = await subscribeToBillingPlan(t, c.company.id, plan);
    return { companyId: c.company.id, userId: c.admin.userId, admin, subscriptionId };
  }

  async function quoted(c: { companyId: string; userId: string; admin: SignedIn }, pv: number, battery = 0) {
    const job = await createApprovedJob(t, c.companyId, c.userId, { pv, battery });
    const gate = await post(`/billing/jobs/${job.jobId}/export-event`, {}, c.admin).expect(200);
    const q = await post(`/billing/events/${gate.body.billingEventId}/quotes`, {}, c.admin).expect(201);
    return { jobId: job.jobId, eventId: gate.body.billingEventId as string, quote: q.body.quote as Record<string, any> };
  }

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, LedgerModule, PaymentsModule, BillingModule, ReportsModule] });
    const owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    await configureSandbox(t, owner);
    await configureInvoiceIssuer(t);
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('included units are held from checkout start (BRD p5)', () => {
    it('never lets two open checkouts use the same included units, and frees them on failure', async () => {
      const c = await company('Included Units Solar', { includedUnits: 100 });
      const a = await quoted(c, 150);
      const b = await quoted(c, 150);
      // Both quotes were made while nothing was held.
      expect(a.quote).toMatchObject({ includedUnitsApplied: 100, feeCents: 2000 });
      expect(b.quote).toMatchObject({ includedUnitsApplied: 100, feeCents: 2000 });

      const startA = await post(`/billing/events/${a.eventId}/checkout`, checkoutBody(a.quote.id, 'hosted'), c.admin).expect(201);
      expect((await eventRow(a.eventId)).includedUnitsApplied).toBe(100);
      // B's quote counted units that A now holds: refused, and a fresh quote has none left.
      const refused = await post(`/billing/events/${b.eventId}/checkout`, checkoutBody(b.quote.id, 'hosted'), c.admin).expect(409);
      expect(refused.body.code).toBe('CREDITS_CHANGED');
      const requoted = await post(`/billing/events/${b.eventId}/quotes`, {}, c.admin).expect(201);
      expect(requoted.body.quote).toMatchObject({ includedUnitsApplied: 0, feeCents: 6000 });

      // A is declined: its units are free again for B.
      await sandbox(startA.body.redirectUrl, 'decline').expect(200);
      const freed = await post(`/billing/events/${b.eventId}/quotes`, {}, c.admin).expect(201);
      expect(freed.body.quote).toMatchObject({ includedUnitsApplied: 100, feeCents: 2000 });
      const startB = await post(`/billing/events/${b.eventId}/checkout`, checkoutBody(freed.body.quote.id, 'hosted'), c.admin).expect(201);

      // A late success for A after B took the units is captured but not applied (reconciliation).
      const late = await t.db.systemTx(() => t.app.get(SettlementService).applySuccess(startA.body.paymentId, { verifiedVia: 'webhook' }));
      expect(late).toBe('orphaned');
      expect((await eventRow(a.eventId)).status).toBe('failed');
      expect((await subRow(c.subscriptionId)).includedUnitsUsed).toBe(0);

      await sandbox(startB.body.redirectUrl, 'pay').expect(200);
      expect(await eventRow(b.eventId)).toMatchObject({ status: 'paid', includedUnitsApplied: 100 });
      expect((await subRow(c.subscriptionId)).includedUnitsUsed).toBe(100);
      const third = await quoted(c, 150);
      expect(third.quote).toMatchObject({ includedUnitsApplied: 0, feeCents: 6000 });
    });

    it('settles included-units-only checkouts once and refuses a second draw with 409, not 500', async () => {
      const c = await company('Included Only Solar', { includedUnits: 40 });
      const a = await quoted(c, 40);
      const b = await quoted(c, 40);
      expect(a.quote).toMatchObject({ includedUnitsApplied: 40, totalCents: 0 });
      expect(b.quote).toMatchObject({ includedUnitsApplied: 40, totalCents: 0 });
      const covered = await post(`/billing/events/${a.eventId}/checkout`, checkoutBody(a.quote.id, 'hosted'), c.admin).expect(201);
      expect(covered.body).toMatchObject({ status: 'succeeded', redirectUrl: null });
      const second = await post(`/billing/events/${b.eventId}/checkout`, checkoutBody(b.quote.id, 'hosted'), c.admin).expect(409);
      expect(second.body.code).toBe('CREDITS_CHANGED');
      expect((await subRow(c.subscriptionId)).includedUnitsUsed).toBe(40);
    });

    it('keeps the routes tenant-isolated and permission-checked', async () => {
      const c = await company('Included Iso Solar', { includedUnits: 10 });
      const other = await company('Included Iso Other Solar');
      const a = await quoted(c, 20);
      await post(`/billing/events/${a.eventId}/checkout`, checkoutBody(a.quote.id, 'hosted'), other.admin).expect(404);
      await post(`/billing/events/${a.eventId}/quotes`, {}, other.admin).expect(404);
      const reader = await signIn(t, await createMember(t, c.companyId, [{ permissions: ['billing.read'], webAccess: true }]), 'company');
      await post(`/billing/events/${a.eventId}/checkout`, checkoutBody(a.quote.id, 'hosted'), reader).expect(403);
    });
  });

  describe('decline then success in the same checkout (credits + card shortfall)', () => {
    it('re-holds and consumes the released credits instead of leaving them unused', async () => {
      const c = await company('Retry Credits Solar');
      await grantCredits(t, c.companyId, 10);
      const x = await quoted(c, 50);
      const start = await post(`/billing/events/${x.eventId}/checkout`, checkoutBody(x.quote.id, 'credits'), c.admin).expect(201);
      expect(await paymentRow(start.body.paymentId)).toMatchObject({ amountCents: 1600, creditsAppliedUnits: 10 });
      const settlement = t.app.get(SettlementService);
      await t.db.systemTx(() => settlement.applyFailure(start.body.paymentId, { state: 'failed', providerKey: 'sandbox', failureCode: 'card_declined' }));
      expect(await balance(c.companyId)).toMatchObject({ availableUnits: 10, reservedUnits: 0 });

      expect(await t.db.systemTx(() => settlement.applySuccess(start.body.paymentId, { verifiedVia: 'webhook' }))).toBe('applied');
      expect(await balance(c.companyId)).toMatchObject({ availableUnits: 0, reservedUnits: 0, usedUnits: 10 });
      expect(await eventRow(x.eventId)).toMatchObject({ status: 'paid', creditsAppliedUnits: 10, settlement: 'mixed' });
      const holds = await t.db.systemTx((tx) => tx.select().from(creditReservations).where(eq(creditReservations.billingEventId, x.eventId)));
      expect(holds.map((h) => h.status).sort()).toEqual(['consumed', 'released']);
    });

    it('leaves the capture unapplied when the credits were spent in between', async () => {
      const c = await company('Retry Spent Solar');
      await grantCredits(t, c.companyId, 10);
      const x = await quoted(c, 50);
      const start = await post(`/billing/events/${x.eventId}/checkout`, checkoutBody(x.quote.id, 'credits'), c.admin).expect(201);
      const settlement = t.app.get(SettlementService);
      await t.db.systemTx(() => settlement.applyFailure(start.body.paymentId, { state: 'failed', providerKey: 'sandbox', failureCode: 'card_declined' }));
      await t.db.systemTx(() =>
        t.app.get(LedgerService).adjust({ companyId: c.companyId, units: -10, idempotencyKey: `spend:${randomUUID()}`, description: 'Spent elsewhere', reason: 'Test', createdBy: null }),
      );
      expect(await t.db.systemTx(() => settlement.applySuccess(start.body.paymentId, { verifiedVia: 'webhook' }))).toBe('orphaned');
      expect((await eventRow(x.eventId)).status).toBe('failed');
      expect(await paymentRow(start.body.paymentId)).toMatchObject({ status: 'succeeded' });
      expect(await balance(c.companyId)).toMatchObject({ availableUnits: 0, reservedUnits: 0, usedUnits: 0 });
    });
  });

  describe('refunded exports (BRD p12 charge once per first approved export)', () => {
    it('charges a re-approved job again in full after a full refund', async () => {
      const c = await company('Refund Reapprove Solar');
      await grantCredits(t, c.companyId, 30);
      const x = await quoted(c, 30);
      await post(`/billing/events/${x.eventId}/checkout`, checkoutBody(x.quote.id, 'credits'), c.admin).expect(201);
      // The state RefundsService.confirm writes for a full refund.
      await t.db.systemTx((tx) => tx.update(billingEvents).set({ status: 'refunded', refundedCents: 1200 }).where(eq(billingEvents.id, x.eventId)));
      const locked = await get(`/billing/jobs/${x.jobId}/export-gate`, c.admin).expect(200);
      expect(locked.body.state).toBe('blocked');
      expect(locked.body.blockers.map((b: { code: string }) => b.code)).toContain('refunded');

      await reapproveWithUnits(t, c.companyId, x.jobId, 30, 0);
      const fresh = await post(`/billing/jobs/${x.jobId}/export-event`, {}, c.admin).expect(200);
      // Charged in full (the job keeps one "export" event, so the re-charge is a delta against nothing paid).
      expect(fresh.body).toMatchObject({ state: 'payment_required', kind: 'delta' });
      expect(await eventRow(fresh.body.billingEventId)).toMatchObject({ totalUnits: 30, priorPaidUnits: 0, creditUnits: 0, previousEventId: x.eventId });
      const q = await post(`/billing/events/${fresh.body.billingEventId}/quotes`, {}, c.admin).expect(201);
      expect(q.body.quote).toMatchObject({ totalUnits: 30, feeCents: 1200 });
    });

    it('still bills only the increase after a paid (not refunded) export', async () => {
      const c = await company('Refund Control Solar');
      await grantCredits(t, c.companyId, 30);
      const x = await quoted(c, 30);
      await post(`/billing/events/${x.eventId}/checkout`, checkoutBody(x.quote.id, 'credits'), c.admin).expect(201);
      await reapproveWithUnits(t, c.companyId, x.jobId, 35, 0);
      const delta = await post(`/billing/jobs/${x.jobId}/export-event`, {}, c.admin).expect(200);
      expect(delta.body).toMatchObject({ state: 'payment_required', kind: 'delta' });
      expect(await eventRow(delta.body.billingEventId)).toMatchObject({ totalUnits: 5 });
    });
  });

  describe('C19 report fee view after a failed payment', () => {
    it('points at the failed attempt until a new checkout starts', async () => {
      const c = await company('Failed Fee Solar');
      const x = await quoted(c, 5);
      const before = await get(`/jobs/${x.jobId}/report`, c.admin).expect(200);
      expect(before.body.fee.failedPaymentId).toBeNull();
      const start = await post(`/billing/events/${x.eventId}/checkout`, checkoutBody(x.quote.id, 'hosted'), c.admin).expect(201);
      await sandbox(start.body.redirectUrl, 'decline').expect(200);
      const after = await get(`/jobs/${x.jobId}/report`, c.admin).expect(200);
      expect(after.body.fee).toMatchObject({ state: 'payment_required', failedPaymentId: start.body.paymentId });
      const other = await company('Failed Fee Other Solar');
      await get(`/jobs/${x.jobId}/report`, other.admin).expect(404);
      const payment = await get(`/billing/payments/${start.body.paymentId}`, c.admin).expect(200);
      expect(payment.body.payment.closedAt).not.toBeNull();
      expect(payment.body.payment.refundedCents).toBe(0);
    });
  });

  describe('restricted companies and packs (BRD p5)', () => {
    it('does not queue the pack of a payment settled after the company was suspended, and blocks generating it', async () => {
      const c = await company('Restricted Pack Solar');
      const x = await quoted(c, 5);
      const start = await post(`/billing/events/${x.eventId}/checkout`, checkoutBody(x.quote.id, 'hosted'), c.admin).expect(201);
      await t.db.systemTx((tx) => tx.update(companies).set({ status: 'suspended', suspendedAt: new Date(), suspendedReason: 'payment_overdue' }).where(eq(companies.id, c.companyId)));
      await sandbox(start.body.redirectUrl, 'pay').expect(200);
      expect((await eventRow(x.eventId)).status).toBe('paid');
      const packs = await t.db.systemTx((tx) => tx.select().from(reportExports).where(and(eq(reportExports.jobId, x.jobId), eq(reportExports.kind, 'evidence_pack'))));
      expect(packs).toHaveLength(0);

      const gate = await get(`/billing/jobs/${x.jobId}/export-gate`, c.admin).expect(200);
      expect(gate.body.state).toBe('paid');
      expect(gate.body.blockers.map((b: { code: string }) => b.code)).toContain('company_restricted');
      const downloader = await signIn(t, await createMember(t, c.companyId, [{ permissions: ['jobs.read', 'reports.download'], webAccess: true }]), 'company');
      // Nothing was generated, so there is no pack to download.
      await post(`/jobs/${x.jobId}/reports/1/download-url`, {}, downloader).expect(404);
      expect((await post(`/jobs/${x.jobId}/reports/1/generate`, {}, downloader).expect(403)).body.code).toBe('COMPANY_RESTRICTED');
      // Other tenants still see 404 and members without the permission 403 (checked before restriction).
      const other = await company('Restricted Pack Other Solar');
      await post(`/jobs/${x.jobId}/reports/1/download-url`, {}, other.admin).expect(404);
      const jobsOnly = await signIn(t, await createMember(t, c.companyId, [{ permissions: ['jobs.read'], webAccess: true }]), 'company');
      await post(`/jobs/${x.jobId}/reports/1/download-url`, {}, jobsOnly).expect(403);
    });

    it.each(['suspended', 'expired'] as const)('keeps a paid pack downloadable when the company is %s, while new exports stay blocked', async (status) => {
      const c = await company(`Redownload ${status} Solar`);
      const x = await quoted(c, 5);
      const unpaid = await quoted(c, 7);
      const start = await post(`/billing/events/${x.eventId}/checkout`, checkoutBody(x.quote.id, 'hosted'), c.admin).expect(201);
      await sandbox(start.body.redirectUrl, 'pay').expect(200);
      // The pack as the worker leaves it (rendering itself is covered by reports.e2e-spec).
      const [pack] = await t.db.systemTx((tx) => tx.select().from(reportExports).where(and(eq(reportExports.jobId, x.jobId), eq(reportExports.kind, 'evidence_pack'))));
      const storageKey = `companies/${c.companyId}/reports/${x.jobId}/pack-v1.pdf`;
      const cover: ReportCover = {
        jobNumber: 'SL-TEST',
        jobName: 'Paid pack',
        siteAddress: '1 Test Street',
        leadInstallerName: null,
        systemLabel: 'PV',
        dcKw: null,
        usableKwh: null,
        serialsAccepted: 0,
        serialsRequired: 0,
        signaturesDocsStatus: 'not_required',
        indicativeStcs: 5,
        coverAssetId: null,
      };
      await t.db.systemTx((tx) =>
        tx
          .update(reportExports)
          .set({ status: 'ready', storageKey, sha256: 'a'.repeat(64), manifestSha256: 'b'.repeat(64), byteSize: 10, pageCount: 1, generatedAt: new Date(), cover })
          .where(eq(reportExports.id, pack!.id)),
      );
      await t.db.systemTx((tx) =>
        tx
          .update(companies)
          .set(status === 'suspended' ? { status, suspendedAt: new Date(), suspendedReason: 'payment_overdue' } : { status })
          .where(eq(companies.id, c.companyId)),
      );

      const gate = await get(`/billing/jobs/${x.jobId}/export-gate`, c.admin).expect(200);
      expect(gate.body.state).toBe('paid');
      const downloader = await signIn(t, await createMember(t, c.companyId, [{ permissions: ['jobs.read', 'reports.download'], webAccess: true }]), 'company');
      const detail = await get(`/jobs/${x.jobId}/reports/1`, downloader).expect(200);
      expect(detail.body.downloadable).toBe(true);
      const link = await post(`/jobs/${x.jobId}/reports/1/download-url`, {}, downloader).expect(200);
      expect(link.body.url).toEqual(expect.any(String));

      // New exports stay blocked: an unpaid job, checkout, generate and retry.
      const blocked = await get(`/billing/jobs/${unpaid.jobId}/export-gate`, c.admin).expect(200);
      expect(blocked.body.state).toBe('blocked');
      expect((await post(`/billing/events/${unpaid.eventId}/checkout`, checkoutBody(unpaid.quote.id, 'hosted'), c.admin).expect(403)).body.code).toBe('COMPANY_RESTRICTED');
      expect((await post(`/jobs/${x.jobId}/reports`, {}, c.admin).expect(403)).body.code).toBe('COMPANY_RESTRICTED');
      expect((await post(`/jobs/${x.jobId}/reports/1/generate`, {}, downloader).expect(403)).body.code).toBe('COMPANY_RESTRICTED');

      const other = await company(`Redownload ${status} Other Solar`);
      await post(`/jobs/${x.jobId}/reports/1/download-url`, {}, other.admin).expect(404);
    });
  });
});
