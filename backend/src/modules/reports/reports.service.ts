import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { RequestContext, type Actor } from '../../common/context/request-context';
import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { RESTRICTED_COMPANY_STATUSES } from '../../common/auth/permissions';
import { unitsTimesRate } from '../../common/utils/money';
import { AuditService } from '../../core/audit/audit.service';
import { manifestSha256, PDF_RENDERER_VERSION, PdfService } from '../../core/pdf';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import { fileAccessLog, jobs, reportExports, type ReportContentItem, type ReportCover, type ReportSection } from '../../database/schema';
import { AccessLogService } from '../audit/access-log.service';
import { billableEstimate, loadJob, planContext, rateBlockers, type BillingJob } from '../billing/billing-context';
import { BillingGateService, type ExportGate } from '../billing/billing-gate.service';
import { logFileAccess, previewTtlSeconds } from '../evidence/evidence-support';
import { JobsService } from '../jobs/jobs.service';
import { readSetting } from '../plans/plan-settings';
import { ReadinessService } from '../review/readiness.service';
import type {
  JobReportView,
  PackDetailView,
  PackGenerationAccepted,
  PackPreviewUrl,
  PackSignedUrl,
  PackSummary,
  ReportBlocker,
  ReportContentItemView,
  ReportExportGate,
  ReportFeeView,
  ReportJobRef,
  ReportSectionView,
} from './dto/reports.response';
import { loadPackData, loadPackJob, type PackData, type PackJob } from './pack-data';
import { buildContents, buildCover, coverAsset, locatedRecordCount, packManifest, packSpec } from './pack-document';
import { EXPORT_SETTLED, maxGenerationAttempts, PackGenerationService, packReadiness } from './pack-generation.service';

type ReportRow = typeof reportExports.$inferSelect;
type JobRow = typeof jobs.$inferSelect;

const APPROVABLE = ['field_submitted', 'in_review', 'correction'];
/** Who may see evidence photos (the cover image is an evidence preview). */
const PHOTO_READERS = ['evidence.review', 'evidence.return', 'evidence.capture', 'reports.generate', 'reports.download', 'jobs.approve'];
const CONTENT_TARGETS: Record<ReportContentItem['key'], string> = {
  customer_site_team: 'team',
  evidence_serials: 'photos',
  declarations: 'signatures',
  documents: 'documents',
  estimate: 'estimate',
};

const iso = (v: Date | string | null | undefined): string | null => (v ? (v instanceof Date ? v : new Date(v)).toISOString() : null);
const tabRoute = (jobId: string, tab: string) => (tab === 'overview' ? `/jobs/${jobId}` : `/jobs/${jobId}/${tab}`);

