import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { OutboxService, type OutboxEvent } from '../../core/outbox/outbox.service';
import { manifestSha256, PDF_RENDERER_VERSION, PdfService } from '../../core/pdf';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { RESTRICTED_COMPANY_STATUSES } from '../../common/auth/permissions';
import { affectedRows, firstRow, rowsOf } from '../../database/rows';
import { jobs, jobStateHistory, reportExports } from '../../database/schema';
import { AccessLogService } from '../audit/access-log.service';
import { BillingGateService, type BillingSettledEvent } from '../billing/billing-gate.service';
import { readSetting } from '../plans/plan-settings';
import { ReadinessService } from '../review/readiness.service';
import { loadPackData, loadPackJob, type PackData, type PackJob } from './pack-data';
import { buildContents, buildCover, buildSections, locatedRecordCount, packManifest, packSpec } from './pack-document';

/** Outbox topic: renders one evidence pack (payload { reportId }). */
export const PACK_GENERATE_TOPIC = 'reports.pack.generate';

/** Billing event statuses that unlock an export (charge once; a refund locks it again). */
export const EXPORT_SETTLED = ['paid', 'covered', 'partially_refunded'] as const;

type ReportRow = typeof reportExports.$inferSelect;
type JobRow = typeof jobs.$inferSelect;

/** Readiness fields frozen into a pack. */
export function packReadiness(r: Awaited<ReturnType<ReadinessService['compute']>>): PackData['readiness'] {
  return {
    serialCounts: r.serialCounts,
    signatures: r.signatures,
    certificates: r.certificates,
    installerName: r.installerName,
    pendingEvidenceTasks: r.pendingEvidenceTasks,
    estimateStatus: r.estimateStatus,
    estimateExampleOnly: r.estimateExampleOnly,
  };
}

export async function maxGenerationAttempts(tx: Tx): Promise<number> {
  const v = Number(await readSetting<number>(tx, 'reports.generationMaxAttempts'));
  return Number.isInteger(v) && v >= 1 && v <= 10 ? v : 3;
}

/** Material change that took the job past a pack's revision (for superseded_by_material_change_id). */
async function materialChangeAfter(tx: Tx, jobId: string, jobVersion: number): Promise<string | null> {
  const row = firstRow<{ id: string }>(
    await tx.execute(sql`select id from job_material_changes where job_id = ${jobId} and from_version >= ${jobVersion} order by created_at, id limit 1`),
  );
  return row?.id ?? null;
}

/**
 * Evidence pack generation (MODULES row 30; BRD p10 "Generate one versioned pack and log download",
 * p12 "charge once", T10, T11). A pack is queued when billing settles the export of an approved
 * revision (BillingGateService settled hook, in the settling transaction) or on request, and rendered
 * by the outbox worker with PdfService from the approved, immutable records of that revision. A ready
 * pack stores its SHA-256 and manifest hash, moves the job approved → exported and supersedes earlier
 * packs; retries reuse the row and the billing event and never charge again.
 */
@Injectable()
export class PackGenerationService implements OnModuleInit {
  private readonly logger = new Logger(PackGenerationService.name);

  constructor(
    private readonly db: DbService,
    private readonly outbox: OutboxService,
    private readonly pdf: PdfService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly accessLog: AccessLogService,
    private readonly readiness: ReadinessService,
    private readonly billingGate: BillingGateService,
  ) {}

  onModuleInit(): void {
    this.outbox.register<{ reportId: string }>(PACK_GENERATE_TOPIC, (e) => this.run(e));
    this.billingGate.registerSettledListener((e) => this.onSettled(e));
  }

  /**
   * Billing settled the export of a revision: queue its pack in the same transaction. A savepoint keeps a
   * failure here from ever rolling back the payment settlement; the pack can then be generated on request.
   */
  private async onSettled(e: BillingSettledEvent): Promise<void> {
    // BRD p5: a payment that settles while the company is restricted does not export; the pack is
    // generated on request once the company is renewed (POST /jobs/:jobId/reports/generate).
    const company = firstRow<{ status: string }>(await e.tx.execute(sql`select status from companies where id = ${e.companyId}`));
    if (company && RESTRICTED_COMPANY_STATUSES.has(company.status)) {
      this.logger.log(`Pack of job ${e.jobId} v${e.jobVersion} not queued: company ${e.companyId} is ${company.status}.`);
      return;
    }
    try {
      await e.tx.transaction(async (sp) => {
        await this.queue(sp as unknown as Tx, { companyId: e.companyId, jobId: e.jobId, jobVersion: e.jobVersion, billingEventId: e.billingEventId, requestedBy: null });
      });
    } catch (err) {
      this.logger.error(`Could not queue the evidence pack of job ${e.jobId} v${e.jobVersion}: ${(err as Error).message}`);
    }
  }

