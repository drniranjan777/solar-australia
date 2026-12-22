import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { scopeOf } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { buildCsv, type CsvColumn } from '../../common/http/csv';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { OutboxService, type OutboxEvent } from '../../core/outbox/outbox.service';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import { evidenceAssets, evidenceExportItems, evidenceExports } from '../../database/schema';
import { AccessLogService } from '../audit/access-log.service';
import { readSetting } from '../checklists/checklist-support';
import { JobsService } from '../jobs/jobs.service';
import type { CreateExportDto } from './dto/evidence.dto';
import type { ExportResponse, SignedUrlResponse } from './dto/evidence.response';
import { companyTimezone, EVIDENCE_TOPICS, logFileAccess, previewTtlSeconds } from './evidence-support';
import { buildZip, extensionFor, type ZipEntry } from './media';

type ExportRow = typeof evidenceExports.$inferSelect;
type AssetRow = typeof evidenceAssets.$inferSelect;

/** Technical ceiling of one archive (ZIP32 and worker memory), not a business rule. */
const MAX_ARCHIVE_BYTES = 1024 * 1024 * 1024;

function view(row: ExportRow): ExportResponse {
  return {
    exportId: row.id,
    status: row.status,
    assetCount: row.assetCount,
    includeMetadata: row.includeMetadata,
    byteSize: row.byteSize ?? null,
    sha256: row.sha256 ?? null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    failureReason: row.failureReason ?? null,
    downloadCount: row.downloadCount,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * C13 "Export originals": an archive of the selected originals (unchanged bytes, named by reference)
 * plus metadata.csv, built by the outbox worker, kept for evidence.exportTtlHours and downloaded through
 * a logged signed link. Requires evidence.view_original (BRD p13 restricted originals).
 */
@Injectable()
export class EvidenceExportsService implements OnModuleInit {
  private readonly logger = new Logger(EvidenceExportsService.name);

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly notifier: NotifierService,
    private readonly storage: StorageService,
    private readonly jobs: JobsService,
    private readonly accessLog: AccessLogService,
  ) {}

  onModuleInit(): void {
    this.outbox.register<{ exportId: string }>(EVIDENCE_TOPICS.exportBuild, (e) => this.build(e));
  }

  private async assertOriginalAccess(tx: Tx, actor: Actor, jobId: string): Promise<void> {
    const scope = scopeOf(actor, 'evidence.view_original');
    const ok =
      scope === 'company' ||
      (scope === 'assigned' && !!firstRow(await tx.execute(sql`select 1 from job_team where job_id = ${jobId} and user_id = ${actor.userId} and status <> 'removed' limit 1`)));
    if (!ok) throw new ForbiddenError('You don’t have permission to export original evidence.');
  }

  async create(actor: Actor, jobId: string, dto: CreateExportDto, idempotencyKey?: string): Promise<ExportResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      await this.assertOriginalAccess(tx, actor, job.id);
      const assets = await tx.select({ id: evidenceAssets.id }).from(evidenceAssets).where(and(eq(evidenceAssets.jobId, job.id), inArray(evidenceAssets.id, dto.assetIds)));
      if (assets.length !== dto.assetIds.length) throw new NotFoundError('evidence', 'Some of the selected evidence was not found on this job.');
      const [row] = await tx
        .insert(evidenceExports)
        .values({ companyId: job.companyId, jobId: job.id, requestedBy: actor.userId, idempotencyKey: idempotencyKey ?? null, includeMetadata: dto.includeMetadata ?? true, assetCount: assets.length, status: 'queued' })
        .returning();
      await tx.insert(evidenceExportItems).values(assets.map((a) => ({ companyId: job.companyId, exportId: row!.id, assetId: a.id })));
      await this.outbox.enqueue(EVIDENCE_TOPICS.exportBuild, { exportId: row!.id }, { dedupeKey: `evidence.export:${row!.id}`, companyId: job.companyId, maxAttempts: 3 }, tx);
      await this.audit.record(
        { action: 'evidence.export_requested', entityType: 'evidence_export', entityId: row!.id, jobId: job.id, summary: `Requested an originals export of ${assets.length} items for ${job.jobNumber}`, after: { assetCount: assets.length } },
        tx,
      );
      return view(row!);
    });
  }

  async list(actor: Actor, jobId: string): Promise<{ items: ExportResponse[] }> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      await this.assertOriginalAccess(tx, actor, job.id);
      const rows = await tx.select().from(evidenceExports).where(eq(evidenceExports.jobId, job.id)).orderBy(desc(evidenceExports.createdAt)).limit(20);
      return { items: rows.map(view) };
    });
  }

  async get(actor: Actor, jobId: string, exportId: string): Promise<ExportResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      await this.assertOriginalAccess(tx, actor, job.id);
      const [row] = await tx.select().from(evidenceExports).where(and(eq(evidenceExports.id, exportId), eq(evidenceExports.jobId, job.id)));
      if (!row) throw new NotFoundError('export', 'Export not found.');
      return view(row);
    });
  }

  async file(actor: Actor, jobId: string, exportId: string): Promise<SignedUrlResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      await this.assertOriginalAccess(tx, actor, job.id);
      const [row] = await tx.select().from(evidenceExports).where(and(eq(evidenceExports.id, exportId), eq(evidenceExports.jobId, job.id))).for('update');
      if (!row) throw new NotFoundError('export', 'Export not found.');
      if (row.status === 'ready' && row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
        await tx.update(evidenceExports).set({ status: 'expired', updatedAt: new Date() }).where(eq(evidenceExports.id, row.id));
        throw new BusinessRuleError('EXPORT_EXPIRED', 'This export has expired. Request a new one.');
      }
      if (row.status !== 'ready') throw new BusinessRuleError(row.status === 'expired' ? 'EXPORT_EXPIRED' : 'EXPORT_NOT_READY', row.status === 'expired' ? 'This export has expired. Request a new one.' : 'The export is still being prepared.');
      StorageService.assertTenantKey(job.companyId, row.storageKey!);
      const link = await this.storage.signedDownloadUrl(row.storageKey!, { expiresInSeconds: await previewTtlSeconds(tx), filename: `${job.jobNumber}-originals.zip`, disposition: 'attachment', contentType: 'application/zip' });
      await tx.update(evidenceExports).set({ downloadCount: row.downloadCount + 1, lastDownloadedAt: new Date(), updatedAt: new Date() }).where(eq(evidenceExports.id, row.id));
      await logFileAccess(tx, actor, { resourceType: 'evidence_export', resourceIds: [row.id], jobId: job.id, purpose: 'originals_export', expiresAt: link.expiresAt });
      // BRD p14 (location access log): the originals keep their EXIF GPS and metadata.csv carries the capture
      // coordinates and the distance to the site pin. Recorded as a list read of the exported evidence items.
      await this.accessLog.record(
        {
          subjectType: 'evidence_asset',
          itemCount: row.assetCount,
          dataKinds: row.includeMetadata ? ['coordinates', 'distance'] : ['coordinates'],
          purpose: 'originals_export',
          jobId: job.id,
          endpoint: 'GET /jobs/:jobId/evidence/exports/:exportId/file',
        },
        tx,
      );
      return { url: link.url, expiresAt: link.expiresAt.toISOString(), variant: 'export' };
    });
  }

  /** Outbox worker: builds and stores the archive, then tells the requester. */
  async build(event: OutboxEvent<{ exportId: string }>): Promise<void> {
    const companyId = event.companyId;
    if (!companyId) return;
    const prepared = await this.db.tenantTx(companyId, async (tx) => {
      const [row] = await tx.select().from(evidenceExports).where(eq(evidenceExports.id, event.payload.exportId)).for('update');
      if (!row || (row.status !== 'queued' && row.status !== 'building')) return null;
      await tx.update(evidenceExports).set({ status: 'building', startedAt: row.startedAt ?? new Date(), updatedAt: new Date() }).where(eq(evidenceExports.id, row.id));
      const assets = await tx
        .select()
        .from(evidenceAssets)
        .innerJoin(evidenceExportItems, eq(evidenceExportItems.assetId, evidenceAssets.id))
        .where(eq(evidenceExportItems.exportId, row.id))
        .orderBy(evidenceAssets.reference);
      const job = firstRow<{ job_number: string }>(await tx.execute(sql`select job_number from jobs where id = ${row.jobId}`));
      return { row, assets: assets.map((a) => a.evidence_assets), jobNumber: job?.job_number ?? 'job', tz: await companyTimezone(tx, companyId) };
    });
    if (!prepared) return;
    const { row, assets, jobNumber, tz } = prepared;
    const fail = async (code: string, message: string) => {
      await this.db.tenantTx(companyId, (tx) =>
        tx.update(evidenceExports).set({ status: 'failed', failedAt: new Date(), errorCode: code, failureReason: message.slice(0, 500), updatedAt: new Date() }).where(eq(evidenceExports.id, row.id)),
      );
    };
    const total = assets.reduce((n, a) => n + Number(a.byteSize), 0);
    if (total > MAX_ARCHIVE_BYTES) {
      await fail('TOO_LARGE', 'The selected originals are too large for one archive. Export fewer items at a time.');
      return;
    }
    try {
      const entries: ZipEntry[] = [];
      for (const a of assets) {
        const bytes = await this.storage.getBuffer(a.storageKey);
        const sha = createHash('sha256').update(bytes).digest('hex');
        // An original whose stored bytes no longer hash to the recorded value is never exported silently.
        if (sha !== a.sha256) {
          await fail('INTEGRITY_MISMATCH', `${a.reference} no longer matches its recorded checksum.`);
          return;
        }
        entries.push({ name: `originals/${a.reference}.${extensionFor(a.contentType)}`, data: bytes, modifiedAt: a.serverReceivedAt });
      }
      if (row.includeMetadata) entries.push({ name: 'metadata.csv', data: Buffer.from(buildCsv(METADATA_COLUMNS, assets, tz), 'utf8'), compress: true });
      const zip = buildZip(entries);
      const key = StorageService.companyKey(companyId, 'evidence-exports', row.jobId, `${row.id}.zip`);
      const stored = await this.storage.put(key, zip, { contentType: 'application/zip', metadata: { exportId: row.id } });
      const ttlHours = Number(await this.db.tenantTx(companyId, (tx) => readSetting<number>(tx, 'evidence.exportTtlHours'))) || 72;
      const now = new Date();
      await this.db.tenantTx(companyId, async (tx) => {
        await tx
          .update(evidenceExports)
          .set({ status: 'ready', storageKey: key, sha256: stored.sha256, byteSize: stored.size, completedAt: now, expiresAt: new Date(now.getTime() + ttlHours * 3600_000), updatedAt: now })
          .where(eq(evidenceExports.id, row.id));
        await this.notifier.notify(
          {
            userIds: [row.requestedBy],
            companyId,
            type: 'evidence.export_ready',
            title: 'Originals export ready',
            body: `The originals export for ${jobNumber} (${row.assetCount} items) is ready to download for ${ttlHours} hours.`,
            link: `/jobs/${row.jobId}/photos`,
            entityType: 'evidence_export',
            entityId: row.id,
            jobId: row.jobId,
          },
          tx,
        );
      });
    } catch (err) {
      this.logger.error(`Evidence export ${row.id} failed: ${(err as Error).message}`);
      if (event.attempts >= event.maxAttempts) await fail('BUILD_FAILED', 'The archive could not be built. Request the export again.');
      throw err;
    }
  }
}

