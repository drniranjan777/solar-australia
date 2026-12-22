/**
 * S07 STC calculation rules, end to end: draft → parameters → fixtures → test runs → submit → return →
 * resubmit → independent approvals with step-up → publication; scheduling a successor (closing the
 * predecessor's period), activation, retirement (T09: the rule disappears → "Estimate unavailable"),
 * reference sources, controls, permissions (403 for platform users without the permission and for
 * company sessions) and the StcEngineService seen from a tenant transaction (drafts and scheduled
 * versions are invisible to tenants; provenance carries the parameters hash).
 */
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { notifications, stcRuleTestCases, stcRuleVersions } from '../src/database/schema';
import { rowsOf } from '../src/database/rows';
import { hashCanonical } from '../src/database/seed/support';
import { AuthModule } from '../src/modules/auth/auth.module';
import { StcEngineService } from '../src/modules/stc-rules/stc-engine.service';
import { StcRulesModule } from '../src/modules/stc-rules/stc-rules.module';
import { StcRulesService } from '../src/modules/stc-rules/stc-rules.service';
import type { StcCalculationResult, StcCalculationUnavailable } from '../src/modules/stc-rules/engine/types';
import {
  auditActions,
  authHeader,
  createCompanyWithAdmin,
  createPlatformAdmin,
  setPlatformSetting,
  signIn,
  stepUp,
  type SignedIn,
} from './support/auth';
import { prepareBatteryDraft, RULES, rulesApi, testBatteryFixtures, testBatteryParameters, TEST_BATTERY_VALID_INPUTS, type RulesApi } from './support/stc-rules';
import { createTestApp, type TestApp } from './support/test-app';

