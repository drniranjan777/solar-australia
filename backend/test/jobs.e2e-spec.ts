/*
 * Jobs module (company-admin-1 §0.7–§0.9, C02–C06, C33, C38; company-admin-2 C09, C11): draft creation
 * and numbering, autosave with optimistic locking, customer/site/equipment steps, validation,
 * duplicates, list model, selection summary, CSV export, cancellation, external status, material
 * changes that reopen review, tenant isolation and permission scopes.
 */
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { jobMaterialChanges, jobStateHistory, jobTeam, jobs, locationAccessLog, sites, stcEstimates } from '../src/database/schema';
import { repairJobCapacities } from '../src/database/seed/reference/job-capacities';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { JobsModule } from '../src/modules/jobs/jobs.module';
import { auditActions, authHeader, createCompanyWithAdmin, createMember, createPlatformAdmin, signIn, type SignedIn, type TestUser } from './support/auth';
import { forceStatus, insertPartners, publishProduct } from './support/jobs';
import { addDays, createActivePlan, platformToday, subscribe } from './support/plans';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('jobs', () => {
  let t: TestApp;
  let owner: SignedIn;
  let adminA: SignedIn;
  let adminAUser: TestUser;
  let adminB: SignedIn;
  let reviewerA: SignedIn;
  let assignedA: SignedIn;
  let assignedAUser: TestUser;
  let noJobsA: SignedIn;
  let companyAId: string;
  let partners: { partnerId: string; retailerId: string };
  let panelId: string;
  let inverterId: string;
  let batteryId: string;
  const installDate = addDays(platformToday(), 10);

  const get = (path: string, s: SignedIn = adminA) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown = {}, s: SignedIn = adminA) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const put = (path: string, body: unknown, s: SignedIn = adminA) => t.http.put(`${API}${path}`).set(authHeader(s)).send(body as object);
  const patch = (path: string, body: unknown, s: SignedIn = adminA) => t.http.patch(`${API}${path}`).set(authHeader(s)).send(body as object);
  const del = (path: string, s: SignedIn = adminA) => t.http.delete(`${API}${path}`).set(authHeader(s));

  /** A complete draft up to the details step (customer, site with confirmed pin, panel + inverter). */
  async function completeDraft(s: SignedIn = adminA, overrides: { reference?: string; installationDate?: string } = {}) {
    const created = await post('/jobs', { jobType: 'PV', name: 'Linden Road solar' }, s).set('Idempotency-Key', randomUUID()).expect(201);
    const id = created.body.job.id as string;
    let version = created.body.job.version as number;
    const step = async (res: { body: { job: { version: number } } }) => (version = res.body.job.version);
    await step(
      await patch(`/jobs/${id}`, {
        expectedVersion: version,
        reference: overrides.reference ?? `BL-${randomUUID().slice(0, 6)}`,
        partnerId: partners.partnerId,
        retailerId: partners.retailerId,
        installationDate: overrides.installationDate ?? installDate,
        clientType: 'individual',
        gridConnection: 'grid_connected',
        nmi: '6305123456',
      }, s).expect(200),
    );
    await step(
      await put(`/jobs/${id}/customer`, { expectedVersion: version, customer: { type: 'individual', firstName: 'Amelia', lastName: 'Park', mobile: '0491 570 006', phone: '03 5550 0110', email: 'amelia@example.test' } }, s).expect(200),
    );
    const site = await put(`/jobs/${id}/site`, { expectedVersion: version, streetNumber: '18', streetName: 'Linden', streetType: 'Road', suburb: 'Brighton', state: 'VIC', postcode: '3186', postalSameAsSite: true }, s).expect(200);
    await step(site);
    const siteId = site.body.site.id as string;
    await post(`/sites/${siteId}/pin`, { latitude: -37.9091, longitude: 144.9924, source: 'manual', expectedPinVersion: 0 }, s).expect(200);
    version = (await get(`/jobs/${id}`, s).expect(200)).body.version;
    const panel = await post(`/jobs/${id}/equipment`, { productId: panelId, quantity: 20, expectedVersion: version }, s).expect(201);
    version = panel.body.version;
    const inverter = await post(`/jobs/${id}/equipment`, { productId: inverterId, quantity: 1, expectedVersion: version }, s).expect(201);
    version = inverter.body.version;
    return { id, siteId, version: () => version, setVersion: (v: number) => (version = v), jobNumber: created.body.job.jobNumber as string };
  }

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, JobsModule] });
    owner = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    const a = await createCompanyWithAdmin(t);
    companyAId = a.company.id;
    adminAUser = a.admin;
    adminA = await signIn(t, a.admin, 'company');
    reviewerA = await signIn(t, await createMember(t, a.company.id, ['reviewer'], { webAccess: true }), 'company');
    assignedAUser = await createMember(t, a.company.id, [{ permissions: [['jobs.read', 'assigned']] }], { webAccess: true });
    assignedA = await signIn(t, assignedAUser, 'company');
    noJobsA = await signIn(t, await createMember(t, a.company.id, [{ permissions: [['customers.read', 'company']] }], { webAccess: true }), 'company');
    const b = await createCompanyWithAdmin(t);
    adminB = await signIn(t, b.admin, 'company');
    partners = await insertPartners(t, a.company.id);
    const plan = await createActivePlan(t, { pvRateCents: 40, batteryRateCents: 30 });
    await subscribe(t, a.company.id, plan);
    panelId = await publishProduct(t, owner, 'panel');
    inverterId = await publishProduct(t, owner, 'inverter');
    batteryId = await publishProduct(t, owner, 'battery');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('drafts and numbering', () => {
    it('issues the job number once and replays a repeated create', async () => {
      const key = randomUUID();
      const first = await post('/jobs', { jobType: 'PV' }).set('Idempotency-Key', key).expect(201);
      expect(first.body.job.jobNumber).toMatch(/^SL-\d+$/);
      expect(first.body.job.status).toBe('draft');
      expect(first.body.validation.canAssign).toBe(false);
      expect(first.body.validation.steps.customer.complete).toBe(false);
      const again = await post('/jobs', { jobType: 'PV' }).set('Idempotency-Key', key);
      expect([200, 201]).toContain(again.status);
      expect(again.body.job.id).toBe(first.body.job.id);
      const next = await post('/jobs', { jobType: 'PV' }).set('Idempotency-Key', randomUUID()).expect(201);
      const n = (s: string) => Number(s.split('-')[1]);
      expect(n(next.body.job.jobNumber)).toBe(n(first.body.job.jobNumber) + 1);
      const history = await t.db.systemTx((tx) => tx.select().from(jobStateHistory).where(eq(jobStateHistory.jobId, first.body.job.id)));
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({ fromStatus: null, toStatus: 'draft' });
      expect((await auditActions(t, { entityId: first.body.job.id })).map((a) => a.action)).toContain('job.created');
    });

    it('rejects format errors on save and stale versions', async () => {
      const job = (await post('/jobs', { jobType: 'PV' }).set('Idempotency-Key', randomUUID()).expect(201)).body.job;
      const bad = await patch(`/jobs/${job.id}`, { expectedVersion: job.version, reference: 'BL#2041', nmi: '12', installationDate: '2026-02-30' }).expect(400);
      expect(Object.keys(bad.body.fieldErrors).sort()).toEqual(['installationDate', 'nmi', 'reference']);
      const ok = await patch(`/jobs/${job.id}`, { expectedVersion: job.version, name: '  Linden Road solar ' }).expect(200);
      expect(ok.body.job.name).toBe('Linden Road solar');
      expect(ok.body.job.version).toBe(job.version + 1);
      const stale = await patch(`/jobs/${job.id}`, { expectedVersion: job.version, name: 'Other' }).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');
    });

    it('refuses a partner of the wrong kind or another company', async () => {
      const job = (await post('/jobs', { jobType: 'PV' }).set('Idempotency-Key', randomUUID()).expect(201)).body.job;
      const res = await patch(`/jobs/${job.id}`, { expectedVersion: job.version, partnerId: partners.retailerId, retailerId: randomUUID() }).expect(400);
      expect(res.body.fieldErrors.partnerId).toBeDefined();
      expect(res.body.fieldErrors.retailerId).toBeDefined();
    });
  });

  describe('wizard steps', () => {
    it('builds a complete draft: customer, site, pin, equipment and totals', async () => {
      const d = await completeDraft();
      const job = (await get(`/jobs/${d.id}`).expect(200)).body;
      expect(job.customer).toMatchObject({ displayName: 'Amelia Park', mobile: '+61491570006' });
      expect(job.site).toMatchObject({ suburb: 'Brighton', pinStatus: 'confirmed', pinVersion: 1 });
      expect(job.totals).toMatchObject({ dcKw: '8.800', acKw: '5.000', dcAcRatio: '1.76', panelCount: 20 });
      expect(job.nmi).toBe('6305123456');
      const v = (await get(`/jobs/${d.id}/validation`).expect(200)).body;
      expect(v.steps.customer.complete).toBe(true);
      expect(v.steps.site.complete).toBe(true);
      expect(v.steps.equipment.complete).toBe(true);
      expect(v.steps.team.complete).toBe(false);
      expect(v.canAssign).toBe(false);
      expect(v.issues.map((i: { code: string }) => i.code)).toContain('team.installer_required');
      expect(v.beforeApproval.map((i: { code: string }) => i.code)).toContain('job.property_use_required');
      // Coordinates in the job read model are recorded in the location access log (BRD p14).
      const logs = await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(and(eq(locationAccessLog.subjectId, d.id), eq(locationAccessLog.subjectType, 'job'))));
      expect(logs.length).toBeGreaterThan(0);
    });

    it('masks the NMI for readers without jobs.edit', async () => {
      const d = await completeDraft();
      const job = (await get(`/jobs/${d.id}`, reviewerA).expect(200)).body;
      expect(job.nmiMasked).toBe(true);
      expect(job.nmi).toBe('••••••3456');
      expect(job.allowedActions.edit.allowed).toBe(false);
    });

    it('validates equipment: duplicates, battery on PV, quantities, removal and the battery switch', async () => {
      const d = await completeDraft();
      const dup = await post(`/jobs/${d.id}/equipment`, { productId: panelId, quantity: 2, expectedVersion: d.version() }).expect(422);
      expect(dup.body.code).toBe('PRODUCT_ALREADY_ADDED');
      const battery = await post(`/jobs/${d.id}/equipment`, { productId: batteryId, quantity: 1, expectedVersion: d.version() }).expect(422);
      expect(battery.body.code).toBe('BATTERY_ON_PV_JOB');
      await post(`/jobs/${d.id}/equipment`, { productId: panelId, quantity: 0, expectedVersion: d.version() }).expect(400);
      // Switch to PV + battery, add a battery, answer the battery questions.
      let res = await patch(`/jobs/${d.id}`, { expectedVersion: d.version(), jobType: 'PVB', gridConnection: 'grid_with_storage' }).expect(200);
      d.setVersion(res.body.job.version);
      const added = await post(`/jobs/${d.id}/equipment`, { productId: batteryId, quantity: 2, expectedVersion: d.version() }).expect(201);
      d.setVersion(added.body.version);
      expect(added.body.totals).toMatchObject({ batteryUsableKwh: '19.200', batteryNominalKwh: '20.400' });
      expect(added.body.validation.issues.map((i: { code: string }) => i.code)).toEqual(expect.arrayContaining(['equipment.battery_control_required', 'equipment.battery_defaults_required']));
      res = await patch(`/jobs/${d.id}`, { expectedVersion: d.version(), battery: { aggregatedControl: false, defaultsChanged: true } }).expect(200);
      d.setVersion(res.body.job.version);
      expect(res.body.validation.issues.map((i: { code: string }) => i.code)).toContain('equipment.battery_settings_required');
      res = await patch(`/jobs/${d.id}`, { expectedVersion: d.version(), battery: { changedSettings: 'Export limit 5 kW' } }).expect(200);
      d.setVersion(res.body.job.version);
      expect(res.body.job.battery).toEqual({ aggregatedControl: false, defaultsChanged: true, changedSettings: 'Export limit 5 kW' });
      // Back to PV needs explicit removal of the battery lines.
      const refused = await patch(`/jobs/${d.id}`, { expectedVersion: d.version(), jobType: 'PV', gridConnection: 'grid_connected' }).expect(422);
      expect(refused.body.code).toBe('BATTERY_LINES_PRESENT');
      res = await patch(`/jobs/${d.id}`, { expectedVersion: d.version(), jobType: 'PV', gridConnection: 'grid_connected', removeBatteryLines: true }).expect(200);
      d.setVersion(res.body.job.version);
      expect(res.body.job.totals.batteryUsableKwh).toBeNull();
      // Quantity change and removal.
      const lines = (await get(`/jobs/${d.id}/equipment`).expect(200)).body;
      const panelLine = lines.lines.find((l: { category: string }) => l.category === 'panel');
      expect(panelLine).toMatchObject({ unitRatingLabel: '440 W', totalLabel: '8.8 kW DC', verificationStatus: 'pending_verification' });
      const changed = await t.http.patch(`${API}/jobs/${d.id}/equipment/${panelLine.id}`).set(authHeader(adminA)).send({ expectedVersion: d.version(), quantity: 25 }).expect(200);
      d.setVersion(changed.body.version);
      expect(changed.body.totals.panelCount).toBe(25);
      const removed = await del(`/jobs/${d.id}/equipment/${panelLine.id}?expectedVersion=${d.version()}`).expect(200);
      expect(removed.body.validation.issues.map((i: { code: string }) => i.code)).toContain('equipment.panel_required');
    });

    it('stores no capacity total while a line has no rating, and clears totals saved before the rule', async () => {
      const unratedNominal = await publishProduct(t, owner, 'battery', { nominalKwh: undefined });
      const d = await completeDraft();
      const res = await patch(`/jobs/${d.id}`, { expectedVersion: d.version(), jobType: 'PVB', gridConnection: 'grid_with_storage' }).expect(200);
      d.setVersion(res.body.job.version);
      const rated = await post(`/jobs/${d.id}/equipment`, { productId: batteryId, quantity: 1, expectedVersion: d.version() }).expect(201);
      const added = await post(`/jobs/${d.id}/equipment`, { productId: unratedNominal, quantity: 1, expectedVersion: rated.body.version }).expect(201);
      expect(added.body.totals).toMatchObject({ batteryUsableKwh: '19.200', batteryNominalKwh: null, batteryModuleCount: 2, dcKw: '8.800' });

      // An older release stored the partial sum: the reference seed clears it and leaves the rated totals alone.
      await t.db.systemTx((tx) => tx.update(jobs).set({ batteryNominalKwh: '10.200' }).where(eq(jobs.id, d.id)));
      await t.db.systemTx((tx) => repairJobCapacities(tx));
      expect((await get(`/jobs/${d.id}`).expect(200)).body.totals).toMatchObject({ batteryNominalKwh: null, batteryUsableKwh: '19.200', dcKw: '8.800', acKw: '5.000' });
      expect((await get(`/jobs/${d.id}/overview`).expect(200)).body.system).toMatchObject({ storageNominalKwh: null, storageUsableKwh: '19.200', panelCount: 20, inverterCount: 1, batteryModuleCount: 2 });
    });

    it('reports possible duplicates at the same site and date, and similar equipment', async () => {
      const a = await completeDraft(adminA, { reference: 'DUP-REF-1' });
      const job = (await get(`/jobs/${a.id}`).expect(200)).body;
      const b = (await post('/jobs', { jobType: 'PV', customerId: job.customer.id }).set('Idempotency-Key', randomUUID()).expect(201)).body.job;
      let v = b.version;
      v = (await patch(`/jobs/${b.id}`, { expectedVersion: v, reference: 'dup-ref-1', installationDate: installDate }).expect(200)).body.job.version;
      v = (await put(`/jobs/${b.id}/site`, { expectedVersion: v, siteId: a.siteId }).expect(200)).body.job.version;
      v = (await post(`/jobs/${b.id}/equipment`, { productId: panelId, quantity: 20, expectedVersion: v }).expect(201)).body.version;
      const res = await post(`/jobs/${b.id}/equipment`, { productId: inverterId, quantity: 1, expectedVersion: v }).expect(201);
      const dups = (await get(`/jobs/${b.id}/duplicates`).expect(200)).body;
      expect(dups.reference.map((d: { jobId: string }) => d.jobId)).toContain(a.id);
      expect(dups.siteDate.map((d: { jobId: string }) => d.jobId)).toContain(a.id);
      expect(dups.similarEquipment[0]).toMatchObject({ jobId: a.id, matchedOn: 'site', maxQuantityDifferencePercent: 0 });
      expect(res.body.validation.issues.map((i: { code: string }) => i.code)).toEqual(expect.arrayContaining(['review.possible_duplicate', 'job.reference_reused']));
    });

    it('serves rule options from the rule engine without inventing values', async () => {
      const d = await completeDraft();
      const options = (await get(`/jobs/${d.id}/rule-options`).expect(200)).body;
      expect(options.panelCount).toBe(20);
      if (options.available) {
        expect(options.ruleVersion.id).toBeDefined();
        expect(options.deemingPeriods.length).toBeGreaterThan(0);
      } else {
        expect(options.deemingPeriods).toEqual([]);
        expect(options.message).toBeTruthy();
      }
    });
  });

  describe('lists, counts, selection and export', () => {
    it('lists drafts and counts tabs for the tenant only', async () => {
      const d = await completeDraft();
      const drafts = (await get('/jobs?tab=drafts&pageSize=100').expect(200)).body;
      const row = drafts.items.find((i: { id: string }) => i.id === d.id);
      expect(row).toMatchObject({ status: 'draft', selectable: false, customer: { displayName: 'Amelia Park' }, site: { suburb: 'Brighton' } });
      expect(row.wizardStep).toBeDefined();
      const counts = (await get('/jobs/counts').expect(200)).body;
      expect(counts.drafts).toBeGreaterThan(0);
      expect((await get('/jobs/counts', adminB).expect(200)).body.drafts).toBe(0);
      expect((await get('/jobs?tab=drafts', adminB).expect(200)).body.items).toEqual([]);
      const searched = (await get(`/jobs?tab=drafts&q=${d.jobNumber}`).expect(200)).body;
      expect(searched.items.map((i: { id: string }) => i.id)).toEqual([d.id]);
      await get('/jobs?sort=customer:asc').expect(400);
    });

    it('summarises a selection with the plan rates and exports CSV', async () => {
      const d = await completeDraft();
      await forceStatus(t, d.id, ['assigned'], adminAUser.userId);
      await t.db.systemTx((tx) =>
        tx.update(jobs).set({ estimateStatus: 'current', estimatedStcs: 100, estimatedPvStcs: 100, estimatedBatteryStcs: 0, estimateUpdatedAt: new Date() }).where(eq(jobs.id, d.id)),
      );
      const summary = (await post('/jobs/selection-summary', { jobIds: [d.id, randomUUID()] }).expect(200)).body;
      expect(summary).toMatchObject({ count: 1, stcs: 100, pvStcs: 100, unavailableCount: 0, feeCents: 4000, feeAvailable: true, rate: { pvRateCents: 40, batteryRateCents: 30 } });
      const other = (await post('/jobs/selection-summary', { jobIds: [d.id] }, adminB).expect(200)).body;
      expect(other.count).toBe(0);
      const assigned = (await get('/jobs?tab=assigned').expect(200)).body;
      expect(assigned.items.map((i: { id: string }) => i.id)).toContain(d.id);
      const csv = await get(`/jobs/export?ids=${d.id}`).expect(200);
      expect(csv.headers['content-type']).toMatch(/text\/csv/);
      expect(csv.text).toContain('Job number');
      expect(csv.text).toContain(d.jobNumber);
      await get(`/jobs/export?ids=${d.id}`, reviewerA).expect(200);
      const options = (await get('/jobs/filter-options').expect(200)).body;
      expect(options.partners.map((p: { id: string }) => p.id)).toContain(partners.partnerId);
      expect(options.externalStatuses.map((s: { code: string }) => s.code)).toContain('submitted');
    });
  });

  describe('cancellation, external status and material changes', () => {
    it('discards a draft without reusing its number', async () => {
      const job = (await post('/jobs', { jobType: 'PV' }).set('Idempotency-Key', randomUUID()).expect(201)).body.job;
      await post(`/jobs/${job.id}/cancel`, { reason: 'draft_discarded', expectedVersion: job.version }, reviewerA).expect(403);
      const res = await post(`/jobs/${job.id}/cancel`, { reason: 'draft_discarded', expectedVersion: job.version }).expect(200);
      expect(res.body.job.status).toBe('cancelled');
      expect(res.body.job.cancellation.reasonCode).toBe('draft_discarded');
      expect((await auditActions(t, { entityId: job.id })).map((a) => a.action)).toContain('job.cancelled');
      const edit = await patch(`/jobs/${job.id}`, { expectedVersion: res.body.job.version, name: 'x' }).expect(422);
      expect(edit.body.code).toBe('JOB_CANCELLED');
      const next = (await post('/jobs', { jobType: 'PV' }).set('Idempotency-Key', randomUUID()).expect(201)).body.job;
      expect(next.jobNumber).not.toBe(job.jobNumber);
    });

    it('records the external registry status apart from the job status', async () => {
      const d = await completeDraft();
      const draftRefused = await put(`/jobs/${d.id}/external-status`, { expectedVersion: d.version(), status: 'submitted' }).expect(422);
      expect(draftRefused.body.code).toBe('JOB_NOT_ASSIGNED');
      await forceStatus(t, d.id, ['assigned'], adminAUser.userId);
      const version = (await get(`/jobs/${d.id}`).expect(200)).body.version;
      await put(`/jobs/${d.id}/external-status`, { expectedVersion: version, status: 'made_up' }).expect(400);
      const res = await put(`/jobs/${d.id}/external-status`, { expectedVersion: version, status: 'submitted', externalReference: 'PVD-1234' }).expect(200);
      expect(res.body.status).toBe('assigned');
      expect(res.body.externalStatus).toMatchObject({ code: 'submitted', label: 'Submitted', reference: 'PVD-1234' });
      const filtered = (await get('/jobs?externalStatus=submitted').expect(200)).body;
      expect(filtered.items.map((i: { id: string }) => i.id)).toContain(d.id);
    });

    it('reopens review when an approved job changes materially, with a reason', async () => {
      const d = await completeDraft();
      await forceStatus(t, d.id, ['assigned', 'in_progress', 'field_submitted', 'in_review', 'approved'], adminAUser.userId);
      const job = (await get(`/jobs/${d.id}`).expect(200)).body;
      expect(job.status).toBe('approved');
      const noReason = await patch(`/jobs/${d.id}`, { expectedVersion: job.version, storeys: 2 }).expect(400);
      expect(noReason.body.fieldErrors.reason).toBeDefined();
      // A label change is not material: no reason needed and no new revision.
      const label = await patch(`/jobs/${d.id}`, { expectedVersion: job.version, name: 'Linden Road solar (renamed)' }).expect(200);
      expect(label.body.job.revision).toBe(job.revision);
      // A manual reconciliation waiting for second review on this revision (estimates module).
      const reconciliationId = randomUUID();
      await t.db.systemTx((tx) =>
        tx.insert(stcEstimates).values({
          id: reconciliationId, companyId: companyAId, jobId: d.id, jobVersion: job.revision, kind: 'job', snapshotNo: 1, status: 'pending_review',
          basis: 'manual_reconciliation', inputs: {} as never, pvStcs: 60, totalStcs: 60, reconciliationReason: 'Registry record shows the verified quantity.',
          reconciliationSource: 'REC registry', calculatedBy: adminAUser.userId,
        }),
      );
      const res = await patch(`/jobs/${d.id}`, { expectedVersion: label.body.job.version, storeys: 2, reason: 'Customer confirmed a two-storey home.' }).expect(200);
      expect(res.body.job).toMatchObject({ status: 'in_review', revision: job.revision + 1 });
      const changes = await t.db.systemTx((tx) => tx.select().from(jobMaterialChanges).where(eq(jobMaterialChanges.jobId, d.id)));
      expect(changes).toHaveLength(1);
      expect(changes[0]).toMatchObject({ fromVersion: job.revision, toVersion: job.revision + 1, reopenedFromStatus: 'approved', fields: ['storeys'] });
      // The pending reconciliation described the previous revision: it is closed and can no longer be approved.
      const [rec] = await t.db.systemTx((tx) => tx.select().from(stcEstimates).where(eq(stcEstimates.id, reconciliationId)));
      expect(rec).toMatchObject({ status: 'superseded', invalidatedReason: expect.stringMatching(/changed before the second review/) });
      const actions = (await auditActions(t, { entityId: d.id })).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['job.material_changed', 'job.reopened']));
      const history = (await get(`/jobs/${d.id}/status-history`).expect(200)).body.items;
      expect(history[0]).toMatchObject({ fromStatus: 'approved', toStatus: 'in_review', reasonCode: 'material_change' });
    });

    it('never rewrites a site that another live job uses: the editing draft gets its own copy (review fix)', async () => {
      const j1 = await completeDraft();
      await forceStatus(t, j1.id, ['assigned', 'in_progress', 'field_submitted', 'in_review', 'approved'], adminAUser.userId);
      const before = (await get(`/jobs/${j1.id}`).expect(200)).body;
      const creatorUser = await createMember(t, companyAId, [{ permissions: [['jobs.read', 'company'], ['jobs.create', 'company']] }], { webAccess: true });
      const creator = await signIn(t, creatorUser, 'company');
      const j2 = (await post('/jobs', { jobType: 'PV', customerId: before.customer.id }, creator).set('Idempotency-Key', randomUUID()).expect(201)).body.job;
      let v = (await put(`/jobs/${j2.id}/site`, { expectedVersion: j2.version, siteId: j1.siteId }, creator).expect(200)).body.job.version;
      const edited = await put(`/jobs/${j2.id}/site`, { expectedVersion: v, siteId: j1.siteId, streetNumber: '99', suburb: 'Elsewhere', postcode: '3000', pin: { latitude: -37.8, longitude: 144.9, source: 'manual' } }, creator).expect(200);
      expect(edited.body.site.id).not.toBe(j1.siteId);
      expect(edited.body.site).toMatchObject({ streetNumber: '99', suburb: 'Elsewhere', postcode: '3000', streetName: 'Linden' });
      v = edited.body.job.version;
      // The approved job keeps its site, address, pin, status and revision.
      const after = (await get(`/jobs/${j1.id}`).expect(200)).body;
      expect(after).toMatchObject({ status: 'approved', revision: before.revision });
      expect(after.site.id).toBe(j1.siteId);
      expect(after.site.suburb).toBe('Brighton');
      expect(after.site.streetNumber).toBe('18');
      const [row] = await t.db.systemTx((tx) => tx.select().from(sites).where(eq(sites.id, j1.siteId)));
      expect(row).toMatchObject({ latitude: -37.9091, longitude: 144.9924, suburb: 'Brighton' });
      // Further edits of the draft change only its own copy.
      const again = await put(`/jobs/${j2.id}/site`, { expectedVersion: v, accessNotes: 'Side gate' }, creator).expect(200);
      expect(again.body.site.id).toBe(edited.body.site.id);
      // A save that changes nothing keeps the shared site.
      const j3 = (await post('/jobs', { jobType: 'PV', customerId: before.customer.id }, creator).set('Idempotency-Key', randomUUID()).expect(201)).body.job;
      const v3 = (await put(`/jobs/${j3.id}/site`, { expectedVersion: j3.version, siteId: j1.siteId }, creator).expect(200)).body.job.version;
      const same = await put(`/jobs/${j3.id}/site`, { expectedVersion: v3, suburb: 'Brighton', postcode: '3186' }, creator).expect(200);
      expect(same.body.site.id).toBe(j1.siteId);
    });

    it('serves the C09 overview', async () => {
      const d = await completeDraft();
      const overview = (await get(`/jobs/${d.id}/overview`).expect(200)).body;
      expect(overview).toMatchObject({
        customer: { displayName: 'Amelia Park', contactDetailsVisible: true },
        site: { suburb: 'Brighton', pinVersion: 1 },
        requirements: { completedGroups: 0, totalGroups: 0 },
        system: { solarKwDc: '8.800', inverterKwAc: '5.000', dcAcRatio: '1.76', storageUsableKwh: null },
        estimate: { status: 'none', componentsLabel: 'PV' },
      });
      // §0.2: the overview masks the NMI even for editors (review fix).
      expect(overview.nmi).toBe('••••••3456');
    });
  });

  describe('tenant isolation and permissions', () => {
    it('hides another company’s jobs (404) on every job route', async () => {
      const d = await completeDraft();
      const v = d.version();
      await get(`/jobs/${d.id}`, adminB).expect(404);
      await get(`/jobs/${d.id}/validation`, adminB).expect(404);
      await get(`/jobs/${d.id}/duplicates`, adminB).expect(404);
      await get(`/jobs/${d.id}/equipment`, adminB).expect(404);
      await get(`/jobs/${d.id}/overview`, adminB).expect(404);
      await get(`/jobs/${d.id}/rule-options`, adminB).expect(404);
      await get(`/jobs/${d.id}/status-history`, adminB).expect(404);
      await patch(`/jobs/${d.id}`, { expectedVersion: v, name: 'x' }, adminB).expect(404);
      await put(`/jobs/${d.id}/customer`, { expectedVersion: v, customer: { firstName: 'X' } }, adminB).expect(404);
      await put(`/jobs/${d.id}/site`, { expectedVersion: v, suburb: 'X' }, adminB).expect(404);
      await post(`/jobs/${d.id}/equipment`, { productId: panelId, quantity: 1, expectedVersion: v }, adminB).expect(404);
      await post(`/jobs/${d.id}/cancel`, { reason: 'draft_discarded', expectedVersion: v }, adminB).expect(404);
      await put(`/jobs/${d.id}/external-status`, { expectedVersion: v, status: 'submitted' }, adminB).expect(404);
      await post(`/sites/${d.siteId}/pin`, { latitude: -37.9, longitude: 144.99, source: 'manual', expectedPinVersion: 1 }, adminB).expect(404);
      await get(`/sites/${d.siteId}/pin-history`, adminB).expect(404);
      expect((await get(`/jobs/${d.id}`).expect(200)).body.version).toBe(v);
    });

    it('limits "assigned jobs" readers to jobs they are on', async () => {
      const d = await completeDraft();
      await get(`/jobs/${d.id}`, assignedA).expect(404);
      expect((await get('/jobs?tab=drafts', assignedA).expect(200)).body.items).toEqual([]);
      await post('/jobs', { jobType: 'PV' }, assignedA).set('Idempotency-Key', randomUUID()).expect(403);
      await t.db.systemTx((tx) =>
        tx.insert(jobTeam).values({ companyId: companyAId, jobId: d.id, membershipId: assignedAUser.membershipId!, userId: assignedAUser.userId, jobRole: 'installer', status: 'planned' }),
      );
      expect((await get(`/jobs/${d.id}`, assignedA).expect(200)).body.id).toBe(d.id);
      expect((await get('/jobs?tab=drafts', assignedA).expect(200)).body.items.map((i: { id: string }) => i.id)).toEqual([d.id]);
      await patch(`/jobs/${d.id}`, { expectedVersion: d.version(), name: 'x' }, assignedA).expect(403);
    });

    it('refuses members without the permission', async () => {
      await get('/jobs', noJobsA).expect(403);
      await get('/jobs/counts', noJobsA).expect(403);
      await get('/jobs/filter-options', noJobsA).expect(403);
      await post('/jobs/selection-summary', { jobIds: [randomUUID()] }, noJobsA).expect(403);
      await post('/jobs', { jobType: 'PV' }, reviewerA).set('Idempotency-Key', randomUUID()).expect(403);
      await get('/jobs/export', noJobsA).expect(403);
      const d = await completeDraft();
      await patch(`/jobs/${d.id}`, { expectedVersion: d.version(), name: 'x' }, reviewerA).expect(403);
      await put(`/jobs/${d.id}/external-status`, { expectedVersion: d.version(), status: 'submitted' }, reviewerA).expect(403);
    });
  });
});
