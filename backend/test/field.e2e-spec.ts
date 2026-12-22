/*
 * Field app job API (field-app-1 §0.5–§0.9, M03–M06, M09, M22, M33–M36, M42, M43, M50, M51, M55, M56;
 * docs/contracts/field-api.md): field sessions only, assigned jobs only, tenant isolation, the offline
 * package with ETag revalidation and per-device download records, server-evaluated check-ins with
 * idempotent replay, site review requests that rescue an out-of-range arrival, and the lead's hand-off
 * moving the job to field_submitted. Location reads are logged (BRD p14-39).
 */
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { firstRow } from '../src/database/rows';
import {
  credentials,
  fieldCheckIns,
  fieldSubmissions,
  jobPackageDownloads,
  jobs,
  jobStateHistory,
  jobTasks,
  locationAccessLog,
  notifications,
  reviewIssues,
  reviewQueueItems,
  siteReviewRequests,
} from '../src/database/schema';
import { AssignmentsModule } from '../src/modules/assignments/assignments.module';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { EvidenceModule } from '../src/modules/evidence/evidence.module';
import { FieldModule } from '../src/modules/field/field.module';
import { JobsModule } from '../src/modules/jobs/jobs.module';
import { auditActions, authHeader, setPlatformSetting, type SignedIn } from './support/auth';
import { dispatchedJob, FAR_FIX, taskByCode } from './support/evidence';
import { acceptFieldCaptures, addToTeam, checkInBody, fieldWorld, jobVersion, submissionBody, type FieldWorld } from './support/field';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('field jobs API', () => {
  let t: TestApp;
  let w: FieldWorld;
  /** Check-in in range and hand-off. */
  let job1: { id: string; jobNumber: string };
  /** Out-of-range arrival rescued by a site review request. */
  let job2: { id: string; jobNumber: string };

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown, s: SignedIn, key = randomUUID()) => t.http.post(`${API}${path}`).set(authHeader(s)).set('Idempotency-Key', key).send(body as object);
  const job = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(jobs).where(eq(jobs.id, id))))[0]!;
  const locationLogs = async (subjectType: string, subjectId: string) =>
    t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(and(eq(locationAccessLog.subjectType, subjectType as never), eq(locationAccessLog.subjectId, subjectId))));

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, JobsModule, AssignmentsModule, EvidenceModule, FieldModule] });
    w = await fieldWorld(t);
    await setPlatformSetting(t, 'field.upcomingDays', 60);
    job1 = await dispatchedJob(t, w);
    job2 = await dispatchedJob(t, w);
    await addToTeam(t, w.companyId, job1.id, w.tess);
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('sessions, tenants and assignment', () => {
    it('refuses web sessions even where the permission is shared', async () => {
      const home = await get('/field/home', w.admin).expect(403);
      expect(home.body.code).toBe('FIELD_SESSION_REQUIRED');
      expect((await get(`/field/jobs/${job1.id}`, w.admin).expect(403)).body.code).toBe('FIELD_SESSION_REQUIRED');
      expect((await get('/field/time', w.admin).expect(403)).body.code).toBe('FIELD_SESSION_REQUIRED');
    });

    it('returns server time to field sessions', async () => {
      const res = await get('/field/time', w.leoField).expect(200);
      expect(Math.abs(new Date(res.body.serverTimeUtc).getTime() - Date.now())).toBeLessThan(60_000);
    });

    it('hides jobs the caller is not on, other companies and malformed ids (404)', async () => {
      await get(`/field/jobs/${job1.id}`, w.outsider).expect(404);
      await get(`/field/jobs/${job1.id}`, w.bField).expect(404);
      await get(`/field/jobs/${job1.id}/package`, w.bField).expect(404);
      await get(`/field/jobs/${job1.id}/checklist`, w.outsider).expect(404);
      await get(`/field/jobs/${job1.id}/contacts`, w.bField).expect(404);
      await get(`/field/jobs/${job1.id}/handoff`, w.outsider).expect(404);
      await get('/field/jobs/not-a-uuid', w.leoField).expect(404);
      await post(`/field/jobs/${job1.id}/check-ins`, checkInBody(1), w.bField).expect(404);
      await post(`/field/jobs/${job1.id}/check-ins`, checkInBody(1), w.outsider).expect(404);
      await post(`/field/jobs/${job1.id}/site-review-requests`, { clientRequestId: randomUUID(), reason: 'pin_incorrect', note: 'Pin is on the neighbouring lot.' }, w.bField).expect(404);
      await post(`/field/jobs/${job1.id}/field-submissions`, submissionBody(), w.bField).expect(404);
      const pv04 = await taskByCode(t, job1.id, 'PV-04');
      await get(`/field/tasks/${pv04.task.id}`, w.outsider).expect(404);
      await get(`/field/tasks/${pv04.task.id}`, w.bField).expect(404);
      await get(`/field/tasks/${pv04.task.id}/history`, w.outsider).expect(404);
      await get(`/field/tasks/${pv04.task.id}/history`, w.bField).expect(404);
      for (const s of [w.outsider, w.bField]) {
        await get(`/field/jobs/${job1.id}/checklist?view=all`, s).expect(404);
        await get(`/field/jobs/${job1.id}/contacts`, s).expect(404);
        await get(`/field/jobs/${job1.id}/handoff`, s).expect(404);
        await get(`/field/jobs/${job1.id}/field-submissions/latest`, s).expect(404);
        await get(`/field/jobs/${job1.id}/equipment/${randomUUID()}`, s).expect(404);
        await post(`/field/jobs/${job1.id}/site-review-requests`, { clientRequestId: randomUUID(), reason: 'gps_unreliable', note: 'GPS keeps jumping around here.' }, s).expect(404);
      }
      await post(`/field/jobs/${job1.id}/field-submissions`, submissionBody(), w.outsider).expect(404);
      for (const scope of ['today', 'upcoming', 'completed']) {
        expect((await get(`/field/jobs?scope=${scope}`, w.bField).expect(200)).body.items).toEqual([]);
      }
      const bHome = await get('/field/home', w.bField).expect(200);
      expect(bHome.body).toMatchObject({ priority: null, upNext: [], counts: { jobsToday: 0 } });
    });

    it('refuses members without the capture or request permission', async () => {
      expect((await post(`/field/jobs/${job1.id}/check-ins`, checkInBody(1), w.tessField).expect(403)).body.code).toBeDefined();
      await post(`/field/jobs/${job1.id}/site-review-requests`, { clientRequestId: randomUUID(), reason: 'other', note: 'Something is wrong here.' }, w.tessField).expect(403);
      await post(`/field/jobs/${job1.id}/field-submissions`, submissionBody(), w.tessField).expect(403);
      // ...but the job itself is readable, with nothing they may do.
      const detail = await get(`/field/jobs/${job1.id}`, w.tessField).expect(200);
      expect(detail.body.permissions).toMatchObject({ canCheckIn: false, canCapture: false, canRaiseIssue: false, canSubmit: false, canSeeContacts: false });
    });
  });

  describe('own profile and app settings', () => {
    it('returns the caller’s current credentials and the settings of the office', async () => {
      await t.db.systemTx((tx) =>
        tx.insert(credentials).values([
          { companyId: w.companyId, membershipId: w.tess.membershipId!, userId: w.tess.userId, type: 'electrical_licence', number: 'EL-5521', state: 'VIC', status: 'pending' },
          { companyId: w.companyId, membershipId: w.tess.membershipId!, userId: w.tess.userId, type: 'white_card', number: 'WC-OLD', status: 'revoked', revokedAt: new Date(), revokedReason: 'Lost' },
        ]),
      );
      await setPlatformSetting(t, 'field.localPurgeDays', 21);
      const res = await get('/field/me', w.tessField).expect(200);
      expect(res.body.credentials).toEqual([
        { credentialId: expect.any(String), type: 'electrical_licence', typeLabel: 'Electrical licence', number: 'EL-5521', scopeLabel: null, state: 'VIC', validTo: null, status: 'pending' },
      ]);
      expect(res.body).toMatchObject({ credentialsRequired: false, credentialStatus: 'not_applicable' });
      expect(res.body.settings).toEqual({ offlineSessionMaxHours: 72, localPurgeDays: 21, upcomingDays: 60, completedDays: 30, prepareOfflineMaxJobs: 10, minAppVersion: null, documentMaxBytes: 25 * 1024 * 1024, documentMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'] });
      expect(res.body.locationNotice).toEqual({ version: '1' });
    });

    it('shows nobody else’s credentials, in the company or outside it, and refuses web sessions', async () => {
      const others = [await get('/field/me', w.bField).expect(200), await get('/field/me', w.outsider).expect(200), await get('/field/me', w.leoField).expect(200)];
      for (const res of others) expect(JSON.stringify(res.body)).not.toContain('EL-5521');
      const leo = others[2]!.body;
      expect(leo.credentialsRequired).toBe(true);
      expect(leo.credentials.length).toBeGreaterThan(0);
      expect((await get('/field/me', w.admin).expect(403)).body.code).toBe('FIELD_SESSION_REQUIRED');
      await t.http.get(`${API}/field/me`).expect(401);
    });
  });

  describe('home, lists and job detail', () => {
    it('lists assigned jobs by scope with cursor paging', async () => {
      const upcoming = await get('/field/jobs?scope=upcoming', w.leoField).expect(200);
      const ids = upcoming.body.items.map((j: { jobId: string }) => j.jobId);
      expect(ids).toEqual(expect.arrayContaining([job1.id, job2.id]));
      const first = upcoming.body.items.find((j: { jobId: string }) => j.jobId === job1.id);
      expect(first).toMatchObject({ jobNumber: job1.jobNumber, status: 'assigned', fieldStatus: { label: 'Ready to start' } });
      expect(first.progress.applicable).toBeGreaterThan(0);
      expect(first.address.suburb).toBeTruthy();
      const page = await get('/field/jobs?scope=upcoming&limit=1', w.leoField).expect(200);
      expect(page.body.items).toHaveLength(1);
      expect(page.body.nextCursor).toBeTruthy();
      const page2 = await get(`/field/jobs?scope=upcoming&limit=1&cursor=${page.body.nextCursor}`, w.leoField).expect(200);
      expect(page2.body.items[0].jobId).not.toBe(page.body.items[0].jobId);
      expect((await get('/field/jobs?scope=upcoming', w.outsider).expect(200)).body.items).toEqual([]);
      await get('/field/jobs?scope=yesterday', w.leoField).expect(400);
      const search = await get(`/field/jobs?scope=upcoming&q=${encodeURIComponent(job2.jobNumber)}`, w.leoField).expect(200);
      expect(search.body.items.map((j: { jobId: string }) => j.jobId)).toEqual([job2.id]);
    });

    it('builds the home screen', async () => {
      const home = await get('/field/home', w.leoField).expect(200);
      expect(home.body.user).toMatchObject({ firstName: 'Leo', initials: 'LC' });
      expect(home.body.counts).toMatchObject({ openCorrections: 0 });
      expect(home.body.upNext.length).toBeGreaterThan(0);
      expect(home.body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('returns the job detail with the pin and logs the location read', async () => {
      const res = await get(`/field/jobs/${job1.id}`, w.leoField).expect(200);
      expect(res.body).toMatchObject({ jobId: job1.id, jobNumber: job1.jobNumber, status: 'assigned', isLead: true, readOnly: false });
      expect(res.body.site.pin).toMatchObject({ lat: -37.9091, lng: 144.9924 });
      expect(res.body.team.find((m: { name: string }) => m.name === 'Leo Chen')).toMatchObject({ isLead: true });
      expect(res.body.permissions).toMatchObject({ canCheckIn: true, canSubmit: false });
      expect(res.body.nextAction.type).toBe('check_in');
      expect((await locationLogs('job', job1.id)).some((l) => l.endpoint === 'GET /field/jobs/:jobId')).toBe(true);
      const maya = await get(`/field/jobs/${job1.id}`, w.mayaField).expect(200);
      expect(maya.body.isLead).toBe(false);
    });
  });

  describe('offline package', () => {
    it('serves the package with an ETag, records the device download and revalidates with 304', async () => {
      const res = await get(`/field/jobs/${job1.id}/package?trigger=prepare_offline`, w.leoField).expect(200);
      const etag = res.headers.etag as string;
      expect(etag).toMatch(/^"p\d+-m\d+-[0-9a-f]{16}"$/);
      expect(res.body.etag).toBe(etag);
      expect(res.body.schemaVersion).toBe(1);
      expect(res.body.captureDefaults.radiusM).toBeGreaterThan(0);
      const chk = res.body.tasks.find((x: { code: string }) => x.code === 'CHK-01');
      expect(chk).toMatchObject({ evidenceType: 'location', applicability: 'required' });
      const pv04 = res.body.tasks.find((x: { code: string }) => x.code === 'PV-04');
      expect(pv04.slots.length).toBeGreaterThan(0);
      expect(pv04.isMine).toBe(true);
      expect(pv04.requiredBefore).toBe('field_submission');
      expect(res.body.job.template).toMatchObject({ code: expect.any(String), versionNo: 1 });
      expect(res.body.equipment.length).toBeGreaterThan(0);
      const downloads = await t.db.systemTx((tx) => tx.select().from(jobPackageDownloads).where(eq(jobPackageDownloads.jobId, job1.id)));
      expect(downloads).toHaveLength(1);
      expect(downloads[0]).toMatchObject({ trigger: 'prepare_offline', membershipId: w.leo.membershipId });
      expect((await locationLogs('job', job1.id)).some((l) => l.endpoint === 'GET /field/jobs/:jobId/package')).toBe(true);

      const again = await t.http.get(`${API}/field/jobs/${job1.id}/package`).set(authHeader(w.leoField)).set('If-None-Match', etag).expect(304);
      expect(again.headers.etag).toBe(etag);
      expect(await t.db.systemTx((tx) => tx.select().from(jobPackageDownloads).where(eq(jobPackageDownloads.jobId, job1.id)))).toHaveLength(1);
    });
  });

  describe('checklist, tasks, contacts and equipment', () => {
    it('groups the caller’s requirements and the whole job', async () => {
      const mine = await get(`/field/jobs/${job1.id}/checklist`, w.leoField).expect(200);
      expect(mine.body.view).toBe('mine');
      expect(mine.body.groups.length).toBeGreaterThan(0);
      expect(mine.body.member.name).toBe('Leo Chen');
      const all = await get(`/field/jobs/${job1.id}/checklist?view=all`, w.leoField).expect(200);
      expect(all.body.summary.applicable).toBeGreaterThanOrEqual(mine.body.summary.applicable);
      await get(`/field/jobs/${job1.id}/checklist?view=everyone`, w.leoField).expect(400);
    });

    it('reads one requirement and its attempt history', async () => {
      const pv04 = await taskByCode(t, job1.id, 'PV-04');
      const res = await get(`/field/tasks/${pv04.task.id}`, w.leoField).expect(200);
      expect(res.body).toMatchObject({ taskId: pv04.task.id, jobId: job1.id, code: 'PV-04', evidenceType: 'serial_scan', isMine: true });
      expect(res.body.slots).toHaveLength(pv04.slots.length);
      expect(res.body.equipmentLine?.category ?? 'panel').toBe('panel');
      const history = await get(`/field/tasks/${pv04.task.id}/history`, w.leoField).expect(200);
      expect(history.body).toEqual({ taskId: pv04.task.id, attempts: [] });
      await get(`/field/tasks/${randomUUID()}`, w.leoField).expect(404);
    });

    it('shows site contacts with phones only to members allowed to see them', async () => {
      const leo = await get(`/field/jobs/${job1.id}/contacts`, w.leoField).expect(200);
      expect(leo.body.job.jobNumber).toBe(job1.jobNumber);
      expect(leo.body.team.length).toBeGreaterThanOrEqual(4);
      expect(leo.body.team.every((m: { phone: unknown }) => m.phone === null)).toBe(true); // team phones off by default
      const tess = await get(`/field/jobs/${job1.id}/contacts`, w.tessField).expect(200);
      expect(tess.body.customer).toMatchObject({ phone: null, callable: false });
      expect(tess.body.customer.name).toBe(leo.body.customer.name);
    });

    it('reads an equipment line with its capture rows', async () => {
      const pkg = await get(`/field/jobs/${job1.id}/package`, w.leoField).expect(200);
      const line = pkg.body.equipment.find((e: { category: string }) => e.category === 'panel');
      const res = await get(`/field/jobs/${job1.id}/equipment/${line.equipmentLineId}`, w.leoField).expect(200);
      expect(res.body.line).toMatchObject({ equipmentLineId: line.equipmentLineId, category: 'panel' });
      expect(Array.isArray(res.body.rows)).toBe(true);
      await get(`/field/jobs/${job1.id}/equipment/${randomUUID()}`, w.leoField).expect(404);
      await get(`/field/jobs/${job2.id}/equipment/${line.equipmentLineId}`, w.leoField).expect(404);
    });
  });

  describe('check-ins', () => {
    it('validates the body', async () => {
      const bad = await post(`/field/jobs/${job1.id}/check-ins`, { clientCheckInId: 'x', jobVersion: 0 }, w.leoField).expect(400);
      expect(bad.body.code).toBe('VALIDATION_FAILED');
    });

    it('records an in-range arrival, starts the job and satisfies CHK-01 (idempotent replay)', async () => {
      const v = await jobVersion(t, job1.id);
      const body = checkInBody(v);
      const res = await post(`/field/jobs/${job1.id}/check-ins`, body, w.leoField).expect(201);
      expect(res.body).toMatchObject({ status: 'in_range', accepted: true, withinRadius: true, accuracyOk: true, jobStatus: 'in_progress', replayed: false });
      expect(res.body.distanceMServer).toBeGreaterThan(5);
      expect(res.body.distanceMServer).toBeLessThan(20);
      expect(res.body.radiusM).toBeGreaterThan(0);
      const after = await job(job1.id);
      expect(after.status).toBe('in_progress');
      expect(after.firstFieldActivityBy).toBe(w.leo.userId);
      const history = await t.db.systemTx((tx) => tx.select().from(jobStateHistory).where(eq(jobStateHistory.jobId, job1.id)));
      expect(history.some((h) => h.toStatus === 'in_progress')).toBe(true);
      const chk = await taskByCode(t, job1.id, 'CHK-01');
      expect(chk.task.status).toBe('accepted');
      expect(await locationLogs('field_check_in', res.body.checkInId)).toHaveLength(1);
      expect(await auditActions(t, { entityId: res.body.checkInId })).toEqual([expect.objectContaining({ action: 'check_in.recorded' })]);

      // The offline queue retries with the same client id (new idempotency key): same record.
      const replay = await post(`/field/jobs/${job1.id}/check-ins`, body, w.leoField).expect(201);
      expect(replay.body).toMatchObject({ checkInId: res.body.checkInId, replayed: true });
      const rows = await t.db.systemTx((tx) => tx.select().from(fieldCheckIns).where(eq(fieldCheckIns.clientCheckInId, body.clientCheckInId)));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ deviceId: expect.any(String), sitePinVersionNo: expect.any(Number), connectivity: 'online' });
    });

    it('keeps a position whose accuracy the device did not know, as low accuracy', async () => {
      const { fix } = checkInBody(1);
      const res = await post(`/field/jobs/${job1.id}/check-ins`, checkInBody(await jobVersion(t, job1.id), { fix: { ...(fix as object), accuracyM: null } }), w.mayaField).expect(201);
      expect(res.body).toMatchObject({ status: 'low_accuracy', accepted: false, accuracyOk: null, withinRadius: true });
      expect(res.body.flags).toContain('low_accuracy');
      const [row] = await t.db.systemTx((tx) => tx.select().from(fieldCheckIns).where(eq(fieldCheckIns.id, res.body.checkInId)));
      expect(row).toMatchObject({ accuracyM: null });
      expect(row.latitude).not.toBeNull();
      await post(`/field/jobs/${job1.id}/check-ins`, checkInBody(1, { fix: { lat: -37.9, lng: 145 } }), w.mayaField).expect(400);
    });

    it('records arrivals without a usable fix and flags a stale revision', async () => {
      const res = await post(`/field/jobs/${job1.id}/check-ins`, checkInBody(1, { fix: null, locationPermission: 'denied', jobVersion: 999 }), w.mayaField).expect(201);
      expect(res.body).toMatchObject({ status: 'no_fix', accepted: false, distanceMServer: null });
      expect(res.body.flags).toEqual(expect.arrayContaining(['no_fix', 'job_version_changed']));
    });
  });

  describe('site review requests', () => {
    let farClientId: string;

    it('records an out-of-range arrival without starting the job', async () => {
      const v = await jobVersion(t, job2.id);
      const body = checkInBody(v, { fix: FAR_FIX, distanceMDevice: 1101 });
      farClientId = body.clientCheckInId;
      const res = await post(`/field/jobs/${job2.id}/check-ins`, body, w.leoField).expect(201);
      expect(res.body).toMatchObject({ status: 'out_of_range', accepted: false, withinRadius: false, jobStatus: 'assigned' });
      expect(res.body.flags).toContain('out_of_radius');
      expect((await job(job2.id)).status).toBe('assigned');
    });

    it('validates the note', async () => {
      await post(`/field/jobs/${job2.id}/site-review-requests`, { clientRequestId: randomUUID(), reason: 'pin_incorrect', note: 'short' }, w.leoField).expect(400);
      await post(`/field/jobs/${job2.id}/site-review-requests`, { clientRequestId: randomUUID(), reason: 'nope', note: 'The pin is on the wrong lot.' }, w.leoField).expect(400);
    });

    it('raises a REQ- issue for the office, links the arrival and is idempotent', async () => {
      const body = { clientRequestId: randomUUID(), reason: 'pin_incorrect', note: 'The pin sits on the neighbouring lot across the road.', fix: FAR_FIX, checkInClientId: farClientId, connectivity: 'online', deviceTime: new Date().toISOString() };
      const res = await post(`/field/jobs/${job2.id}/site-review-requests`, body, w.leoField).expect(201);
      expect(res.body.reference).toMatch(/^REQ-\d+$/);
      expect(res.body).toMatchObject({ status: 'open', replayed: false });
      expect(res.body.distanceMServer).toBeGreaterThan(1000);
      const [issue] = await t.db.systemTx((tx) => tx.select().from(reviewIssues).where(eq(reviewIssues.id, res.body.issueId)));
      expect(issue).toMatchObject({ kind: 'site_review', raisedVia: 'field', reasonCode: 'pin_incorrect', siteReviewRequestId: res.body.requestId, jobId: job2.id });
      const queue = await t.db.systemTx((tx) => tx.select().from(reviewQueueItems).where(eq(reviewQueueItems.sourceId, res.body.issueId)));
      expect(queue).toEqual([expect.objectContaining({ itemType: 'field_request', status: 'open', blocking: true })]);
      const [checkIn] = await t.db.systemTx((tx) => tx.select().from(fieldCheckIns).where(eq(fieldCheckIns.clientCheckInId, farClientId)));
      const [request] = await t.db.systemTx((tx) => tx.select().from(siteReviewRequests).where(eq(siteReviewRequests.id, res.body.requestId)));
      expect(request).toMatchObject({ checkInId: checkIn!.id, checkInClientId: farClientId, reason: 'pin_incorrect', deviceId: expect.any(String) });
      expect(checkIn!.siteReviewRequestId).toBe(res.body.requestId);
      expect(await auditActions(t, { entityId: res.body.issueId })).toEqual([expect.objectContaining({ action: 'site_review.requested' })]);
      expect(await locationLogs('site_review_request', res.body.requestId)).toHaveLength(1);

      const replay = await post(`/field/jobs/${job2.id}/site-review-requests`, body, w.leoField).expect(201);
      expect(replay.body).toMatchObject({ requestId: res.body.requestId, reference: res.body.reference, replayed: true });
      expect(await t.db.systemTx((tx) => tx.select().from(siteReviewRequests).where(eq(siteReviewRequests.jobId, job2.id)))).toHaveLength(1);
    });

    it('accepts the next out-of-range arrival as review_requested and starts the job', async () => {
      const v = await jobVersion(t, job2.id);
      const res = await post(`/field/jobs/${job2.id}/check-ins`, checkInBody(v, { fix: FAR_FIX }), w.leoField).expect(201);
      expect(res.body).toMatchObject({ status: 'review_requested', accepted: true, jobStatus: 'in_progress' });
      expect(res.body.flags).toEqual(expect.arrayContaining(['out_of_radius', 'site_review_pending']));
      expect((await taskByCode(t, job2.id, 'CHK-01')).task.status).toBe('submitted');
    });

    it('lets the office resolve the site review (pin confirmed) and clears the field request', async () => {
      const [issue] = await t.db.systemTx((tx) => tx.select().from(reviewIssues).where(and(eq(reviewIssues.jobId, job2.id), eq(reviewIssues.kind, 'site_review'))));
      const detail = await get(`/jobs/${job2.id}/issues/${issue!.id}`, w.admin).expect(200);
      expect(detail.body.allowedActions).toEqual(['resolve_site_review']);
      await post(`/jobs/${job2.id}/issues/${issue!.id}/decisions`, { action: 'resolve_site_review', reason: 'short', expectedVersion: issue!.rowVersion }, w.admin).expect(400);
      await post(`/jobs/${job2.id}/issues/${issue!.id}/decisions`, { action: 'resolve_site_review', reason: 'Checked against the aerial photo; the pin is right.', expectedVersion: issue!.rowVersion }, w.leoField).expect(403);
      const res = await post(`/jobs/${job2.id}/issues/${issue!.id}/decisions`, { action: 'resolve_site_review', reason: 'Checked against the aerial photo; the pin is right.', expectedVersion: issue!.rowVersion }, w.admin).expect(200);
      expect(res.body).toMatchObject({ status: 'resolved' });
      const [after] = await t.db.systemTx((tx) => tx.select().from(reviewIssues).where(eq(reviewIssues.id, issue!.id)));
      expect(after).toMatchObject({ status: 'resolved', resolution: 'no_change' });
      const queue = await t.db.systemTx((tx) => tx.select().from(reviewQueueItems).where(eq(reviewQueueItems.sourceId, issue!.id)));
      expect(queue.every((q) => q.status === 'resolved')).toBe(true);
      await post(`/jobs/${job2.id}/issues/${issue!.id}/decisions`, { action: 'resolve_site_review', reason: 'Checked against the aerial photo; the pin is right.', expectedVersion: after!.rowVersion }, w.admin).expect(409);
    });
  });

  describe('hand-off', () => {
    it('explains what blocks the hand-off', async () => {
      const res = await get(`/field/jobs/${job1.id}/handoff`, w.leoField).expect(200);
      expect(res.body).toMatchObject({ isLead: true, checkedIn: true, canSubmit: false, submittedAt: null, review: { status: 'not_submitted' } });
      expect(res.body.blockedReasons).toContain('FIELD_WORK_INCOMPLETE');
      expect(res.body.otherIncomplete.length).toBeGreaterThan(0);
      expect(res.body.rows.length).toBeGreaterThan(0);
      expect(res.body.lead.name).toBe('Leo Chen');
      const maya = await get(`/field/jobs/${job1.id}/handoff`, w.mayaField).expect(200);
      expect(maya.body.blockedReasons).toContain('NOT_FIELD_LEAD');
    });

    it('refuses the hand-off from a non-lead and while work is missing', async () => {
      expect((await post(`/field/jobs/${job1.id}/field-submissions`, submissionBody(), w.mayaField).expect(403)).body.code).toBe('NOT_FIELD_LEAD');
      const incomplete = await post(`/field/jobs/${job1.id}/field-submissions`, submissionBody(), w.leoField).expect(409);
      expect(incomplete.body.code).toBe('FIELD_WORK_INCOMPLETE');
      expect(incomplete.body.details.tasks.length).toBeGreaterThan(0);
      await post(`/field/jobs/${job1.id}/field-submissions`, submissionBody({ deviceSummary: { rows: [], queueCount: -1 } }), w.leoField).expect(400);
      await get(`/field/jobs/${job1.id}/field-submissions/latest`, w.leoField).expect(404);
    });

    it('sends complete field work to the office (idempotent) and moves the job to field_submitted', async () => {
      await acceptFieldCaptures(t, job1.id);
      // Another required checklist-type task (not the SYNC-01 hand-off) must not be auto-completed by the hand-off.
      const otherChecklist = await t.db.systemTx(async (tx) => {
        await tx.execute(sql`select set_config('app.checklist_change', ${job1.id}, true)`);
        return firstRow<{ id: string }>(
          await tx.execute(sql`update job_tasks set evidence_type = 'checklist' where id = (select id from job_tasks where job_id = ${job1.id} and code <> 'SYNC-01'
            and status = 'not_started' and applicability = 'required' and evidence_type not in ('location', 'photo', 'selfie', 'serial_scan', 'label_photo', 'checklist')
            order by code limit 1) returning id`),
        );
      });
      expect(otherChecklist?.id).toEqual(expect.any(String));
      const ready = await get(`/field/jobs/${job1.id}/handoff`, w.leoField).expect(200);
      expect(ready.body).toMatchObject({ canSubmit: true, blockedReasons: [] });

      const body = submissionBody({ deviceSummary: { rows: [], queueCount: 2 } });
      const res = await post(`/field/jobs/${job1.id}/field-submissions`, body, w.leoField).expect(201);
      expect(res.body).toMatchObject({ jobStatus: 'field_submitted', replayed: false, review: { status: 'waiting' }, heldReferences: [] });
      expect(res.body.submittedLocal).toMatch(/^\d{2} [A-Z][a-z]{2} \d{4}/);
      const after = await job(job1.id);
      expect(after).toMatchObject({ status: 'field_submitted', fieldSubmittedBy: w.leo.userId, latestFieldSubmissionId: res.body.submissionId });
      const [row] = await t.db.systemTx((tx) => tx.select().from(fieldSubmissions).where(eq(fieldSubmissions.id, res.body.submissionId)));
      expect(row).toMatchObject({ status: 'submitted', submittedBy: w.leo.userId, materialVersion: after.materialVersion });
      expect(row!.serverSummary.openCorrectionCount).toBe(0);
      const queue = await t.db.systemTx((tx) => tx.select().from(reviewQueueItems).where(eq(reviewQueueItems.sourceId, res.body.submissionId)));
      expect(queue).toEqual([expect.objectContaining({ itemType: 'field_submitted', sourceType: 'field_submission', status: 'open' })]);
      expect((await auditActions(t, { entityId: job1.id })).map((a) => a.action)).toContain('field.submitted');
      // Records the office refused stay on the phone: the reviewer is told how many.
      const told = await t.db.systemTx((tx) => tx.select().from(notifications).where(and(eq(notifications.jobId, job1.id), eq(notifications.type, 'field.submitted'))));
      expect(told.length).toBeGreaterThan(0);
      expect(told[0]!.body).toBe('Ready for checks. 2 records on the phone were not received. Ask the installer about them.');
      const handoffTasks = await t.db.systemTx((tx) => tx.select().from(jobTasks).where(eq(jobTasks.jobId, job1.id)));
      expect(handoffTasks.filter((x) => x.code === 'SYNC-01').map((x) => x.status)).toEqual(['submitted']);
      expect(handoffTasks.find((x) => x.id === otherChecklist!.id)?.status).toBe('not_started');

      const replay = await post(`/field/jobs/${job1.id}/field-submissions`, body, w.leoField).expect(201);
      expect(replay.body).toMatchObject({ submissionId: res.body.submissionId, replayed: true });
      const again = await post(`/field/jobs/${job1.id}/field-submissions`, submissionBody(), w.leoField).expect(409);
      expect(again.body.code).toBe('ALREADY_SUBMITTED');

      const latest = await get(`/field/jobs/${job1.id}/field-submissions/latest`, w.mayaField).expect(200);
      expect(latest.body.submissionId).toBe(res.body.submissionId);
      const completed = await get('/field/jobs?scope=completed', w.leoField).expect(200);
      expect(completed.body.items.map((j: { jobId: string }) => j.jobId)).toContain(job1.id);
      const detail = await get(`/field/jobs/${job1.id}`, w.leoField).expect(200);
      expect(detail.body.fieldStatus.label).toBe('Sent to the office');
    });
  });

  it('stops serving contacts once the job is approved (M33, M43)', async () => {
    await get(`/field/jobs/${job1.id}/contacts`, w.leoField).expect(200);
    const set = (changes: Partial<typeof jobs.$inferInsert>) => t.db.systemTx((tx) => tx.update(jobs).set(changes).where(eq(jobs.id, job1.id)));
    await set({ status: 'in_review' });
    await get(`/field/jobs/${job1.id}/contacts`, w.leoField).expect(200);
    const current = await job(job1.id);
    await set({ status: 'approved', approvedAt: new Date(), approvedBy: w.leo.userId, approvedMaterialVersion: current.materialVersion });
    const refused = await get(`/field/jobs/${job1.id}/contacts`, w.leoField).expect(404);
    expect(refused.body).toMatchObject({ code: expect.any(String), requestId: expect.any(String) });
    // The record itself stays readable.
    expect((await get(`/field/jobs/${job1.id}`, w.leoField).expect(200)).body).toMatchObject({ status: 'approved', readOnly: true });
    await set({ status: 'exported', exportedAt: new Date(), exportedBy: w.leo.userId });
    await get(`/field/jobs/${job1.id}/contacts`, w.leoField).expect(404);
  });
});
