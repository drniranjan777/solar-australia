/**
 * Report and export (wave 3c; MODULES row 30; C19, C48, UI-JW-10; BRD p10, p12, p14; T10, T11):
 * the job report view, DRAFT-watermarked previews, the export billing event through BillingGateService,
 * pack generation by the outbox worker after billing settles (approved → exported, SHA-256, versions),
 * signed downloads logged in file_access_log and the location access log, retries without new charges,
 * supersession after a changed job, tenant isolation (404) and permissions (403).
 */
import { and, eq, sql } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { PDF_RENDERER_VERSION } from '../src/core/pdf';
import { StorageService } from '../src/core/storage/storage.service';
import { rowsOf } from '../src/database/rows';
import { billingEvents, evidenceAssets, fileAccessLog, jobs, jobStateHistory, locationAccessLog, payments, reportExports } from '../src/database/schema';
import { AssignmentsModule } from '../src/modules/assignments/assignments.module';
import { AuditModule } from '../src/modules/audit/audit.module';
import { AuthModule } from '../src/modules/auth/auth.module';
import { BillingModule } from '../src/modules/billing/billing.module';
import { EvidenceModule } from '../src/modules/evidence/evidence.module';
import { JobsModule } from '../src/modules/jobs/jobs.module';
import { LedgerModule } from '../src/modules/ledger/ledger.module';
import { PaymentsModule } from '../src/modules/payments/payments.module';
import { PACK_GENERATE_TOPIC } from '../src/modules/reports/pack-generation.service';
import { ReportsModule } from '../src/modules/reports/reports.module';
import { ReviewModule } from '../src/modules/review/review.module';
import { auditActions, authHeader, createCompanyWithAdmin, createMember, signIn, stepUp, type SignedIn } from './support/auth';
import { configureInvoiceIssuer, createApprovedJob, reapproveWithUnits, setVerifiedEstimate, subscribeToBillingPlan } from './support/billing';
import { dispatchedJob, evidenceWorld, type EvidenceWorld } from './support/evidence';
import { makeJobReady, photoTasks, submitPhotos } from './support/review';
import { packRows, payExportWithCredits } from './support/reports';
import { API, createTestApp, type TestApp } from './support/test-app';

