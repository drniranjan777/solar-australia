/**
 * Estimates end to end (company-admin-2 C20, UI-CA-10; BRD p11; T09): snapshots from the published
 * (here: illustrative demo) rules with provenance, "Estimate unavailable" without a rule (never a
 * constant), invalidation and comparison, external values, manual reconciliation with an independent
 * second review, the calculator and tenant / permission isolation. The BRD worked example
 * (65 PV + 154 battery = 219 STCs) is used only as a test fixture.
 */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { seedDemo } from '../src/database/seed/demo';
import { BRD_WORKED_EXAMPLE } from '../src/database/seed/demo/stc-data';
import { jobs, stcEstimateComponents, stcEstimates } from '../src/database/schema';
import { AuthModule } from '../src/modules/auth/auth.module';
import { CatalogueModule } from '../src/modules/catalogue/catalogue.module';
import { EstimatesModule } from '../src/modules/estimates/estimates.module';
import { auditActions, authHeader, createCompanyWithAdmin, createMember, createPlatformAdmin, type SignedIn, signIn, stepUp, type TestUser } from './support/auth';
import { createEstimateJob, markEstimateInvalidated } from './support/estimates';
import { publishProduct } from './support/jobs';
import { createActivePlan, subscribe } from './support/plans';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('estimates: C20 job estimate and UI-CA-10 calculator', () => {
  let t: TestApp;
  let companyA: string;
  let adminUser: TestUser;
  let admin: SignedIn;
  let second: SignedIn;
  let adminB: SignedIn;
  let reader: SignedIn;
  let nobody: SignedIn;
  let batteryId: string;

  const get = (s: SignedIn, path: string) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (s: SignedIn, path: string, body: object = {}) => t.http.post(`${API}${path}`).set(authHeader(s)).set('Idempotency-Key', randomUUID()).send(body);
  const patch = (s: SignedIn, path: string, body: object) => t.http.patch(`${API}${path}`).set(authHeader(s)).send(body);

  beforeAll(async () => {
    t = await createTestApp({
      modules: [AuthModule, CatalogueModule, EstimatesModule],
      seed: (db) => seedDemo(db, { env: { NODE_ENV: 'test', APP_ENV: 'test' }, only: ['demo.platform-users', 'demo.stc-rules'] }),
    });
    const owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    batteryId = await publishProduct(t, owner, 'battery');
    const a = await createCompanyWithAdmin(t);
    companyA = a.company.id;
    adminUser = a.admin;
    admin = await signIn(t, a.admin, 'company');
    second = await signIn(t, await createMember(t, companyA, ['company_admin'], { webAccess: true }), 'company');
    reader = await signIn(t, await createMember(t, companyA, [{ permissions: [['estimates.read', 'company']] }]), 'company');
    nobody = await signIn(t, await createMember(t, companyA, [{ permissions: [['jobs.read', 'company']] }]), 'company');
    const plan = await createActivePlan(t, { name: 'Growth', pvRateCents: BRD_WORKED_EXAMPLE.serviceFeeRateCents, batteryRateCents: BRD_WORKED_EXAMPLE.serviceFeeRateCents });
    await subscribe(t, companyA, plan);
    const b = await createCompanyWithAdmin(t);
    adminB = await signIn(t, b.admin, 'company');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('calculates the BRD example snapshot with provenance, fee and external values', async () => {
    const job = await createEstimateJob(t, companyA, { batteryProductId: batteryId });
    const empty = (await get(admin, `/jobs/${job.jobId}/estimate`).expect(200)).body;
    expect(empty).toMatchObject({ current: null, components: [], history: [], missingInputs: [], actions: { canRecalculate: true } });

    const res = await post(admin, `/jobs/${job.jobId}/estimates`, { reason: 'First estimate' }).expect(201);
    const view = res.body;
    expect(view.current).toMatchObject({ snapshotNo: 1, status: 'current', basis: 'example_only', pvStcs: 65, batteryStcs: 154, totalStcs: 219, pvRuleLabel: 'PV • v1', batteryRuleLabel: 'Battery • v1' });
    expect(view.components).toEqual([
      expect.objectContaining({ component: 'pv', status: 'ok', quantity: BRD_WORKED_EXAMPLE.pvStcs, ruleIsIllustrative: true, ruleParametersHash: expect.stringMatching(/^[0-9a-f]{64}$/) }),
      expect.objectContaining({ component: 'battery', status: 'ok', quantity: BRD_WORKED_EXAMPLE.batteryStcs, ruleIsIllustrative: true }),
    ]);
    expect(view.fee).toMatchObject({ available: true, planName: 'Growth', billableUnits: 219, amountCents: BRD_WORKED_EXAMPLE.serviceFeeCents });
    const [jobRow] = await t.db.systemTx((tx) => tx.select().from(jobs).where(eq(jobs.id, job.jobId)));
    expect(jobRow).toMatchObject({ estimateStatus: 'current', estimatedStcs: 219, estimatedPvStcs: 65, estimatedBatteryStcs: 154, currentEstimateId: view.current.id });
    const stored = await t.db.systemTx((tx) => tx.select().from(stcEstimateComponents).where(eq(stcEstimateComponents.estimateId, view.current.id)));
    expect(stored.every((c) => c.ruleVersionId && c.inputs && c.rounding)).toBe(true);

    // External values: rate needs a source; value = total × rate; balance = price − value.
    const noSource = await patch(admin, `/jobs/${job.jobId}/estimate/external-values`, { expectedVersion: view.current.rowVersion, referenceRateCents: 3700 });
    expect(noSource.status).toBe(400);
    const ext = (
      await patch(admin, `/jobs/${job.jobId}/estimate/external-values`, {
        expectedVersion: view.current.rowVersion,
        referenceRateCents: BRD_WORKED_EXAMPLE.referenceValueCents,
        referenceSource: 'Broker quote 12 Dec',
        installationPriceInclGstCents: BRD_WORKED_EXAMPLE.installationPriceCents,
      }).expect(200)
    ).body;
    expect(ext.current).toMatchObject({ externalValueCents: BRD_WORKED_EXAMPLE.totalValueCents, customerBalanceCents: BRD_WORKED_EXAMPLE.customerBalanceCents, totalStcs: 219 });
    expect(ext.components.map((c: { externalValueCents: number }) => c.externalValueCents)).toEqual([65 * 3700, 154 * 3700]);
    expect(ext.fee.amountCents).toBe(BRD_WORKED_EXAMPLE.serviceFeeCents);
    const stale = await patch(admin, `/jobs/${job.jobId}/estimate/external-values`, { expectedVersion: view.current.rowVersion, referenceRateCents: null });
    expect(stale.status).toBe(409);
    expect((await auditActions(t, { entityId: view.current.id })).map((a) => a.action)).toEqual(expect.arrayContaining(['estimate.calculated', 'estimate.external_values_updated']));
  });

  it('flags a stale estimate, recalculates a new snapshot and compares it', async () => {
    const job = await createEstimateJob(t, companyA, { batteryProductId: batteryId, dcKw: '10' });
    const first = (await post(admin, `/jobs/${job.jobId}/estimates`).expect(201)).body.current;
    await patch(admin, `/jobs/${job.jobId}/estimate/external-values`, { expectedVersion: first.rowVersion, referenceRateCents: 3700, referenceSource: 'Broker quote' }).expect(200);
    await markEstimateInvalidated(t, job.jobId, { dcKw: '11' });
    const stale = (await get(admin, `/jobs/${job.jobId}/estimate`).expect(200)).body;
    expect(stale.current.status).toBe('invalidated');
    expect(stale.invalidation).toMatchObject({ reason: expect.any(String) });

    const next = (await post(admin, `/jobs/${job.jobId}/estimates`, { reason: 'Capacity corrected' }).expect(201)).body;
    expect(next.current).toMatchObject({ snapshotNo: 2, status: 'current', previousEstimateId: first.id, referenceRateCents: 3700, referenceSource: 'Broker quote' });
    expect(next.current.externalValueCents).toBe(next.current.totalStcs * 3700);
    expect(next.history.map((h: { snapshotNo: number; status: string }) => [h.snapshotNo, h.status])).toEqual([
      [2, 'current'],
      [1, 'superseded'],
    ]);
    const [old] = await t.db.systemTx((tx) => tx.select().from(stcEstimates).where(eq(stcEstimates.id, first.id)));
    expect(old).toMatchObject({ status: 'superseded', supersededByEstimateId: next.current.id });
    expect(old.invalidatedReason).not.toBeNull();

    const cmp = (await get(admin, `/jobs/${job.jobId}/estimates/${next.current.id}/comparison`).expect(200)).body;
    expect(cmp.against.id).toBe(first.id);
    expect(cmp.changedInputs).toEqual([{ key: 'pvCapacityKwDc', previous: '10.000', next: '11.000' }]);
    expect(cmp.components.map((c: { component: string }) => c.component)).toEqual(['pv', 'battery']);
    expect((await get(admin, `/jobs/${job.jobId}/estimates/${first.id}/comparison`)).status).toBe(422);
  });

  it('records "Estimate unavailable" when no rule applies, never a constant', async () => {
    const job = await createEstimateJob(t, companyA, { jobType: 'PV', installationDate: '2019-01-01' });
    const view = (await post(admin, `/jobs/${job.jobId}/estimates`).expect(201)).body;
    expect(view.current).toMatchObject({ status: 'unavailable', totalStcs: null, pvStcs: null, unavailableReason: expect.any(String) });
    expect(view.components).toEqual([expect.objectContaining({ component: 'pv', status: 'unavailable', quantity: null })]);
    expect(view.fee).toMatchObject({ available: false, amountCents: null });
    const [jobRow] = await t.db.systemTx((tx) => tx.select().from(jobs).where(eq(jobs.id, job.jobId)));
    expect(jobRow).toMatchObject({ estimateStatus: 'unavailable', estimatedStcs: null });
  });

  it('refuses to calculate without the job inputs', async () => {
    const job = await createEstimateJob(t, companyA, { jobType: 'PV', dcKw: null, installationDate: null });
    const res = await post(admin, `/jobs/${job.jobId}/estimates`).expect(422);
    expect(res.body.code).toBe('ESTIMATE_INPUTS_MISSING');
    expect(res.body.details.fields).toEqual(['installationDate', 'pvCapacityKwDc']);
    const view = (await get(admin, `/jobs/${job.jobId}/estimate`).expect(200)).body;
    expect(view.missingInputs.map((m: { field: string }) => m.field)).toEqual(['installationDate', 'pvCapacityKwDc']);
    expect(view.actions.canRecalculate).toBe(false);
  });

  it('needs an independent second reviewer for a manual reconciliation', async () => {
    const job = await createEstimateJob(t, companyA, { batteryProductId: batteryId });
    const live = (await post(admin, `/jobs/${job.jobId}/estimates`).expect(201)).body.current;
    const body = { pvStcs: 64, batteryStcs: 150, reason: 'Registry record shows the verified quantity.', source: 'REC registry PVD1234567' };
    expect((await post(admin, `/jobs/${job.jobId}/estimates/reconciliations`, body)).status).toBe(403); // step-up needed
    await stepUp(t, admin);
    expect((await post(admin, `/jobs/${job.jobId}/estimates/reconciliations`, { ...body, batteryStcs: undefined })).status).toBe(400);
    const pending = (await post(admin, `/jobs/${job.jobId}/estimates/reconciliations`, body).expect(201)).body;
    expect(pending.current.id).toBe(live.id);
    expect(pending.pendingReconciliation).toMatchObject({ status: 'pending_review', basis: 'manual_reconciliation', totalStcs: 214, reconciliationSource: 'REC registry PVD1234567' });
    expect(pending.actions).toMatchObject({ canReviewReconciliation: false, reviewBlockedReason: expect.any(String) });
    expect((await post(admin, `/jobs/${job.jobId}/estimates/reconciliations`, body)).status).toBe(409);

    const self = await post(admin, `/jobs/${job.jobId}/estimates/${pending.pendingReconciliation.id}/review`, { decision: 'approve' });
    expect(self.status).toBe(422);
    expect(self.body.code).toBe('SECOND_REVIEWER_REQUIRED');
    await stepUp(t, second);
    const approved = (await post(second, `/jobs/${job.jobId}/estimates/${pending.pendingReconciliation.id}/review`, { decision: 'approve' }).expect(200)).body;
    expect(approved.current).toMatchObject({ id: pending.pendingReconciliation.id, status: 'current', basis: 'manual_reconciliation', totalStcs: 214, secondReviewedAt: expect.any(String) });
    expect(approved.pendingReconciliation).toBeNull();
    expect(approved.history.find((h: { id: string }) => h.id === live.id).status).toBe('superseded');
    expect((await post(second, `/jobs/${job.jobId}/estimates/${pending.pendingReconciliation.id}/review`, { decision: 'reject', reason: 'Too late to reject this.' })).status).toBe(409);

    const another = (await post(admin, `/jobs/${job.jobId}/estimates/reconciliations`, { ...body, pvStcs: 60 }).expect(201)).body.pendingReconciliation;
    const rejected = (await post(second, `/jobs/${job.jobId}/estimates/${another.id}/review`, { decision: 'reject', reason: 'Source does not match the job.' }).expect(200)).body;
    expect(rejected.history.find((h: { id: string }) => h.id === another.id)).toMatchObject({ status: 'rejected', rejectionReason: 'Source does not match the job.' });
    expect(rejected.current.totalStcs).toBe(214);
    expect((await auditActions(t, { actorUserId: adminUser.userId, action: 'estimate.reconciliation_requested' })).length).toBe(2);
  });

  it('refuses to approve a reconciliation recorded for an older job revision and closes it', async () => {
    const job = await createEstimateJob(t, companyA, { batteryProductId: batteryId });
    await post(admin, `/jobs/${job.jobId}/estimates`).expect(201);
    await stepUp(t, admin);
    const body = { pvStcs: 64, batteryStcs: 150, reason: 'Registry record shows the verified quantity.', source: 'REC registry PVD7654321' };
    const pending = (await post(admin, `/jobs/${job.jobId}/estimates/reconciliations`, body).expect(201)).body.pendingReconciliation;
    // A material change after recording (what JobsService.applyChanges does on an assigned job).
    await markEstimateInvalidated(t, job.jobId, { materialVersion: 2 });
    await stepUp(t, second);
    const res = await post(second, `/jobs/${job.jobId}/estimates/${pending.id}/review`, { decision: 'approve' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'DOCUMENT_CHANGED' });
    const [jobRow] = await t.db.systemTx((tx) => tx.select().from(jobs).where(eq(jobs.id, job.jobId)));
    expect(jobRow).toMatchObject({ estimateStatus: 'invalidated', materialVersion: 2 });
    const view = (await get(admin, `/jobs/${job.jobId}/estimate`).expect(200)).body;
    expect(view.pendingReconciliation).toBeNull();
    expect(view.history.find((h: { id: string }) => h.id === pending.id)).toMatchObject({ status: 'superseded' });
    expect((await post(second, `/jobs/${job.jobId}/estimates/${pending.id}/review`, { decision: 'approve' })).status).toBe(409);
  });

  it('runs the calculator from rules and from verified quantities', async () => {
    const ctx = (await get(admin, `/calculator/context?installationDate=${BRD_WORKED_EXAMPLE.installationDate}&state=VIC`).expect(200)).body;
    expect(ctx.plan).toMatchObject({ name: 'Growth', pvRateCents: 40, batteryRateCents: 40 });
    expect(ctx.rules).toEqual([
      expect.objectContaining({ technology: 'pv', available: true, ruleLabel: 'PV • v1', isIllustrative: true }),
      expect.objectContaining({ technology: 'battery', available: true, ruleLabel: 'Battery • v1' }),
    ]);
    const battery = ctx.rules[1];

    const rules = (
      await post(admin, '/calculator/estimates', {
        mode: 'rules',
        inputs: {
          jobType: 'PVB',
          installationDate: BRD_WORKED_EXAMPLE.installationDate,
          postcode: BRD_WORKED_EXAMPLE.postcode,
          state: 'VIC',
          pvCapacityKw: BRD_WORKED_EXAMPLE.pvCapacityKw,
          deemingYears: 5,
          batteryUsableKwh: BRD_WORKED_EXAMPLE.batteryUsableKwh,
          batteryConfiguration: battery.configurations[0] ?? undefined,
        },
        referenceRateCents: BRD_WORKED_EXAMPLE.referenceValueCents,
      }).expect(201)
    ).body;
    expect(rules).toMatchObject({
      status: 'current',
      basis: 'example_only',
      pvQuantity: 65,
      batteryQuantity: 154,
      totalQuantity: 219,
      externalValueCents: BRD_WORKED_EXAMPLE.totalValueCents,
      fee: { available: true, billableUnits: 219, amountCents: BRD_WORKED_EXAMPLE.serviceFeeCents, planName: 'Growth' },
      reasons: [],
    });
    const [row] = await t.db.systemTx((tx) => tx.select().from(stcEstimates).where(eq(stcEstimates.id, rules.estimateId)));
    expect(row).toMatchObject({ kind: 'calculator', calculatorMode: 'rules', jobId: null, feeCents: BRD_WORKED_EXAMPLE.serviceFeeCents });

    const qty = (await post(admin, '/calculator/estimates', { mode: 'quantities', inputs: { jobType: 'PV', pvQuantity: 12 } }).expect(201)).body;
    expect(qty).toMatchObject({ status: 'current', basis: 'entered_quantities', totalQuantity: 12, fee: { amountCents: 480 } });

    const old = (await post(admin, '/calculator/estimates', { mode: 'rules', inputs: { jobType: 'PV', installationDate: '2019-01-01', postcode: '3186', state: 'VIC', pvCapacityKw: '6.6' } }).expect(201)).body;
    expect(old).toMatchObject({ status: 'unavailable', totalQuantity: null, pvQuantity: null });
    expect(old.reasons.length).toBeGreaterThan(0);

    const invalid = await post(admin, '/calculator/estimates', { mode: 'rules', inputs: { jobType: 'PV' } });
    expect(invalid.status).toBe(400);
  });

  it('isolates companies and enforces estimate permissions', async () => {
    const job = await createEstimateJob(t, companyA, { batteryProductId: batteryId });
    const cur = (await post(admin, `/jobs/${job.jobId}/estimates`).expect(201)).body.current;
    expect((await get(adminB, `/jobs/${job.jobId}/estimate`)).status).toBe(404);
    expect((await post(adminB, `/jobs/${job.jobId}/estimates`)).status).toBe(404);
    expect((await patch(adminB, `/jobs/${job.jobId}/estimate/external-values`, { expectedVersion: cur.rowVersion })).status).toBe(404);
    expect((await get(adminB, `/jobs/${job.jobId}/estimates/${cur.id}/comparison`)).status).toBe(404);
    expect((await get(adminB, `/jobs/${randomUUID()}/estimate`)).status).toBe(404);
    expect((await get(admin, `/jobs/not-a-uuid/estimate`)).status).toBe(404);

    expect((await get(reader, `/jobs/${job.jobId}/estimate`)).status).toBe(200);
    const readerView = (await get(reader, `/jobs/${job.jobId}/estimate`)).body;
    expect(readerView.actions).toMatchObject({ canRecalculate: false, canEditExternalValues: false, canReconcile: false });
    expect((await post(reader, `/jobs/${job.jobId}/estimates`)).status).toBe(403);
    expect((await patch(reader, `/jobs/${job.jobId}/estimate/external-values`, { expectedVersion: cur.rowVersion })).status).toBe(403);
    expect((await post(reader, `/jobs/${job.jobId}/estimates/reconciliations`, {})).status).toBe(403);
    expect((await get(reader, '/calculator/context')).status).toBe(403);
    expect((await get(nobody, `/jobs/${job.jobId}/estimate`)).status).toBe(403);
    expect((await post(nobody, '/calculator/estimates', { mode: 'quantities', inputs: { pvQuantity: 1 } })).status).toBe(403);
  });
});
