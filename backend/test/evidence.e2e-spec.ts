/*
 * Evidence module (company-admin-2 C11, C13, C14, C39–C42, UI-CA-06; field-app M07–M14, M45–M47, M55):
 * field attempts, resumable uploads with server-side SHA-256, asset registration with server GPS
 * evaluation (never blocking), camera-only capture, offline conflicts held for restricted review,
 * metadata-free delivery copies, serial capture with duplicate checks, review decisions (single, bulk,
 * serial), originals exports, the evidence review list, recovery grants, tenant isolation, permission
 * and scope refusals, file access and location access logging.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { StorageService } from '../src/core/storage/storage.service';
import { firstRow } from '../src/database/rows';
import {
  captureEvents,
  devices,
  evidenceAssets,
  fileAccessLog,
  jobs,
  jobTasks,
  locationAccessLog,
  reviewDecisions,
  reviewQueueItems,
  serialRecords,
  taskAttempts,
} from '../src/database/schema';
import { AssignmentsModule } from '../src/modules/assignments/assignments.module';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { EvidenceModule } from '../src/modules/evidence/evidence.module';
import { JobsModule } from '../src/modules/jobs/jobs.module';
import { ReviewModule } from '../src/modules/review/review.module';
import { auditActions, authHeader, stepUp, type SignedIn } from './support/auth';
import { assetBody, capture, dispatchedJob, evidenceWorld, FAR_FIX, jpegWithExif, sendToSignedUrl, sha256, taskByCode, uploadOriginal, type EvidenceWorld } from './support/evidence';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('evidence', () => {
  let t: TestApp;
  let w: EvidenceWorld;
  let job: { id: string; jobNumber: string };
  let photoTaskId: string;
  let photoSlots: Array<{ id: string; slotNo: number }>;
  let serialTaskId: string;
  let serialSlots: Array<{ id: string; slotNo: number }>;

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown, s: SignedIn) => t.http.post(`${API}${path}`).set(authHeader(s)).send(body as object);
  const asset = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(evidenceAssets).where(eq(evidenceAssets.id, id))))[0]!;

  /** A required photo task of the job assigned to Leo, and its first slot. */
  async function leoPhotoTask(jobId: string): Promise<{ taskId: string; slotId: string; code: string }> {
    const tasks = await t.db.systemTx((tx) => tx.select().from(jobTasks).where(eq(jobTasks.jobId, jobId)));
    const photo = tasks.find((x) => x.evidenceType === 'photo' && x.assigneeMembershipId === w.leo.membershipId && x.applicability === 'required' && !x.stageClosedAt && x.requiredQuantity >= 1);
    if (!photo) throw new Error(`No photo task for Leo: ${tasks.map((x) => `${x.code}/${x.evidenceType}/${x.assigneeMembershipId === w.leo.membershipId}`).join(', ')}`);
    const slots = (await taskByCode(t, jobId, photo.code)).slots.filter((s) => s.jobTaskId === photo.id);
    return { taskId: photo.id, slotId: slots[0]!.id, code: photo.code };
  }

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, JobsModule, AssignmentsModule, EvidenceModule, ReviewModule] });
    w = await evidenceWorld(t);
    job = await dispatchedJob(t, w);
    const tasks = await t.db.systemTx((tx) => tx.select().from(jobTasks).where(eq(jobTasks.jobId, job.id)));
    const photo = tasks.find((x) => x.evidenceType === 'photo' && x.assigneeMembershipId === w.leo.membershipId && x.applicability === 'required' && !x.stageClosedAt && x.requiredQuantity >= 1);
    if (!photo) throw new Error(`No photo task for Leo: ${tasks.map((x) => `${x.code}/${x.evidenceType}/${x.assigneeMembershipId === w.leo.membershipId}`).join(', ')}`);
    photoTaskId = photo.id;
    photoSlots = (await taskByCode(t, job.id, photo.code)).slots.filter((s) => s.jobTaskId === photo.id);
    const serial = await taskByCode(t, job.id, 'PV-04');
    serialTaskId = serial.task.id;
    serialSlots = serial.slots;
    expect(serial.task.assigneeMembershipId).toBe(w.leo.membershipId);
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('field capture', () => {
    let firstAssetId: string;

    it('opens one attempt per client id', async () => {
      const key = randomUUID();
      const a = await post(`/field/tasks/${photoTaskId}/attempts`, { clientAttemptId: key, appVersion: '1.0.0' }, w.leoField).expect(200);
      expect(a.body).toMatchObject({ attemptNo: 1, kind: 'original', status: 'draft', label: '01 / original', existing: false });
      const again = await post(`/field/tasks/${photoTaskId}/attempts`, { clientAttemptId: key }, w.leoField).expect(200);
      expect(again.body).toMatchObject({ attemptId: a.body.attemptId, existing: true });
    });

    it('uploads, verifies the checksum, registers the capture with server GPS and acknowledges a retry once', async () => {
      const { res, up, clientAttemptId } = await capture(t, w.leoField, photoTaskId, photoSlots[0]!.id, {}, { expect: 201 });
      expect(up.complete).toMatchObject({ verified: true, sha256: up.sha });
      expect(res.body).toMatchObject({ reviewState: 'pending', locationStatus: 'ok', withinRadius: true, flags: [], existing: false });
      expect(res.body.reference).toMatch(new RegExp(`^IMG-${job.jobNumber.replace(/\D/g, '').replace(/^0+/, '')}-01$`));
      expect(res.body.distanceMServer).toBeGreaterThan(10);
      expect(res.body.distanceMServer).toBeLessThan(12);
      firstAssetId = res.body.assetId;
      const retry = await t.http
        .post(`${API}/field/tasks/${photoTaskId}/assets`)
        .set(authHeader(w.leoField))
        .send(assetBody({ clientAssetId: up.clientAssetId, clientAttemptId, slotId: photoSlots[0]!.id, uploadId: up.uploadId, sha: up.sha }))
        .expect(201);
      expect(retry.body).toMatchObject({ assetId: firstAssetId, existing: true });
      const row = await asset(firstAssetId);
      expect(row).toMatchObject({ sha256: up.sha, deviceSha256: up.sha, captureSource: 'in_app_camera', locationStatus: 'ok', radiusPolicyM: 50, accuracyLimitM: 20 });
      expect(Number.isInteger(row.distanceM)).toBe(false);
      const [j] = await t.db.systemTx((tx) => tx.select().from(jobs).where(eq(jobs.id, job.id)));
      expect(j!.status).toBe('in_progress');
      expect(j!.firstFieldActivityBy).toBe(w.leo.userId);
      expect(await auditActions(t, { entityId: firstAssetId, action: 'evidence.captured' })).toHaveLength(1);
      const logs = await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(eq(locationAccessLog.subjectId, firstAssetId)));
      expect(logs.length).toBeGreaterThanOrEqual(1);
      const status = await get(`/field/uploads/status?clientAssetIds=${up.clientAssetId},${randomUUID()}`, w.leoField).expect(200);
      expect(status.body.items.map((i: { state: string }) => i.state)).toEqual(['registered', 'not_found']);
      const restart = await post('/field/uploads', { clientAssetId: up.clientAssetId, sha256: up.sha, sizeBytes: up.bytes.length, mimeType: 'image/jpeg' }, w.leoField).expect(200);
      expect(restart.body).toMatchObject({ status: 'verified', assetId: firstAssetId });
    });

    it('submits an attempt once it holds a capture, idempotently', async () => {
      const clientAttemptId = randomUUID();
      const opened = await post(`/field/tasks/${photoTaskId}/attempts`, { clientAttemptId }, w.leoField).expect(200);
      const empty = await post(`/field/tasks/${photoTaskId}/attempts/${opened.body.attemptId}/submit`, {}, w.leoField).expect(422);
      expect(empty.body.code).toBe('NOTHING_TO_SUBMIT');
      await capture(t, w.leoField, photoTaskId, photoSlots[0]!.id, {}, { clientAttemptId, expect: 201 });
      await post(`/field/tasks/${photoTaskId}/attempts/${opened.body.attemptId}/submit`, {}, w.mayaField).expect(403);
      const res = await post(`/field/tasks/${photoTaskId}/attempts/${opened.body.attemptId}/submit`, { deviceSubmittedAt: new Date().toISOString() }, w.leoField);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ attemptId: opened.body.attemptId, status: 'submitted', existing: false });
      const again = await post(`/field/tasks/${photoTaskId}/attempts/${opened.body.attemptId}/submit`, {}, w.leoField).expect(200);
      expect(again.body).toMatchObject({ status: 'submitted', existing: true });
      await post(`/field/tasks/${photoTaskId}/attempts/${randomUUID()}/submit`, {}, w.leoField).expect(404);
      await post(`/field/tasks/${photoTaskId}/attempts/${opened.body.attemptId}/submit`, {}, w.outsider).expect(404);
      await t.drainOutbox();
    });

    it('refuses a checksum mismatch with 422 and keeps the failure', async () => {
      const bytes = jpegWithExif();
      const start = await post('/field/uploads', { clientAssetId: randomUUID(), sha256: sha256(Buffer.from('other')), sizeBytes: bytes.length, mimeType: 'image/jpeg', taskId: photoTaskId }, w.leoField).expect(200);
      // Storage may refuse the bytes at PUT time (signed checksum) or at completion; either way nothing is verified.
      await sendToSignedUrl(t, start.body.single, bytes);
      const res = await post(`/field/uploads/${start.body.uploadId}/complete`, {}, w.leoField).expect(422);
      expect(['CHECKSUM_MISMATCH', 'UPLOAD_INCOMPLETE']).toContain(res.body.code);
      const reg = await post(
        `/field/tasks/${photoTaskId}/assets`,
        assetBody({ clientAssetId: randomUUID(), clientAttemptId: randomUUID(), slotId: photoSlots[0]!.id, uploadId: start.body.uploadId, sha: sha256(bytes) }),
        w.leoField,
      ).expect(422);
      expect(reg.body.code).toBe('UPLOAD_NOT_VERIFIED');
    });

    it('accepts in-app camera captures only', async () => {
      const up = await uploadOriginal(t, w.leoField, { taskId: photoTaskId });
      const res = await post(
        `/field/tasks/${photoTaskId}/assets`,
        assetBody({ clientAssetId: up.clientAssetId, clientAttemptId: randomUUID(), slotId: photoSlots[0]!.id, uploadId: up.uploadId, sha: up.sha }, { captureSource: 'gallery' }),
        w.leoField,
      ).expect(422);
      expect(res.body.code).toBe('CAMERA_ONLY');
    });

    it('keeps a capture outside the radius, flags it and queues a location review', async () => {
      const { res } = await capture(t, w.leoField, photoTaskId, photoSlots[0]!.id, { fix: FAR_FIX, distanceMDevice: 5 }, { expect: 201 });
      expect(res.body).toMatchObject({ locationStatus: 'out_of_range', withinRadius: false });
      expect(res.body.flags).toContain('distance_mismatch');
      const q = await t.db.systemTx((tx) => tx.select().from(reviewQueueItems).where(and(eq(reviewQueueItems.sourceId, res.body.assetId), eq(reviewQueueItems.itemType, 'location_flag'))));
      expect(q).toHaveLength(1);
      const none = await capture(t, w.leoField, photoTaskId, photoSlots[0]!.id, { fix: null }, { expect: 201 });
      expect(none.res.body).toMatchObject({ locationStatus: 'missing', distanceMServer: null });
      const denied = await capture(t, w.leoField, photoTaskId, photoSlots[0]!.id, { fix: null, locationPermission: 'denied' }, { expect: 201 });
      expect(denied.res.body.locationStatus).toBe('permission_denied');
      // The review queue says why each capture was flagged, and whether a position exists at all.
      const queue = await get('/review-queue', w.reviewer).expect(200);
      const flag = (assetId: string) => queue.body.items.find((i: { assetId: string | null; itemType: string }) => i.assetId === assetId && i.itemType === 'location_flag');
      expect(flag(res.body.assetId)).toMatchObject({ locationStatus: 'out_of_range', hasPosition: true });
      expect(flag(none.res.body.assetId)).toMatchObject({ locationStatus: 'missing', hasPosition: false, accuracyM: null });
      expect(flag(denied.res.body.assetId)).toMatchObject({ locationStatus: 'permission_denied', hasPosition: false });
    });

    it('holds an offline capture taken against an older job version for restricted review (202)', async () => {
      const { res } = await capture(t, w.leoField, photoTaskId, photoSlots[0]!.id, { jobVersion: 999 }, { expect: 202 });
      expect(res.body).toMatchObject({ reviewState: 'restricted_review', restrictedReason: 'job_version_changed' });
    });

    it('refuses a task assigned to someone else, a job the user is not on, and web sessions', async () => {
      const up = await uploadOriginal(t, w.mayaField, { taskId: photoTaskId });
      const body = assetBody({ clientAssetId: up.clientAssetId, clientAttemptId: randomUUID(), slotId: photoSlots[0]!.id, uploadId: up.uploadId, sha: up.sha });
      expect((await post(`/field/tasks/${photoTaskId}/assets`, body, w.mayaField).expect(403)).body.code).toBe('NOT_ASSIGNED_TASK');
      await post(`/field/tasks/${photoTaskId}/attempts`, { clientAttemptId: randomUUID() }, w.outsider).expect(404);
      await post(`/field/tasks/${photoTaskId}/attempts`, { clientAttemptId: randomUUID() }, w.admin).expect(403);
      await post(`/field/tasks/${randomUUID()}/attempts`, { clientAttemptId: randomUUID() }, w.leoField).expect(404);
      await get(`/field/assets/${firstAssetId}`, w.outsider).expect(404);
      // A planned (not yet dispatched) place on the team does not reach the job's evidence from the app.
      await t.db.systemTx((tx) => tx.execute(sql`update job_team set status = 'planned' where job_id = ${job.id} and user_id = ${w.leo.userId}`));
      try {
        await get(`/field/assets/${firstAssetId}`, w.leoField).expect(404);
      } finally {
        await t.db.systemTx((tx) => tx.execute(sql`update job_team set status = 'active' where job_id = ${job.id} and user_id = ${w.leo.userId}`));
      }
    });

    it('serves the field asset with a short-lived preview and logs the read', async () => {
      const res = await get(`/field/assets/${firstAssetId}`, w.leoField).expect(200);
      expect(res.body).toMatchObject({ assetId: firstAssetId, status: 'pending', locationStatus: 'ok' });
      expect(res.body.previewUrl).toEqual(expect.any(String));
      const files = await t.db.systemTx((tx) => tx.select().from(fileAccessLog).where(eq(fileAccessLog.resourceId, firstAssetId)));
      expect(files.length).toBeGreaterThan(0);
    });

    it('records metadata-only discards once', async () => {
      const body = { clientAssetId: randomUUID(), type: 'discarded', reason: 'retake', kind: 'photo', slotId: photoSlots[0]!.id, sha256: sha256(Buffer.from('x')), deviceTime: new Date().toISOString(), fix: { lat: -37.909, lng: 144.9924, accuracyM: 5 } };
      const first = await post(`/field/tasks/${photoTaskId}/capture-events`, body, w.leoField).expect(201);
      const again = await post(`/field/tasks/${photoTaskId}/capture-events`, body, w.leoField).expect(201);
      expect(again.body).toMatchObject({ eventId: first.body.eventId, existing: true });
      const rows = await t.db.systemTx((tx) => tx.select().from(captureEvents).where(eq(captureEvents.clientAssetId, body.clientAssetId)));
      expect(rows[0]).toMatchObject({ eventType: 'discarded', discardReason: 'retake', slotNo: photoSlots[0]!.slotNo });
    });

    it('builds a delivery copy without EXIF and never changes the original', async () => {
      await t.drainOutbox();
      const row = await asset(firstAssetId);
      expect(row.variantsStatus).toBe('ready');
      const storage = t.app.get(StorageService);
      const preview = await storage.getBuffer(row.previewKey!);
      const original = await storage.getBuffer(row.storageKey);
      expect(preview.includes(Buffer.from('Exif'))).toBe(false);
      expect(original.includes(Buffer.from('Exif'))).toBe(true);
      expect(sha256(original)).toBe(row.sha256);
      expect(row.widthPx).toBe(640);
    });
  });

  describe('company review', () => {
    let okId: string;
    let farId: string;
    let restrictedId: string;

    beforeAll(async () => {
      okId = (await capture(t, w.leoField, photoTaskId, photoSlots[0]!.id, {}, { expect: 201 })).res.body.assetId;
      farId = (await capture(t, w.leoField, photoTaskId, photoSlots[0]!.id, { fix: FAR_FIX }, { expect: 201 })).res.body.assetId;
      restrictedId = (await capture(t, w.leoField, photoTaskId, photoSlots[0]!.id, { jobVersion: 998 }, { expect: 202 })).res.body.assetId;
      await t.drainOutbox();
    });

    it('lists the gallery with previews, counts, missing slots and filters; logs location reads', async () => {
      const before = (await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(eq(locationAccessLog.jobId, job.id)))).length;
      const res = await get(`/jobs/${job.id}/evidence?limit=5`, w.reviewer).expect(200);
      expect(res.body.items).toHaveLength(5);
      expect(res.body.nextCursor).toEqual(expect.any(String));
      expect(res.body.counts.restricted).toBeGreaterThanOrEqual(2);
      expect(res.body.missingSlots.length).toBeGreaterThan(0);
      expect(res.body.filters.tasks.length).toBeGreaterThan(0);
      expect(res.body.canReview).toBe(true);
      const restricted = await get(`/jobs/${job.id}/evidence?status=restricted`, w.reviewer).expect(200);
      expect(restricted.body.items.every((i: { overlayState: string }) => i.overlayState === 'restricted_review')).toBe(true);
      const next = await get(`/jobs/${job.id}/evidence?limit=5&cursor=${res.body.nextCursor}`, w.reviewer).expect(200);
      expect(next.body.items[0].assetId).not.toBe(res.body.items[0].assetId);
      const withPreview = res.body.items.find((i: { previewUrl: string | null }) => i.previewUrl);
      expect(withPreview).toBeDefined();
      const after = (await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(eq(locationAccessLog.jobId, job.id)))).length;
      expect(after).toBeGreaterThan(before);
      await get(`/jobs/${job.id}/evidence?cursor=nonsense`, w.reviewer).expect(400);
    });

    it('splits the gallery into equipment tiles and installer attendance by the task evidence section', async () => {
      const def = firstRow<{ id: string; section: string }>(
        await t.db.systemTx((tx) => tx.execute(sql`select d.id, d.evidence_section as section from job_tasks jt join task_definitions d on d.id = jt.task_definition_id where jt.id = ${photoTaskId}`)),
      )!;
      const ids = (body: { items: Array<{ assetId: string }> }) => body.items.map((i) => i.assetId);
      // Published checklist versions are immutable (trigger); the test flips the section with triggers off.
      const setSection = async (section: string) =>
        (await t.db.raw()).transaction(async (tx) => {
          await tx.execute(sql`set local session_replication_role = replica`);
          await tx.execute(sql`update task_definitions set evidence_section = ${section} where id = ${def.id}`);
        });
      await setSection('attendance');
      try {
        const attendance = await get(`/jobs/${job.id}/evidence?section=attendance&limit=60`, w.reviewer).expect(200);
        expect(ids(attendance.body)).toContain(okId);
        const equipment = await get(`/jobs/${job.id}/evidence?section=equipment&limit=60`, w.reviewer).expect(200);
        expect(ids(equipment.body)).not.toContain(okId);
        expect(equipment.body.missingSlots.some((m: { taskId: string }) => m.taskId === photoTaskId)).toBe(false);
        // The two sections never share a task: missing slots are split by the same rule as the tiles.
        const attendanceTasks = new Set(attendance.body.missingSlots.map((m: { taskId: string }) => m.taskId));
        expect(equipment.body.missingSlots.some((m: { taskId: string }) => attendanceTasks.has(m.taskId))).toBe(false);
      } finally {
        await setSection(def.section);
      }
      const equipment = await get(`/jobs/${job.id}/evidence?section=equipment&limit=60`, w.reviewer).expect(200);
      expect(ids(equipment.body)).toContain(okId);
      await get(`/jobs/${job.id}/evidence?section=selfies`, w.reviewer).expect(400);
    });

    it('hides another company’s job and refuses members without evidence permissions or scope', async () => {
      await get(`/jobs/${job.id}/evidence`, w.adminB).expect(404);
      await get(`/jobs/${job.id}/evidence/${okId}`, w.adminB).expect(404);
      await get(`/jobs/${job.id}/evidence/${okId}/file`, w.adminB).expect(404);
      await post(`/jobs/${job.id}/evidence/${okId}/decisions`, { decision: 'accept', expectedVersion: 1 }, w.adminB).expect(404);
      await get(`/jobs/${job.id}/evidence`, w.readerOnly).expect(403);
      await get(`/jobs/${job.id}/evidence/${okId}`, w.readerOnly).expect(403);
      await post(`/jobs/${job.id}/evidence/${okId}/decisions`, { decision: 'accept', expectedVersion: 1 }, w.readerOnly).expect(403);
      // Assigned scope, not on the job: invisible.
      await get(`/jobs/${job.id}/evidence`, w.assignedReviewer).expect(404);
      await get(`/jobs/${job.id}/evidence/${okId}`, w.assignedReviewer).expect(404);
      // Field sessions cannot use web review routes.
      await get(`/jobs/${job.id}/evidence`, w.leoField).expect(403);
      await get(`/jobs/${job.id}/evidence/${randomUUID()}`, w.reviewer).expect(404);
    });

    it('shows the viewer with capture metadata, location, attempts and allowed actions; logs map reads', async () => {
      const res = await get(`/jobs/${job.id}/evidence/${farId}`, w.reviewer).expect(200);
      expect(res.body.capture).toMatchObject({ methodLabel: 'In-app camera', connectivity: 'online', cameraFacing: 'rear' });
      expect(res.body.location).toMatchObject({ status: 'out_of_range', withinRadius: false, radiusM: 50, siteLatitude: -37.9091 });
      expect(res.body.integrity.matches).toBe(true);
      expect(res.body.attempts[0].label).toMatch(/^0\d \/ original$/);
      expect(res.body.allowed.accept).toMatchObject({ allowed: true, noteRequired: true });
      expect(res.body.previewUrl).toEqual(expect.any(String));
      const logs = await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(eq(locationAccessLog.subjectId, farId)));
      expect(logs.some((l) => l.dataKinds.includes('map') && l.dataKinds.includes('coordinates'))).toBe(true);
      const restricted = await get(`/jobs/${job.id}/evidence/${restrictedId}`, w.reviewer).expect(200);
      expect(restricted.body).toMatchObject({ overlayState: 'restricted_review', restrictedReason: 'job_version_changed' });
      expect(restricted.body.allowed.accept.allowed).toBe(false);
    });

    it('signs previews for readers and originals only with evidence.view_original, logging each link', async () => {
      const preview = await get(`/jobs/${job.id}/evidence/${okId}/file`, w.reviewer).expect(200);
      expect(preview.body.variant).toBe('preview');
      const original = await get(`/jobs/${job.id}/evidence/${okId}/file?variant=original`, w.reviewer).expect(200);
      expect(original.body.variant).toBe('original');
      const logs = await t.db.systemTx((tx) => tx.select().from(fileAccessLog).where(and(eq(fileAccessLog.resourceId, okId), eq(fileAccessLog.resourceType, 'evidence_original'))));
      expect(logs).toHaveLength(1);
      const returner = await signInReturner();
      await get(`/jobs/${job.id}/evidence/${okId}/file?variant=original`, returner).expect(403);
      await get(`/jobs/${job.id}/evidence/${okId}/file`, returner).expect(200);
    });

    async function signInReturner(): Promise<SignedIn> {
      const { createMember, signIn } = await import('./support/auth');
      return signIn(t, await createMember(t, w.companyId, [{ permissions: [['jobs.read', 'company'], ['evidence.return', 'company']] }], { webAccess: true }), 'company');
    }

    it('accepts with an optimistic version, requires a note for a location exception and supersedes nothing silently', async () => {
      const ok = await asset(okId);
      await post(`/jobs/${job.id}/evidence/${okId}/decisions`, { decision: 'accept', expectedVersion: ok.rowVersion + 5 }, w.reviewer).expect(409);
      const accepted = await post(`/jobs/${job.id}/evidence/${okId}/decisions`, { decision: 'accept', expectedVersion: ok.rowVersion }, w.reviewer).expect(200);
      expect(accepted.body).toMatchObject({ reviewStatus: 'accepted' });
      expect(accepted.body.task.acceptedQuantity).toBeGreaterThanOrEqual(1);
      const again = await post(`/jobs/${job.id}/evidence/${okId}/decisions`, { decision: 'accept', expectedVersion: accepted.body.rowVersion }, w.reviewer).expect(409);
      expect(again.body.code).toBe('NOT_PENDING');

      const far = await asset(farId);
      const noNote = await post(`/jobs/${job.id}/evidence/${farId}/decisions`, { decision: 'accept', expectedVersion: far.rowVersion }, w.reviewer).expect(400);
      expect(noNote.body.fieldErrors.note).toBeDefined();
      const exception = await post(`/jobs/${job.id}/evidence/${farId}/decisions`, { decision: 'accept', note: 'Installer was on the roof of the rear shed.', expectedVersion: far.rowVersion }, w.reviewer).expect(200);
      expect(exception.body.reviewStatus).toBe('accepted');
      const farRow = await asset(farId);
      expect(farRow.locationExceptionAccepted).toBe(true);
      // The earlier accepted capture of the same slot is superseded, never overwritten.
      expect((await asset(okId)).reviewStatus).toBe('superseded');
      const decisions = await t.db.systemTx((tx) => tx.select().from(reviewDecisions).where(inArray(reviewDecisions.assetId, [okId, farId])));
      expect(decisions.map((d) => d.decision)).toEqual(['accept', 'accept']);
      expect(decisions.find((d) => d.assetId === farId)!.reasonCode).toBe('location_exception');
      expect(await auditActions(t, { entityId: farId, action: 'evidence.accepted' })).toHaveLength(1);
      await t.drainOutbox();
    });

    it('keeps restricted captures out until released with a reason', async () => {
      const r = await asset(restrictedId);
      const blocked = await post(`/jobs/${job.id}/evidence/${restrictedId}/decisions`, { decision: 'accept', expectedVersion: r.rowVersion }, w.reviewer).expect(422);
      expect(blocked.body.code).toBe('RESTRICTED_REVIEW');
      await post(`/jobs/${job.id}/evidence/${restrictedId}/decisions`, { decision: 'release', expectedVersion: r.rowVersion }, w.reviewer).expect(400);
      const released = await post(`/jobs/${job.id}/evidence/${restrictedId}/decisions`, { decision: 'release', note: 'Job change only touched the battery notes.', expectedVersion: r.rowVersion }, w.reviewer).expect(200);
      expect(released.body).toMatchObject({ restrictedReleased: true, reviewStatus: 'pending' });
      const flagged = await post(`/jobs/${job.id}/evidence/${restrictedId}/decisions`, { decision: 'flag', reasonCode: 'blurred', expectedVersion: released.body.rowVersion }, w.reviewer).expect(200);
      expect(flagged.body.reviewStatus).toBe('flagged');
    });

    it('keeps a capture received after the task was accepted for restricted review', async () => {
      const late = await capture(t, w.leoField, photoTaskId, photoSlots[0]!.id, {}, { expect: 202 });
      expect(late.res.body.restrictedReason).toBe('task_closed');
    });

    it('bulk-accepts what needs no note and reports the rest', async () => {
      const job2 = await dispatchedJob(t, w);
      const { taskId, slotId } = await leoPhotoTask(job2.id);
      const a = (await capture(t, w.leoField, taskId, slotId, {}, { expect: 201 })).res.body.assetId;
      const far = (await capture(t, w.leoField, taskId, slotId, { fix: FAR_FIX }, { expect: 201 })).res.body.assetId;
      const res = await post(`/jobs/${job2.id}/evidence/bulk-decisions`, { assetIds: [a, far], decision: 'accept' }, w.reviewer).set('Idempotency-Key', randomUUID()).expect(200);
      expect(res.body.accepted).toEqual([a]);
      expect(res.body.skipped).toEqual([{ assetId: far, reason: 'location_exception' }]);
      const again = await post(`/jobs/${job2.id}/evidence/bulk-decisions`, { assetIds: [a], decision: 'accept' }, w.reviewer).set('Idempotency-Key', randomUUID()).expect(200);
      expect(again.body).toMatchObject({ accepted: [], skipped: [{ assetId: a, reason: 'not_pending' }] });
      await post(`/jobs/${job2.id}/evidence/bulk-decisions`, { assetIds: [okId], decision: 'accept' }, w.reviewer).expect(404);
      await post(`/jobs/${job2.id}/evidence/bulk-decisions`, { assetIds: [randomUUID()], decision: 'accept' }, w.reviewer).expect(404);
      await post(`/jobs/${job2.id}/evidence/bulk-decisions`, { assetIds: [a], decision: 'accept' }, w.adminB).expect(404);
      await post(`/jobs/${job2.id}/evidence/bulk-decisions`, { assetIds: [a], decision: 'accept' }, w.readerOnly).expect(403);
    });

    it('lists the job on the evidence review page for its company only', async () => {
      const res = await get('/evidence-review?tab=all', w.reviewer).expect(200);
      const row = res.body.items.find((r: { jobId: string }) => r.jobId === job.id);
      expect(row).toMatchObject({ jobNumber: job.jobNumber });
      expect(row.required).toBeGreaterThan(0);
      expect(res.body.counts.all).toBeGreaterThanOrEqual(1);
      const flagged = await get('/evidence-review?tab=flagged', w.reviewer).expect(200);
      expect(flagged.body.items.some((r: { jobId: string }) => r.jobId === job.id)).toBe(true);
      const other = await get('/evidence-review?tab=all', w.adminB).expect(200);
      expect(other.body.items.some((r: { jobId: string }) => r.jobId === job.id)).toBe(false);
      await get('/evidence-review', w.readerOnly).expect(403);
      const scoped = await get('/evidence-review?tab=all', w.assignedReviewer).expect(200);
      expect(scoped.body.items.some((r: { jobId: string }) => r.jobId === job.id)).toBe(false);
    });

    it('exports originals into a logged, expiring archive', async () => {
      const created = await post(`/jobs/${job.id}/evidence/exports`, { assetIds: [farId, okId] }, w.reviewer).set('Idempotency-Key', randomUUID()).expect(202);
      expect(created.body).toMatchObject({ status: 'queued', assetCount: 2 });
      await t.drainOutbox();
      const ready = await get(`/jobs/${job.id}/evidence/exports/${created.body.exportId}`, w.reviewer).expect(200);
      expect(ready.body.status).toBe('ready');
      expect(ready.body.sha256).toMatch(/^[0-9a-f]{64}$/);
      const link = await get(`/jobs/${job.id}/evidence/exports/${created.body.exportId}/file`, w.reviewer).expect(200);
      const zip = await t.http.get(new URL(link.body.url).pathname).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      expect(zip.status).toBe(200);
      const body = zip.body as Buffer;
      expect(body.readUInt32LE(0)).toBe(0x04034b50);
      expect(body.includes(Buffer.from('metadata.csv'))).toBe(true);
      const logs = await t.db.systemTx((tx) => tx.select().from(fileAccessLog).where(eq(fileAccessLog.resourceId, created.body.exportId)));
      expect(logs).toHaveLength(1);
      // The archive discloses capture coordinates and distances (metadata.csv, EXIF): recorded in the location access log.
      const locationLogs = await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(and(eq(locationAccessLog.jobId, job.id), eq(locationAccessLog.purpose, 'originals_export'))));
      expect(locationLogs).toEqual([expect.objectContaining({ subjectType: 'evidence_asset', subjectId: null, itemCount: 2, dataKinds: ['coordinates', 'distance'] })]);
      await post(`/jobs/${job.id}/evidence/exports`, { assetIds: [farId] }, w.readerOnly).expect(403);
      await post(`/jobs/${job.id}/evidence/exports`, { assetIds: [farId] }, w.adminB).expect(404);
      await get(`/jobs/${job.id}/evidence/exports/${created.body.exportId}`, w.adminB).expect(404);
    });
  });

  describe('serials', () => {
    const frame = async (slotIndex: number, field = w.leoField) => {
      const c = await capture(t, field, serialTaskId, serialSlots[slotIndex]!.id, {}, { kind: 'serial_frame', expect: 201 });
      return c.up.clientAssetId;
    };

    it('registers a scanned serial against its frame and blocks the same serial twice on a job', async () => {
      const frameId = await frame(0);
      const value = `JA${Date.now()}`;
      const res = await post(
        `/field/tasks/${serialTaskId}/serials`,
        { clientSerialId: randomUUID(), slotId: serialSlots[0]!.id, value, symbology: 'code128', decodeMethod: 'barcode', sourceClientAssetId: frameId, capturedAt: new Date().toISOString() },
        w.leoField,
      ).expect(201);
      expect(res.body).toMatchObject({ status: 'pending_review', duplicateScope: null });
      const check = await get(`/field/serials/duplicate-check?taskId=${serialTaskId}&slotId=${serialSlots[1]!.id}&value=${value.toLowerCase()}`, w.leoField).expect(200);
      expect(check.body).toMatchObject({ duplicate: true, scope: 'job', existing: { jobNumber: job.jobNumber } });
      const frame2 = await frame(1);
      const dup = await post(
        `/field/tasks/${serialTaskId}/serials`,
        { clientSerialId: randomUUID(), slotId: serialSlots[1]!.id, value, symbology: 'code128', decodeMethod: 'barcode', sourceClientAssetId: frame2, capturedAt: new Date().toISOString() },
        w.leoField,
      ).expect(409);
      expect(dup.body.code).toBe('DUPLICATE_SERIAL');
      // The serial must follow its frame (offline dependency order).
      const early = await post(
        `/field/tasks/${serialTaskId}/serials`,
        { clientSerialId: randomUUID(), slotId: serialSlots[2]!.id, value: 'X1', symbology: 'code128', decodeMethod: 'barcode', sourceClientAssetId: randomUUID(), capturedAt: new Date().toISOString() },
        w.leoField,
      ).expect(422);
      expect(early.body.code).toBe('DEPENDENCY_UNMET');
      // Manual entry needs a reason and a note.
      const manual = await post(
        `/field/tasks/${serialTaskId}/serials`,
        { clientSerialId: randomUUID(), slotId: serialSlots[1]!.id, value: 'MANUAL1', decodeMethod: 'manual_correction', sourceClientAssetId: frame2, capturedAt: new Date().toISOString() },
        w.leoField,
      ).expect(400);
      expect(Object.keys(manual.body.fieldErrors)).toEqual(expect.arrayContaining(['correctionReason', 'note']));
      await get(`/field/serials/duplicate-check?taskId=${serialTaskId}&value=X`, w.outsider).expect(404);
    });

    it('shows the serial register and verifies a serial', async () => {
      const reg = await get(`/jobs/${job.id}/evidence/serial-register`, w.reviewer).expect(200);
      const line = reg.body.lines.find((l: { taskId: string }) => l.taskId === serialTaskId);
      expect(line.required).toBe(serialSlots.length);
      expect(line.captured).toBeGreaterThanOrEqual(1);
      const entry = line.serials[0];
      await get(`/jobs/${job.id}/evidence/serial-register`, w.adminB).expect(404);
      await post(`/jobs/${job.id}/evidence/serials/${entry.serialId}/decisions`, { decision: 'reject', expectedVersion: entry.rowVersion }, w.reviewer).expect(400);
      const ok = await post(`/jobs/${job.id}/evidence/serials/${entry.serialId}/decisions`, { decision: 'accept', expectedVersion: entry.rowVersion }, w.reviewer).expect(200);
      expect(ok.body).toMatchObject({ status: 'accepted', task: { acceptedQuantity: 1 } });
      await post(`/jobs/${job.id}/evidence/serials/${entry.serialId}/decisions`, { decision: 'accept', expectedVersion: ok.body.rowVersion }, w.adminB).expect(404);
      const [task] = await t.db.systemTx((tx) => tx.select().from(jobTasks).where(eq(jobTasks.id, serialTaskId)));
      expect(task!.acceptedQuantity).toBe(1);
    });

    it('marks a serial already used on another job of the company as a duplicate for review', async () => {
      const [first] = await t.db.systemTx((tx) => tx.select().from(serialRecords).where(and(eq(serialRecords.jobId, job.id), eq(serialRecords.status, 'accepted'))));
      const job2 = await dispatchedJob(t, w);
      const s2 = await taskByCode(t, job2.id, 'PV-04');
      const c = await capture(t, w.leoField, s2.task.id, s2.slots[0]!.id, {}, { kind: 'serial_frame', expect: 201 });
      const res = await post(
        `/field/tasks/${s2.task.id}/serials`,
        { clientSerialId: randomUUID(), slotId: s2.slots[0]!.id, value: first!.serial, symbology: 'code128', decodeMethod: 'barcode', sourceClientAssetId: c.up.clientAssetId, capturedAt: new Date().toISOString() },
        w.leoField,
      ).expect(201);
      expect(res.body).toMatchObject({ status: 'duplicate', duplicateScope: 'tenant' });
      // The earlier record of the same company is named, so the app can show it offline (M12).
      expect(res.body.duplicateOf).toMatchObject({ jobNumber: job.jobNumber, status: 'accepted', recordedByName: 'Leo Chen' });
      const q = await t.db.systemTx((tx) => tx.select().from(reviewQueueItems).where(and(eq(reviewQueueItems.sourceId, res.body.serialId), eq(reviewQueueItems.itemType, 'duplicate_serial'))));
      expect(q).toHaveLength(1);
    });
  });

  describe('recovery grants', () => {
    it('needs step-up, refuses self-grants and holds recovered uploads for restricted review', async () => {
      const [device] = await t.db.systemTx((tx) => tx.select().from(devices).where(eq(devices.userId, w.leo.userId)));
      const body = { memberId: w.leo.membershipId, deviceId: device!.id, jobId: job.id, reason: 'Phone revoked before the last photos synced.', maxAssets: 5 };
      const noStep = await post('/evidence/recovery-grants', body, w.admin).expect(403);
      expect(noStep.body.code).toBe('STEP_UP_REQUIRED');
      await stepUp(t, w.admin);
      const self = await post('/evidence/recovery-grants', { ...body, memberId: w.adminUser.membershipId, deviceId: device!.id }, w.admin);
      expect([403, 404]).toContain(self.status);
      const grant = await post('/evidence/recovery-grants', body, w.admin).set('Idempotency-Key', randomUUID()).expect(201);
      expect(grant.body).toMatchObject({ status: 'active', uploadedCount: 0, maxAssets: 5 });
      await post('/evidence/recovery-grants', body, w.reviewer).expect(403);
      const mine = await get('/field/recovery-grants', w.leoField).expect(200);
      expect(mine.body.items.map((g: { grantId: string }) => g.grantId)).toContain(grant.body.grantId);
      const up = await uploadOriginal(t, w.leoField, { taskId: photoTaskId, recoveryGrantId: grant.body.grantId });
      const res = await post(
        `/field/tasks/${photoTaskId}/assets`,
        assetBody({ clientAssetId: up.clientAssetId, clientAttemptId: randomUUID(), slotId: photoSlots[0]!.id, uploadId: up.uploadId, sha: up.sha }, { captureSource: 'recovery_upload', recoveryGrantId: grant.body.grantId }),
        w.leoField,
      ).expect(202);
      expect(res.body).toMatchObject({ reviewState: 'restricted_review', restrictedReason: 'recovery_upload' });
      const list = await get('/evidence/recovery-grants', w.admin).expect(200);
      expect(list.body.items.find((g: { grantId: string }) => g.grantId === grant.body.grantId).uploadedCount).toBe(1);
      const other = await get('/evidence/recovery-grants', w.adminB).expect(200);
      expect(other.body.items.some((g: { grantId: string }) => g.grantId === grant.body.grantId)).toBe(false);
      await post(`/evidence/recovery-grants/${grant.body.grantId}/revoke`, { reason: 'Recovery finished.' }, w.adminB).expect(404);
      const revoked = await post(`/evidence/recovery-grants/${grant.body.grantId}/revoke`, { reason: 'Recovery finished for this phone.' }, w.admin).expect(200);
      expect(revoked.body.status).toBe('revoked');
    });
  });

  it('keeps every attempt on file', async () => {
    const attempts = await t.db.systemTx((tx) => tx.select().from(taskAttempts).where(eq(taskAttempts.jobTaskId, photoTaskId)));
    expect(attempts.length).toBeGreaterThan(1);
    expect(new Set(attempts.map((a) => a.attemptNo)).size).toBe(attempts.length);
  });
});
