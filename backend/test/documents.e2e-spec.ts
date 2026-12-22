/**
 * Job documents end to end (company-admin-2 C17, C34, UI-CA-08; field-app-2 M36/M52; BRD p10, p13):
 * direct uploads with SHA-256 verification, versions in a series, duplicate-file refusal, the queued
 * file safety check, the C34 review (default version, accept, return with a correction), logged signed
 * links, the company list and missing documents, and tenant / scope / field-team isolation.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { rowsOf } from '../src/database/rows';
import { fileAccessLog, jobDocuments, jobTasks, reviewDecisions, reviewIssues, reviewQueueItems } from '../src/database/schema';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { DocumentsModule } from '../src/modules/documents/documents.module';
import { auditActions, authHeader, createCompanyWithAdmin, createFieldUser, createMember, type SignedIn, signIn, type TestUser } from './support/auth';
import { createDocJob, eicarPdf, openAndPut, pdf, putTo, sha256, uploadDocument } from './support/documents';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('documents: job documents, review and file safety', () => {
  let t: TestApp;
  let companyA: string;
  let companyB: string;
  let adminA: TestUser;
  let admin: SignedIn;
  let adminB: SignedIn;
  let installer: TestUser & { device: NonNullable<TestUser['device']> };
  let field: SignedIn;
  let outsider: SignedIn;
  let assignedReader: SignedIn;
  let assignedUser: TestUser;
  let noPermission: SignedIn;
  let reviewer: SignedIn;
  let reviewerUser: TestUser;

  const get = (s: SignedIn, path: string) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (s: SignedIn, path: string, body: object) => t.http.post(`${API}${path}`).set(authHeader(s)).set('Idempotency-Key', randomUUID()).send(body);
  const patch = (s: SignedIn, path: string, body: object) => t.http.patch(`${API}${path}`).set(authHeader(s)).send(body);

  /** Company upload that must succeed; returns the C34 detail body. */
  const uploaded = async (...args: Parameters<typeof uploadDocument>) => {
    const res = await uploadDocument(...args);
    if (res.status !== 201) throw new Error(`upload failed: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  };

  const reviewBody = (doc: { rowVersion: number; certificateReference?: string | null; issueDate?: string | null }, extra: Record<string, unknown> = {}) => ({
    expectedVersion: doc.rowVersion,
    group: 'coes',
    certificateReference: doc.certificateReference ?? 'COES-100200',
    issueDate: doc.issueDate ?? '2026-11-02',
    isDefault: true,
    reviewOutcome: 'accepted',
    ...extra,
  });

  beforeAll(async () => {
    t = await createTestApp({ modules: [AuthModule, AuditModule, DocumentsModule] });
    const a = await createCompanyWithAdmin(t);
    companyA = a.company.id;
    adminA = a.admin;
    admin = await signIn(t, a.admin, 'company');
    const b = await createCompanyWithAdmin(t);
    companyB = b.company.id;
    adminB = await signIn(t, b.admin, 'company');
    installer = await createFieldUser(t, companyA);
    field = await signIn(t, installer, 'field');
    const other = await createFieldUser(t, companyA);
    outsider = await signIn(t, other, 'field');
    assignedUser = await createMember(t, companyA, [{ permissions: [['documents.read', 'assigned'], ['documents.upload', 'assigned']] }]);
    assignedReader = await signIn(t, assignedUser, 'company');
    noPermission = await signIn(t, await createMember(t, companyA, [{ permissions: [['jobs.read', 'company']] }]), 'company');
    // An independent reviewer: the uploader may not accept their own document (OWN_UPLOAD).
    reviewerUser = await createMember(t, companyA, [{ permissions: [['documents.read', 'company'], ['documents.review', 'company'], ['documents.upload', 'company']] }]);
    reviewer = await signIn(t, reviewerUser, 'company');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('uploads a CES form, queues the safety check, then opens it through a logged signed link', async () => {
    const job = await createDocJob(t, companyA, { team: [installer], dispatch: true });
    const res = await uploadDocument(t, admin, job.jobId, pdf(), { certificateReference: 'COES-778812', issueDate: '2026-11-02' });
    expect(res.status).toBe(201);
    const doc = res.body.document;
    expect(doc).toMatchObject({ group: 'coes', versionNo: 1, versionLabel: 'v1', scanStatus: 'pending', reviewStatus: 'pending', displayState: 'scanning', certificateReference: 'COES-778812', issueDate: '2026-11-02', source: 'web', isDefault: false });
    expect(res.body.actions).toMatchObject({ canReview: false, canOpenFile: false });
    expect((await get(admin, `/jobs/${job.jobId}/documents/${doc.id}/file`).expect(422)).body.code).toBe('SCAN_PENDING');

    // DOC-01 moved to submitted and a document_review queue item is open.
    const [task] = await t.db.systemTx((tx) => tx.select().from(jobTasks).where(eq(jobTasks.id, job.tasks['DOC-01']!)));
    expect(task.status).toBe('submitted');
    const queue = await t.db.systemTx((tx) => tx.select().from(reviewQueueItems).where(eq(reviewQueueItems.sourceId, doc.id)));
    expect(queue).toEqual([expect.objectContaining({ itemType: 'document_review', status: 'open', blocking: true })]);

    await t.drainOutbox();
    const detail = (await get(admin, `/jobs/${job.jobId}/documents/${doc.id}`).expect(200)).body;
    expect(detail.document).toMatchObject({ scanStatus: 'clean', displayState: 'pending' });
    // The uploader may not review their own upload under independent review; another reviewer may.
    expect(detail.actions).toMatchObject({ canReview: false, reviewBlockedReason: expect.stringMatching(/someone else/), canOpenFile: true });
    expect((await get(reviewer, `/jobs/${job.jobId}/documents/${doc.id}`).expect(200)).body.actions).toMatchObject({ canReview: true, canOpenFile: true });

    const link = (await get(admin, `/jobs/${job.jobId}/documents/${doc.id}/file`).expect(200)).body;
    expect(link.url).toEqual(expect.any(String));
    expect(new Date(link.expiresAt).getTime()).toBeGreaterThan(Date.now());
    const logs = await t.db.systemTx((tx) => tx.select().from(fileAccessLog).where(and(eq(fileAccessLog.resourceId, doc.id), eq(fileAccessLog.resourceType, 'document'))));
    expect(logs).toEqual([expect.objectContaining({ action: 'signed_url', outcome: 'allowed', userId: adminA.userId, jobId: job.jobId, purpose: 'document_review' })]);
    const file = await t.http.get(new URL(link.url).pathname + new URL(link.url).search);
    expect(file.status).toBe(200);

    const list = (await get(admin, `/jobs/${job.jobId}/documents`).expect(200)).body;
    expect(list.counts).toMatchObject({ all: 1, coes: 1, stc_form: 0, other: 0 });
    expect(list.requirements).toEqual([
      expect.objectContaining({ group: 'coes', required: true, state: 'pending', defaultDocumentId: null }),
      expect.objectContaining({ group: 'stc_form', required: true, state: 'missing' }),
    ]);
    expect(list.upload).toMatchObject({ allowed: true, allowedMimeTypes: expect.arrayContaining(['application/pdf']) });
    expect(list.canReview).toBe(true);
    expect((await auditActions(t, { entityId: doc.id })).map((a) => a.action)).toEqual(expect.arrayContaining(['document.uploaded', 'document.scan_passed']));
  });

  it('validates CES metadata, the file type and refuses the same file twice on a job', async () => {
    const job = await createDocJob(t, companyA);
    const body = pdf();
    const { open } = await openAndPut(t, admin, job.jobId, body);
    const missing = await post(admin, `/jobs/${job.jobId}/documents`, { uploadId: open.body.uploadId, group: 'coes' }).expect(400);
    expect(Object.keys(missing.body.fieldErrors ?? missing.body.details?.fieldErrors ?? {})).toEqual(expect.arrayContaining(['certificateReference', 'issueDate']));
    const future = await post(admin, `/jobs/${job.jobId}/documents`, { uploadId: open.body.uploadId, group: 'coes', certificateReference: 'COES-1', issueDate: '2099-01-01' }).expect(400);
    expect(JSON.stringify(future.body)).toMatch(/issueDate/);

    const ok = await post(admin, `/jobs/${job.jobId}/documents`, { uploadId: open.body.uploadId, group: 'coes', certificateReference: 'COES-1001', issueDate: '2026-10-01' });
    expect(ok.status).toBe(201);
    const dup = await t.http
      .post(`${API}/jobs/${job.jobId}/documents/uploads`)
      .set(authHeader(admin))
      .send({ fileName: 'again.pdf', mimeType: 'application/pdf', sizeBytes: body.length, sha256: sha256(body), group: 'other' })
      .expect(409);
    expect(dup.body).toMatchObject({ code: 'DUPLICATE_FILE' });
    expect(dup.body.details).toMatchObject({ fileName: 'coes.pdf', versionLabel: 'v1' });

    const exe = await t.http
      .post(`${API}/jobs/${job.jobId}/documents/uploads`)
      .set(authHeader(admin))
      .send({ fileName: 'setup.exe', mimeType: 'application/x-msdownload', sizeBytes: 100, sha256: sha256(Buffer.from('x')), group: 'other' });
    expect([400, 422]).toContain(exe.status);
  });

  it('refuses a file whose bytes do not match the declared checksum', async () => {
    const job = await createDocJob(t, companyA);
    const declared = pdf();
    const open = await t.http
      .post(`${API}/jobs/${job.jobId}/documents/uploads`)
      .set(authHeader(admin))
      .send({ fileName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: declared.length, sha256: sha256(declared), group: 'other' })
      .expect(201);
    const other = Buffer.from(declared);
    other[other.length - 3] = 0x41;
    await putTo(t, open.body.putUrl, open.body.headers, other);
    const res = await post(admin, `/jobs/${job.jobId}/documents`, { uploadId: open.body.uploadId, group: 'other' });
    expect(res.status).toBe(422);
    // The local driver refuses the PUT whose bytes differ from the signed checksum, so completion sees no object.
    expect(['CHECKSUM_MISMATCH', 'UPLOAD_INCOMPLETE']).toContain(res.body.code);
    const rows = await t.db.systemTx((tx) => tx.select().from(jobDocuments).where(eq(jobDocuments.jobId, job.jobId)));
    expect(rows).toHaveLength(0);
  });

  it('blocks a file that fails the safety check and tells the uploader', async () => {
    const job = await createDocJob(t, companyA, { team: [installer] });
    const up = await uploaded(t, admin, job.jobId, eicarPdf(), { group: 'other', fileName: 'quote.pdf' });
    await t.drainOutbox();
    const detail = (await get(admin, `/jobs/${job.jobId}/documents/${up.document.id}`).expect(200)).body;
    expect(detail.document).toMatchObject({ scanStatus: 'infected', displayState: 'blocked' });
    expect(detail.actions).toMatchObject({ canReview: false, canOpenFile: false });
    expect((await get(admin, `/jobs/${job.jobId}/documents/${up.document.id}/file`).expect(422)).body.code).toBe('FILE_BLOCKED');
    const review = await patch(admin, `/jobs/${job.jobId}/documents/${up.document.id}/review`, reviewBody(detail.document, { group: 'other' }));
    expect(review.status).toBe(422);
    const notes = rowsOf<{ type: string }>(await t.db.systemTx((tx) => tx.execute(sql`select type from notifications where user_id = ${adminA.userId} and entity_id = ${up.document.id}`)));
    expect(notes.map((n) => n.type)).toContain('document.rejected');
  });

  it('versions a series, makes the reviewed version the default and supersedes the earlier one', async () => {
    const job = await createDocJob(t, companyA, { dispatch: true });
    const v1 = (await uploaded(t, admin, job.jobId)).document;
    await t.drainOutbox();
    const v1d = (await get(admin, `/jobs/${job.jobId}/documents/${v1.id}`)).body.document;
    const own = await patch(admin, `/jobs/${job.jobId}/documents/${v1.id}/review`, reviewBody(v1d));
    expect(own.status).toBe(403);
    expect(own.body.code).toBe('OWN_UPLOAD');
    const accepted = (await patch(reviewer, `/jobs/${job.jobId}/documents/${v1.id}/review`, reviewBody(v1d)).expect(200)).body;
    expect(accepted.document).toMatchObject({ isDefault: true, reviewStatus: 'accepted', displayState: 'reviewed' });
    expect(accepted.reviewedBy).toMatchObject({ userId: reviewerUser.userId });

    const stale = await patch(reviewer, `/jobs/${job.jobId}/documents/${v1.id}/review`, reviewBody(v1d));
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('STALE_VERSION');

    const v2 = (await uploaded(t, admin, job.jobId));
    expect(v2.document).toMatchObject({ versionNo: 2, seriesId: v1.id, isDefault: false });
    expect(v2.versions.map((v: { versionLabel: string }) => v.versionLabel)).toEqual(['v2', 'v1']);
    await t.drainOutbox();
    const v2d = (await get(admin, `/jobs/${job.jobId}/documents/${v2.document.id}`)).body.document;
    const made = (await patch(reviewer, `/jobs/${job.jobId}/documents/${v2.document.id}/review`, reviewBody(v2d)).expect(200)).body;
    expect(made.document.isDefault).toBe(true);
    const old = (await get(admin, `/jobs/${job.jobId}/documents/${v1.id}`).expect(200)).body;
    expect(old.document).toMatchObject({ isDefault: false, displayState: 'superseded' });
    expect(old.actions.canReview).toBe(false);
    const list = (await get(admin, `/jobs/${job.jobId}/documents?group=coes`).expect(200)).body;
    expect(list.requirements[0]).toMatchObject({ group: 'coes', state: 'reviewed', defaultDocumentId: v2.document.id });
    const [task] = await t.db.systemTx((tx) => tx.select().from(jobTasks).where(eq(jobTasks.id, job.tasks['DOC-01']!)));
    expect(task.status).toBe('accepted');
    const decisions = await t.db.systemTx((tx) => tx.select().from(reviewDecisions).where(eq(reviewDecisions.jobId, job.jobId)));
    expect(decisions.filter((d) => d.decision === 'accept')).toHaveLength(2);
    expect(decisions.every((d) => d.selfReview === false)).toBe(true);
  });

  it('refuses self-acceptance by the named submitter too, and allows it when the company turns independent review off', async () => {
    const job = await createDocJob(t, companyA, { dispatch: true });
    const doc = (await uploaded(t, reviewer, job.jobId)).document;
    await t.drainOutbox();
    const d = (await get(reviewer, `/jobs/${job.jobId}/documents/${doc.id}`)).body.document;
    expect((await patch(reviewer, `/jobs/${job.jobId}/documents/${doc.id}/review`, reviewBody(d))).body.code).toBe('OWN_UPLOAD');
    // Returning your own upload stays possible.
    await t.db.systemTx((tx) => tx.execute(sql`update companies set settings = coalesce(settings, '{}'::jsonb) || '{"independentReviewRequired": false}'::jsonb where id = ${companyA}`));
    try {
      const ok = await patch(reviewer, `/jobs/${job.jobId}/documents/${doc.id}/review`, reviewBody(d));
      expect(ok.status).toBe(200);
    } finally {
      await t.db.systemTx((tx) => tx.execute(sql`update companies set settings = settings - 'independentReviewRequired' where id = ${companyA}`));
    }
  });

  it('returns a document with a reason, opens a correction for the uploader and records the decision', async () => {
    const job = await createDocJob(t, companyA, { team: [installer], dispatch: true, active: true });
    const up = await fieldUpload(job.jobId, 'coes');
    expect(up.status).toBe(201);
    await t.drainOutbox();
    const doc = (await get(admin, `/jobs/${job.jobId}/documents/${up.body.documentId}`).expect(200)).body.document;
    const short = await patch(admin, `/jobs/${job.jobId}/documents/${doc.id}/review`, reviewBody(doc, { isDefault: false, reviewOutcome: 'returned', returnReason: 'bad' }));
    expect(short.status).toBe(400);
    const res = await patch(admin, `/jobs/${job.jobId}/documents/${doc.id}/review`, reviewBody(doc, { isDefault: false, reviewOutcome: 'returned', returnReason: 'The certificate number is not legible.' })).expect(200);
    expect(res.body.document).toMatchObject({ reviewStatus: 'returned', displayState: 'returned', returnReason: 'The certificate number is not legible.' });
    const issues = await t.db.systemTx((tx) => tx.select().from(reviewIssues).where(eq(reviewIssues.documentId, doc.id)));
    expect(issues).toEqual([expect.objectContaining({ kind: 'correction', reasonCode: 'document_incorrect', status: 'open', ownerMembershipId: installer.membershipId, jobTaskId: job.tasks['DOC-01'] })]);
    expect(issues[0].reference).toMatch(/^AUD-/);
    expect(issues[0].dueAt).not.toBeNull();
    const notes = rowsOf<{ type: string }>(await t.db.systemTx((tx) => tx.execute(sql`select type from notifications where user_id = ${installer.userId} and entity_id = ${doc.id}`)));
    expect(notes.map((n) => n.type)).toContain('document.returned');
    expect((await auditActions(t, { entityId: doc.id })).map((a) => a.action)).toContain('document.returned');

    // A new upload in the series answers the correction.
    const again = await fieldUpload(job.jobId, 'coes');
    expect(again.status).toBe(201);
    expect(again.body.versionLabel).toBe('v2');
    const [issue] = await t.db.systemTx((tx) => tx.select().from(reviewIssues).where(eq(reviewIssues.documentId, doc.id)));
    expect(issue).toMatchObject({ status: 'resubmitted', resubmittedDocumentId: again.body.documentId });
  });

  async function fieldUpload(jobId: string, group: 'coes' | 'other' | 'stc_form', session: SignedIn = field, clientDocumentId = randomUUID()) {
    const body = pdf();
    const open = await t.http
      .post(`${API}/field/jobs/${jobId}/documents/uploads`)
      .set(authHeader(session))
      .send({ fileName: 'coes-photo.pdf', mimeType: 'application/pdf', sizeBytes: body.length, sha256: sha256(body), group, clientDocumentId });
    if (open.status !== 201) return open;
    await putTo(t, open.body.putUrl, open.body.headers, body);
    return t.http
      .post(`${API}/field/jobs/${jobId}/documents`)
      .set(authHeader(session))
      .send({ uploadId: open.body.uploadId, group, clientDocumentId, certificateReference: group === 'coes' ? 'COES-55021' : undefined, issueDate: group === 'coes' ? '2026-11-10' : undefined });
  }

  it('lets the field crew upload COES (replay-safe), list documents and open a logged viewer link', async () => {
    const job = await createDocJob(t, companyA, { team: [installer], active: true });
    const clientDocumentId = randomUUID();
    const first = await fieldUpload(job.jobId, 'coes', field, clientDocumentId);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ versionLabel: 'v1', scanStatus: 'pending', reviewStatus: 'pending' });
    const replay = await t.http
      .post(`${API}/field/jobs/${job.jobId}/documents`)
      .set(authHeader(field))
      .send({ uploadId: randomUUID(), group: 'coes', clientDocumentId, certificateReference: 'COES-55021', issueDate: '2026-11-10' })
      .expect(201);
    expect(replay.body.documentId).toBe(first.body.documentId);

    const stc = await fieldUpload(job.jobId, 'stc_form');
    expect(stc.status).toBe(403);
    expect(stc.body.code).toBe('GROUP_NOT_ALLOWED');

    const list = (await get(field, `/field/jobs/${job.jobId}/documents`).expect(200)).body;
    expect(list).toEqual([expect.objectContaining({ documentId: first.body.documentId, group: 'coes', displayState: 'scanning' })]);
    await t.drainOutbox();
    const link = await get(field, `/field/documents/${first.body.documentId}/download-url`).expect(200);
    expect(link.body.url).toEqual(expect.any(String));
    const logs = await t.db.systemTx((tx) => tx.select().from(fileAccessLog).where(eq(fileAccessLog.resourceId, first.body.documentId)));
    expect(logs[0]).toMatchObject({ purpose: 'field_view', userId: installer.userId });
    expect(logs[0].deviceId).not.toBeNull();

    // Field routes refuse company sessions; a field user not on the job gets 404.
    expect((await get(admin, `/field/jobs/${job.jobId}/documents`)).status).toBe(403);
    expect((await get(outsider, `/field/jobs/${job.jobId}/documents`)).status).toBe(404);
    expect((await get(outsider, `/field/documents/${first.body.documentId}/download-url`)).status).toBe(404);
    expect((await fieldUpload(job.jobId, 'coes', outsider)).status).toBe(404);
  });

  it('keeps field sessions off the company routes and planned members of a draft job out of the field routes', async () => {
    const job = await createDocJob(t, companyA, { team: [installer], active: true });
    // The company upload route would skip the field group rule (STC forms are office-only): refused for app sessions.
    const body = pdf();
    const viaCompany = await t.http
      .post(`${API}/jobs/${job.jobId}/documents/uploads`)
      .set(authHeader(field))
      .send({ fileName: 'stc.pdf', mimeType: 'application/pdf', sizeBytes: body.length, sha256: sha256(body), group: 'stc_form' });
    expect(viaCompany.status).toBe(403);
    expect(viaCompany.body.code).toBe('COMPANY_SESSION_REQUIRED');
    expect((await get(field, `/jobs/${job.jobId}/documents`)).status).toBe(403);
    const fieldDoc = await fieldUpload(job.jobId, 'coes');
    expect(fieldDoc.status).toBe(201);
    await t.drainOutbox();
    const d = (await get(reviewer, `/jobs/${job.jobId}/documents/${fieldDoc.body.documentId}`)).body.document;
    expect((await patch(field, `/jobs/${job.jobId}/documents/${fieldDoc.body.documentId}/review`, reviewBody(d))).status).toBe(403);
    expect((await get(field, `/jobs/${job.jobId}/documents/${fieldDoc.body.documentId}/file`)).status).toBe(403);

    // Planned onto a draft job (not dispatched yet): nothing is reachable from the app.
    const planned = await createDocJob(t, companyA, { team: [installer] });
    expect((await get(field, `/field/jobs/${planned.jobId}/documents`)).status).toBe(404);
    expect((await fieldUpload(planned.jobId, 'coes')).status).toBe(404);
    const other = (await uploaded(t, admin, planned.jobId, pdf(), { group: 'other', fileName: 'site.pdf' })).document;
    await t.drainOutbox();
    expect((await get(field, `/field/documents/${other.id}/download-url`)).status).toBe(404);
    // A member removed from the team loses access too.
    await t.db.systemTx((tx) => tx.execute(sql`update job_team set status = 'removed', removed_at = now(), removal_reason = 'Moved to another job.' where job_id = ${job.jobId} and user_id = ${installer.userId}`));
    expect((await get(field, `/field/jobs/${job.jobId}/documents`)).status).toBe(404);
  });

  it('isolates companies, enforces permissions and the assigned scope', async () => {
    const job = await createDocJob(t, companyA, { team: [assignedUser] });
    const notMine = await createDocJob(t, companyA);
    const doc = (await uploaded(t, admin, job.jobId)).document;
    const other = (await uploaded(t, admin, notMine.jobId)).document;
    await t.drainOutbox();

    // Another company: every route is 404.
    expect((await get(adminB, `/jobs/${job.jobId}/documents`)).status).toBe(404);
    expect((await get(adminB, `/jobs/${job.jobId}/documents/${doc.id}`)).status).toBe(404);
    expect((await get(adminB, `/jobs/${job.jobId}/documents/${doc.id}/file`)).status).toBe(404);
    expect((await patch(adminB, `/jobs/${job.jobId}/documents/${doc.id}/review`, reviewBody(doc))).status).toBe(404);
    expect((await openAndPut(t, adminB, job.jobId, pdf())).open.status).toBe(404);
    const bList = (await get(adminB, '/documents?reviewStatus=all').expect(200)).body;
    expect(bList.items.map((i: { id: string }) => i.id)).not.toContain(doc.id);
    expect(companyB).not.toBe(companyA);

    // No documents permission.
    expect((await get(noPermission, `/jobs/${job.jobId}/documents`)).status).toBe(403);
    expect((await get(noPermission, '/documents')).status).toBe(403);
    // Reader without documents.review.
    expect((await patch(assignedReader, `/jobs/${job.jobId}/documents/${doc.id}/review`, reviewBody(doc))).status).toBe(403);

    // Assigned scope: own job readable, someone else's job is 404.
    expect((await get(assignedReader, `/jobs/${job.jobId}/documents`)).status).toBe(200);
    expect((await get(assignedReader, `/jobs/${notMine.jobId}/documents`)).status).toBe(404);
    expect((await get(assignedReader, `/jobs/${notMine.jobId}/documents/${other.id}/file`)).status).toBe(404);
    expect((await openAndPut(t, assignedReader, notMine.jobId, pdf())).open.status).toBe(404);
    const scoped = (await get(assignedReader, '/documents?reviewStatus=all').expect(200)).body;
    expect(scoped.items.map((i: { id: string }) => i.id)).toEqual([doc.id]);

    // Unknown ids.
    expect((await get(admin, `/jobs/${job.jobId}/documents/${randomUUID()}`)).status).toBe(404);
    expect((await get(admin, `/jobs/${job.jobId}/documents/not-a-uuid`)).status).toBe(404);
    expect((await get(admin, `/jobs/${notMine.jobId}/documents/${doc.id}`)).status).toBe(404);
  });

  it('locks documents of a cancelled job', async () => {
    const job = await createDocJob(t, companyA, { status: 'cancelled' });
    const list = (await get(admin, `/jobs/${job.jobId}/documents`).expect(200)).body;
    expect(list.upload).toMatchObject({ allowed: false, reason: expect.stringMatching(/cancelled/) });
    const { open } = await openAndPut(t, admin, job.jobId, pdf());
    expect(open.status).toBe(422);
    expect(open.body.code).toBe('DOCUMENTS_LOCKED');
  });

  it('lists company documents with filters and the missing documents tab', async () => {
    const job = await createDocJob(t, companyA, { dispatch: true });
    const coes = (await uploaded(t, admin, job.jobId, pdf(), { certificateReference: 'COES-FINDME' })).document;
    await uploaded(t, admin, job.jobId, pdf(), { group: 'stc_form', fileName: 'stc-form.pdf' });
    await t.drainOutbox();

    const found = (await get(admin, '/documents?q=FINDME').expect(200)).body;
    expect(found.items.map((i: { id: string }) => i.id)).toEqual([coes.id]);
    expect(found.items[0].job).toMatchObject({ id: job.jobId, jobNumber: job.jobNumber });
    const stc = (await get(admin, `/documents?group=stc_form&q=${job.jobNumber}`).expect(200)).body;
    expect(stc.items).toHaveLength(1);
    expect(stc.counts.all).toBeGreaterThanOrEqual(2);
    const pending = (await get(admin, `/documents?reviewStatus=pending&q=${job.jobNumber}`).expect(200)).body;
    expect(pending.total).toBe(2);
    expect((await get(admin, '/documents?reviewStatus=nope')).status).toBe(400);

    const missing = (await get(admin, `/documents/missing?q=${job.jobNumber}`).expect(200)).body;
    expect(missing.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ jobId: job.jobId, group: 'coes', state: 'pending_review' }),
        expect.objectContaining({ jobId: job.jobId, group: 'stc_form', state: 'pending_review' }),
      ]),
    );
    const blank = await createDocJob(t, companyA, { dispatch: true });
    const none = (await get(admin, `/documents/missing?q=${blank.jobNumber}`).expect(200)).body;
    expect(none.items.map((i: { state: string }) => i.state)).toEqual(['missing', 'missing']);
  });
});
