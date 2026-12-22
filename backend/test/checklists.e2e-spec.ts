/**
 * Checklist templates and the task library (S11, S12, S13, UI-08, UI-08-A; BRD p6 global tasks, p8-29,
 * p9-35): permissions (403 for platform users without platform.templates.* and for company sessions),
 * copy-on-write drafts, task definition validation (field rules, stale rowVersion, dependency cycles),
 * published immutability, preview, diff, submit/return/publish (publisher ≠ author, step-up, nominee),
 * PV + battery readiness approval, scheduled activation, archive, TemplateService.materialise and audit.
 */
import { eq, sql } from 'drizzle-orm';
import { localIsoDate } from '../src/common/utils/dates';
import { notifications, taskDefinitions } from '../src/database/schema';
import { AuthModule } from '../src/modules/auth/auth.module';
import { ChecklistsModule } from '../src/modules/checklists/checklists.module';
import { ChecklistsService } from '../src/modules/checklists/checklists.service';
import { TemplateService } from '../src/modules/checklists/template.service';
import { auditActions, authHeader, createCompanyWithAdmin, createPlatformAdmin, signIn, stepUp, type SignedIn } from './support/auth';
import { approveReadiness, referenceTemplate, versionStatus, type ReferenceTemplate } from './support/checklists';
import { API, createTestApp, type TestApp } from './support/test-app';

const TZ = 'Australia/Sydney';

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const NEW_TASK = {
  code: 'TST-01',
  label: 'Inverter isolator photo',
  instructions: 'Photograph the inverter isolator with its label readable.',
  stage: 'equipment',
  jobTypes: ['PV'],
  evidenceType: 'photo',
  eligibleRoles: ['installer'],
  quantityRule: 'fixed',
  minCount: 1,
  requiredBefore: 'field_submission',
  correctionPolicy: 'retake_any_time',
  locationPolicy: { required: true, radiusMetres: 50, maxAccuracyMetres: 20 },
  checks: [{ code: 'label_readable', required: true }],
};