  /**
   * Queues the final pack of a settled revision (idempotent: the live pack of the revision is reused).
   * Returns the pack row.
   */
  async queue(
    tx: Tx,
    input: { companyId: string; jobId: string; jobVersion: number; billingEventId: string; requestedBy: string | null; idempotencyKey?: string | null },
  ): Promise<ReportRow> {
    const [existing] = await tx
      .select()
      .from(reportExports)
      .where(
        and(
          eq(reportExports.companyId, input.companyId),
          eq(reportExports.jobId, input.jobId),
          eq(reportExports.jobVersion, input.jobVersion),
          eq(reportExports.kind, 'evidence_pack'),
          sql`${reportExports.status} <> 'superseded'`,
        ),
      )
      .limit(1);
    if (existing) return existing;
    const job = await loadPackJob(tx, input.companyId, input.jobId);
    if (!job) throw new Error('Job not found for pack generation');
    if (job.approvedMaterialVersion !== input.jobVersion || !job.approvedAt || !job.approvedBy) {
      throw new Error(`Job ${job.jobNumber} has no approval for revision v${input.jobVersion}`);
    }
    const id = randomUUID();
    const now = new Date();
    await tx.insert(reportExports).values({
      id,
      companyId: input.companyId,
      jobId: input.jobId,
      jobVersion: input.jobVersion,
      versionNo: input.jobVersion,
      kind: 'evidence_pack',
      status: 'queued',
      isDraft: false,
      billingEventId: input.billingEventId,
      approvedReviewerId: job.approvedBy,
      approvedAt: new Date(job.approvedAt),
      requestedBy: input.requestedBy,
      requestedAt: now,
      idempotencyKey: input.idempotencyKey ?? null,
    });
    await this.enqueue(tx, input.companyId, id, 0);
    await this.audit.record(
      {
        action: 'report.queued',
        entityType: 'report_export',
        entityId: id,
        companyId: input.companyId,
        jobId: input.jobId,
        module: 'reports',
        referenceDisplay: job.jobNumber,
        summary: `Evidence pack v${input.jobVersion} of ${job.jobNumber} queued for generation.`,
        after: { version: input.jobVersion, billingEventId: input.billingEventId },
      },
      tx,
    );
    const [row] = await tx.select().from(reportExports).where(eq(reportExports.id, id));
    return row!;
  }

  /** Puts a failed pack back in the queue (same row, same billing event, no charge). */
  async requeue(tx: Tx, row: ReportRow, requestedBy: string | null): Promise<void> {
    await tx
      .update(reportExports)
      .set({ status: 'queued', failedAt: null, errorCode: null, error: null, updatedAt: new Date() })
      .where(and(eq(reportExports.id, row.id), eq(reportExports.status, 'failed')));
    await this.enqueue(tx, row.companyId, row.id, row.attempts);
    await this.audit.record(
      {
        action: 'report.retried',
        entityType: 'report_export',
        entityId: row.id,
        companyId: row.companyId,
        jobId: row.jobId,
        module: 'reports',
        summary: `Retried generation of evidence pack v${row.versionNo} (same paid event, no new charge).`,
        after: { billingEventId: row.billingEventId, requestedBy },
      },
      tx,
    );
  }

  private async enqueue(tx: Tx, companyId: string, reportId: string, round: number): Promise<void> {
    const maxAttempts = await maxGenerationAttempts(tx);
    await this.outbox.enqueue(PACK_GENERATE_TOPIC, { reportId }, { companyId, dedupeKey: `report-pack:${reportId}:${round}`, maxAttempts }, tx);
  }