const METADATA_COLUMNS: CsvColumn<AssetRow>[] = [
  { header: 'Reference', value: (a) => a.reference },
  { header: 'File', value: (a) => `originals/${a.reference}.${extensionFor(a.contentType)}` },
  { header: 'Kind', value: (a) => a.kind },
  { header: 'Slot', value: (a) => a.slotNo, format: 'integer' },
  { header: 'Capture method', value: (a) => a.captureSource },
  { header: 'Device capture time (as reported)', value: (a) => a.deviceLocalTime },
  { header: 'Device capture time (UTC)', value: (a) => a.deviceCapturedAt.toISOString() },
  { header: 'Server received', value: (a) => a.serverReceivedAt, format: 'datetime' },
  { header: 'Latitude', value: (a) => a.latitude, format: 'number' },
  { header: 'Longitude', value: (a) => a.longitude, format: 'number' },
  { header: 'Accuracy (m)', value: (a) => a.accuracyM, format: 'number' },
  { header: 'Distance to site pin (m)', value: (a) => a.distanceM, format: 'number' },
  { header: 'Site radius (m)', value: (a) => a.radiusPolicyM, format: 'integer' },
  { header: 'Location result', value: (a) => a.locationStatus },
  { header: 'Review status', value: (a) => a.reviewStatus },
  { header: 'SHA-256 (server)', value: (a) => a.sha256 },
  { header: 'SHA-256 (device)', value: (a) => a.deviceSha256 },
];
