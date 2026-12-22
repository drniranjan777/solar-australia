/**
 * Platform overview and reports (S02, S19; BRD p5 "What the reports count", p2 pilot measures): paid units
 * of settled billing events, captured less refunds by transaction date, failures and investigations,
 * estimates kept apart from paid usage (also per company), filters (company, plan, job type, basis),
 * company breakdown and rate versions, CSV export with audit, pilot baselines with a second-person
 * approval, period validation and 403s.
 */
import { AuthModule } from '../src/modules/auth/auth.module';
import { PlatformReportsModule } from '../src/modules/platform-reports/platform-reports.module';
import { auditActions, authHeader, createCompanyWithAdmin, createPlatformAdmin, signIn, stepUp, type SignedIn } from './support/auth';
import { createConfirmedRefund } from './support/ledger';
import { addDays, createActivePlan, platformToday, subscribe, type TestPlan } from './support/plans';
import { createChargedExport, createFailedAttempt, createUnbilledEstimate } from './support/platform-reports';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('platform overview and reports (S02, S19)', () => {
  let t: TestApp;
  let owner: SignedIn;
  let finance: SignedIn;
  let support: SignedIn;
  let companyAdmin: SignedIn;
  let companyA: string;
  let companyB: string;
  let growth: TestPlan;
  let scale: TestPlan;
  const today = platformToday();

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown, s: SignedIn) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, PlatformReportsModule] });
    owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    finance = await signIn(t, await createPlatformAdmin(t, { role: 'platform_finance' }), 'platform');
    support = await signIn(t, await createPlatformAdmin(t, { role: 'platform_support' }), 'platform');
    const a = await createCompanyWithAdmin(t, { tradingName: 'Report Alpha Solar' });
    const b = await createCompanyWithAdmin(t, { tradingName: 'Report Beta Solar' });
    companyA = a.company.id;
    companyB = b.company.id;
    companyAdmin = await signIn(t, a.admin, 'company');
    growth = await createActivePlan(t, { name: 'Growth' });
    scale = await createActivePlan(t, { name: 'Scale' });
    await subscribe(t, companyA, growth);
    await subscribe(t, companyB, scale);

    // Company A: two charges (one PV only), a refund, a failed attempt and an unbilled estimate.
    const first = await createChargedExport(t, companyA, growth, { pvUnits: 65, batteryUnits: 154, installationDate: addDays(today, -40) });
    await createChargedExport(t, companyA, growth, { pvUnits: 30, batteryUnits: 0, jobType: 'PV', installationDate: today });
    await createConfirmedRefund(t, companyA, first.paymentId, { requestedBy: owner.user.userId, approverId: finance.user.userId }, { amountCents: 800, units: 20 });
    await createFailedAttempt(t, companyA, growth);
    await createUnbilledEstimate(t, companyA, 120);
    // Company B: one charge on Scale.
    await createChargedExport(t, companyB, scale, { pvUnits: 50, batteryUnits: 0, jobType: 'PV' });
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('permissions', () => {
    it('refuses company sessions and platform users without the report permission', async () => {
      await get('/platform/dashboard/summary', companyAdmin).expect(403);
      await get('/platform/reports/summary', companyAdmin).expect(403);
      await get('/platform/reports/summary', support).expect(403);
      await get('/platform/reports/export?section=companies', support).expect(403);
      await get('/platform/dashboard/summary', support).expect(200);
      await post('/platform/reports/pilot-baselines', {}, support).expect(403);
    });
  });

  describe('S02 platform overview', () => {
    it('counts paid units, net receipts, failures and estimates for a company (cash basis)', async () => {
      const res = await get(`/platform/dashboard/summary?companyId=${companyA}`, finance).expect(200);
      expect(res.body).toMatchObject({
        paidStcs: 249,
        pvStcs: 95,
        batteryStcs: 154,
        estimatedStcs: 120,
        capturedCents: 249 * 40,
        refundsCents: 800,
        netReceiptsCents: 249 * 40 - 800,
        failedPayments: 1,
        needInvestigation: 1,
      });
      expect(res.body.range).toMatchObject({ to: today });
    });

    it('filters by plan and job type', async () => {
      const scaleOnly = await get(`/platform/dashboard/summary?planId=${scale.planId}`, finance).expect(200);
      expect(scaleOnly.body).toMatchObject({ paidStcs: 50, capturedCents: 2000, refundsCents: 0 });
      const pvOnly = await get(`/platform/dashboard/summary?companyId=${companyA}&jobType=PV`, finance).expect(200);
      expect(pvOnly.body.paidStcs).toBe(30);
    });

    it('returns a daily series with the estimated series kept apart', async () => {
      const res = await get(`/platform/dashboard/paid-units-series?companyId=${companyA}`, finance).expect(200);
      expect(res.body.interval).toBe('day');
      const point = res.body.points.find((p: { date: string }) => p.date === today);
      expect(point).toMatchObject({ paidUnits: 249, estimatedUnits: 120 });
      const long = await get(`/platform/dashboard/paid-units-series?from=${addDays(today, -300)}&to=${today}`, finance).expect(200);
      expect(long.body.interval).toBe('month');
    });

    it('lists companies by plan, jobs by status and recent company activity without customer details', async () => {
      const plans = await get('/platform/dashboard/companies-by-plan', finance).expect(200);
      expect(plans.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ planName: 'Growth', companies: 1 }), expect.objectContaining({ planName: 'Scale', companies: 1 })]));
      const jobs = await get(`/platform/dashboard/jobs-by-status?companyId=${companyA}`, finance).expect(200);
      // Fixture jobs are drafts (not counted): the six S02 tiles are always returned.
      expect(jobs.body.items.map((i: { state: string }) => i.state)).toEqual(['assigned', 'in_progress', 'in_review', 'rework', 'approved', 'exported']);
      expect(jobs.body.items.every((i: { count: number }) => i.count === 0)).toBe(true);
      expect(JSON.stringify(jobs.body)).not.toMatch(/customer|address/i);
      const activity = await get('/platform/dashboard/company-activity?limit=5', finance).expect(200);
      const rowA = activity.body.items.find((i: { companyId: string }) => i.companyId === companyA);
      expect(rowA).toMatchObject({ planName: 'Growth', paidStcs: 249, serviceFeesCents: 249 * 40 - 800, estimatedStcs: 120 });
    });

    it('validates the period', async () => {
      await get(`/platform/dashboard/summary?from=${today}&to=${addDays(today, -1)}`, finance).expect(400);
      await get(`/platform/dashboard/summary?from=${addDays(today, -800)}&to=${today}`, finance).expect(400);
      await get('/platform/dashboard/summary?from=2026-02-30', finance).expect(400);
    });
  });

  describe('S19 platform reports', () => {
    it('summarises with open discrepancies and hides tax until a policy is agreed', async () => {
      const res = await get(`/platform/reports/summary?companyId=${companyA}`, finance).expect(200);
      expect(res.body).toMatchObject({ basis: 'transaction', paidStcs: 249, netReceiptsCents: 249 * 40 - 800, taxCents: null, taxPolicy: 'to_be_confirmed' });
      expect(typeof res.body.openDiscrepancies).toBe('number');
    });

    it('counts units by installation date on the operational basis while money stays cash', async () => {
      const res = await get(`/platform/reports/summary?companyId=${companyA}&basis=installation&from=${today}&to=${today}`, finance).expect(200);
      expect(res.body.paidStcs).toBe(30);
      expect(res.body.capturedCents).toBe(249 * 40);
    });

    it('breaks down by company with sorting and pagination', async () => {
      const res = await get('/platform/reports/companies?sort=paidUnits:desc&pageSize=10', finance).expect(200);
      expect(res.body.items[0]).toMatchObject({ companyId: companyA, paidStcs: 249, planName: 'Growth' });
      expect(res.body.total).toBeGreaterThanOrEqual(2);
      await get('/platform/reports/companies?sort=bogus', finance).expect(400);
    });

    it('groups paid usage by rate version', async () => {
      const res = await get('/platform/reports/rate-versions', finance).expect(200);
      const g = res.body.items.find((i: { planVersionId: string }) => i.planVersionId === growth.versionId);
      expect(g).toMatchObject({ label: 'Growth • v1', pvRateCents: 40, paidUnits: 249, capturedCents: 249 * 40, refundsCents: 800, netCents: 249 * 40 - 800 });
    });

    it('exports each section as CSV and audits it', async () => {
      for (const section of ['companies', 'daily', 'rate-versions', 'reconciliation']) {
        const res = await get(`/platform/reports/export?section=${section}`, finance).expect(200);
        expect(res.headers['content-type']).toContain('text/csv');
      }
      const companies = await get('/platform/reports/export?section=companies', finance).expect(200);
      expect(companies.text).toContain('Report Alpha Solar');
      await get('/platform/reports/export?section=everything', finance).expect(400);
      expect((await auditActions(t, { action: 'reports.exported' })).length).toBeGreaterThanOrEqual(5);
    });
  });

  describe('pilot measure baselines (BRD p2)', () => {
    let baselineId: string;

    it('records a baseline that a different person approves with step-up', async () => {
      const bad = await post('/platform/reports/pilot-baselines', { measure: 'paid_units', periodStart: today, periodEnd: addDays(today, -3), value: 10, unit: 'units', source: 'Manual count' }, finance);
      expect(bad.status).toBe(400);
      const res = await post(
        '/platform/reports/pilot-baselines',
        { measure: 'paid_units', periodStart: addDays(today, -30), periodEnd: addDays(today, -1), value: 1250, unit: 'units', sampleSize: 40, source: 'S19 export for the first pilot month' },
        finance,
      ).expect(201);
      baselineId = res.body.id;
      expect(res.body).toMatchObject({ status: 'proposed', value: '1250.0000' });
      await stepUp(t, finance);
      const self = await post(`/platform/reports/pilot-baselines/${baselineId}/approve`, { rowVersion: res.body.rowVersion }, finance);
      expect(self.status).toBe(403);
      await post(`/platform/reports/pilot-baselines/${baselineId}/approve`, { rowVersion: res.body.rowVersion }, owner).expect(403);
      await stepUp(t, owner);
      const ok = await post(`/platform/reports/pilot-baselines/${baselineId}/approve`, { rowVersion: res.body.rowVersion, note: 'Matches the pilot export' }, owner).expect(200);
      expect(ok.body).toMatchObject({ status: 'approved', decidedBy: { id: owner.user.userId } });
      await post(`/platform/reports/pilot-baselines/${baselineId}/reject`, { rowVersion: ok.body.rowVersion, note: 'Too late' }, owner).expect(409);
    });

    it('shows the approved baseline beside the current value', async () => {
      const res = await get('/platform/reports/pilot-measures', finance).expect(200);
      const paid = res.body.items.find((i: { measure: string }) => i.measure === 'paid_units');
      expect(paid.baseline).toMatchObject({ id: baselineId, status: 'approved' });
      expect(paid.current).toBe(299);
      const firstPass = res.body.items.find((i: { measure: string }) => i.measure === 'first_pass_approval_rate');
      expect(firstPass.current).toBeNull();
      const list = await get('/platform/reports/pilot-baselines?status=approved', finance).expect(200);
      expect(list.body.items.map((b: { id: string }) => b.id)).toContain(baselineId);
    });

    it('supersedes the previous approved baseline', async () => {
      const next = await post(
        '/platform/reports/pilot-baselines',
        { measure: 'paid_units', periodStart: addDays(today, -60), periodEnd: addDays(today, -31), value: 900, unit: 'units', source: 'Corrected count' },
        finance,
      ).expect(201);
      await stepUp(t, owner);
      await post(`/platform/reports/pilot-baselines/${next.body.id}/approve`, { rowVersion: next.body.rowVersion }, owner).expect(200);
      const list = await get('/platform/reports/pilot-baselines', finance).expect(200);
      expect(list.body.items.find((b: { id: string }) => b.id === baselineId).status).toBe('superseded');
    });
  });
});