  /**
   * Earlier packs of a job whose revision is no longer current become superseded (T11: they stay
   * downloadable). Called when a newer pack is ready and when a changed job is billed again.
   */
  async supersedeStale(tx: Tx, job: Pick<PackJob, 'id' | 'companyId' | 'materialVersion'>, byReportId: string | null): Promise<number> {
    const stale = await tx
      .select()
      .from(reportExports)
      .where(
        and(
          eq(reportExports.companyId, job.companyId),
          eq(reportExports.jobId, job.id),
          eq(reportExports.kind, 'evidence_pack'),
          sql`${reportExports.jobVersion} < ${job.materialVersion}`,
          byReportId ? sql`${reportExports.id} <> ${byReportId}` : sql`true`,
        ),
      );
    const now = new Date();
    let changed = 0;
    for (const row of stale) {
      if (row.status !== 'superseded') {
        await tx
          .update(reportExports)
          .set({
            status: 'superseded',
            supersededAt: now,
            supersededReason: byReportId ? 'Replaced by a newer pack after a material change.' : 'The job changed after this pack (material edit).',
            supersededByReportId: byReportId,
            supersededByMaterialChangeId: await materialChangeAfter(tx, job.id, row.jobVersion),
            updatedAt: now,
          })
          .where(eq(reportExports.id, row.id));
        changed++;
      } else if (byReportId && !row.supersededByReportId) {
        await tx.update(reportExports).set({ supersededByReportId: byReportId, updatedAt: now }).where(eq(reportExports.id, row.id));
      }
    }
    return changed;
  }

  // ------------------------------------------------------------------ worker

  /** Outbox handler (tenant scope of the pack's company). */
  async run(event: OutboxEvent<{ reportId: string }>): Promise<void> {
    const companyId = event.companyId;
    const reportId = event.payload.reportId;
    if (!companyId || !reportId) return;
    const prepared = await this.db.tenantTx(companyId, (tx) => this.prepare(tx, companyId, reportId));
    if (!prepared) return;
    const { row, data, manifestHash } = prepared;
    try {
      const key = StorageService.companyKey(companyId, 'reports', row.jobId, `${data.job.jobNumber}-pack-v${row.versionNo}-${manifestHash.slice(0, 16)}.pdf`);
      const stored = await this.pdf.renderToStorage(packSpec(data, { kind: 'evidence_pack', versionNo: row.versionNo, revision: row.jobVersion, createdAt: row.requestedAt }), key, {
        companyId,
        onImageError: 'error',
        metadata: { reportId: row.id, manifest: manifestHash },
      });
      await this.db.tenantTx(companyId, (tx) => this.complete(tx, row, data, manifestHash, stored));
    } catch (err) {
      const code = errorCode(err);
      const final = event.attempts >= event.maxAttempts;
      const message = redact((err as Error).message ?? String(err));
      await this.db.tenantTx(companyId, async (tx) => {
        const now = new Date();
        await tx
          .update(reportExports)
          .set(final ? { status: 'failed', failedAt: now, errorCode: code, error: message, updatedAt: now } : { status: 'queued', errorCode: code, error: message, updatedAt: now })
          .where(and(eq(reportExports.id, row.id), eq(reportExports.status, 'generating')));
        if (final) {
          await this.audit.record(
            {
              action: 'report.generation_failed',
              entityType: 'report_export',
              entityId: row.id,
              companyId,
              jobId: row.jobId,
              module: 'reports',
              referenceDisplay: data.job.jobNumber,
              summary: `Evidence pack v${row.versionNo} of ${data.job.jobNumber} could not be generated (${code}). The payment is recorded; retry uses the same event.`,
              after: { errorCode: code, attempts: event.attempts },
            },
            tx,
          );
          const userIds = [row.requestedBy, await this.eventCreator(tx, row.billingEventId)].filter((x): x is string => !!x);
          await this.notifier.notify(
            {
              userIds,
              companyId,
              type: 'report.generation_failed',
              title: `Pack generation failed • ${data.job.jobNumber}`,
              body: `Evidence pack v${row.versionNo} could not be generated. Your payment is recorded; retry from the report.`,
              severity: 'warning',
              link: `/jobs/${row.jobId}/report`,
              entityType: 'job',
              entityId: row.jobId,
              jobId: row.jobId,
            },
            tx,
          );
        }
      });
      if (final) {
        this.logger.error(`Evidence pack ${row.id} failed after ${event.attempts} attempts: ${message}`);
        return;
      }
      throw err;
    }
  }