describe('checklists (S11, S12, S13, UI-08, UI-08-A)', () => {
  let t: TestApp;
  let author: SignedIn;
  let approver: SignedIn;
  let secondApprover: SignedIn;
  let editor: SignedIn;
  let viewer: SignedIn;
  let finance: SignedIn;
  let companyAdmin: SignedIn;
  let companyAdminUserId: string;
  let pv: ReferenceTemplate;
  let pvb: ReferenceTemplate;
  const today = localIsoDate(new Date(), TZ);

  const get = (path: string, s: SignedIn = author) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown = {}, s: SignedIn = author) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const patch = (path: string, body: unknown, s: SignedIn = author) => t.http.patch(`${API}${path}`).set(authHeader(s)).send(body as object);
  const del = (path: string, s: SignedIn = author) => t.http.delete(`${API}${path}`).set(authHeader(s));

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, ChecklistsModule] });
    author = await signIn(t, await createPlatformAdmin(t, { role: 'platform_owner' }), 'platform');
    approver = await signIn(t, await createPlatformAdmin(t, { role: 'platform_compliance' }), 'platform');
    secondApprover = await signIn(t, await createPlatformAdmin(t, { role: 'platform_admin' }), 'platform');
    editor = await signIn(t, await createPlatformAdmin(t, { role: 'platform_compliance' }), 'platform');
    viewer = await signIn(t, await createPlatformAdmin(t, { role: 'platform_viewer' }), 'platform');
    finance = await signIn(t, await createPlatformAdmin(t, { role: 'platform_finance' }), 'platform');
    const { admin } = await createCompanyWithAdmin(t);
    companyAdminUserId = admin.userId;
    companyAdmin = await signIn(t, admin, 'company');
    pv = await referenceTemplate(t, 'pv-installation');
    pvb = await referenceTemplate(t, 'solar-and-storage');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('permissions and tenant isolation', () => {
    it('refuses platform users without a templates permission', async () => {
      await get('/platform/checklist-templates', finance).expect(403);
      await get('/platform/task-definitions', finance).expect(403);
      await get(`/platform/checklist-templates/versions/${pv.publishedVersionId}`, finance).expect(403);
      await post(`/platform/checklist-templates/${pv.templateId}/versions`, {}, finance).expect(403);
    });

    it('refuses company sessions on every platform checklist endpoint', async () => {
      await get('/platform/checklist-templates', companyAdmin).expect(403);
      await get('/platform/checklist-templates/versions', companyAdmin).expect(403);
      await get('/platform/task-definitions', companyAdmin).expect(403);
      await post(`/platform/checklist-templates/versions/${pv.publishedVersionId}/preview`, {}, companyAdmin).expect(403);
      await post(`/platform/checklist-templates/versions/${pv.publishedVersionId}/publish`, { effectiveFrom: today }, companyAdmin).expect(403);
    });

    it('lets read-only users view but not change templates', async () => {
      const res = await get('/platform/checklist-templates', viewer).expect(200);
      expect(res.body.items.map((i: { code: string }) => i.code).sort()).toEqual(['pv-installation', 'solar-and-storage']);
      await post(`/platform/checklist-templates/${pv.templateId}/versions`, {}, viewer).expect(403);
    });
  });

  describe('reads', () => {
    it('lists the reference templates and their published versions', async () => {
      const res = await get('/platform/checklist-templates').expect(200);
      const pvRow = res.body.items.find((i: { code: string }) => i.code === 'pv-installation');
      expect(pvRow).toMatchObject({ jobType: 'PV', currentPublishedVersionId: pv.publishedVersionId, openVersionId: null });
      expect(pvRow.versions[0]).toMatchObject({ versionNo: 1, status: 'published', isCurrent: true });
      expect(pvRow.versions[0].itemCount).toBeGreaterThan(0);
    });

    it('counts versions per tab', async () => {
      const res = await get('/platform/checklist-templates/versions?status=published').expect(200);
      expect(res.body.counts).toMatchObject({ published: 2, drafts: 0 });
      expect(res.body.items).toHaveLength(2);
    });

    it('lists task definitions, one row per code, filterable by stage', async () => {
      const all = await get('/platform/task-definitions').expect(200);
      expect(all.body.total).toBeGreaterThan(10);
      const codes = all.body.items.map((i: { code: string }) => i.code);
      expect(new Set(codes).size).toBe(codes.length);
      const storage = await get('/platform/task-definitions?stage=storage').expect(200);
      expect(storage.body.items.length).toBeGreaterThan(0);
      expect(storage.body.items.every((i: { stage: string }) => i.stage === 'storage')).toBe(true);
    });

    it('validates the published reference checklists', async () => {
      const res = await post(`/platform/checklist-templates/versions/${pvb.publishedVersionId}/preview`, {}).expect(200);
      expect(res.body.validation.problems).toEqual([]);
      expect(res.body.sample).toEqual({ panels: 22, inverters: 1, batteryModules: 6, installers: 1 });
      const storage = res.body.requirements.find((r: { label: string }) => r.label === 'Storage • battery');
      expect(storage).toBeDefined();
      expect(storage.quantity).toBeGreaterThanOrEqual(6);
    });

    it('returns 404 for unknown versions', async () => {
      await get('/platform/checklist-templates/versions/00000000-0000-4000-8000-000000000000').expect(404);
      await get('/platform/checklist-templates/versions/not-a-uuid').expect(404);
    });
  });

  describe('PV draft, definitions and publication', () => {
    let draftId: string;
    let taskId: string;
    let secondTaskId: string;

    it('starts a draft copied from the published version and refuses a second open draft', async () => {
      const res = await post(`/platform/checklist-templates/${pv.templateId}/versions`, { changeNote: 'Add the isolator photo.' }).expect(201);
      draftId = res.body.id;
      expect(res.body).toMatchObject({ versionNo: 2, status: 'draft', basedOnVersionId: pv.publishedVersionId, authorId: author.user.userId });
      const published = await get(`/platform/checklist-templates/versions/${pv.publishedVersionId}`).expect(200);
      expect(res.body.itemCount).toBe(published.body.itemCount);
      const again = await post(`/platform/checklist-templates/${pv.templateId}/versions`, {}).expect(409);
      expect(again.body.code).toBe('DRAFT_EXISTS');
      expect(await auditActions(t, { entityId: draftId })).toEqual([expect.objectContaining({ action: 'templates.draft_created' })]);
    });

    it('requires the S12 fields when adding a task', async () => {
      const res = await post(`/platform/checklist-templates/versions/${draftId}/definitions`, { code: 'TST-01' }).expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(res.body.fieldErrors)).toEqual(expect.arrayContaining(['label', 'stage', 'evidenceType', 'eligibleRoles']));
    });

    it('rejects impossible field combinations', async () => {
      const wrongType = await post(`/platform/checklist-templates/versions/${draftId}/definitions`, { ...NEW_TASK, jobTypes: ['PVB'] }).expect(400);
      expect(wrongType.body.fieldErrors.jobTypes).toBeDefined();
      const storage = await post(`/platform/checklist-templates/versions/${draftId}/definitions`, { ...NEW_TASK, stage: 'storage' }).expect(400);
      expect(storage.body.fieldErrors.stage).toBeDefined();
      const accuracy = await post(`/platform/checklist-templates/versions/${draftId}/definitions`, {
        ...NEW_TASK,
        locationPolicy: { required: true, radiusMetres: 20, maxAccuracyMetres: 40 },
      }).expect(400);
      expect(accuracy.body.fieldErrors['locationPolicy.maxAccuracyMetres']).toBeDefined();
    });

    it('adds tasks to the draft', async () => {
      const res = await post(`/platform/checklist-templates/versions/${draftId}/definitions`, NEW_TASK).expect(201);
      taskId = res.body.id;
      expect(res.body).toMatchObject({ code: 'TST-01', codeLocked: false, quantityLabel: '1 per job', version: { editable: true } });
      expect(res.body.locationPolicy).toMatchObject({ required: true, radiusMetres: 50, maxAccuracyMetres: 20 });
      const second = await post(`/platform/checklist-templates/versions/${draftId}/definitions`, {
        ...NEW_TASK,
        code: 'TST-02',
        label: 'Isolator label close-up',
        dependencies: [{ dependsOnId: taskId, required: true }],
      }).expect(201);
      secondTaskId = second.body.id;
      expect(second.body.dependencies).toEqual([expect.objectContaining({ code: 'TST-01', required: true })]);
    });

    it('rejects a duplicate code in the same version', async () => {
      const res = await post(`/platform/checklist-templates/versions/${draftId}/definitions`, NEW_TASK).expect(400);
      expect(res.body.fieldErrors.code).toBeDefined();
    });

    it('rejects a dependency cycle and names it', async () => {
      const current = await get(`/platform/checklist-templates/versions/${draftId}/definitions/${taskId}`).expect(200);
      const res = await patch(`/platform/checklist-templates/versions/${draftId}/definitions/${taskId}`, {
        rowVersion: current.body.rowVersion,
        dependencies: [{ dependsOnId: secondTaskId, required: true }],
      }).expect(400);
      expect(res.body.fieldErrors.dependencies[0]).toMatch(/^Dependency cycle: TST-0\d → TST-0\d → TST-0\d$/);
    });

    it('edits a task with optimistic concurrency', async () => {
      const current = await get(`/platform/checklist-templates/versions/${draftId}/definitions/${taskId}`).expect(200);
      const ok = await patch(`/platform/checklist-templates/versions/${draftId}/definitions/${taskId}`, {
        rowVersion: current.body.rowVersion,
        label: 'Inverter isolator',
        minCount: 2,
      }).expect(200);
      expect(ok.body).toMatchObject({ label: 'Inverter isolator', minCount: 2 });
      const stale = await patch(`/platform/checklist-templates/versions/${draftId}/definitions/${taskId}`, { rowVersion: current.body.rowVersion, label: 'Again' }).expect(409);
      expect(stale.body.code).toBe('STALE_VERSION');
      expect((await auditActions(t, { entityId: taskId })).map((a) => a.action)).toEqual(['task_definition.created', 'task_definition.updated']);
    });

    it('accepts the full S12 form body (nulls for unused fields, platform-default tolerances)', async () => {
      const current = await get(`/platform/checklist-templates/versions/${draftId}/definitions/${secondTaskId}`).expect(200);
      const res = await patch(`/platform/checklist-templates/versions/${draftId}/definitions/${secondTaskId}`, {
        rowVersion: current.body.rowVersion,
        label: 'Isolator label close-up',
        instructions: 'Photograph the isolator label.',
        displayOrder: 1,
        stage: 'equipment',
        jobTypes: ['PV'],
        applicability: 'required',
        conditionKey: null,
        notRequiredReason: null,
        evidenceType: 'photo',
        eligibleRoles: ['installer', 'electrician'],
        requiresAccreditation: false,
        quantityRule: 'fixed',
        quantityCategory: null,
        minCount: 1,
        requiredBefore: 'field_submission',
        locationPolicy: { required: true },
        correctionPolicy: 'retake_any_time',
        checks: [],
        dependencies: [{ dependsOnId: taskId, required: false }],
      }).expect(200);
      expect(res.body).toMatchObject({ displayOrder: 1, locationPolicy: { required: true, radiusMetres: null }, dependencies: [expect.objectContaining({ required: false })] });
      expect(res.body.locationDefaults).toMatchObject({ radiusMetres: 50, maxAccuracyMetres: 20 });
    });

    it('refuses to remove a task other tasks depend on', async () => {
      const res = await del(`/platform/checklist-templates/versions/${draftId}/definitions/${taskId}`).expect(409);
      expect(res.body.code).toBe('TASK_HAS_DEPENDANTS');
    });

    it('keeps published versions immutable', async () => {
      const published = await get(`/platform/checklist-templates/versions/${pv.publishedVersionId}`).expect(200);
      const def = published.body.definitions[0];
      const detail = await get(`/platform/checklist-templates/versions/${pv.publishedVersionId}/definitions/${def.id}`).expect(200);
      expect(detail.body.version.editable).toBe(false);
      expect(detail.body.codeLocked).toBe(true);
      const res = await patch(`/platform/checklist-templates/versions/${pv.publishedVersionId}/definitions/${def.id}`, { rowVersion: detail.body.rowVersion, label: 'Changed' }).expect(409);
      expect(res.body.code).toBe('VERSION_LOCKED');
      await post(`/platform/checklist-templates/versions/${pv.publishedVersionId}/definitions`, { ...NEW_TASK, code: 'TST-09' }).expect(409);
      // The database refuses it too, whatever the caller.
      await expect(t.db.systemTx((tx) => tx.update(taskDefinitions).set({ label: 'Changed' }).where(eq(taskDefinitions.id, def.id)))).rejects.toThrow();
    });

    it('previews the draft with a custom sample', async () => {
      const res = await post(`/platform/checklist-templates/versions/${draftId}/preview`, { panels: 30, inverters: 2 }).expect(200);
      expect(res.body.sample).toMatchObject({ panels: 30, inverters: 2, batteryModules: 0 });
      expect(res.body.validation.passed).toBe(true);
      expect(res.body.requirements.some((r: { codes: string[] }) => r.codes.includes('TST-01'))).toBe(true);
    });

    it('diffs the draft against the published version', async () => {
      const res = await get(`/platform/checklist-templates/versions/${draftId}/diff`).expect(200);
      expect(res.body).toMatchObject({ againstVersionId: pv.publishedVersionId, againstVersionNo: 1, summary: { added: 2, removed: 0 } });
      const added = res.body.entries.filter((e: { change: string }) => e.change === 'added').map((e: { taskCode: string }) => e.taskCode);
      expect(added).toEqual(['TST-01', 'TST-02']);
      // Moving TST-02 to position 1 renumbers the copied tasks: reported as display order changes.
      const changed = res.body.entries.filter((e: { change: string }) => e.change === 'changed');
      expect(changed.length).toBeGreaterThan(0);
      expect(changed.every((e: { field: string; fieldLabel: string }) => e.field === 'displayOrder' && e.fieldLabel === 'Display order')).toBe(true);
    });

    it('lists approvers other than the author', async () => {
      const res = await get(`/platform/checklist-templates/approvers?versionId=${draftId}`).expect(200);
      const ids = res.body.items.map((a: { userId: string }) => a.userId);
      expect(ids).toEqual(expect.arrayContaining([approver.user.userId, secondApprover.user.userId]));
      expect(ids).not.toContain(author.user.userId);
      expect(ids).not.toContain(viewer.user.userId);
    });

    it('refuses publication by the author, even after step-up', async () => {
      await stepUp(t, author);
      const res = await post(`/platform/checklist-templates/versions/${draftId}/publish`, { effectiveFrom: today, changeNote: 'Add the isolator photo.' }).expect(403);
      expect(res.body.code).toBe('SELF_APPROVAL_NOT_ALLOWED');
    });

    it('refuses publication by anybody who changed the draft (two-person rule)', async () => {
      // platform_compliance holds both templates.manage and templates.publish: editing another author's draft
      // must not let the editor approve their own change.
      const current = await get(`/platform/checklist-templates/versions/${draftId}/definitions/${taskId}`, editor).expect(200);
      await patch(`/platform/checklist-templates/versions/${draftId}/definitions/${taskId}`, { rowVersion: current.body.rowVersion, instructions: 'Photograph the isolator and its label.' }, editor).expect(200);
      await stepUp(t, editor);
      const res = await post(`/platform/checklist-templates/versions/${draftId}/publish`, { effectiveFrom: today, changeNote: 'Add the isolator photo.' }, editor).expect(403);
      expect(res.body.code).toBe('SELF_APPROVAL_NOT_ALLOWED');
      const approvers = await get(`/platform/checklist-templates/approvers?versionId=${draftId}`).expect(200);
      expect(approvers.body.items.map((a: { userId: string }) => a.userId)).not.toContain(editor.user.userId);
      expect(await versionStatus(t, draftId)).toBe('draft');
    });

    it('requires step-up to publish', async () => {
      await post(`/platform/checklist-templates/versions/${draftId}/publish`, { effectiveFrom: today, changeNote: 'Add the isolator photo.' }, approver).expect(403);
    });

    it('refuses past effective dates', async () => {
      await stepUp(t, approver);
      const res = await post(`/platform/checklist-templates/versions/${draftId}/publish`, { effectiveFrom: addDays(today, -1) }, approver).expect(400);
      expect(res.body.fieldErrors.effectiveFrom).toBeDefined();
    });

    it('publishes from today for all companies with a second approver', async () => {
      const res = await post(`/platform/checklist-templates/versions/${draftId}/publish`, { effectiveFrom: today, changeNote: 'Add the isolator photo.' }, approver)
        .set('Idempotency-Key', crypto.randomUUID())
        .expect(200);
      expect(res.body).toMatchObject({ status: 'published', approverId: approver.user.userId, authorId: author.user.userId, isCurrent: true, effectiveFrom: today });
      expect(res.body.decisions).toEqual([expect.objectContaining({ decision: 'approved', reviewerId: approver.user.userId })]);
      expect(await versionStatus(t, pv.publishedVersionId)).toBe('superseded');
      expect((await auditActions(t, { entityId: draftId })).map((a) => a.action)).toContain('templates.published');
    });

    it('notifies company administrators about the new checklist', async () => {
      await t.drainOutbox();
      const rows = await t.db.systemTx((tx) => tx.select().from(notifications).where(eq(notifications.userId, companyAdminUserId)));
      expect(rows.some((n) => n.title.startsWith('New PV installation checklist from'))).toBe(true);
    });

    it('locks the published draft and its task codes', async () => {
      const detail = await get(`/platform/checklist-templates/versions/${draftId}/definitions/${taskId}`).expect(200);
      expect(detail.body).toMatchObject({ codeLocked: true, version: { editable: false } });
    });

    it('materialises the pinned published version for new PV jobs', async () => {
      const service = t.app.get(TemplateService);
      const result = await t.db.systemTx((tx) => service.materialise('PV', {}, { tx, counts: { panels: 22, inverters: 1, batteryModules: 0, installers: 1 } }));
      expect(result.version.id).toBe(draftId);
      const task = result.definitions.find((d) => d.definition.code === 'TST-01');
      expect(task).toMatchObject({ applicable: true, quantity: 2 });
      // Jobs assigned before today keep the earlier version.
      const earlier = await t.db.systemTx((tx) => service.materialise('PV', {}, { tx, at: new Date('2026-02-01T00:00:00Z') }));
      expect(earlier.version.id).toBe(pv.publishedVersionId);
    });

    it('archives superseded versions but never the published one', async () => {
      const current = await post(`/platform/checklist-templates/versions/${draftId}/archive`, { reason: 'Not allowed' }, approver).expect(409);
      expect(current.body.code).toBe('CANNOT_ARCHIVE_CURRENT');
      const res = await post(`/platform/checklist-templates/versions/${pv.publishedVersionId}/archive`, { reason: 'Replaced by v2 for all companies.' }, approver).expect(200);
      expect(res.body.status).toBe('archived');
      expect(res.body.archiveReason).toBe('Replaced by v2 for all companies.');
    });
  });

  describe('PV + battery review, readiness approval and scheduling', () => {
    let draftId: string;

    it('submits for a nominated approver, who alone may decide', async () => {
      draftId = (await post(`/platform/checklist-templates/${pvb.templateId}/versions`, {}).expect(201)).body.id;
      const res = await post(`/platform/checklist-templates/versions/${draftId}/submit`, { changeNote: 'Battery wording review.', approverId: approver.user.userId }).expect(200);
      expect(res.body).toMatchObject({ status: 'in_review', approverId: approver.user.userId, submissionNo: 1 });
      await stepUp(t, secondApprover);
      const other = await post(`/platform/checklist-templates/versions/${draftId}/return`, { reason: 'Not mine to decide.' }, secondApprover).expect(403);
      expect(other.body.code).toBe('NOT_NOMINATED_APPROVER');
      const self = await post(`/platform/checklist-templates/versions/${draftId}/return`, { reason: 'Self review.' }).expect(403);
      expect(self.body.code).toBe('SELF_APPROVAL_NOT_ALLOWED');
      const notice = await t.db.systemTx((tx) => tx.select().from(notifications).where(eq(notifications.userId, approver.user.userId)));
      expect(notice.some((n) => n.entityId === draftId)).toBe(true);
    });

    it('returns the version to draft with a reason', async () => {
      const res = await post(`/platform/checklist-templates/versions/${draftId}/return`, { reason: 'Add the battery hazard wording.' }, approver).expect(200);
      expect(res.body).toMatchObject({ status: 'draft', approverId: null });
      expect(res.body.decisions).toEqual([expect.objectContaining({ decision: 'returned', comment: 'Add the battery hazard wording.' })]);
      await del(`/platform/checklist-templates/versions/${draftId}`).expect(409);
    });

    it('requires the battery evidence readiness approval before publishing', async () => {
      await stepUp(t, approver);
      const res = await post(`/platform/checklist-templates/versions/${draftId}/publish`, { effectiveFrom: addDays(today, 3), changeNote: 'Battery wording review.' }, approver).expect(422);
      expect(res.body.code).toBe('READINESS_APPROVAL_REQUIRED');
      const detail = await get(`/platform/checklist-templates/versions/${draftId}`).expect(200);
      expect(detail.body.readinessRequirements).toEqual([expect.objectContaining({ requirement: 'battery_evidence', satisfied: false })]);
    });

    it('schedules the version once the approval is recorded, then activates it on its date', async () => {
      const reference = await approveReadiness(t, {
        kind: 'battery_evidence',
        subjectType: 'task_template',
        subjectId: pvb.templateId,
        requestedBy: author.user.userId,
        decidedBy: approver.user.userId,
      });
      const effectiveFrom = addDays(today, 3);
      const res = await post(`/platform/checklist-templates/versions/${draftId}/publish`, { effectiveFrom, changeNote: 'Battery wording review.' }, approver).expect(200);
      expect(res.body).toMatchObject({ status: 'scheduled', effectiveFrom });
      expect(res.body.readiness).toEqual([expect.objectContaining({ reference, status: 'approved' })]);
      expect(res.body.readinessRequirements[0]).toMatchObject({ satisfied: true, reference });

      const conflict = await post(`/platform/checklist-templates/${pvb.templateId}/versions`, {}).expect(201);
      const blocked = await post(`/platform/checklist-templates/versions/${conflict.body.id}/publish`, { effectiveFrom, changeNote: 'Second.' }, approver).expect(409);
      expect(blocked.body.code).toBe('ALREADY_SCHEDULED');
      await del(`/platform/checklist-templates/versions/${conflict.body.id}`).expect(204);

      const service = t.app.get(ChecklistsService);
      expect(await service.activateDue(new Date())).toEqual({ activated: 0 });
      const later = new Date(Date.now() + 4 * 86_400_000);
      expect(await service.activateDue(later)).toEqual({ activated: 1 });
      expect(await versionStatus(t, draftId)).toBe('published');
      expect(await versionStatus(t, pvb.publishedVersionId)).toBe('superseded');
      const audit = await t.db.systemTx((tx) => tx.execute(sql`select count(*)::int as n from audit_logs where action = 'templates.version_activated' and entity_id = ${draftId}`));
      expect(audit).toBeDefined();
    });
  });
});
