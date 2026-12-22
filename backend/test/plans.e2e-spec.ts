/**
 * Plans and rate versions (S05, S06; BRD p5 plan builder and unit pricing, p12 prospective prices):
 * plan cards, draft create/autosave/discard, validation (whole cents, non-negative), optimistic
 * concurrency, fee preview (BRD worked example as a fixture only), impact, schedule (step-up, change
 * note, overlap, inclusive effectiveTo of the predecessor), cancel, the activation sweep, notifications
 * to affected companies, permissions (403 for platform users without platform.plans.manage and for
 * company sessions) and audit entries.
 */
import { and, eq, sql } from 'drizzle-orm';
import { notifications, planVersions, plans } from '../src/database/schema';
import { rowsOf } from '../src/database/rows';
import { AuthModule } from '../src/modules/auth/auth.module';
import { PlansModule } from '../src/modules/plans/plans.module';
import { PlansService } from '../src/modules/plans/plans.service';
import { auditActions, authHeader, createCompanyWithAdmin, createPlatformAdmin, signIn, stepUp, type SignedIn } from './support/auth';
import { addDays, createActivePlan, platformToday, seedFeatureFlags, subscribe } from './support/plans';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('plans (S05, S06)', () => {
  let t: TestApp;
  let owner: SignedIn;
  let support: SignedIn;
  let companyAdmin: SignedIn;
  let companyAdminUserId: string;
  let companyId: string;
  const today = platformToday();

  const get = (path: string, s: SignedIn = owner) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown = {}, s: SignedIn = owner) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const patch = (path: string, body: unknown, s: SignedIn = owner) => t.http.patch(`${API}${path}`).set(authHeader(s)).send(body as object);

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, PlansModule] });
    await seedFeatureFlags(t, ['prepaid_credits', 'remote_signing']);
    owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    support = await signIn(t, await createPlatformAdmin(t, { role: 'platform_support' }), 'platform');
    const { company, admin } = await createCompanyWithAdmin(t);
    companyId = company.id;
    companyAdminUserId = admin.userId;
    companyAdmin = await signIn(t, admin, 'company');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('permissions', () => {
    it('refuses platform users without plan permissions', async () => {
      await get('/platform/plans/options', support).expect(403);
      await post('/platform/plans', { name: 'Nope plan' }, support).expect(403);
    });

    it('refuses company sessions on platform plan endpoints', async () => {
      await get('/platform/plans', companyAdmin).expect(403);
      await get('/platform/feature-flags', companyAdmin).expect(403);
    });
  });

  describe('draft lifecycle', () => {
    let planId: string;
    let versionId: string;
    let rowVersion: number;

    it('creates a plan with Draft v1 (S06 /plans/new)', async () => {
      const res = await post('/platform/plans', { name: 'Pilot E2E', userLimit: 10, pvRateCents: 40, batteryRateCents: 40, eligibleJobTypes: ['PV', 'PVB'], features: ['prepaid_credits'] }).expect(201);
      planId = res.body.planId;
      versionId = res.body.versionId;
      rowVersion = res.body.version.rowVersion;
      expect(res.body.version).toMatchObject({ versionNo: 1, status: 'draft', editable: true, name: 'Pilot E2E', pvRateCents: 40, features: ['prepaid_credits'] });
      const list = await get('/platform/plans').expect(200);
      const card = list.body.items.find((p: { id: string }) => p.id === planId);
      expect(card).toMatchObject({ status: 'draft', pricing: 'pending', activeVersion: null, draftVersionId: versionId, companiesCount: 0 });
      expect((await auditActions(t, { entityId: planId })).map((a) => a.action)).toContain('plan.created');
    });

    it('rejects a duplicate plan name, unknown flags and job types outside the pilot', async () => {
      const dup = await post('/platform/plans', { name: 'pilot e2e' }).expect(400);
      expect(dup.body.fieldErrors.name).toBeDefined();
      const flag = await post('/platform/plans', { name: 'Flag plan', features: ['not_a_flag'] }).expect(400);
      expect(flag.body.fieldErrors.features).toBeDefined();
      const types = await post('/platform/plans', { name: 'Battery plan', eligibleJobTypes: ['BAT'] }).expect(400);
      expect(types.body.fieldErrors.eligibleJobTypes).toBeDefined();
    });

    it('autosaves the draft with optimistic concurrency and whole-cent validation', async () => {
      const frac = await patch(`/platform/plans/${planId}/versions/${versionId}`, { rowVersion, pvRateCents: 40.5 }).expect(400);
      expect(frac.body.fieldErrors.pvRateCents[0]).toMatch(/whole number of cents/i);
      const neg = await patch(`/platform/plans/${planId}/versions/${versionId}`, { rowVersion, batteryRateCents: -1 }).expect(400);
      expect(neg.body.fieldErrors.batteryRateCents[0]).toMatch(/can't be negative/);
      const past = await patch(`/platform/plans/${planId}/versions/${versionId}`, { rowVersion, effectiveFrom: addDays(today, -1) }).expect(400);
      expect(past.body.fieldErrors.effectiveFrom).toBeDefined();

      const ok = await patch(`/platform/plans/${planId}/versions/${versionId}`, { rowVersion, batteryRateCents: 35, includedUnits: 0, effectiveFrom: today }).expect(200);
      expect(ok.body).toMatchObject({ batteryRateCents: 35, effectiveFrom: today, rowVersion: rowVersion + 1 });
      await patch(`/platform/plans/${planId}/versions/${versionId}`, { rowVersion, batteryRateCents: 30 }).expect(409);
      rowVersion = ok.body.rowVersion;
      const restored = await patch(`/platform/plans/${planId}/versions/${versionId}`, { rowVersion, batteryRateCents: 40 }).expect(200);
      rowVersion = restored.body.rowVersion;
    });

    it('previews the fee in integer cents (BRD example used as a fixture only)', async () => {
      const res = await post(`/platform/plans/${planId}/versions/${versionId}/fee-preview`, { pvUnits: 65, batteryUnits: 154 }).expect(200);
      expect(res.body).toMatchObject({ totalUnits: 219, pvAmountCents: 2600, batteryAmountCents: 6160, totalCents: 8760, includedApplied: 0 });
      const withIncluded = await post(`/platform/plans/${planId}/versions/${versionId}/fee-preview`, { pvUnits: 65, batteryUnits: 154, includedUnits: 100 }).expect(200);
      expect(withIncluded.body).toMatchObject({ includedPvUnits: 65, includedBatteryUnits: 35, totalCents: 119 * 40, allocation: 'pv_first' });
    });

    it('returns form options with the billing trigger decision gate closed', async () => {
      const res = await get('/platform/plans/options').expect(200);
      expect(res.body.billingEvents).toEqual([{ value: 'first_approved_export', label: 'First approved export', enabled: true, disabledReason: null }]);
      expect(res.body.billingTriggerDecision).toMatchObject({ gate: 'billing_trigger_alternatives', approved: false });
      expect(res.body.feePreviewSample).toEqual({ pvUnits: 65, batteryUnits: 154 });
      const pv = res.body.jobTypes.find((j: { value: string }) => j.value === 'PV');
      expect(pv.enabled).toBe(true);
      const disabled = res.body.jobTypes.filter((j: { enabled: boolean }) => !j.enabled);
      expect(disabled.every((j: { disabledReason: string }) => j.disabledReason === 'Outside the pilot')).toBe(true);
      expect(res.body.featureFlags.map((f: { code: string }) => f.code)).toEqual(expect.arrayContaining(['prepaid_credits', 'remote_signing']));
    });

    it('needs step-up and a change note to schedule, then activates a version that starts today', async () => {
      await post(`/platform/plans/${planId}/versions/${versionId}/schedule`, { rowVersion, changeNote: 'Pilot pricing.' }).expect(403);
      await stepUp(t, owner);
      const noNote = await post(`/platform/plans/${planId}/versions/${versionId}/schedule`, { rowVersion }).expect(400);
      expect(noNote.body.fieldErrors.changeNote).toBeDefined();
      const res = await post(`/platform/plans/${planId}/versions/${versionId}/schedule`, { rowVersion, changeNote: 'Pilot pricing.' }).expect(200);
      expect(res.body).toMatchObject({ status: 'active', editable: false, changeNote: 'Pilot pricing.' });
      expect(res.body.publishedBy.id).toBe(owner.user.userId);
      const plan = await get(`/platform/plans/${planId}`).expect(200);
      expect(plan.body).toMatchObject({ status: 'active', pricing: 'active' });
      expect(plan.body.activeVersion).toMatchObject({ versionNo: 1, pvRateCents: 40 });
      const actions = (await auditActions(t, { entityId: versionId })).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['plan.version.updated', 'plan.version.scheduled', 'plan.version.activated']));
    });

    it('keeps published versions read-only', async () => {
      const current = await get(`/platform/plans/${planId}/versions/${versionId}`).expect(200);
      const res = await patch(`/platform/plans/${planId}/versions/${versionId}`, { rowVersion: current.body.rowVersion, pvRateCents: 10 }).expect(409);
      expect(res.body.code).toBe('VERSION_NOT_DRAFT');
      await t.http.delete(`${API}/platform/plans/${planId}/versions/${versionId}?rowVersion=${current.body.rowVersion}`).set(authHeader(owner)).expect(409);
    });

    it('schedules a successor, sets the inclusive end of the predecessor and blocks overlapping drafts', async () => {
      const v2 = await post(`/platform/plans/${planId}/versions`, {}).expect(201);
      expect(v2.body).toMatchObject({ versionNo: 2, status: 'draft', basedOnVersionNo: 1, pvRateCents: 40, effectiveFrom: null });
      const dup = await post(`/platform/plans/${planId}/versions`, {}).expect(409);
      expect(dup.body.code).toBe('DRAFT_EXISTS');
      const from = addDays(today, 10);
      const saved = await patch(`/platform/plans/${planId}/versions/${v2.body.id}`, { rowVersion: v2.body.rowVersion, pvRateCents: 45, effectiveFrom: from }).expect(200);
      const scheduled = await post(`/platform/plans/${planId}/versions/${v2.body.id}/schedule`, { rowVersion: saved.body.rowVersion, changeNote: 'Higher PV rate.' }).expect(200);
      expect(scheduled.body.status).toBe('scheduled');
      const v1 = await get(`/platform/plans/${planId}/versions/${versionId}`).expect(200);
      expect(v1.body.effectiveTo).toBe(addDays(from, -1));

      const v3 = await post(`/platform/plans/${planId}/versions`, {}).expect(201);
      const v3saved = await patch(`/platform/plans/${planId}/versions/${v3.body.id}`, { rowVersion: v3.body.rowVersion, effectiveFrom: from }).expect(200);
      const impact = await get(`/platform/plans/${planId}/versions/${v3.body.id}/impact`).expect(200);
      expect(impact.body.draftStatus).toBe('review_needed');
      expect(impact.body.overlaps).toEqual([expect.objectContaining({ versionNo: 2, effectiveFrom: from })]);
      const clash = await post(`/platform/plans/${planId}/versions/${v3.body.id}/schedule`, { rowVersion: v3saved.body.rowVersion, changeNote: 'Clash.' }).expect(400);
      expect(clash.body.fieldErrors.effectiveFrom[0]).toMatch(/overlaps version 2/);

      // Cancelling v2 re-opens v1's period; the v3 draft can then be discarded.
      await post(`/platform/plans/${planId}/versions/${v2.body.id}/cancel`, { rowVersion: scheduled.body.rowVersion }).expect(400);
      const cancelled = await post(`/platform/plans/${planId}/versions/${v2.body.id}/cancel`, { rowVersion: scheduled.body.rowVersion, reason: 'Decision deferred.' }).expect(200);
      expect(cancelled.body).toMatchObject({ status: 'cancelled', cancelReason: 'Decision deferred.' });
      const v1again = await get(`/platform/plans/${planId}/versions/${versionId}`).expect(200);
      expect(v1again.body.effectiveTo).toBeNull();
      const discard = await t.http
        .delete(`${API}/platform/plans/${planId}/versions/${v3.body.id}?rowVersion=${v3saved.body.rowVersion}`)
        .set(authHeader(owner))
        .expect(200);
      expect(discard.body.planDeleted).toBe(false);
      const history = await get(`/platform/plans/${planId}/versions`).expect(200);
      expect(history.body.items.map((r: { versionNo: number; status: string }) => [r.versionNo, r.status])).toEqual([
        [2, 'cancelled'],
        [1, 'active'],
      ]);
    });

    it('removes a never-published plan when its only draft is discarded', async () => {
      const created = await post('/platform/plans', { name: 'Throwaway plan' }).expect(201);
      const res = await t.http
        .delete(`${API}/platform/plans/${created.body.planId}/versions/${created.body.versionId}?rowVersion=${created.body.version.rowVersion}`)
        .set(authHeader(owner))
        .expect(200);
      expect(res.body.planDeleted).toBe(true);
      await get(`/platform/plans/${created.body.planId}`).expect(404);
    });
  });

  describe('impact, notifications and activation', () => {
    it('lists affected companies, warns about seats and notifies primary administrators', async () => {
      const plan = await createActivePlan(t, { name: 'Impact plan', userLimit: 25 });
      await subscribe(t, companyId, plan);
      const draft = await post(`/platform/plans/${plan.planId}/versions`, {}).expect(201);
      const saved = await patch(`/platform/plans/${plan.planId}/versions/${draft.body.id}`, { rowVersion: draft.body.rowVersion, userLimit: 1, effectiveFrom: addDays(today, 5) }).expect(200);
      const impact = await get(`/platform/plans/${plan.planId}/versions/${draft.body.id}/impact`).expect(200);
      expect(impact.body).toMatchObject({ count: 1, currency: 'AUD', existingPayments: 'unchanged', draftStatus: 'ready', overlaps: [] });
      expect(impact.body.companies[0]).toMatchObject({ id: companyId, seatsUsed: 1, exceedsUserLimit: false });

      await stepUp(t, owner);
      await post(`/platform/plans/${plan.planId}/versions/${draft.body.id}/schedule`, { rowVersion: saved.body.rowVersion, changeNote: 'Seat change.' }).expect(200);
      const rows = await t.db.systemTx((tx) =>
        tx.select().from(notifications).where(and(eq(notifications.userId, companyAdminUserId), eq(notifications.type, 'plan.price_change'))),
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ companyId, entityId: draft.body.id });
      expect(rows[0].title).toContain('Impact plan plan price changes on');

      const card = (await get('/platform/plans').expect(200)).body.items.find((p: { id: string }) => p.id === plan.planId);
      expect(card).toMatchObject({ companiesCount: 1, scheduledVersion: { versionNo: 2, effectiveFrom: addDays(today, 5) } });

      // The activation sweep on the effective date archives v1 and activates v2.
      const service = t.app.get(PlansService);
      const later = new Date(Date.now() + 6 * 86_400_000);
      await expect(service.activateDue(later)).resolves.toMatchObject({ activated: 1, archived: 1 });
      const versions = await t.db.systemTx((tx) => tx.select().from(planVersions).where(eq(planVersions.planId, plan.planId)));
      expect(versions.find((v) => v.versionNo === 1)).toMatchObject({ status: 'archived', effectiveTo: addDays(today, 4) });
      expect(versions.find((v) => v.versionNo === 2)).toMatchObject({ status: 'active' });
      await expect(service.activateDue(later)).resolves.toMatchObject({ activated: 0 });
      const [planRow] = await t.db.systemTx((tx) => tx.select().from(plans).where(eq(plans.id, plan.planId)));
      expect(planRow.status).toBe('active');
    });

    it('never lets the database hold overlapping live periods', async () => {
      const count = await t.db.systemTx(async (tx) =>
        rowsOf<{ n: number }>(
          await tx.execute(sql`select count(*)::int as n from plan_versions a join plan_versions b
            on a.plan_id = b.plan_id and a.id < b.id
            and a.status in ('scheduled','active','archived') and b.status in ('scheduled','active','archived')
            and daterange(a.effective_from, coalesce(a.effective_to, 'infinity'::date), '[]') && daterange(b.effective_from, coalesce(b.effective_to, 'infinity'::date), '[]')`),
        ),
      );
      expect(Number(count[0].n)).toBe(0);
    });
  });

  it('returns 404 for unknown plans and versions', async () => {
    await get('/platform/plans/00000000-0000-4000-8000-000000000000').expect(404);
    await get('/platform/plans/not-a-uuid/versions/also-not').expect(404);
  });
});