describe('STC rules (S07)', () => {
  let t: TestApp;
  let author: SignedIn;
  let reviewer1: SignedIn;
  let reviewer2: SignedIn;
  let adminNoPublish: SignedIn;
  let finance: SignedIn;
  let company: SignedIn;
  let companyId: string;
  let a: RulesApi;
  let r1: RulesApi;
  let r2: RulesApi;
  let sourceId: string;
  let v1Id: string;

  const engine = () => t.app.get(StcEngineService);
  /** Calculates inside a tenant transaction (company scope, RLS on). */
  const tenantCalc = (usableKwh: string, date: string) =>
    t.db.tenantTx(companyId, () => engine().calculate({ state: 'VIC', battery: { usableKwh, configuration: 'ac_coupled' } }, date));

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, StcRulesModule] });
    author = await signIn(t, await createPlatformAdmin(t, { role: 'platform_compliance', firstName: 'Avery' }), 'platform');
    reviewer1 = await signIn(t, await createPlatformAdmin(t, { role: 'platform_compliance', firstName: 'Morgan' }), 'platform');
    reviewer2 = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner', firstName: 'Riley' }), 'platform');
    adminNoPublish = await signIn(t, await createPlatformAdmin(t, { role: 'platform_admin' }), 'platform');
    finance = await signIn(t, await createPlatformAdmin(t, { role: 'platform_finance' }), 'platform');
    const tenant = await createCompanyWithAdmin(t);
    companyId = tenant.company.id;
    company = await signIn(t, tenant.admin, 'company');
    a = rulesApi(t, author);
    r1 = rulesApi(t, reviewer1);
    r2 = rulesApi(t, reviewer2);
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('permissions', () => {
    it('answers 403 to platform users without platform.rules.read and to company sessions', async () => {
      await t.http.get(`${RULES}/versions`).set(authHeader(finance)).expect(403);
      await t.http.get(`${RULES}/controls`).set(authHeader(finance)).expect(403);
      await t.http.get(`${RULES}/versions`).set(authHeader(company)).expect(403);
      await t.http.get(`${RULES}/reference-sources`).set(authHeader(company)).expect(403);
      await t.http.get(`${RULES}/versions`).expect(401);
    });

    it('keeps drafting with platform.rules.manage and approval with platform.rules.publish', async () => {
      await t.http.post(`${RULES}/versions`).set(authHeader(finance)).send({ technology: 'pv', revisionReason: 'correction' }).expect(403);
      await t.http.post(`${RULES}/versions/${randomUUID()}/approvals`).set(authHeader(adminNoPublish)).send({ decision: 'approve' }).expect(403);
      await t.http.post(`${RULES}/versions/${randomUUID()}/retire`).set(authHeader(adminNoPublish)).send({ reason: 'x' }).expect(403);
    });

    it('answers 404 for unknown or malformed ids', async () => {
      await a.get(`/versions/${randomUUID()}`).expect(404);
      await a.get('/versions/not-a-uuid').expect(404);
      await a.get(`/versions/${randomUUID()}/fixtures`).expect(404);
    });
  });

  describe('controls and reference sources', () => {
    it('reports control checks and the method schemas', async () => {
      const res = await a.get('/controls').expect(200);
      expect(res.body).toMatchObject({ requiredReviewers: 2, missingRuleBehaviour: 'block_estimate', illustrativeAllowed: true, environment: 'test' });
      expect(res.body.methods.map((m: { code: string }) => m.code).sort()).toEqual(['battery_capacity_band_taper', 'pv_postcode_zone_deeming']);
      expect(res.body.roundingModes.map((m: { value: string }) => m.value)).toEqual(expect.arrayContaining(['floor', 'half_up', 'half_even']));
    });

    it('creates, lists, renames and rejects duplicate reference sources', async () => {
      const created = await a.post('/reference-sources', { name: 'CER entitlements (test capture)', url: 'https://www.cleanenergyregulator.gov.au/' }).expect(201);
      sourceId = created.body.id;
      await a.post('/reference-sources', { name: 'cer ENTITLEMENTS (test capture)' }).expect(409);
      await a.post('/reference-sources', { name: '', url: 'ftp://x' }).expect(400);
      const renamed = await a.patch(`/reference-sources/${sourceId}`, { rowVersion: created.body.rowVersion, notes: 'Captured for tests' }).expect(200);
      expect(renamed.body.notes).toBe('Captured for tests');
      await a.patch(`/reference-sources/${sourceId}`, { rowVersion: created.body.rowVersion, notes: 'stale' }).expect(409);
      const list = await a.get('/reference-sources').expect(200);
      expect(list.body.items.map((s: { id: string }) => s.id)).toContain(sourceId);
      expect((await auditActions(t, { entityId: sourceId })).map((x) => x.action)).toEqual(['stc_rule.reference_source.created', 'stc_rule.reference_source.updated']);
    });
  });

  describe('draft, fixtures, tests, review and publication', () => {
    it('reports both technologies as not configured before any verified rule exists', async () => {
      const res = await a.get('/versions').expect(200);
      expect(res.body).toMatchObject({ items: [], total: 0, notConfigured: ['pv', 'battery'] });
    });

    it('creates a blank draft (idempotent) that is locked until it is complete', async () => {
      const key = randomUUID();
      const first = await a.post('/versions', { technology: 'battery', revisionReason: 'new_region' }, { 'Idempotency-Key': key }).expect(201);
      const again = await a.post('/versions', { technology: 'battery', revisionReason: 'new_region' }, { 'Idempotency-Key': key }).expect(201);
      expect(again.body.id).toBe(first.body.id);
      v1Id = first.body.id;
      expect(first.body).toMatchObject({ technology: 'battery', versionNo: 1, status: 'draft', methodCode: 'battery_capacity_band_taper', methodLabel: 'Capacity bands', isIllustrative: false });
      const codes = first.body.lockReasons.map((l: { code: string }) => l.code);
      expect(codes).toEqual(expect.arrayContaining(['validation_errors', 'reference_missing', 'source_reference_missing', 'rounding_not_confirmed', 'no_fixtures']));
      expect(first.body.actions).toMatchObject({ canEdit: true, canSubmit: false, canDelete: true });
      await a.post('/versions', { technology: 'battery', revisionReason: 'other' }).expect(400);
    });

    it('validates formats (400 with field paths) and reports cross-row problems as validation issues', async () => {
      const current = (await a.get(`/versions/${v1Id}`).expect(200)).body;
      const bad = await a.patch(`/versions/${v1Id}`, {
        rowVersion: current.rowVersion,
        parameters: { capacityBands: [{ ordinal: 1, lowerKwh: '0 kWh', lowerInclusive: true, upperKwh: '10', factorShare: '1' }] },
      });
      expect(bad.status).toBe(400);
      expect(bad.body.fieldErrors['parameters.capacityBands.0.lowerKwh']).toBeDefined();

      const gappy = await a
        .patch(`/versions/${v1Id}`, {
          rowVersion: current.rowVersion,
          effectiveFrom: '2026-05-01',
          parameters: {
            ...testBatteryParameters('2026-05-01'),
            capacityBands: [
              { ordinal: 1, lowerKwh: '0', lowerInclusive: true, upperKwh: '10', factorShare: '1.0000' },
              { ordinal: 2, lowerKwh: '12', lowerInclusive: false, upperKwh: '20', factorShare: '1.5' },
            ],
          },
          validInputs: TEST_BATTERY_VALID_INPUTS,
        })
        .expect(200);
      expect(gappy.body.validationIssues.map((i: { path: string }) => i.path)).toEqual(
        expect.arrayContaining(['parameters.capacityBands.1.lowerKwh', 'parameters.capacityBands.1.factorShare']),
      );
      await a.patch(`/versions/${v1Id}`, { rowVersion: current.rowVersion, name: 'stale' }).expect(409);
    });

    it('saves a complete draft whose stored hash is the canonical parameters hash', async () => {
      const current = (await a.get(`/versions/${v1Id}`).expect(200)).body;
      const saved = await a
        .patch(`/versions/${v1Id}`, {
          rowVersion: current.rowVersion,
          referenceSourceId: sourceId,
          sourceReference: 'Test reference capture, battery bands',
          roundingMode: 'floor',
          roundingConfirmed: true,
          parameters: testBatteryParameters('2026-05-01'),
          validInputs: TEST_BATTERY_VALID_INPUTS,
        })
        .expect(200);
      expect(saved.body.validationIssues).toEqual([]);
      expect(saved.body.parametersHash).toBe(hashCanonical(testBatteryParameters('2026-05-01')));
      expect(saved.body.roundingConfirmedBy).toMatchObject({ id: author.user.userId });
      expect(saved.body.lockReasons.map((l: { code: string }) => l.code)).toEqual(['no_fixtures']);
      expect(saved.body.boundaryTests.map((b: { status: string }) => b.status)).toEqual(['review', 'review', 'review']);
    });

    it('runs fixtures: a mismatch locks publication; matching fixtures on every band unlock it', async () => {
      const [f5, f10, f20] = testBatteryFixtures('2026-05-01');
      await a.post(`/versions/${v1Id}/test-runs`).expect(422);
      await a.post(`/versions/${v1Id}/fixtures`, { ...f5, inputs: { installationDate: '2026-05-01' } }).expect(400);
      const wrong = await a.post(`/versions/${v1Id}/fixtures`, { ...f10, expectedStcs: 26 }).expect(201);
      await a.post(`/versions/${v1Id}/fixtures`, f5).expect(201);
      await a.post(`/versions/${v1Id}/fixtures`, f20).expect(201);
      const failed = await a.post(`/versions/${v1Id}/test-runs`).expect(201);
      expect(failed.body).toMatchObject({ status: 'failed', totalCount: 3, matchedCount: 2, mismatchCount: 1, current: true });
      expect(failed.body.results.find((r: { testCaseId: string }) => r.testCaseId === wrong.body.id)).toMatchObject({ actualStcs: 25, expectedStcs: 26, status: 'mismatch' });

      let detail = (await a.get(`/versions/${v1Id}`).expect(200)).body;
      expect(detail.lockReasons.map((l: { code: string }) => l.code)).toEqual(['fixtures_not_matched']);
      expect(detail.boundaryTests.find((b: { table: string; index: number }) => b.table === 'capacityBands' && b.index === 0).status).toBe('mismatch');
      const locked = await a.post(`/versions/${v1Id}/submit`, { rowVersion: detail.rowVersion }).expect(422);
      expect(locked.body.code).toBe('PUBLICATION_LOCKED');

      await a.delete(`/versions/${v1Id}/fixtures/${wrong.body.id}`).expect(204);
      await a.post(`/versions/${v1Id}/fixtures`, f10).expect(201);
      const passed = await a.post(`/versions/${v1Id}/test-runs`).expect(201);
      expect(passed.body).toMatchObject({ status: 'passed', matchedCount: 3, parametersHash: hashCanonical(testBatteryParameters('2026-05-01')), engineVersion: expect.stringMatching(/^stc-engine\//) });
      detail = (await a.get(`/versions/${v1Id}`).expect(200)).body;
      expect(detail.lockReasons).toEqual([]);
      expect(detail.actions.canSubmit).toBe(true);
      expect(detail.boundaryTests.map((b: { status: string }) => b.status)).toEqual(['matched', 'matched', 'matched']);
    });

    it('resets fixture results to "Not run" when a parameter changes, and locks until tests run again', async () => {
      let detail = (await a.get(`/versions/${v1Id}`).expect(200)).body;
      const changed = testBatteryParameters('2026-05-01');
      changed.dateBands![0].factor = '2.6000';
      detail = (await a.patch(`/versions/${v1Id}`, { rowVersion: detail.rowVersion, parameters: changed }).expect(200)).body;
      expect(detail.fixturesSummary).toMatchObject({ total: 3, notRun: 3 });
      expect(detail.latestTestRun.current).toBe(false);
      expect(detail.lockReasons.map((l: { code: string }) => l.code)).toContain('fixtures_not_matched');
      // Back to the tested values: results stay "Not run" until a new run proves them.
      detail = (await a.patch(`/versions/${v1Id}`, { rowVersion: detail.rowVersion, parameters: testBatteryParameters('2026-05-01') }).expect(200)).body;
      expect(detail.actions.canSubmit).toBe(false);
      await a.post(`/versions/${v1Id}/test-runs`).expect(201);
      detail = (await a.get(`/versions/${v1Id}`).expect(200)).body;
      expect(detail.actions.canSubmit).toBe(true);
    });

    it('submits for review and notifies the verifiers (not the author)', async () => {
      const detail = (await a.get(`/versions/${v1Id}`).expect(200)).body;
      const submitted = await a.post(`/versions/${v1Id}/submit`, { rowVersion: detail.rowVersion }).expect(200);
      expect(submitted.body).toMatchObject({ status: 'in_review', submissionNo: 1, requiredApprovals: 2, approvalsRecorded: 0 });
      expect(submitted.body.actions).toMatchObject({ canEdit: false, canApprove: false });
      expect(submitted.body.actions.approveBlockedReason).toMatch(/authored/);
      await a.patch(`/versions/${v1Id}`, { rowVersion: submitted.body.rowVersion, name: 'too late' }).expect(409);
      await a.post(`/versions/${v1Id}/fixtures`, testBatteryFixtures('2026-05-01')[0]).expect(409);

      const notified = await t.db.systemTx((tx) =>
        tx.select({ userId: notifications.userId }).from(notifications).where(and(eq(notifications.entityId, v1Id), eq(notifications.type, 'stc_rule.review_requested'))),
      );
      const recipients = notified.map((n) => n.userId);
      expect(recipients).toEqual(expect.arrayContaining([reviewer1.user.userId, reviewer2.user.userId]));
      expect(recipients).not.toContain(author.user.userId);
    });

    it('never lets the author approve, and needs a comment to return', async () => {
      const own = await a.post(`/versions/${v1Id}/approvals`, { decision: 'approve' }).expect(403);
      expect(own.body.code).toBe('AUTHOR_CANNOT_APPROVE');
      await r1.post(`/versions/${v1Id}/approvals`, { decision: 'return' }).expect(400);
      const returned = await r1.post(`/versions/${v1Id}/approvals`, { decision: 'return', comment: 'Attach the calculator capture for the 20 kWh case.' }).expect(200);
      expect(returned.body).toMatchObject({ status: 'draft', submissionNo: 1 });
      expect(returned.body.approvals[0]).toMatchObject({ decision: 'returned', reviewer: { id: reviewer1.user.userId }, currentRound: true });
    });

    it('needs a step-up and two independent approvals in the new round, then publishes', async () => {
      const draft = (await a.get(`/versions/${v1Id}`).expect(200)).body;
      const resubmitted = await a.post(`/versions/${v1Id}/submit`, { rowVersion: draft.rowVersion }).expect(200);
      expect(resubmitted.body.submissionNo).toBe(2);

      const noStepUp = await r1.post(`/versions/${v1Id}/approvals`, { decision: 'approve' }).expect(403);
      expect(noStepUp.body.code).toBe('STEP_UP_REQUIRED');
      await stepUp(t, reviewer1);
      const first = await r1.post(`/versions/${v1Id}/approvals`, { decision: 'approve', comment: 'Fixtures match the capture.' }).expect(200);
      expect(first.body).toMatchObject({ status: 'in_review', approvalsRecorded: 1 });
      expect((await r1.post(`/versions/${v1Id}/approvals`, { decision: 'approve' }).expect(409)).body.code).toBe('ALREADY_DECIDED');

      // Reviewers may re-run the tests during review; the run stays current.
      const rerun = await r2.post(`/versions/${v1Id}/test-runs`).expect(201);
      expect(rerun.body.status).toBe('passed');

      await stepUp(t, reviewer2);
      const published = await r2.post(`/versions/${v1Id}/approvals`, { decision: 'approve' }, { 'Idempotency-Key': randomUUID() }).expect(200);
      expect(published.body).toMatchObject({ status: 'published', verifiedBy: { id: reviewer2.user.userId }, approvalsRecorded: 2 });
      expect(published.body.actions).toMatchObject({ canEdit: false, canRetire: true });

      const actions = (await auditActions(t, { entityId: v1Id })).map((x) => x.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'stc_rule.version.created',
          'stc_rule.version.updated',
          'stc_rule.version.tested',
          'stc_rule.version.submitted',
          'stc_rule.version.returned',
          'stc_rule.version.approved',
          'stc_rule.version.published',
        ]),
      );
      const list = await a.get('/versions?technology=battery').expect(200);
      expect(list.body.notConfigured).toEqual(['pv']);
    });

    it('freezes the published content in the database', async () => {
      await expect(
        t.db.systemTx((tx) => tx.update(stcRuleVersions).set({ parameters: testBatteryParameters('2026-06-01') }).where(eq(stcRuleVersions.id, v1Id))),
      ).rejects.toThrow();
      await expect(t.db.systemTx((tx) => tx.update(stcRuleTestCases).set({ expectedStcs: 1 }).where(eq(stcRuleTestCases.ruleVersionId, v1Id)))).rejects.toThrow();
      await a.delete(`/versions/${v1Id}`).expect(409);
    });
  });

  describe('StcEngineService from a tenant transaction', () => {
    it('calculates with the published version and records its provenance', async () => {
      const result = (await tenantCalc('15', '2026-12-17')) as StcCalculationResult;
      expect(result.unavailable).toBe(false);
      // (10 × 1 + 5 × 0.5) × 2.5 = 31.25 → floor 31
      expect(result.totalStcs).toBe(31);
      expect(result.components[0]).toMatchObject({
        technology: 'battery',
        ruleVersionId: v1Id,
        versionNo: 1,
        parametersHash: hashCanonical(testBatteryParameters('2026-05-01')),
        isIllustrative: false,
        referenceSourceId: sourceId,
        unrounded: '31.25',
      });
      expect(result.illustrative).toBe(false);
    });

    it('answers "Estimate unavailable" before the effective date, and for PV with no rule', async () => {
      const before = (await tenantCalc('15', '2026-04-30')) as StcCalculationUnavailable;
      expect(before).toMatchObject({ unavailable: true, reason: 'no_rule_version' });
      const pv = (await t.db.tenantTx(companyId, () => engine().calculate({ postcode: '3186', pv: { capacityKw: '6.6' } }, '2026-12-17'))) as StcCalculationUnavailable;
      expect(pv).toMatchObject({ unavailable: true, reason: 'no_rule_version' });
    });

    it('returns rule options for the job wizard', async () => {
      const options = await t.db.tenantTx(companyId, () => engine().ruleOptions('battery', '2026-12-17', 'VIC'));
      expect(options).toMatchObject({ available: true, ruleVersionId: v1Id, validInputs: TEST_BATTERY_VALID_INPUTS });
      expect(await t.db.tenantTx(companyId, () => engine().ruleOptions('pv', '2026-12-17', 'VIC'))).toMatchObject({ available: false, reason: 'no_rule_version' });
    });

    it('never shows tenants drafts or versions in review', async () => {
      const draft = await a.post('/versions', { technology: 'battery', revisionReason: 'correction', basedOnVersionId: v1Id }).expect(201);
      const visible = await t.db.tenantTx(companyId, async (tx) => rowsOf<{ id: string; status: string }>(await tx.execute(sql`select id, status from stc_rule_versions`)));
      expect(visible.map((v) => v.id)).toContain(v1Id);
      expect(visible.map((v) => v.id)).not.toContain(draft.body.id);
      expect(visible.every((v) => ['published', 'superseded', 'retired'].includes(v.status))).toBe(true);
      const fixtures = await t.db.tenantTx(companyId, async (tx) => rowsOf(await tx.execute(sql`select id from stc_rule_test_cases`)));
      expect(fixtures).toEqual([]);
      await a.delete(`/versions/${draft.body.id}`).expect(204);
      await a.get(`/versions/${draft.body.id}`).expect(404);
    });
  });

  describe('successors, activation and retirement', () => {
    let v2Id: string;

    it('rejects a draft period that overlaps a later-starting published version', async () => {
      const draft = await a.post('/versions', { technology: 'battery', revisionReason: 'date_change' }).expect(201);
      const res = await a.patch(`/versions/${draft.body.id}`, { rowVersion: draft.body.rowVersion, effectiveFrom: '2026-04-01' }).expect(409);
      expect(res.body.code).toBe('OVERLAP');
      expect(res.body.message).toBe('Overlaps Battery v1 (from 01/05/2026).');
      await a.delete(`/versions/${draft.body.id}`).expect(204);
    });

    it('schedules a successor with one required approval and closes the predecessor’s period', async () => {
      await setPlatformSetting(t, 'stcRules.requiredReviewers', 1);
      const prepared = await prepareBatteryDraft(a, { effectiveFrom: '2099-01-01', referenceSourceId: sourceId, basedOnVersionId: v1Id });
      v2Id = prepared.id;
      // Deleted drafts free their numbers: the next number is max + 1.
      expect(prepared).toMatchObject({ versionNo: 2, basedOnVersion: { id: v1Id, versionNo: 1 }, lockReasons: [] });
      await a.post(`/versions/${v2Id}/submit`, { rowVersion: prepared.rowVersion }).expect(200);
      await stepUp(t, reviewer1);
      const scheduled = await r1.post(`/versions/${v2Id}/approvals`, { decision: 'approve' }).expect(200);
      expect(scheduled.body.status).toBe('scheduled');
      const v1 = (await a.get(`/versions/${v1Id}`).expect(200)).body;
      expect(v1).toMatchObject({ status: 'published', effectiveTo: '2098-12-31', closedByVersion: { id: v2Id } });
      // Tenants cannot see the scheduled version yet; the predecessor still serves its period.
      expect(await tenantCalc('15', '2099-06-01')).toMatchObject({ unavailable: true, reason: 'no_rule_version' });
      expect(await tenantCalc('15', '2026-12-17')).toMatchObject({ unavailable: false, components: [{ ruleVersionId: v1Id }] });
    });

    it('activates the successor on its date; the predecessor is superseded but keeps serving its own period', async () => {
      const result = await t.app.get(StcRulesService).activateDue(new Date('2099-01-01T01:00:00Z'));
      expect(result.activated).toBe(1);
      expect((await a.get(`/versions/${v2Id}`).expect(200)).body.status).toBe('published');
      expect((await a.get(`/versions/${v1Id}`).expect(200)).body).toMatchObject({ status: 'superseded', effectiveTo: '2098-12-31' });
      expect(await tenantCalc('15', '2099-06-01')).toMatchObject({ unavailable: false, components: [{ ruleVersionId: v2Id }] });
      expect(await tenantCalc('15', '2098-12-31')).toMatchObject({ unavailable: false, components: [{ ruleVersionId: v1Id }] });
    });

    it('retires a version with step-up and a reason: its period shows "Estimate unavailable" (T09)', async () => {
      const r1Retire = rulesApi(t, reviewer1);
      const noStepUpSession = await signIn(t, reviewer2.user, 'platform');
      await rulesApi(t, noStepUpSession).post(`/versions/${v2Id}/retire`, { reason: 'Reference withdrawn' }).expect(403);
      await r1Retire.post(`/versions/${v2Id}/retire`, {}).expect(400);
      await stepUp(t, reviewer1);
      const retired = await r1Retire.post(`/versions/${v2Id}/retire`, { reason: 'Reference withdrawn' }).expect(200);
      expect(retired.body).toMatchObject({ status: 'retired', retiredReason: 'Reference withdrawn', retiredBy: { id: reviewer1.user.userId } });
      expect(await tenantCalc('15', '2099-06-01')).toMatchObject({ unavailable: true, reason: 'no_rule_version' });
      // Old calculations stay verifiable: the superseded version still serves its own period.
      expect(await tenantCalc('15', '2026-12-17')).toMatchObject({ unavailable: false, components: [{ ruleVersionId: v1Id }] });
      await r1Retire.post(`/versions/${v2Id}/retire`, { reason: 'again' }).expect(409);
    });

    it('lists versions with filters and paging', async () => {
      const all = await a.get('/versions?technology=battery&pageSize=2').expect(200);
      expect(all.body).toMatchObject({ page: 1, pageSize: 2, total: 2 });
      const retired = await a.get('/versions?status=retired').expect(200);
      expect(retired.body.items.map((v: { id: string }) => v.id)).toEqual([v2Id]);
      await a.get('/versions?sort=bogus:asc').expect(400);
      const runs = await a.get(`/versions/${v1Id}/test-runs`).expect(200);
      expect(runs.body.total).toBeGreaterThanOrEqual(3);
      expect(runs.body.items[0].results[0].fixtureName).toMatch(/Usable/);
    });

    it('refuses approval by anybody who edited or submitted the version, even with one required approval', async () => {
      // reviewer1 (platform_compliance) holds manage and publish: rewriting the author's draft must not let them approve it.
      await setPlatformSetting(t, 'stcRules.requiredReviewers', 1);
      const prepared = await prepareBatteryDraft(a, { effectiveFrom: '2100-01-01', referenceSourceId: sourceId });
      const id = prepared.id as string;
      const edited = await r1.patch(`/versions/${id}`, { rowVersion: prepared.rowVersion, name: 'Battery rule rewritten by a reviewer' }).expect(200);
      expect(edited.body.status).toBe('draft');
      await r1.post(`/versions/${id}/test-runs`).expect(201);
      const submitted = await r1.post(`/versions/${id}/submit`, { rowVersion: (await r1.get(`/versions/${id}`).expect(200)).body.rowVersion }).expect(200);
      expect(submitted.body.actions.canApprove).toBe(false);
      await stepUp(t, reviewer1);
      const own = await r1.post(`/versions/${id}/approvals`, { decision: 'approve' }).expect(403);
      expect(own.body.code).toBe('AUTHOR_CANNOT_APPROVE');
      // An editor who did not submit is refused too: return it, and let the author resubmit.
      await r2.post(`/versions/${id}/approvals`, { decision: 'return', comment: 'Back to the author.' }).expect(200);
      const draft = (await a.get(`/versions/${id}`).expect(200)).body;
      await a.post(`/versions/${id}/submit`, { rowVersion: draft.rowVersion }).expect(200);
      const editorOnly = await r1.post(`/versions/${id}/approvals`, { decision: 'approve' }).expect(403);
      expect(editorOnly.body.code).toBe('AUTHOR_CANNOT_APPROVE');
      expect((await r1.get(`/versions/${id}`).expect(200)).body.actions.approveBlockedReason).toMatch(/changed this version/);
      expect((await a.get(`/versions/${id}`).expect(200)).body.status).toBe('in_review');
      // Tidy up: return the version so later listing assertions see it as a draft.
      await r2.post(`/versions/${id}/approvals`, { decision: 'return', comment: 'Not needed.' }).expect(200);
    });
  });
});
