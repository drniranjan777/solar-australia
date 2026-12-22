/**
 * STC usage ledger and credits (S14, S14-A, S25; BRD p5 STC controls and usage reporting, p11 second
 * review, p12 reserve/consume/release and immutable ledger): LedgerService postings (integer units,
 * idempotent, never negative, append-only), the S14 read model, KPIs, filters and CSV export, credit
 * adjustments with a named second reviewer and step-up, the company credit statement with tenant
 * isolation, and 403s for users without the permissions.
 */
import { eq, sql } from 'drizzle-orm';
import { companyCreditBalances, creditLedgerEntries, notifications } from '../src/database/schema';
import { AuthModule } from '../src/modules/auth/auth.module';
import { LedgerModule } from '../src/modules/ledger/ledger.module';
import { LedgerService } from '../src/modules/ledger/ledger.service';
import { auditActions, authHeader, createCompanyWithAdmin, createPlatformAdmin, signIn, stepUp, type SignedIn } from './support/auth';
import { createConfirmedRefund, createOpenBillingEvent, createPaidExport, grantCredits } from './support/ledger';
import { addDays, platformToday } from './support/plans';
import { AuditModule } from '../src/modules/audit/audit.module';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('usage ledger and credits (S14, S14-A, S25)', () => {
  let t: TestApp;
  let requester: SignedIn;
  let reviewer: SignedIn;
  let viewer: SignedIn;
  let support: SignedIn;
  let adminA: SignedIn;
  let adminB: SignedIn;
  let companyA: string;
  let companyB: string;
  let ledger: LedgerService;

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown, s: SignedIn) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const balanceOf = async (companyId: string) =>
    (await t.db.systemTx((tx) => tx.select().from(companyCreditBalances).where(eq(companyCreditBalances.companyId, companyId))))[0];

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, LedgerModule] });
    ledger = t.app.get(LedgerService);
    requester = await signIn(t, await createPlatformAdmin(t, { role: 'platform_finance' }), 'platform');
    reviewer = await signIn(t, await createPlatformAdmin(t, { role: 'platform_finance' }), 'platform');
    viewer = await signIn(t, await createPlatformAdmin(t, { role: 'platform_viewer' }), 'platform');
    support = await signIn(t, await createPlatformAdmin(t, { role: 'platform_support' }), 'platform');
    const a = await createCompanyWithAdmin(t, { tradingName: 'Ledger Alpha Solar' });
    const b = await createCompanyWithAdmin(t, { tradingName: 'Ledger Beta Solar' });
    companyA = a.company.id;
    companyB = b.company.id;
    adminA = await signIn(t, a.admin, 'company');
    adminB = await signIn(t, b.admin, 'company');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('permissions', () => {
    it('refuses platform users without ledger permissions', async () => {
      await get('/platform/ledger/summary', support).expect(403);
      await get('/platform/ledger/entries', support).expect(403);
      await get('/platform/ledger/entries/export', support).expect(403);
      await get(`/platform/companies/${companyA}/credits`, support).expect(403);
      await get('/platform/credit-adjustments', support).expect(403);
    });

    it('lets a viewer read but not request adjustments', async () => {
      await get('/platform/ledger/summary', viewer).expect(200);
      await post(`/platform/companies/${companyA}/credit-adjustments`, {}, viewer).expect(403);
      await get('/platform/credit-adjustments/reviewers', viewer).expect(403);
    });

    it('refuses company sessions on platform ledger endpoints and platform sessions on the company statement', async () => {
      await get('/platform/ledger/entries', adminA).expect(403);
      await get('/billing/credits/ledger', requester).expect(403);
    });
  });

  describe('LedgerService', () => {
    it('posts idempotent integer entries and keeps balances non-negative', async () => {
      const first = await grantCredits(t, companyA, 100, 'svc:grant-1');
      const again = await grantCredits(t, companyA, 100, 'svc:grant-1');
      expect(first.replayed).toBe(false);
      expect(again.replayed).toBe(true);
      expect(again.entry.id).toBe(first.entry.id);
      expect(first.entry.reference).toMatch(/^LE-\d{6}$/);
      expect(await balanceOf(companyA)).toMatchObject({ availableUnits: 100, reservedUnits: 0, usedUnits: 0 });

      await expect(
        t.db.systemTx(() => ledger.expire({ companyId: companyA, units: 101, idempotencyKey: 'svc:expire-too-many', description: 'Too many' })),
      ).rejects.toMatchObject({ code: 'INSUFFICIENT_CREDITS' });
      await expect(
        t.db.systemTx(() => ledger.credit({ companyId: companyA, entryType: 'grant', units: 1.5, idempotencyKey: 'svc:frac', description: 'x' })),
      ).rejects.toThrow(RangeError);
    });

    it('reserves, consumes and releases credits', async () => {
      const one = await createOpenBillingEvent(t, companyA, 30);
      const held = await t.db.systemTx(() => ledger.reserve({ companyId: companyA, billingEventId: one.billingEventId, units: 30, jobId: one.jobId }));
      expect(held.reservation.reference).toMatch(/^RES-\d{4,}$/);
      expect(held.balance).toEqual({ availableUnits: 70, reservedUnits: 30, usedUnits: 0 });
      const replay = await t.db.systemTx(() => ledger.reserve({ companyId: companyA, billingEventId: one.billingEventId, units: 30 }));
      expect(replay.replayed).toBe(true);
      await expect(t.db.systemTx(() => ledger.reserve({ companyId: companyA, billingEventId: one.billingEventId, units: 31 }))).rejects.toMatchObject({
        code: 'RESERVATION_EXISTS',
      });

      const used = await t.db.systemTx(() => ledger.consume(held.reservation.id));
      expect(used.balance).toEqual({ availableUnits: 70, reservedUnits: 0, usedUnits: 30 });
      expect((await t.db.systemTx(() => ledger.consume(held.reservation.id))).replayed).toBe(true);
      await expect(t.db.systemTx(() => ledger.release(held.reservation.id, 'manual'))).rejects.toMatchObject({ code: 'RESERVATION_CONSUMED' });

      const two = await createOpenBillingEvent(t, companyA, 20);
      const second = await t.db.systemTx(() => ledger.reserve({ companyId: companyA, billingEventId: two.billingEventId, units: 20 }));
      const released = await t.db.systemTx(() => ledger.release(second.reservation.id, 'checkout_cancelled'));
      expect(released.balance).toEqual({ availableUnits: 70, reservedUnits: 0, usedUnits: 30 });
      expect(released.reservation).toMatchObject({ status: 'released', releaseReason: 'checkout_cancelled' });

      const three = await createOpenBillingEvent(t, companyA, 500);
      await expect(t.db.systemTx(() => ledger.reserve({ companyId: companyA, billingEventId: three.billingEventId, units: 500 }))).rejects.toMatchObject({
        code: 'INSUFFICIENT_CREDITS',
      });
    });

    it('keeps ledger entries append-only', async () => {
      await expect(t.db.systemTx((tx) => tx.execute(sql`update credit_ledger_entries set units = 1 where company_id = ${companyA}`))).rejects.toThrow();
      await expect(t.db.systemTx((tx) => tx.execute(sql`delete from credit_ledger_entries where company_id = ${companyA}`))).rejects.toThrow();
    });
  });

  describe('S14 read model', () => {
    let paid: Awaited<ReturnType<typeof createPaidExport>>;

    beforeAll(async () => {
      paid = await createPaidExport(t, companyA, { units: 219, amountCents: 8760 });
      await createConfirmedRefund(t, companyA, paid.paymentId, { requestedBy: requester.user.userId, approverId: reviewer.user.userId }, { units: 120, amountCents: 4200 });
      await createPaidExport(t, companyB, { units: 58, amountCents: 2030 });
    });

    it('summarises paid, reserved, reversed, available and estimated units', async () => {
      const res = await get(`/platform/ledger/summary?companyId=${companyA}`, viewer).expect(200);
      expect(res.body).toMatchObject({ paidUnits: 219, reservedUnits: 0, reversedUnits: 120, availableCredits: 70, estimatedUnits: 0 });
      expect(res.body.company).toMatchObject({ id: companyA, tradingName: 'Ledger Alpha Solar' });
      const all = await get('/platform/ledger/summary', viewer).expect(200);
      expect(all.body.paidUnits).toBeGreaterThanOrEqual(219 + 58);
    });

    it('lists payments, reversals, reservations and grants with signed units and cents', async () => {
      const res = await get(`/platform/ledger/entries?companyId=${companyA}&pageSize=50`, viewer).expect(200);
      const byType = (type: string) => res.body.items.filter((r: { eventType: string }) => r.eventType === type);
      expect(byType('export_paid')[0]).toMatchObject({
        reference: paid.paymentReference,
        units: 219,
        amountCents: 8760,
        status: 'paid',
        statusLabel: 'Paid',
        jobNumber: paid.jobNumber,
        target: { type: 'payment', id: paid.paymentId },
      });
      expect(byType('reversal')[0]).toMatchObject({ units: -120, amountCents: -4200, status: 'refunded', target: { type: 'payment', id: paid.paymentId } });
      expect(byType('reservation').map((r: { status: string }) => r.status).sort()).toEqual(['released', 'used']);
      expect(byType('credit_grant')[0]).toMatchObject({ units: 100, status: 'posted', target: null, amountCents: null });
      expect(res.body.items.every((r: { company: { id: string } }) => r.company.id === companyA)).toBe(true);
    });

    it('filters by search and event type, and rejects ranges over 24 months', async () => {
      const search = await get(`/platform/ledger/entries?q=${paid.jobNumber}`, viewer).expect(200);
      expect(search.body.items.length).toBeGreaterThanOrEqual(2);
      expect(search.body.items.every((r: { jobNumber: string }) => r.jobNumber === paid.jobNumber)).toBe(true);
      const reversals = await get('/platform/ledger/entries?eventType=reversal', viewer).expect(200);
      expect(reversals.body.items.every((r: { eventType: string }) => r.eventType === 'reversal')).toBe(true);
      const old = await get(`/platform/ledger/entries?from=${addDays(platformToday(), -800)}&to=${platformToday()}`, viewer).expect(400);
      expect(old.body.fieldErrors.to).toBeDefined();
      const empty = await get(`/platform/ledger/entries?from=2020-01-01&to=2020-01-31`, viewer).expect(200);
      expect(empty.body).toMatchObject({ items: [], total: 0 });
    });

    it('exports the filtered rows as CSV and audits the export', async () => {
      const res = await get(`/platform/ledger/entries/export?companyId=${companyA}`, viewer).expect(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toMatch(/solara-usage-ledger_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv/);
      const text = res.text.replace(/^﻿/, '');
      expect(text.split('\r\n')[0]).toBe(
        'reference,occurred_at_local,occurred_at_utc,company_code,company_name,event,status,units,amount_aud,currency,job_number,invoice_number,quote_reference,plan_version,rate_cents,provider_payment_id',
      );
      expect(text).toContain(paid.paymentReference);
      expect(text).toContain('A$87.60');
      expect(text).not.toContain('Ledger Beta Solar');
      expect((await auditActions(t, { actorUserId: viewer.user.userId })).map((a) => a.action)).toContain('ledger.exported');
    });
  });

  describe('credit adjustments (S25, S14-A)', () => {
    let adjustmentId: string;

    it('lists eligible second reviewers, excluding the requester', async () => {
      const res = await get('/platform/credit-adjustments/reviewers', requester).expect(200);
      const ids = res.body.items.map((r: { id: string }) => r.id);
      expect(ids).toContain(reviewer.user.userId);
      expect(ids).not.toContain(requester.user.userId);
      expect(ids).not.toContain(viewer.user.userId);
    });

    it('validates the request', async () => {
      const base = { direction: 'add', units: 20, reference: 'CS-9001', reason: 'Duplicate reservation released after reconciliation', secondReviewerId: reviewer.user.userId };
      const self = await post(`/platform/companies/${companyA}/credit-adjustments`, { ...base, secondReviewerId: requester.user.userId }, requester).expect(400);
      expect(self.body.fieldErrors.secondReviewerId).toBeDefined();
      const ineligible = await post(`/platform/companies/${companyA}/credit-adjustments`, { ...base, secondReviewerId: viewer.user.userId }, requester).expect(400);
      expect(ineligible.body.fieldErrors.secondReviewerId).toBeDefined();
      const bad = await post(`/platform/companies/${companyA}/credit-adjustments`, { ...base, reference: 'case 1', reason: 'short', units: 0 }, requester).expect(400);
      expect(Object.keys(bad.body.fieldErrors).sort()).toEqual(['reason', 'reference', 'units']);
      const tooMany = await post(`/platform/companies/${companyA}/credit-adjustments`, { ...base, direction: 'remove', units: 71 }, requester).expect(422);
      expect(tooMany.body).toMatchObject({ code: 'INSUFFICIENT_CREDITS', message: 'Cannot remove more than 70 available units.' });
    });

    it('requests an adjustment and notifies the named reviewer; the balance is unchanged', async () => {
      const res = await post(
        `/platform/companies/${companyA}/credit-adjustments`,
        { direction: 'add', units: 20, reference: 'cs-9001', reason: 'Duplicate reservation released after reconciliation', secondReviewerId: reviewer.user.userId },
        requester,
      ).expect(201);
      expect(res.body).toMatchObject({ reference: 'CS-9001', status: 'awaiting_approval', secondReviewer: { id: reviewer.user.userId } });
      adjustmentId = res.body.id;
      expect((await balanceOf(companyA)).availableUnits).toBe(70);
      const dup = await post(
        `/platform/companies/${companyA}/credit-adjustments`,
        { direction: 'add', units: 5, reference: 'CS-9001', reason: 'Another correction for the same case', secondReviewerId: reviewer.user.userId },
        requester,
      ).expect(409);
      expect(dup.body.code).toBe('REFERENCE_IN_USE');
      const inbox = await t.db.systemTx((tx) => tx.select().from(notifications).where(eq(notifications.userId, reviewer.user.userId)));
      expect(inbox.map((n) => n.title)).toContain('Credit adjustment awaiting your review • CS-9001');
      const credits = await get(`/platform/companies/${companyA}/credits`, requester).expect(200);
      expect(credits.body).toMatchObject({ availableUnits: 70, usedUnits: 30, pendingAdjustments: [{ id: adjustmentId, reference: 'CS-9001', units: 20 }] });
      const listed = await get(`/platform/ledger/entries?eventType=credit_adjustment&companyId=${companyA}`, viewer).expect(200);
      expect(listed.body.items[0]).toMatchObject({ reference: 'CS-9001', units: 20, status: 'awaiting_approval', target: { type: 'adjustment', id: adjustmentId } });
      // S25 sends the requester to /activity?ref=CS-9001: the S18 reference filter finds the request.
      const activity = await get('/platform/audit-events?ref=CS-9001', requester).expect(200);
      expect(activity.body.items.map((e: { action: string }) => e.action)).toContain('ledger.adjustment_requested');
      expect(activity.body.items[0].reference).toBe('CS-9001');
    });

    it('shows viewer flags and enforces the second-person rule', async () => {
      const asRequester = await get(`/platform/credit-adjustments/${adjustmentId}`, requester).expect(200);
      expect(asRequester.body).toMatchObject({ status: 'pending', statusLabel: 'Awaiting approval', currentAvailableUnits: 70, projectedAvailableUnits: 90 });
      expect(asRequester.body.viewer).toMatchObject({ isRequester: true, canApprove: false, canWithdraw: true });
      const asReviewer = await get(`/platform/credit-adjustments/${adjustmentId}`, reviewer).expect(200);
      expect(asReviewer.body.viewer).toMatchObject({ isReviewer: true, canApprove: true, canReject: true, canWithdraw: false });

      await stepUp(t, requester);
      const self = await post(`/platform/credit-adjustments/${adjustmentId}/approve`, { rowVersion: asRequester.body.rowVersion }, requester).expect(403);
      expect(self.body.code).toBe('SELF_APPROVAL_NOT_ALLOWED');
      const notMine = await post(`/platform/credit-adjustments/${adjustmentId}/withdraw`, { rowVersion: asRequester.body.rowVersion }, reviewer).expect(403);
      expect(notMine.body.code).toBe('NOT_REQUESTER');
      const noNote = await post(`/platform/credit-adjustments/${adjustmentId}/reject`, { rowVersion: asRequester.body.rowVersion }, reviewer).expect(400);
      expect(noNote.body.fieldErrors.note).toBeDefined();
    });

    it('needs step-up to approve, then posts one ledger entry under the lock', async () => {
      const detail = await get(`/platform/credit-adjustments/${adjustmentId}`, reviewer).expect(200);
      const noStepUp = await post(`/platform/credit-adjustments/${adjustmentId}/approve`, { rowVersion: detail.body.rowVersion }, reviewer).expect(403);
      expect(noStepUp.body.code).toBe('STEP_UP_REQUIRED');
      await stepUp(t, reviewer);
      await post(`/platform/credit-adjustments/${adjustmentId}/approve`, { rowVersion: detail.body.rowVersion + 1 }, reviewer).expect(409);
      const res = await post(`/platform/credit-adjustments/${adjustmentId}/approve`, { rowVersion: detail.body.rowVersion, note: 'Checked.' }, reviewer).expect(200);
      expect(res.body).toMatchObject({ status: 'approved', availableBefore: 70, availableAfter: 90, decidedBy: { id: reviewer.user.userId }, decisionNote: 'Checked.' });
      expect(res.body.ledgerEntry.reference).toMatch(/^LE-\d{6}$/);
      expect(res.body.viewer.canApprove).toBe(false);
      expect((await balanceOf(companyA)).availableUnits).toBe(90);
      const [entry] = await t.db.systemTx((tx) => tx.select().from(creditLedgerEntries).where(eq(creditLedgerEntries.adjustmentId, adjustmentId)));
      expect(entry).toMatchObject({ entryType: 'adjustment', units: 20, availableDelta: 20, availableAfter: 90, createdBy: requester.user.userId, approvedBy: reviewer.user.userId });
      const again = await post(`/platform/credit-adjustments/${adjustmentId}/approve`, { rowVersion: res.body.rowVersion }, reviewer).expect(409);
      expect(again.body.code).toBe('ADJUSTMENT_DECIDED');
      const actions = (await auditActions(t, { entityId: adjustmentId })).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['ledger.adjustment_requested', 'ledger.adjustment_approved']));
    });

    it('refuses an approval that would make the balance negative, and supports reject and withdraw', async () => {
      const removal = await post(
        `/platform/companies/${companyA}/credit-adjustments`,
        { direction: 'remove', units: 90, reference: 'CS-9002', reason: 'Credits granted to the wrong company', secondReviewerId: reviewer.user.userId },
        requester,
      ).expect(201);
      await t.db.systemTx(() => ledger.expire({ companyId: companyA, units: 10, idempotencyKey: 'svc:expire-10', description: 'Credits expired' }));
      const detail = await get(`/platform/credit-adjustments/${removal.body.id}`, reviewer).expect(200);
      await stepUp(t, reviewer);
      const short = await post(`/platform/credit-adjustments/${removal.body.id}/approve`, { rowVersion: detail.body.rowVersion }, reviewer).expect(422);
      expect(short.body).toMatchObject({ code: 'INSUFFICIENT_CREDITS', message: 'Only 80 units are available. Ask the requester to submit a new adjustment.' });
      const rejected = await post(`/platform/credit-adjustments/${removal.body.id}/reject`, { rowVersion: detail.body.rowVersion, note: 'No longer covered.' }, reviewer).expect(200);
      expect(rejected.body).toMatchObject({ status: 'rejected', decisionNote: 'No longer covered.' });

      const third = await post(
        `/platform/companies/${companyA}/credit-adjustments`,
        { direction: 'add', units: 5, reference: 'CS-9003', reason: 'Goodwill credit for delayed onboarding', secondReviewerId: reviewer.user.userId },
        requester,
      ).expect(201);
      const withdrawn = await post(`/platform/credit-adjustments/${third.body.id}/withdraw`, { rowVersion: 1 }, requester).expect(200);
      expect(withdrawn.body.status).toBe('withdrawn');
      expect((await balanceOf(companyA)).availableUnits).toBe(80);
    });
  });

  describe('company credit statement (/billing/credits/ledger)', () => {
    it("shows the company its own entries and balance, never another company's", async () => {
      const a = await get('/billing/credits/ledger?pageSize=100', adminA).expect(200);
      expect(a.body.balance).toEqual({ availableUnits: 80, reservedUnits: 0, usedUnits: 30 });
      expect(a.body.total).toBe(7);
      expect(a.body.items.map((i: { label: string }) => i.label)).toEqual(expect.arrayContaining(['Credit grant', 'Credits reserved', 'Credits used', 'Credit adjustment']));
      // C21 month grid: opening + movements = closing, and closing equals the live availability.
      const totals = a.body.totals;
      expect(totals.openingAvailable).toBe(0);
      expect(totals.closingAvailable).toBe(80);
      expect(totals.usedUnits).toBe(30);
      expect(totals.grants + totals.purchases + totals.adjustments - totals.holds + totals.releases - totals.expired).toBe(totals.closingAvailable - totals.openingAvailable);
      const future = await get('/billing/credits/ledger?from=2099-01-01&to=2099-01-31', adminA).expect(200);
      expect(future.body.totals).toMatchObject({ openingAvailable: 80, closingAvailable: 80, purchases: 0, holds: 0 });

      await grantCredits(t, companyB, 5, 'svc:grant-b');
      const b = await get('/billing/credits/ledger?pageSize=100', adminB).expect(200);
      expect(b.body.balance.availableUnits).toBe(5);
      expect(b.body.total).toBe(1);
      const aIds = new Set(a.body.items.map((i: { id: string }) => i.id));
      expect(b.body.items.some((i: { id: string }) => aIds.has(i.id))).toBe(false);

      const csv = await get('/billing/credits/ledger/export', adminB).expect(200);
      expect(csv.text).toContain('Credit grant');
      expect(csv.text).not.toContain('Credits reserved');
    });
  });
});