/**
 * Report and export (MODULES row 30; company-admin-2 C19, UI-JW-10; company-admin-3 C48). Reads are
 * scoped like the job (jobs.read company or assigned); another company's job or pack is 404. Charging
 * stays in billing (BillingGateService); this module never prices or charges anything itself.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
    private readonly readiness: ReadinessService,
    private readonly billingGate: BillingGateService,
    private readonly generation: PackGenerationService,
    private readonly pdf: PdfService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly accessLog: AccessLogService,
  ) {}

  // ------------------------------------------------------------------ C19

  async report(actor: Actor, jobId: string): Promise<JobReportView> {
    return this.db.tx(async (tx) => {
      const jobRow = await this.jobs.loadForRead(tx, actor, jobId);
      const job = (await loadPackJob(tx, actor.companyId!, jobRow.id))!;
      const readiness = await this.readiness.compute(tx, jobRow);
      const data = await loadPackData(tx, job, job.materialVersion, packReadiness(readiness));
      const cover = buildCover(data);
      const billingJob = (await loadJob(tx, job.companyId, job.id))!;
      const gate = await this.billingGate.gateFor(tx, billingJob);
      const fee = await this.feeView(tx, billingJob, gate);
      const packs = await this.packs(tx, job);
      const current = job.approvedMaterialVersion !== null ? (packs.find((p) => p.jobVersion === job.approvedMaterialVersion && p.status !== 'superseded') ?? null) : null;
      const approvedNow = job.approvedMaterialVersion === job.materialVersion && ['approved', 'exported'].includes(job.status);
      return {
        job: await this.jobRef(tx, job),
        pack: {
          revision: approvedNow ? job.approvedMaterialVersion! : job.materialVersion,
          state: !approvedNow ? 'draft' : job.status === 'exported' ? 'exported' : 'approved',
          cover,
          coverUrl: await this.coverUrl(tx, actor, data, 'report_cover'),
        },
        contents: this.contentViews(job.id, buildContents(data)),
        readiness: {
          overall: readiness.overall,
          openItemCount: readiness.openItemCount,
          openItems: readiness.openItems,
          canApprove: APPROVABLE.includes(job.status) && readiness.overall === 'ready',
        },
        fee,
        current,
        exports: packs,
      };
    });
  }

  /**
   * C19 sheet click / UI-JW-10: a watermarked draft PDF of the current revision (never billed). An
   * identical preview (same frozen inputs) is reused; the signed URL and the coordinates it discloses are logged.
   */
  async preview(actor: Actor, jobId: string): Promise<PackPreviewUrl> {
    return this.db.tx(async (tx) => {
      const jobRow = await this.jobs.loadForRead(tx, actor, jobId);
      const job = (await loadPackJob(tx, actor.companyId!, jobRow.id))!;
      const readiness = await this.readiness.compute(tx, jobRow);
      const data = await loadPackData(tx, job, job.materialVersion, packReadiness(readiness));
      const manifestHash = manifestSha256(packManifest(data, { kind: 'draft_preview', versionNo: 0, revision: job.materialVersion }));
      let [row] = await tx
        .select()
        .from(reportExports)
        .where(
          and(
            eq(reportExports.companyId, job.companyId),
            eq(reportExports.jobId, job.id),
            eq(reportExports.kind, 'draft_preview'),
            eq(reportExports.status, 'ready'),
            eq(reportExports.manifestSha256, manifestHash),
          ),
        )
        .orderBy(desc(reportExports.versionNo))
        .limit(1);
      const reused = !!row;
      if (!row) {
        const max = firstRow<{ n: number }>(
          await tx.execute(sql`select coalesce(max(version_no), 0)::int as n from report_exports where job_id = ${job.id} and company_id = ${job.companyId} and kind = 'draft_preview'`),
        );
        const versionNo = Number(max?.n ?? 0) + 1;
        const requestedAt = new Date();
        const key = StorageService.companyKey(job.companyId, 'reports', job.id, 'previews', `${job.jobNumber}-draft-${versionNo}-${manifestHash.slice(0, 16)}.pdf`);
        const stored = await this.pdf.renderToStorage(packSpec(data, { kind: 'draft_preview', versionNo, revision: job.materialVersion, createdAt: requestedAt }), key, {
          companyId: job.companyId,
          onImageError: 'placeholder',
          metadata: { kind: 'draft_preview', manifest: manifestHash },
        });
        const id = randomUUID();
        await tx.insert(reportExports).values({
          id,
          companyId: job.companyId,
          jobId: job.id,
          jobVersion: job.materialVersion,
          versionNo,
          kind: 'draft_preview',
          status: 'ready',
          isDraft: true,
          estimateId: data.estimate?.id ?? null,
          ruleVersionIds: data.estimate?.ruleVersionIds ?? [],
          cover: buildCover(data),
          sections: [],
          contents: buildContents(data),
          generatorVersion: PDF_RENDERER_VERSION,
          storageKey: stored.key,
          sha256: stored.sha256,
          manifestSha256: manifestHash,
          byteSize: stored.byteSize,
          pageCount: stored.pageCount,
          requestedBy: actor.userId,
          requestedAt,
          attempts: 1,
          startedAt: requestedAt,
          generatedAt: new Date(),
        });
        [row] = await tx.select().from(reportExports).where(eq(reportExports.id, id));
      }
      const minutes = await this.urlMinutes(tx);
      const fileName = `${job.jobNumber}-draft-report.pdf`;
      const link = await this.storage.signedDownloadUrl(row!.storageKey!, { expiresInSeconds: minutes * 60, disposition: 'inline', filename: fileName, contentType: 'application/pdf' });
      await this.logFile(tx, actor, row!, 'report_preview', 'preview', 'draft_preview', link.expiresAt);
      if (locatedRecordCount(data) > 0) {
        await this.accessLog.record(
          { subjectType: 'job', subjectId: job.id, jobId: job.id, dataKinds: ['coordinates', 'distance'], purpose: 'report_preview', endpoint: 'GET /jobs/:jobId/report/preview' },
          tx,
        );
      }
      return { reportId: row!.id, version: row!.versionNo, url: link.url, expiresAt: link.expiresAt.toISOString(), fileName, watermark: 'DRAFT', reused };
    });
  }

  /** C19 "Review payment": the export (or delta) billing event of the approved revision, via billing. */
  async ensureBillingEvent(actor: Actor, jobId: string): Promise<ReportExportGate> {
    return this.db.tx(async (tx) => {
      const jobRow = await this.jobs.loadForRead(tx, actor, jobId);
      await this.generation.supersedeStale(tx, { id: jobRow.id, companyId: jobRow.companyId, materialVersion: jobRow.materialVersion }, null);
      return this.billingGate.ensureExportEvent(actor.companyId!, jobRow.id, actor.userId);
    });
  }

  /**
   * Generates the final pack of a settled export (retry-safe): reuses the live pack of the revision,
   * re-queues a failed one, and never creates or charges a billing event.
   */
  async generate(actor: Actor, jobId: string, billingEventId: string | undefined, idempotencyKey: string | undefined): Promise<PackGenerationAccepted> {
    assertExportsAllowed(actor);
    return this.db.tx(async (tx) => {
      const jobRow = await this.jobs.loadForRead(tx, actor, jobId);
      const billingJob = (await loadJob(tx, jobRow.companyId, jobRow.id))!;
      const gate = await this.billingGate.gateFor(tx, billingJob);
      if (!['paid', 'covered', 'not_required'].includes(gate.state) || !gate.billingEventId || gate.jobVersion === null) {
        throw new ConflictError('EXPORT_LOCKED', gate.state === 'blocked' && gate.blockers[0] ? gate.blockers[0].message : 'Payment is required before this pack can be generated.', {
          gateState: gate.state,
          checkoutPath: gate.checkoutPath,
        });
      }
      if (billingEventId && billingEventId !== gate.billingEventId) throw new NotFoundError('billing_event', 'Billing event not found for this revision.');
      await this.generation.supersedeStale(tx, { id: jobRow.id, companyId: jobRow.companyId, materialVersion: jobRow.materialVersion }, null);
      let row = await this.generation.queue(tx, {
        companyId: jobRow.companyId,
        jobId: jobRow.id,
        jobVersion: gate.jobVersion,
        billingEventId: gate.billingEventId,
        requestedBy: actor.userId,
        idempotencyKey: idempotencyKey ?? null,
      });
      if (row.status === 'failed') {
        await this.generation.requeue(tx, row, actor.userId);
        [row] = await tx.select().from(reportExports).where(eq(reportExports.id, row.id));
      }
      return { reportId: row!.id, version: row!.versionNo, status: row!.status };
    });
  }

  /** C23 / C19 "Retry generation": the same pack row and billing event; never charges. */
  async retry(actor: Actor, jobId: string, version: number): Promise<PackGenerationAccepted> {
    assertExportsAllowed(actor);
    return this.db.tx(async (tx) => {
      const jobRow = await this.jobs.loadForRead(tx, actor, jobId);
      const row = await this.packRow(tx, jobRow, version, true);
      if (row.status === 'ready') throw new ConflictError('ALREADY_GENERATED', `Pack v${row.versionNo} is already generated.`);
      if (row.status === 'superseded') throw new ConflictError('PACK_SUPERSEDED', `Pack v${row.versionNo} was superseded by a later version of the job.`);
      if (row.status === 'failed') await this.generation.requeue(tx, row, actor.userId);
      const [fresh] = await tx.select().from(reportExports).where(eq(reportExports.id, row.id));
      return { reportId: fresh!.id, version: fresh!.versionNo, status: fresh!.status };
    });
  }

  // ------------------------------------------------------------------ packs (C48)

  async list(actor: Actor, jobId: string): Promise<PackSummary[]> {
    return this.db.tx(async (tx) => {
      const jobRow = await this.jobs.loadForRead(tx, actor, jobId);
      return this.packs(tx, (await loadPackJob(tx, jobRow.companyId, jobRow.id))!);
    });
  }

  async detail(actor: Actor, jobId: string, version: number): Promise<PackDetailView> {
    return this.db.tx(async (tx) => {
      const jobRow = await this.jobs.loadForRead(tx, actor, jobId);
      const job = (await loadPackJob(tx, jobRow.companyId, jobRow.id))!;
      const row = await this.packRow(tx, jobRow, version);
      const packs = await this.packs(tx, job);
      const summary = packs.find((p) => p.id === row.id)!;
      const event = row.billingEventId
        ? firstRow<{ status: string }>(await tx.execute(sql`select status from billing_events where id = ${row.billingEventId} and company_id = ${job.companyId}`))
        : undefined;
      const settled = !!event && (EXPORT_SETTLED as readonly string[]).includes(event.status);
      const invoice = row.billingEventId
        ? firstRow<{ id: string }>(
            await tx.execute(sql`select id from invoices where billing_event_id = ${row.billingEventId} and company_id = ${job.companyId} and kind = 'service_fee' and status <> 'void' limit 1`),
          )
        : undefined;
      let checkoutPath: string | null = null;
      if (!settled) {
        const gate = await this.billingGate.gateFor(tx, (await loadJob(tx, job.companyId, job.id))!);
        checkoutPath = gate.checkoutPath;
      }
      const approver = row.approvedReviewerId
        ? firstRow<{ name: string | null }>(await tx.execute(sql`select nullif(btrim(concat_ws(' ', first_name, last_name)), '') as name from users where id = ${row.approvedReviewerId}`))
        : undefined;
      const cover = (row.cover as ReportCover | null) ?? null;
      return {
        ...summary,
        job: await this.jobRef(tx, job),
        cover,
        coverUrl: cover?.coverAssetId ? await this.assetPreviewUrl(tx, actor, job.id, cover.coverAssetId, 'pack_cover') : null,
        sections: ((row.sections as ReportSection[]) ?? []).map((s) => ({ no: s.no, title: s.title, subtitle: s.subtitle, target: tabRoute(job.id, s.target) }) satisfies ReportSectionView),
        contents: this.contentViews(job.id, (row.contents as ReportContentItem[]) ?? []),
        approvedBy: approver?.name ?? null,
        approvedAt: iso(row.approvedAt),
        latestVersion: job.materialVersion,
        latestPackVersion: packs[0]?.version ?? null,
        billing: { state: settled ? 'settled' : 'locked', eventStatus: event?.status ?? null, billingEventId: row.billingEventId, invoiceId: invoice?.id ?? null, checkoutPath },
        downloadable: settled && (row.status === 'ready' || row.status === 'superseded') && !!row.storageKey,
      };
    });
  }

  /**
   * C48 / C19 "Download pack": a short-lived signed URL (reports.downloadUrlMinutes), logged in
   * file_access_log (ReportDownload) and the location access log, audited as report.downloaded. Repeat
   * downloads of a paid version are free and never create a billing event (BRD p12). Allowed in restricted
   * mode too: a suspended or expired company keeps access to the packs it already paid for.
   */
  async downloadUrl(actor: Actor, jobId: string, version: number): Promise<PackSignedUrl> {
    return this.db.tx(async (tx) => {
      const jobRow = await this.jobs.loadForRead(tx, actor, jobId);
      const row = await this.packRow(tx, jobRow, version, true);
      const event = row.billingEventId
        ? firstRow<{ status: string }>(await tx.execute(sql`select status from billing_events where id = ${row.billingEventId} and company_id = ${row.companyId}`))
        : undefined;
      if (!event || !(EXPORT_SETTLED as readonly string[]).includes(event.status)) {
        throw new ConflictError('EXPORT_LOCKED', 'Payment is required before this pack can be downloaded.');
      }
      if (!row.storageKey || !(row.status === 'ready' || row.status === 'superseded')) {
        throw new ConflictError('PACK_NOT_READY', row.status === 'failed' ? 'Pack generation failed. Retry generation first.' : 'The pack is still being generated. Try again in a moment.');
      }
      const minutes = await this.urlMinutes(tx);
      const fileName = `${jobRow.jobNumber}-evidence-pack-v${row.versionNo}.pdf`;
      const link = await this.storage.signedDownloadUrl(row.storageKey, { expiresInSeconds: minutes * 60, disposition: 'attachment', filename: fileName, contentType: 'application/pdf' });
      const now = new Date();
      await tx
        .update(reportExports)
        .set({ downloadCount: sql`${reportExports.downloadCount} + 1`, firstDownloadedAt: row.firstDownloadedAt ?? now, lastDownloadedAt: now, updatedAt: now })
        .where(eq(reportExports.id, row.id));
      await this.logFile(tx, actor, row, 'report_export', 'signed_url', 'pack_download', link.expiresAt);
      await this.accessLog.record(
        { subjectType: 'job', subjectId: row.jobId, jobId: row.jobId, dataKinds: ['coordinates', 'distance'], purpose: 'evidence_pack_download', endpoint: 'POST /jobs/:jobId/reports/:version/download-url' },
        tx,
      );
      await this.audit.record(
        {
          action: 'report.downloaded',
          entityType: 'report_export',
          entityId: row.id,
          jobId: row.jobId,
          module: 'reports',
          referenceDisplay: jobRow.jobNumber,
          summary: `Downloaded evidence pack v${row.versionNo} of ${jobRow.jobNumber}${row.status === 'superseded' ? ' (superseded)' : ''}.`,
          after: { version: row.versionNo, sha256: row.sha256, downloadCount: row.downloadCount + 1 },
        },
        tx,
      );
      return { url: link.url, expiresAt: link.expiresAt.toISOString(), fileName };
    });
  }

  // ------------------------------------------------------------------ helpers

  private async packRow(tx: Tx, job: JobRow, version: number, lock = false): Promise<ReportRow> {
    const q = tx
      .select()
      .from(reportExports)
      .where(and(eq(reportExports.companyId, job.companyId), eq(reportExports.jobId, job.id), eq(reportExports.kind, 'evidence_pack'), eq(reportExports.versionNo, version)))
      .limit(1);
    const [row] = lock ? await q.for('update') : await q;
    if (!row) throw new NotFoundError('report_export', 'Pack not found.');
    return row;
  }

  private async packs(tx: Tx, job: PackJob): Promise<PackSummary[]> {
    const rows = await tx
      .select()
      .from(reportExports)
      .where(and(eq(reportExports.companyId, job.companyId), eq(reportExports.jobId, job.id), eq(reportExports.kind, 'evidence_pack')))
      .orderBy(desc(reportExports.versionNo));
    const maxAttempts = await maxGenerationAttempts(tx);
    return rows.map((r) => ({
      id: r.id,
      version: r.versionNo,
      jobVersion: r.jobVersion,
      status: r.status,
      requestedAt: iso(r.requestedAt)!,
      generatedAt: iso(r.generatedAt),
      failedAt: iso(r.failedAt),
      errorCode: r.errorCode,
      error: r.error,
      attempts: r.attempts,
      maxAttempts,
      supersededAt: iso(r.supersededAt),
      supersededReason: r.supersededReason,
      isLatest: r.status !== 'superseded' && r.jobVersion === job.materialVersion && job.approvedMaterialVersion === r.jobVersion,
      downloadCount: r.downloadCount,
      byteSize: r.byteSize,
      pageCount: r.pageCount,
      sha256: r.sha256,
      billingEventId: r.billingEventId,
    }));
  }

  private async jobRef(tx: Tx, job: PackJob): Promise<ReportJobRef> {
    const row = firstRow<{ row_version: number; timezone: string | null }>(
      await tx.execute(sql`select j.row_version, c.timezone from jobs j join companies c on c.id = j.company_id where j.id = ${job.id} and j.company_id = ${job.companyId}`),
    );
    return {
      id: job.id,
      jobNumber: job.jobNumber,
      name: job.name,
      jobType: job.jobType,
      status: job.status,
      revision: job.materialVersion,
      approvedRevision: job.approvedMaterialVersion,
      rowVersion: Number(row?.row_version ?? 0),
      installationDate: job.installationDate,
      timezone: row?.timezone || 'Australia/Melbourne',
      exportedAt: job.exportedAt,
    };
  }

  private contentViews(jobId: string, items: ReportContentItem[]): ReportContentItemView[] {
    return items.map((i) => ({ key: i.key, title: i.title, subtitle: i.subtitle, state: i.state, target: tabRoute(jobId, CONTENT_TARGETS[i.key] ?? 'overview') }));
  }

  /** C19 dark panel. Prices come from the accepted/active quote or the active plan version; never invented. */
  private async feeView(tx: Tx, job: BillingJob, gate: ExportGate): Promise<ReportFeeView> {
    const ctx = await planContext(tx, job.companyId);
    const balance = firstRow<{ available_units: number | null }>(
      await tx.execute(sql`select available_units from company_credit_balances where company_id = ${job.companyId}`),
    );
    const creditsAvailable = Math.max(0, Number(balance?.available_units ?? 0));
    const blockers: ReportBlocker[] = [...gate.blockers.filter((b) => b.code !== 'event_missing')];
    const settled = ['paid', 'covered', 'not_required'].includes(gate.state);
    let pvUnits = 0;
    let batteryUnits = 0;
    let creditUnits = 0;
    let pvRateCents: number | null = ctx.version?.pvRateCents ?? null;
    let batteryRateCents: number | null = ctx.version?.batteryRateCents ?? null;
    let amountCents: number | null = null;
    let estimateUnavailable = false;
    let estimateMessage: string | null = null;
    let quoted = false;

    if (gate.billingEventId) {
      const event = firstRow<{ pv_units: number; battery_units: number; credit_units: number; current_quote_id: string | null; fee_cents: number | null }>(
        await tx.execute(sql`select pv_units, battery_units, credit_units, current_quote_id, fee_cents from billing_events where id = ${gate.billingEventId} and company_id = ${job.companyId}`),
      );
      pvUnits = Number(event?.pv_units ?? 0);
      batteryUnits = Number(event?.battery_units ?? 0);
      creditUnits = Number(event?.credit_units ?? 0);
      const quote = event?.current_quote_id
        ? firstRow<{ pv_rate_cents: number; battery_rate_cents: number; pv_amount_cents: number; battery_amount_cents: number; status: string }>(
            await tx.execute(sql`select pv_rate_cents, battery_rate_cents, pv_amount_cents, battery_amount_cents, status from fee_quotes where id = ${event.current_quote_id} and company_id = ${job.companyId}`),
          )
        : undefined;
      if (quote && (quote.status === 'active' || quote.status === 'accepted')) {
        pvRateCents = Number(quote.pv_rate_cents);
        batteryRateCents = Number(quote.battery_rate_cents);
        amountCents = Number(quote.pv_amount_cents) + Number(quote.battery_amount_cents);
        quoted = true;
      }
    } else {
      const version = job.approvedMaterialVersion ?? job.materialVersion;
      const { estimate, reason } = await billableEstimate(tx, { ...job, approvedMaterialVersion: version }, version);
      if (estimate) {
        pvUnits = estimate.pvStcs;
        batteryUnits = estimate.batteryStcs;
      } else {
        estimateUnavailable = true;
        estimateMessage = reason;
        blockers.push({ code: 'estimate_unavailable', message: 'Charging is blocked until a verified STC rule applies.' });
      }
    }
    if (!settled) {
      for (const b of rateBlockers(ctx, job.jobType)) if (!blockers.some((x) => x.code === b.code)) blockers.push(b);
    }
    if (!quoted && pvRateCents !== null && batteryRateCents !== null && !estimateUnavailable) {
      amountCents = unitsTimesRate(pvUnits, pvRateCents) + unitsTimesRate(batteryUnits, batteryRateCents);
    }
    const totalUnits = pvUnits + batteryUnits;
    let payment: ReportFeeView['payment'] = null;
    if (gate.paidPaymentId) {
      const p = firstRow<{ id: string; reference: string; amount_cents: number; currency: string; method: string; status: string; confirmed_at: string | Date | null }>(
        await tx.execute(sql`select id, reference, amount_cents, currency, method, status, confirmed_at from payments where id = ${gate.paidPaymentId} and company_id = ${job.companyId}`),
      );
      if (p) payment = { id: p.id, reference: p.reference, amountCents: Number(p.amount_cents), currency: p.currency, method: p.method, status: p.status, verifiedAt: iso(p.confirmed_at) };
    }
    let failedPaymentId: string | null = null;
    if (gate.billingEventId && gate.state === 'payment_required') {
      const last = firstRow<{ id: string; status: string }>(
        await tx.execute(sql`select id, status from payments where billing_event_id = ${gate.billingEventId} and company_id = ${job.companyId}
          order by created_at desc limit 1`),
      );
      if (last && ['failed', 'expired', 'cancelled'].includes(last.status)) failedPaymentId = last.id;
    }
    return {
      state: gate.state,
      billingEventId: gate.billingEventId,
      kind: gate.kind,
      pvUnits,
      batteryUnits,
      totalUnits,
      pvRateCents,
      batteryRateCents,
      amountCents,
      currency: 'AUD',
      planName: ctx.planName,
      creditsAvailable,
      prepaidUnitsToUse: settled ? 0 : Math.min(creditsAvailable, totalUnits),
      creditUnits,
      estimateUnavailable,
      estimateMessage,
      blockers,
      checkoutPath: gate.checkoutPath,
      pendingPaymentId: gate.pendingPaymentId,
      invoiceId: gate.invoiceId,
      payment,
      failedPaymentId,
    };
  }

  private async coverUrl(tx: Tx, actor: Actor, data: PackData, purpose: string): Promise<string | null> {
    const asset = coverAsset(data);
    if (!asset) return null;
    return this.assetPreviewUrl(tx, actor, data.job.id, asset.id, purpose);
  }

  /** Signed preview of an evidence image (thumbnail first), logged like the evidence gallery. */
  private async assetPreviewUrl(tx: Tx, actor: Actor, jobId: string, assetId: string, purpose: string): Promise<string | null> {
    if (!PHOTO_READERS.some((code) => actor.permissions.has(code))) return null;
    const a = firstRow<{ key: string | null }>(
      await tx.execute(sql`select coalesce(thumbnail_key, preview_key) as key from evidence_assets where id = ${assetId} and job_id = ${jobId} and company_id = ${actor.companyId!}`),
    );
    if (!a?.key) return null;
    const link = await this.storage.signedDownloadUrl(a.key, { expiresInSeconds: await previewTtlSeconds(tx), disposition: 'inline', contentType: 'image/jpeg' });
    await logFileAccess(tx, actor, { resourceType: 'evidence_preview', resourceIds: [assetId], jobId, purpose, expiresAt: link.expiresAt });
    return link.url;
  }

  private async urlMinutes(tx: Tx): Promise<number> {
    const v = Number(await readSetting<number>(tx, 'reports.downloadUrlMinutes'));
    return Number.isInteger(v) && v >= 1 && v <= 15 ? v : 5;
  }

  private async logFile(tx: Tx, actor: Actor, row: ReportRow, resourceType: 'report_export' | 'report_preview', action: 'signed_url' | 'preview', purpose: string, expiresAt: Date): Promise<void> {
    const ctx = RequestContext.current();
    await tx.insert(fileAccessLog).values({
      companyId: row.companyId,
      userId: actor.userId,
      membershipId: actor.membershipId ?? null,
      actorType: actor.supportGrantId ? 'support' : 'user',
      resourceType,
      resourceId: row.id,
      jobId: row.jobId,
      action,
      outcome: 'allowed',
      purpose,
      supportGrantId: actor.supportGrantId ?? null,
      signedUrlExpiresAt: expiresAt,
      correlationId: ctx?.requestId ?? null,
      ip: ctx?.ip ?? null,
      userAgent: ctx?.userAgent ?? null,
    });
  }
}

/**
 * BRD p5 restricted mode "blocks new assignments and exports": a suspended or expired company cannot
 * generate or retry evidence packs until it is renewed. Downloading a pack that is already generated and
 * paid for stays allowed (product decision, 20 Dec 2026). The guard only blocks routes whose every usable
 * permission is restricted, and retry is also open to reports.download, so the rule is enforced here.
 */
function assertExportsAllowed(actor: Actor): void {
  if (actor.companyStatus && RESTRICTED_COMPANY_STATUSES.has(actor.companyStatus)) {
    throw new ForbiddenError(
      `Your company account is ${actor.companyStatus}. New assignments, payments and exports are paused until it is renewed.`,
      'COMPANY_RESTRICTED',
    );
  }
}