  private async prepare(tx: Tx, companyId: string, reportId: string): Promise<{ row: ReportRow; data: PackData; manifestHash: string } | null> {
    const [row] = await tx
      .select()
      .from(reportExports)
      .where(and(eq(reportExports.id, reportId), eq(reportExports.companyId, companyId), eq(reportExports.kind, 'evidence_pack')))
      .for('update');
    if (!row || row.status === 'ready' || row.status === 'superseded' || row.status === 'failed') return null;
    const [jobRow] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.id, row.jobId), eq(jobs.companyId, companyId)))
      .for('update');
    const job = await loadPackJob(tx, companyId, row.jobId);
    if (!jobRow || !job) return null;
    const now = new Date();
    // Never print another revision's data: a job changed before generation supersedes this pack.
    if (job.materialVersion !== row.jobVersion || job.approvedMaterialVersion !== row.jobVersion || !['approved', 'exported'].includes(job.status)) {
      await tx
        .update(reportExports)
        .set({
          status: 'superseded',
          supersededAt: now,
          supersededReason: 'The job changed before the pack was generated.',
          supersededByMaterialChangeId: await materialChangeAfter(tx, job.id, row.jobVersion),
          updatedAt: now,
        })
        .where(eq(reportExports.id, row.id));
      await this.audit.record(
        {
          action: 'report.superseded',
          entityType: 'report_export',
          entityId: row.id,
          companyId,
          jobId: row.jobId,
          module: 'reports',
          referenceDisplay: job.jobNumber,
          summary: `Evidence pack v${row.versionNo} of ${job.jobNumber} was not generated: the job changed first.`,
        },
        tx,
      );
      return null;
    }
    const settled = firstRow<{ status: string }>(
      await tx.execute(sql`select status from billing_events where id = ${row.billingEventId} and company_id = ${companyId} and job_id = ${row.jobId} and job_version = ${row.jobVersion}`),
    );
    if (!settled || !(EXPORT_SETTLED as readonly string[]).includes(settled.status)) {
      await tx
        .update(reportExports)
        .set({ status: 'failed', failedAt: now, errorCode: 'EXPORT_NOT_SETTLED', error: 'The export fee for this revision is not settled.', updatedAt: now })
        .where(eq(reportExports.id, row.id));
      return null;
    }
    const readiness = await this.readiness.compute(tx, jobRow as JobRow);
    const data = await loadPackData(tx, job, row.jobVersion, packReadiness(readiness));
    const manifestHash = manifestSha256(packManifest(data, { kind: 'evidence_pack', versionNo: row.versionNo, revision: row.jobVersion }));
    await tx
      .update(reportExports)
      .set({ status: 'generating', attempts: sql`${reportExports.attempts} + 1`, startedAt: now, updatedAt: now })
      .where(eq(reportExports.id, row.id));
    return { row, data, manifestHash };
  }

  private async complete(
    tx: Tx,
    row: ReportRow,
    data: PackData,
    manifestHash: string,
    stored: { key: string; sha256: string; byteSize: number; pageCount: number },
  ): Promise<void> {
    const now = new Date();
    const updated = await tx
      .update(reportExports)
      .set({
        status: 'ready',
        storageKey: stored.key,
        sha256: stored.sha256,
        manifestSha256: manifestHash,
        byteSize: stored.byteSize,
        pageCount: stored.pageCount,
        generatedAt: now,
        generatorVersion: PDF_RENDERER_VERSION,
        cover: buildCover(data),
        sections: buildSections(),
        contents: buildContents(data),
        estimateId: data.estimate?.id ?? null,
        ruleVersionIds: data.estimate?.ruleVersionIds ?? [],
        errorCode: null,
        error: null,
        updatedAt: now,
      })
      .where(and(eq(reportExports.id, row.id), eq(reportExports.status, 'generating')));
    if (affectedRows(updated) === 0) return; // superseded while rendering
    await this.supersedeStale(tx, { id: row.jobId, companyId: row.companyId, materialVersion: row.jobVersion }, row.id);

    // Approved → Exported (BRD p10). The status trigger checks the transition.
    const exportedBy = row.requestedBy ?? (await this.eventCreator(tx, row.billingEventId));
    const moved = rowsOf<{ id: string }>(
      await tx.execute(sql`update jobs set status = 'exported', exported_at = ${now}, exported_by = ${exportedBy}, updated_at = ${now}, row_version = row_version + 1
        where id = ${row.jobId} and company_id = ${row.companyId} and status = 'approved' and approved_material_version = ${row.jobVersion}
          and material_version = ${row.jobVersion} returning id`),
    );
    if (moved.length) {
      await tx.insert(jobStateHistory).values({
        companyId: row.companyId,
        jobId: row.jobId,
        fromStatus: 'approved',
        toStatus: 'exported',
        materialVersion: row.jobVersion,
        reasonCode: 'exported',
        reason: `Evidence pack v${row.versionNo} generated`,
        actorType: 'system',
      });
      await this.audit.record(
        {
          action: 'job.exported',
          entityType: 'job',
          entityId: row.jobId,
          companyId: row.companyId,
          jobId: row.jobId,
          module: 'reports',
          referenceDisplay: data.job.jobNumber,
          summary: `${data.job.jobNumber} version v${row.jobVersion} exported (evidence pack v${row.versionNo}).`,
          before: { status: 'approved' },
          after: { status: 'exported' },
        },
        tx,
      );
    }
    // The pack prints evidence coordinates and distances (BRD p14).
    if (locatedRecordCount(data) > 0) {
      await this.accessLog.record(
        {
          subjectType: 'job',
          subjectId: row.jobId,
          jobId: row.jobId,
          companyId: row.companyId,
          dataKinds: ['coordinates', 'distance'],
          purpose: 'evidence_pack_generation',
          endpoint: `outbox ${PACK_GENERATE_TOPIC}`,
        },
        tx,
      );
    }
    await this.audit.record(
      {
        action: 'report.generated',
        entityType: 'report_export',
        entityId: row.id,
        companyId: row.companyId,
        jobId: row.jobId,
        module: 'reports',
        referenceDisplay: data.job.jobNumber,
        summary: `Evidence pack v${row.versionNo} of ${data.job.jobNumber} generated (${stored.pageCount} pages).`,
        after: { sha256: stored.sha256, manifestSha256: manifestHash, pageCount: stored.pageCount, generator: PDF_RENDERER_VERSION },
      },
      tx,
    );
    const userIds = [row.requestedBy, await this.eventCreator(tx, row.billingEventId)].filter((x): x is string => !!x);
    await this.notifier.notify(
      {
        userIds,
        companyId: row.companyId,
        type: 'report.generated',
        title: `Final pack ready • ${data.job.jobNumber}`,
        body: `Evidence pack v${row.versionNo} is ready to download.`,
        severity: 'success',
        link: `/jobs/${row.jobId}/report/${row.versionNo}`,
        entityType: 'job',
        entityId: row.jobId,
        jobId: row.jobId,
      },
      tx,
    );
  }

  private async eventCreator(tx: Tx, billingEventId: string | null): Promise<string | null> {
    if (!billingEventId) return null;
    const row = firstRow<{ created_by: string | null }>(await tx.execute(sql`select created_by from billing_events where id = ${billingEventId}`));
    return row?.created_by ?? null;
  }
}

function errorCode(err: unknown): string {
  const code = (err as { code?: unknown })?.code;
  if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(code)) return code;
  const message = (err as Error)?.message ?? '';
  if (/image/i.test(message)) return 'IMAGE_UNAVAILABLE';
  if (/storage|ENOENT|NoSuchKey/i.test(message)) return 'STORAGE_ERROR';
  return 'RENDER_FAILED';
}

/** Failure text kept on the row: no storage keys, paths or URLs. */
function redact(message: string): string {
  return message
    .replace(/companies\/[0-9a-f-]{36}\/[^\s'"]*/gi, '[file]')
    .replace(/[A-Za-z]:\\[^\s'"]*/g, '[path]')
    .replace(/\/(?:[\w.-]+\/)+[\w.-]+/g, '[path]')
    .replace(/https?:\/\/\S+/g, '[url]')
    .slice(0, 500);
}