describe('reports (wave 3c)', () => {
  let t: TestApp;
  let w: EvidenceWorld;
  let companyB: string;
  let adminB: SignedIn;
  let adminBUserId: string;
  /** Members of company A with one relevant permission each (or none). */
  let estimatesReader: SignedIn;
  let downloader: SignedIn;
  let generator: SignedIn;
  let billingReader: SignedIn;
  let jobsOnly: SignedIn;

  const get = (path: string, s: SignedIn) => t.http.get(`${API}${path}`).set(authHeader(s));
  const post = (path: string, body: unknown, s: SignedIn, key: string = randomUUID()) =>
    t.http.post(`${API}${path}`).set(authHeader(s)).set('Idempotency-Key', key).send(body as object);
  const jobRow = async (id: string) => (await t.db.systemTx((tx) => tx.select().from(jobs).where(eq(jobs.id, id))))[0]!;
  const member = async (permissions: string[]) =>
    signIn(t, await createMember(t, w.companyId, [{ permissions: permissions.map((p) => [p, 'company'] as [string, 'company']) }], { webAccess: true }), 'company');

  beforeAll(async () => {
    t = await createTestApp({
      modules: [AuthModule, AuditModule, JobsModule, AssignmentsModule, EvidenceModule, ReviewModule, LedgerModule, PaymentsModule, BillingModule, ReportsModule],
    });
    await configureInvoiceIssuer(t);
    w = await evidenceWorld(t);
    await stepUp(t, w.admin);
    const b = await createCompanyWithAdmin(t, { tradingName: 'Report Beta Solar' });
    companyB = b.company.id;
    adminBUserId = b.admin.userId;
    adminB = await signIn(t, b.admin, 'company');
    await subscribeToBillingPlan(t, companyB, { pvRateCents: 40, batteryRateCents: 40 });
    estimatesReader = await member(['jobs.read', 'estimates.read']);
    downloader = await member(['jobs.read', 'reports.download']);
    generator = await member(['jobs.read', 'reports.generate']);
    billingReader = await member(['jobs.read', 'billing.read']);
    jobsOnly = await member(['jobs.read']);
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('approved job → paid export → generated pack (C19, C48)', () => {
    let job: { id: string; jobNumber: string };
    let assetIds: string[] = [];
    let billingEventId: string;

    it('shows a draft report of a job in review with open readiness and the contents', async () => {
      job = await dispatchedJob(t, w);
      const tasks = await photoTasks(t, job.id, w.leo.membershipId!);
      expect(tasks.length).toBeGreaterThan(0);
      const first = tasks[0]!;
      const submitted = await submitPhotos(t, w.leoField, first.taskId, first.slots.map((s) => s.id));
      assetIds = submitted.assetIds;
      await t.drainOutbox(); // evidence variants (thumbnails)
      await t.db.systemTx((tx) =>
        tx.update(evidenceAssets).set({ reviewStatus: 'accepted', reviewedBy: w.adminUser.userId, reviewedAt: new Date() }).where(sql`${evidenceAssets.id} in ${assetIds}`),
      );

      const draft = await get(`/jobs/${job.id}/report`, estimatesReader).expect(200);
      expect(draft.body.pack).toMatchObject({ state: 'draft', revision: 1 });
      expect(draft.body.pack.cover).toMatchObject({ jobNumber: job.jobNumber, leadInstallerName: 'Leo Chen' });
      expect(draft.body.contents.map((c: { key: string }) => c.key)).toEqual(['customer_site_team', 'evidence_serials', 'declarations', 'documents', 'estimate']);
      expect(draft.body.contents[0].target).toBe(`/jobs/${job.id}/team`);
      expect(draft.body.readiness.canApprove).toBe(false);
      expect(draft.body.exports).toEqual([]);
      expect(draft.body.current).toBeNull();
    });

    it('renders a DRAFT-watermarked preview, reuses it while nothing changes and logs the coordinates disclosed', async () => {
      await makeJobReady(t, job.id, w.adminUser.userId);
      await setVerifiedEstimate(t, w.companyId, job.id, 65, 154);
      const first = await get(`/jobs/${job.id}/report/preview`, w.admin).expect(200);
      expect(first.body).toMatchObject({ version: 1, watermark: 'DRAFT', reused: false, fileName: `${job.jobNumber}-draft-report.pdf` });
      expect(first.body.url).toContain('/files/');
      const again = await get(`/jobs/${job.id}/report/preview`, w.admin).expect(200);
      expect(again.body).toMatchObject({ reportId: first.body.reportId, version: 1, reused: true });
      const [draft] = await packRows(t, job.id, 'draft_preview');
      expect(draft).toMatchObject({ isDraft: true, status: 'ready', billingEventId: null });
      const bytes = await t.app.get(StorageService).getBuffer(draft!.storageKey!);
      expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
      const files = await t.db.systemTx((tx) => tx.select().from(fileAccessLog).where(and(eq(fileAccessLog.resourceId, draft!.id), eq(fileAccessLog.resourceType, 'report_preview'))));
      expect(files).toHaveLength(2);
      const located = await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(and(eq(locationAccessLog.jobId, job.id), eq(locationAccessLog.purpose, 'report_preview'))));
      expect(located.length).toBe(2);
      // Ready to approve now; no billing event exists before approval.
      const view = await get(`/jobs/${job.id}/report`, w.admin).expect(200);
      expect(view.body.readiness).toMatchObject({ overall: 'ready', canApprove: true });
      expect(view.body.fee).toMatchObject({ state: 'blocked', billingEventId: null, pvUnits: 65, batteryUnits: 154, amountCents: 65 * 40 + 154 * 30, currency: 'AUD' });
    });

    it('approves (review module), then "Review payment" creates the export event through billing', async () => {
      const gates = await get(`/jobs/${job.id}/readiness`, w.admin).expect(200);
      await post(`/jobs/${job.id}/reviews`, { decision: 'approve', expectedVersion: gates.body.rowVersion }, w.admin).expect(200);
      const approved = await get(`/jobs/${job.id}/report`, billingReader).expect(200);
      expect(approved.body.pack.state).toBe('approved');
      expect(approved.body.fee).toMatchObject({ state: 'payment_required', billingEventId: null });

      await post(`/jobs/${job.id}/billing-events`, {}, generator).expect(403);
      const gate = await post(`/jobs/${job.id}/billing-events`, {}, w.admin).expect(200);
      expect(gate.body).toMatchObject({ state: 'payment_required', kind: 'export', jobVersion: 1 });
      expect(gate.body.checkoutPath).toContain(gate.body.billingEventId);
      billingEventId = gate.body.billingEventId;
      const again = await post(`/jobs/${job.id}/billing-events`, {}, w.admin).expect(200);
      expect(again.body.billingEventId).toBe(billingEventId);
      const view = await get(`/jobs/${job.id}/report`, w.admin).expect(200);
      expect(view.body.fee).toMatchObject({ billingEventId, pvUnits: 65, batteryUnits: 154, totalUnits: 219, pvRateCents: 40, batteryRateCents: 30, amountCents: 7220 });
    });

    it('refuses to generate or download before the export is paid (409 EXPORT_LOCKED)', async () => {
      const res = await post(`/jobs/${job.id}/reports`, {}, generator).expect(409);
      expect(res.body.code).toBe('EXPORT_LOCKED');
      expect(await packRows(t, job.id)).toHaveLength(0);
    });

    it('queues the pack when billing settles and the worker generates it from the approved records', async () => {
      const paid = await payExportWithCredits(t, w.admin, w.companyId, job.id);
      expect(paid.billingEventId).toBe(billingEventId);
      const [queued] = await packRows(t, job.id);
      expect(queued).toMatchObject({ status: 'queued', versionNo: 1, jobVersion: 1, billingEventId, approvedReviewerId: w.adminUser.userId, isDraft: false });

      await t.drainOutbox();
      const [pack] = await packRows(t, job.id);
      expect(pack).toMatchObject({ status: 'ready', attempts: 1, generatorVersion: PDF_RENDERER_VERSION });
      expect(pack!.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(pack!.manifestSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(pack!.pageCount).toBeGreaterThanOrEqual(3);
      expect(pack!.storageKey).toContain(`companies/${w.companyId}/reports/${job.id}/`);
      expect(pack!.estimateId).toBeTruthy();
      const bytes = await t.app.get(StorageService).getBuffer(pack!.storageKey!);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(pack!.sha256);

      const exported = await jobRow(job.id);
      expect(exported).toMatchObject({ status: 'exported', exportedBy: w.adminUser.userId });
      const history = await t.db.systemTx((tx) => tx.select().from(jobStateHistory).where(and(eq(jobStateHistory.jobId, job.id), eq(jobStateHistory.toStatus, 'exported'))));
      expect(history).toHaveLength(1);
      expect(history[0]!.actorType).toBe('system');
      expect((await auditActions(t, { entityId: pack!.id })).map((a) => a.action)).toEqual(expect.arrayContaining(['report.queued', 'report.generated']));
      const located = await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(and(eq(locationAccessLog.jobId, job.id), eq(locationAccessLog.purpose, 'evidence_pack_generation'))));
      expect(located).toHaveLength(1);
    });

    it('shows the exported state on C19 and the pack on C48', async () => {
      const view = await get(`/jobs/${job.id}/report`, w.admin).expect(200);
      expect(view.body.pack.state).toBe('exported');
      expect(view.body.fee.state).toBe('covered');
      expect(view.body.current).toMatchObject({ version: 1, status: 'ready', isLatest: true });
      const detail = await get(`/jobs/${job.id}/reports/1`, downloader).expect(200);
      expect(detail.body).toMatchObject({ version: 1, status: 'ready', isLatest: true, downloadable: true, latestVersion: 1, latestPackVersion: 1, billing: { state: 'settled', eventStatus: 'covered' } });
      expect(detail.body.sections.map((s: { no: string }) => s.no)).toEqual(['01', '02', '03', '04', '05', '06']);
      expect(detail.body.cover.jobNumber).toBe(job.jobNumber);
      expect(detail.body.approvedBy).toBeTruthy();
      const list = await get(`/jobs/${job.id}/reports`, generator).expect(200);
      expect(list.body.map((p: { version: number }) => p.version)).toEqual([1]);
      await get(`/jobs/${job.id}/reports/2`, downloader).expect(404);
      await get(`/jobs/${job.id}/reports/abc`, downloader).expect(404);
    });

    it('signs a short-lived download, logs it and counts downloads; repeats are free', async () => {
      const paymentsBefore = await t.db.systemTx((tx) => tx.select().from(payments).where(eq(payments.jobId, job.id)));
      const link = await post(`/jobs/${job.id}/reports/1/download-url`, {}, downloader).expect(200);
      expect(link.body.fileName).toBe(`${job.jobNumber}-evidence-pack-v1.pdf`);
      const ttl = new Date(link.body.expiresAt).getTime() - Date.now();
      expect(ttl).toBeGreaterThan(60_000);
      expect(ttl).toBeLessThanOrEqual(5 * 60_000 + 5_000);
      await post(`/jobs/${job.id}/reports/1/download-url`, {}, downloader).expect(200);
      const [pack] = await packRows(t, job.id);
      expect(pack!.downloadCount).toBe(2);
      expect(pack!.firstDownloadedAt).toBeTruthy();
      const files = await t.db.systemTx((tx) => tx.select().from(fileAccessLog).where(and(eq(fileAccessLog.resourceId, pack!.id), eq(fileAccessLog.resourceType, 'report_export'))));
      expect(files).toHaveLength(2);
      expect(files[0]).toMatchObject({ action: 'signed_url', outcome: 'allowed', jobId: job.id });
      const located = await t.db.systemTx((tx) => tx.select().from(locationAccessLog).where(and(eq(locationAccessLog.jobId, job.id), eq(locationAccessLog.purpose, 'evidence_pack_download'))));
      expect(located).toHaveLength(2);
      expect((await auditActions(t, { entityId: pack!.id, action: 'report.downloaded' }))).toHaveLength(2);
      const paymentsAfter = await t.db.systemTx((tx) => tx.select().from(payments).where(eq(payments.jobId, job.id)));
      expect(paymentsAfter).toHaveLength(paymentsBefore.length);
    });

    it('reuses the generated pack when generation is requested again (no second pack, no charge)', async () => {
      const res = await post(`/jobs/${job.id}/reports`, {}, generator).expect(202);
      expect(res.body).toMatchObject({ version: 1, status: 'ready' });
      const retry = await post(`/jobs/${job.id}/reports/1/generate`, {}, downloader).expect(409);
      expect(retry.body.code).toBe('ALREADY_GENERATED');
      expect(await packRows(t, job.id)).toHaveLength(1);
    });

    it('hides the job and its packs from another company (404) and refuses members without permission (403)', async () => {
      for (const s of [adminB]) {
        await get(`/jobs/${job.id}/report`, s).expect(404);
        await get(`/jobs/${job.id}/report/preview`, s).expect(404);
        await post(`/jobs/${job.id}/billing-events`, {}, s).expect(404);
        await post(`/jobs/${job.id}/reports`, {}, s).expect(404);
        await get(`/jobs/${job.id}/reports`, s).expect(404);
        await get(`/jobs/${job.id}/reports/1`, s).expect(404);
        await post(`/jobs/${job.id}/reports/1/download-url`, {}, s).expect(404);
        await post(`/jobs/${job.id}/reports/1/generate`, {}, s).expect(404);
      }
      await get(`/jobs/not-a-uuid/report`, w.admin).expect(404);
      await get(`/jobs/${job.id}/report`, jobsOnly).expect(403);
      await get(`/jobs/${job.id}/report/preview`, jobsOnly).expect(403);
      await get(`/jobs/${job.id}/report/preview`, estimatesReader).expect(403);
      await post(`/jobs/${job.id}/billing-events`, {}, downloader).expect(403);
      await post(`/jobs/${job.id}/reports`, {}, downloader).expect(403);
      await get(`/jobs/${job.id}/reports`, billingReader).expect(403);
      await get(`/jobs/${job.id}/reports/1`, generator).expect(403);
      await post(`/jobs/${job.id}/reports/1/download-url`, {}, generator).expect(403);
      await post(`/jobs/${job.id}/reports/1/generate`, {}, jobsOnly).expect(403);
    });
  });

  describe('seeded approved jobs (company B)', () => {
    let stepped = false;
    const ready = async () => {
      if (!stepped) {
        await stepUp(t, adminB);
        stepped = true;
      }
    };

    it('blocks charging when no verified rule applies (estimate unavailable)', async () => {
      const { jobId } = await createApprovedJob(t, companyB, adminBUserId, { basis: 'example_only' });
      const view = await get(`/jobs/${jobId}/report`, adminB).expect(200);
      expect(view.body.fee).toMatchObject({ estimateUnavailable: true, amountCents: null });
      expect(view.body.fee.blockers.map((b: { code: string }) => b.code)).toContain('estimate_unavailable');
      await ready();
      const res = await post(`/jobs/${jobId}/billing-events`, {}, adminB).expect(422);
      expect(res.body.code).toBe('ESTIMATE_UNAVAILABLE');
    });

    it('marks a pack failed after the configured attempts and retries it on the same event without a new charge', async () => {
      await ready();
      const { jobId } = await createApprovedJob(t, companyB, adminBUserId, { pv: 10, battery: 0 });
      const paid = await payExportWithCredits(t, adminB, companyB, jobId);
      const [queued] = await packRows(t, jobId);
      // Simulate a renderer failure on the last attempt.
      await t.db.systemTx(async (tx) => {
        await tx.update(reportExports).set({ status: 'generating', attempts: 3, startedAt: new Date() }).where(eq(reportExports.id, queued!.id));
        await tx.update(reportExports).set({ status: 'failed', failedAt: new Date(), errorCode: 'RENDER_FAILED', error: 'Renderer crashed' }).where(eq(reportExports.id, queued!.id));
        await tx.execute(sql`update outbox_events set status = 'done' where topic = ${PACK_GENERATE_TOPIC} and payload->>'reportId' = ${queued!.id}`);
      });
      const view = await get(`/jobs/${jobId}/report`, adminB).expect(200);
      expect(view.body.current).toMatchObject({ status: 'failed', errorCode: 'RENDER_FAILED', attempts: 3, maxAttempts: 3 });
      const locked = await post(`/jobs/${jobId}/reports/1/download-url`, {}, adminB).expect(409);
      expect(locked.body.code).toBe('PACK_NOT_READY');

      const retried = await post(`/jobs/${jobId}/reports/1/generate`, {}, adminB).expect(202);
      expect(retried.body).toMatchObject({ reportId: queued!.id, version: 1, status: 'queued' });
      await t.drainOutbox();
      const [pack] = await packRows(t, jobId);
      expect(pack).toMatchObject({ id: queued!.id, status: 'ready', billingEventId: paid.billingEventId, errorCode: null });
      const events = await t.db.systemTx((tx) => tx.select().from(billingEvents).where(eq(billingEvents.jobId, jobId)));
      expect(events).toHaveLength(1);
      expect((await auditActions(t, { entityId: pack!.id })).map((a) => a.action)).toContain('report.retried');
    });

    it('supersedes the old pack when the changed job is exported again; the old one stays downloadable (T11)', async () => {
      await ready();
      const { jobId } = await createApprovedJob(t, companyB, adminBUserId, { pv: 20, battery: 0 });
      await payExportWithCredits(t, adminB, companyB, jobId);
      await t.drainOutbox();
      expect((await jobRow(jobId)).status).toBe('exported');

      await reapproveWithUnits(t, companyB, jobId, 25, 0);
      const before = await get(`/jobs/${jobId}/report`, adminB).expect(200);
      expect(before.body.exports[0]).toMatchObject({ version: 1, isLatest: false });

      await payExportWithCredits(t, adminB, companyB, jobId);
      await t.drainOutbox();
      const [v2, v1] = await packRows(t, jobId);
      expect(v2).toMatchObject({ versionNo: 2, jobVersion: 2, status: 'ready' });
      expect(v1).toMatchObject({ versionNo: 1, status: 'superseded', supersededByReportId: v2!.id });
      const old = await get(`/jobs/${jobId}/reports/1`, adminB).expect(200);
      expect(old.body).toMatchObject({ status: 'superseded', isLatest: false, latestPackVersion: 2, downloadable: true });
      await post(`/jobs/${jobId}/reports/1/download-url`, {}, adminB).expect(200);
      const latest = await get(`/jobs/${jobId}/reports/2`, adminB).expect(200);
      expect(latest.body.isLatest).toBe(true);
      const delta = await t.db.systemTx((tx) => tx.select().from(billingEvents).where(eq(billingEvents.id, v2!.billingEventId!)));
      expect(delta[0]).toMatchObject({ kind: 'delta' });
    });

    it('never shows company B packs to company A', async () => {
      const rows = await t.db.systemTx(async (tx) =>
        rowsOf<{ job_id: string }>(await tx.execute(sql`select job_id from report_exports where company_id = ${companyB} and kind = 'evidence_pack' limit 1`)),
      );
      const jobId = rows[0]!.job_id;
      await get(`/jobs/${jobId}/report`, w.admin).expect(404);
      await get(`/jobs/${jobId}/reports/1`, w.admin).expect(404);
      await post(`/jobs/${jobId}/reports/1/download-url`, {}, w.admin).expect(404);
    });
  });
});
