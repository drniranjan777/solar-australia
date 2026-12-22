import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { type Actor, RequestContext } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { localIsoDate } from '../../common/utils/dates';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { type OutboxEvent, OutboxService } from '../../core/outbox/outbox.service';
import { ReferenceService, tenantCounter } from '../../core/references/reference.service';
import { StorageService } from '../../core/storage/storage.service';
import { type UploadOwner, type UploadPlan, UploadSessionsService, type UploadState } from '../../core/storage/upload-sessions.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { fileAccessLog, jobDocuments, jobTasks, memberships, reviewDecisions, reviewIssues, reviewQueueItems } from '../../database/schema';
import {
  assertFieldSession,
  companyTimezone,
  type DocumentJob,
  documentsLockedReason,
  loadDocumentJob,
  readDocumentSetting,
} from './document-access';
import { CERTIFICATE_REFERENCE_PATTERN, cleanFileName, DOCUMENT_GROUP_LABELS, type DocumentGroup, FIELD_UPLOAD_GROUPS, groupOf, OWN_UPLOAD_MESSAGE, scanDocument } from './document-rules';
import { DocumentsQueryService, type DocumentSqlRow } from './documents-query.service';
import type { OpenDocumentUploadDto, RegisterDocumentDto, RegisterFieldDocumentDto, ReviewDocumentDto } from './dto/documents.dto';
import type { DocumentUploadPlan, FieldDocumentRegistered, JobDocumentDetailResponse, SignedFileLink } from './dto/documents.response';

/** Outbox topic: run the file safety check on a newly registered version. */
export const DOCUMENT_SCAN_TOPIC = 'document.scan';

/** Checklist task a group's documents satisfy (Task matrix DOC-01, DOC-02). */
const GROUP_TASK: Record<DocumentGroup, string> = { coes: 'DOC-01', stc_form: 'DOC-02', other: 'DOC-02' };

interface ScanPayload {
  documentId: string;
}

interface RegisterContext {
  field: boolean;
  clientDocumentId?: string;
  taskId?: string | null;
  title?: string | null;
  replacesDocumentId?: string | null;
}

/**
 * Job documents (company-admin-2 C17, C34; field-app-2 M52; BRD p10 "Documents", p13 file safety):
 * direct uploads through UploadSessionsService, versioned registration in a series with a queued file
 * safety check, the C34 review (group, certificate reference, issue date, submitter, default version,
 * accepted/returned with reason) and logged signed downloads. Solara records and reviews externally
 * issued documents only; it never issues or alters a certificate.
 */
@Injectable()
export class DocumentsService implements OnModuleInit {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly outbox: OutboxService,
    private readonly storage: StorageService,
    private readonly uploads: UploadSessionsService,
    private readonly references: ReferenceService,
    private readonly query: DocumentsQueryService,
  ) {}

  onModuleInit(): void {
    this.outbox.register<ScanPayload>(DOCUMENT_SCAN_TOPIC, (event) => this.scan(event));
  }

  // ------------------------------------------------------------------ uploads

  async openUpload(actor: Actor, jobId: string, dto: OpenDocumentUploadDto, key: string, options: { field?: boolean } = {}): Promise<DocumentUploadPlan> {
    if (options.field) assertFieldSession(actor);
    return this.db.tx(async (tx) => {
      const job = await loadDocumentJob(tx, actor, jobId, 'documents.upload', { field: options.field });
      this.assertUploadable(job, dto.group, !!options.field);
      await this.assertNotDuplicate(tx, job, dto.sha256);
      const plan = await this.uploads.open(tx, this.owner(actor), {
        idempotencyKey: key,
        purpose: 'document',
        contentType: dto.mimeType,
        sizeBytes: dto.sizeBytes,
        sha256: dto.sha256,
        fileName: cleanFileName(dto.fileName),
        jobId: job.id,
        keyParts: ['documents', job.id],
      });
      if (plan.uploadId && !plan.resumed) {
        await this.audit.record(
          {
            action: 'document.upload_started',
            entityType: 'upload_session',
            entityId: plan.uploadId,
            jobId: job.id,
            summary: `Started uploading ${cleanFileName(dto.fileName)} to ${job.jobNumber}`,
            module: 'documents',
            referenceDisplay: job.jobNumber,
          },
          tx,
        );
      }
      return toPlan(plan);
    });
  }

  async resumeUpload(actor: Actor, jobId: string, uploadId: string, options: { field?: boolean } = {}): Promise<DocumentUploadPlan> {
    if (options.field) assertFieldSession(actor);
    return this.db.tx(async (tx) => {
      const job = await loadDocumentJob(tx, actor, jobId, 'documents.upload', { field: options.field });
      const state = await this.uploads.get(tx, this.owner(actor), uploadId);
      if (state.row.jobId !== job.id || state.row.purpose !== 'document') throw new NotFoundError('Upload');
      return toPlan(await this.uploads.resume(tx, this.owner(actor), uploadId));
    });
  }

  // ------------------------------------------------------------------ registration

  /** C17 / C34 upload mode: POST /jobs/:jobId/documents. */
  async register(actor: Actor, jobId: string, dto: RegisterDocumentDto): Promise<JobDocumentDetailResponse> {
    const id = await this.registerVersion(actor, jobId, dto, { field: false, title: dto.title, replacesDocumentId: dto.replacesDocumentId });
    return this.query.detail(actor, jobId, id);
  }

  /** M52 step 3: POST /field/jobs/:jobId/documents (offline replay returns the same document). */
  async registerField(actor: Actor, jobId: string, dto: RegisterFieldDocumentDto): Promise<FieldDocumentRegistered> {
    assertFieldSession(actor);
    const id = await this.registerVersion(actor, jobId, dto, { field: true, clientDocumentId: dto.clientDocumentId, taskId: dto.taskId });
    return this.db.tx(async (tx) => {
      const row = firstRow<{ id: string; file_name: string; version_no: number; scan_status: string; review_status: string; uploaded_at: Date; reviewer: string | null }>(
        await tx.execute(sql`
          select d.id, d.file_name, d.version_no, d.scan_status, d.review_status, d.uploaded_at,
            nullif(btrim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')), '') as reviewer
          from job_documents d join jobs j on j.id = d.job_id
          left join memberships m on m.id = j.reviewer_membership_id left join users u on u.id = m.user_id
          where d.id = ${id}`),
      )!;
      return {
        documentId: row.id,
        fileName: row.file_name,
        versionLabel: `v${row.version_no}`,
        scanStatus: row.scan_status,
        reviewStatus: row.review_status,
        reviewer: row.reviewer ? { name: row.reviewer } : null,
        uploadedAt: new Date(row.uploaded_at).toISOString(),
      };
    });
  }

  private async registerVersion(actor: Actor, jobId: string, dto: RegisterDocumentDto | RegisterFieldDocumentDto, ctx: RegisterContext): Promise<string> {
    const owner = this.owner(actor);
    const outcome: { failed: UploadState | null } = { failed: null };
    const id = await this.db.tx(async (tx) => {
      const job = await loadDocumentJob(tx, actor, jobId, 'documents.upload', { field: ctx.field, lock: true });
      if (ctx.clientDocumentId) {
        const [existing] = await tx
          .select({ id: jobDocuments.id, jobId: jobDocuments.jobId })
          .from(jobDocuments)
          .where(and(eq(jobDocuments.companyId, job.companyId), eq(jobDocuments.clientDocumentId, ctx.clientDocumentId)))
          .limit(1);
        if (existing) {
          if (existing.jobId !== job.id) throw new ConflictError('IDEMPOTENCY_KEY_REUSED', 'This document id was already used for another job.');
          return existing.id;
        }
      }
      this.assertUploadable(job, dto.group, ctx.field);
      const fields = this.validateMetadata(actor, dto.group, dto.certificateReference ?? null, dto.issueDate ?? null);

      const session = await this.uploads.get(tx, owner, dto.uploadId);
      if (session.row.jobId !== job.id || session.row.purpose !== 'document') throw new NotFoundError('Upload');
      if (session.resultId) throw new ConflictError('UPLOAD_ALREADY_USED', 'This file is already attached to a document.');
      const state = await this.uploads.complete(tx, owner, dto.uploadId, {
        parts: dto.parts,
        clientAttemptCount: dto.clientAttemptCount,
        clientLastErrorCode: dto.clientLastErrorCode ?? null,
      });
      if (!state.verified) {
        // Keep the failed session (support sees the reason); the 422 is thrown after commit.
        outcome.failed = state;
        return null;
      }
      await this.assertNotDuplicate(tx, job, state.sha256);

      const series = await this.seriesFor(tx, job, dto.group, ctx.replacesDocumentId ?? null);
      const task = await this.taskFor(tx, job, dto.group, ctx.taskId ?? null);
      const fileName = cleanFileName(session.row.fileName ?? 'document');
      const newId = randomUUID();
      const now = new Date();
      await tx.insert(jobDocuments).values({
        id: newId,
        companyId: job.companyId,
        jobId: job.id,
        seriesId: series?.seriesId ?? newId,
        docType: dto.group,
        title: (ctx.title?.trim() || fileName).slice(0, 120),
        issuerReference: fields.certificateReference,
        issueDate: fields.issueDate,
        versionNo: series ? series.latestVersion + 1 : 1,
        supersedesDocumentId: series?.latestId ?? null,
        storageKey: state.storageKey!,
        fileName,
        contentType: state.detectedContentType ?? state.contentType,
        byteSize: state.sizeBytes,
        sha256: state.sha256,
        hashVerifiedAt: now,
        source: ctx.field ? 'app' : 'web',
        clientDocumentId: ctx.clientDocumentId ?? null,
        deviceId: ctx.field ? (actor.deviceId ?? null) : null,
        jobTaskId: task?.id ?? null,
        uploadedBy: actor.userId,
        submittedByUserId: actor.userId,
        scanStatus: 'pending',
      });
      await this.uploads.consume(tx, owner, dto.uploadId, newId);

      await tx
        .insert(reviewQueueItems)
        .values({
          companyId: job.companyId,
          jobId: job.id,
          itemType: 'document_review',
          sourceType: 'document',
          sourceId: newId,
          blocking: dto.group === 'coes',
          jobTaskId: task?.id ?? null,
          reviewerMembershipId: job.reviewerMembershipId,
          waitingSince: now,
        })
        .onConflictDoNothing();
      if (task && ['not_started', 'in_progress', 'returned'].includes(task.status)) {
        await tx
          .update(jobTasks)
          .set({ status: 'submitted', submittedQuantity: 1, submittedAt: now, lastActivityAt: now, updatedAt: now })
          .where(eq(jobTasks.id, task.id));
      }
      // A returned earlier version of this series is answered by the new upload (correction loop, C44).
      if (series) {
        await tx.execute(sql`
          update review_issues set status = 'resubmitted', resubmitted_document_id = ${newId}, resubmitted_at = ${now}, updated_at = ${now},
            row_version = row_version + 1
          where job_id = ${job.id} and status = 'open' and document_id in (select id from job_documents where series_id = ${series.seriesId})`);
      }
      await this.outbox.enqueue(DOCUMENT_SCAN_TOPIC, { documentId: newId }, { companyId: job.companyId, dedupeKey: `${DOCUMENT_SCAN_TOPIC}:${newId}` }, tx);
      await this.audit.record(
        {
          action: 'document.uploaded',
          entityType: 'job_document',
          entityId: newId,
          jobId: job.id,
          summary: `Uploaded ${fileName} (${DOCUMENT_GROUP_LABELS[dto.group]} v${series ? series.latestVersion + 1 : 1}) to ${job.jobNumber}`,
          after: { group: dto.group, fileName, versionNo: series ? series.latestVersion + 1 : 1, sha256: state.sha256, byteSize: state.sizeBytes, source: ctx.field ? 'app' : 'web' },
          module: 'documents',
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
      const reviewer = job.reviewerMembershipId ? await this.userOfMembership(tx, job.reviewerMembershipId) : null;
      if (reviewer && reviewer !== actor.userId) {
        await this.notifier.notify(
          {
            userIds: [reviewer],
            companyId: job.companyId,
            type: 'document.uploaded',
            title: 'Document to review',
            body: `${fileName} was added to ${job.jobNumber} (${DOCUMENT_GROUP_LABELS[dto.group]}).`,
            link: `/jobs/${job.id}/documents/${newId}`,
            entityType: 'job_document',
            entityId: newId,
            jobId: job.id,
            requiresAction: 'approval',
          },
          tx,
        );
      }
      return newId;
    });
    if (outcome.failed) this.uploads.assertVerified(outcome.failed);
    return id!;
  }

  // ------------------------------------------------------------------ C34 review

  async review(actor: Actor, jobId: string, documentId: string, dto: ReviewDocumentDto): Promise<JobDocumentDetailResponse> {
    return this.db.tx(async (tx) => {
      const job = await loadDocumentJob(tx, actor, jobId, 'documents.review', { lock: true });
      const row = await this.query.documentRow(tx, job, documentId);
      const locked = this.query.lockedReason(job, row);
      if (locked) throw new BusinessRuleError('DOCUMENT_LOCKED', locked);
      if (row.superseded_at) throw new BusinessRuleError('DOCUMENT_SUPERSEDED', 'Superseded versions are read-only.');
      if (row.row_version !== dto.expectedVersion) throw ConflictError.stale('document');
      const scanBlock = this.query.scanBlockedReason(row.scan_status);
      if (scanBlock) throw new BusinessRuleError(row.scan_status === 'pending' ? 'SCAN_PENDING' : 'FILE_BLOCKED', scanBlock);

      const fields = this.validateMetadata(actor, dto.group, dto.certificateReference ?? null, dto.issueDate ?? null);
      const errors: Record<string, string[]> = {};
      const reason = dto.returnReason?.trim() || null;
      if (dto.reviewOutcome === 'returned' && (!reason || reason.length < 10 || reason.length > 500)) {
        errors.returnReason = ['Explain why the document is returned (10–500 characters).'];
      }
      const submitter = await this.validateSubmitter(tx, job, row, dto.submittedBy, errors);
      if (Object.keys(errors).length) throw new ValidationFailedError(errors);
      if (dto.reviewOutcome === 'accepted' && (await this.query.ownUploadBlocked(tx, actor, job, row, submitter.userId))) {
        throw new ForbiddenError(OWN_UPLOAD_MESSAGE, 'OWN_UPLOAD');
      }

      const now = new Date();
      const docType = groupOf(row.doc_type) === dto.group ? row.doc_type : dto.group;
      if (dto.isDefault) {
        // The previous default of the group, and older versions of this series, become superseded.
        await tx.execute(sql`
          update job_documents set is_default = false, superseded_at = ${now}, superseded_by_document_id = ${row.id}, updated_at = ${now},
            row_version = row_version + 1
          where job_id = ${job.id} and id <> ${row.id} and superseded_at is null
            and ((is_default and doc_type = ${docType}) or (series_id = ${row.series_id} and version_no < ${row.version_no}))`);
        await tx.execute(sql`
          update review_queue_items set status = 'resolved', resolved_at = ${now}, resolved_by = ${actor.userId}, updated_at = ${now}
          where job_id = ${job.id} and source_type = 'document' and status = 'open'
            and source_id in (select id from job_documents where job_id = ${job.id} and superseded_by_document_id = ${row.id})`);
      }
      const reviewed = dto.reviewOutcome !== 'pending';
      const before = {
        group: groupOf(row.doc_type),
        certificateReference: row.issuer_reference,
        issueDate: row.issue_date,
        submittedByUserId: row.submitted_by_user_id,
        submittedByExternalName: row.submitted_by_external_name,
        isDefault: row.is_default,
        reviewStatus: row.review_status,
        returnReason: row.return_reason,
      };
      const updated = await tx
        .update(jobDocuments)
        .set({
          docType: docType as typeof jobDocuments.$inferInsert.docType,
          issuerReference: fields.certificateReference,
          issueDate: fields.issueDate,
          submittedByUserId: submitter.userId,
          submittedByExternalName: submitter.externalName,
          isDefault: dto.isDefault,
          madeDefaultAt: dto.isDefault ? (row.is_default ? sql`${jobDocuments.madeDefaultAt}` : now) : null,
          madeDefaultBy: dto.isDefault ? (row.is_default ? sql`${jobDocuments.madeDefaultBy}` : actor.userId) : null,
          reviewStatus: dto.reviewOutcome,
          reviewedBy: reviewed ? actor.userId : null,
          reviewedAt: reviewed ? now : null,
          returnReason: dto.reviewOutcome === 'returned' ? reason : null,
          updatedAt: now,
          rowVersion: sql`${jobDocuments.rowVersion} + 1`,
        })
        .where(and(eq(jobDocuments.id, row.id), eq(jobDocuments.rowVersion, dto.expectedVersion), isNull(jobDocuments.supersededAt)))
        .returning({ id: jobDocuments.id });
      if (!updated.length) throw ConflictError.stale('document');

      const statusChanged = dto.reviewOutcome !== row.review_status;
      const task = await this.taskFor(tx, job, dto.group, row.job_task_id);
      if (reviewed && statusChanged) {
        await tx.insert(reviewDecisions).values({
          companyId: job.companyId,
          jobId: job.id,
          targetType: 'document',
          documentId: row.id,
          jobTaskId: task?.id ?? null,
          decision: dto.reviewOutcome === 'accepted' ? 'accept' : 'return',
          reasonCode: dto.reviewOutcome === 'returned' ? 'document_incorrect' : null,
          reason: dto.reviewOutcome === 'returned' ? reason : null,
          reviewerId: actor.userId,
          reviewerMembershipId: actor.membershipId ?? null,
          previousStatus: row.review_status,
          resultingStatus: dto.reviewOutcome,
          selfReview: row.uploaded_by === actor.userId,
          jobVersion: job.materialVersion,
        });
      }
      if (reviewed) {
        await tx
          .update(reviewQueueItems)
          .set({ status: 'resolved', resolvedAt: now, resolvedBy: actor.userId, updatedAt: now })
          .where(and(eq(reviewQueueItems.sourceType, 'document'), eq(reviewQueueItems.sourceId, row.id), eq(reviewQueueItems.status, 'open')));
      }
      if (task) {
        if (dto.reviewOutcome === 'accepted' && dto.isDefault) {
          await tx
            .update(jobTasks)
            .set({ status: 'accepted', acceptedQuantity: 1, submittedQuantity: 1, acceptedBy: actor.userId, acceptedAt: now, lastActivityAt: now, updatedAt: now })
            .where(eq(jobTasks.id, task.id));
        } else if (dto.reviewOutcome === 'returned' && statusChanged) {
          await tx.update(jobTasks).set({ status: 'returned', acceptedQuantity: 0, returnedAt: now, lastActivityAt: now, updatedAt: now }).where(eq(jobTasks.id, task.id));
        }
      }
      if (dto.reviewOutcome === 'returned' && statusChanged) {
        await this.raiseReturnIssue(tx, actor, job, row, task?.id ?? null, reason!);
        if (dto.notify !== false && row.uploaded_by !== actor.userId) {
          await this.notifier.notify(
            {
              userIds: [row.uploaded_by],
              companyId: job.companyId,
              type: 'document.returned',
              title: 'Document returned',
              body: `${row.file_name} (v${row.version_no}) on ${job.jobNumber} was returned: ${reason}`,
              severity: 'warning',
              link: `/jobs/${job.id}/documents/${row.id}`,
              entityType: 'job_document',
              entityId: row.id,
              jobId: job.id,
              requiresAction: 'response',
            },
            tx,
          );
        }
      }
      const action = !statusChanged ? 'document.updated' : dto.reviewOutcome === 'accepted' ? 'document.accepted' : dto.reviewOutcome === 'returned' ? 'document.returned' : 'document.updated';
      await this.audit.recordChange(
        {
          action,
          entityType: 'job_document',
          entityId: row.id,
          jobId: job.id,
          summary: `${action === 'document.accepted' ? 'Accepted' : action === 'document.returned' ? 'Returned' : 'Updated'} ${row.file_name} (v${row.version_no}) on ${job.jobNumber}`,
          reason: dto.reviewOutcome === 'returned' ? reason : null,
          module: 'documents',
          referenceDisplay: job.jobNumber,
        },
        before,
        {
          group: dto.group,
          certificateReference: fields.certificateReference,
          issueDate: fields.issueDate,
          submittedByUserId: submitter.userId,
          submittedByExternalName: submitter.externalName,
          isDefault: dto.isDefault,
          reviewStatus: dto.reviewOutcome,
          returnReason: dto.reviewOutcome === 'returned' ? reason : null,
        },
        tx,
      );
      const fresh = await this.query.documentRow(tx, job, row.id);
      return this.query.detailOf(tx, actor, job, fresh);
    });
  }

  /**
   * C34 "Returned also creates an issue on DOC-01/DOC-02 assigned to the uploader": a correction (AUD-)
   * with the return reason as instructions, due after review.correctionDefaultDueHours. Without a
   * checklist task (job not dispatched) or an active uploader membership only the notification is sent.
   */
  private async raiseReturnIssue(tx: Tx, actor: Actor, job: DocumentJob, row: DocumentSqlRow, taskId: string | null, reason: string): Promise<void> {
    if (!taskId) return;
    const [owner] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.companyId, job.companyId), eq(memberships.userId, row.uploaded_by), eq(memberships.status, 'active')))
      .limit(1);
    if (!owner) return;
    const dueHours = await readDocumentSetting<number>(tx, 'review.correctionDefaultDueHours');
    const now = new Date();
    const reference = await this.references.next(tenantCounter('issue.aud', job.companyId), 'AUD', { pad: 2 }, tx);
    await tx.insert(reviewIssues).values({
      reference,
      companyId: job.companyId,
      jobId: job.id,
      jobTaskId: taskId,
      documentId: row.id,
      kind: 'correction',
      severity: 'blocker',
      reasonCode: 'document_incorrect',
      instructions: reason,
      correctionPath: 'replace_document',
      raisedVia: 'office',
      ownerMembershipId: owner.id,
      reviewerMembershipId: actor.membershipId ?? null,
      dueAt: new Date(now.getTime() + dueHours * 3_600_000),
      notifyChannels: ['in_app'],
      jobVersion: job.materialVersion,
      status: 'open',
      raisedBy: actor.userId,
      raisedByMembershipId: actor.membershipId ?? null,
      sentBy: actor.userId,
      sentAt: now,
    });
  }

  // ------------------------------------------------------------------ downloads

  async fileLink(actor: Actor, jobId: string, documentId: string): Promise<SignedFileLink> {
    return this.db.tx(async (tx) => {
      const job = await loadDocumentJob(tx, actor, jobId, 'documents.read');
      const row = await this.query.documentRow(tx, job, documentId);
      return this.link(tx, actor, job, row, 'document_review');
    });
  }

  /** GET /field/documents/:documentId/download-url (M36 sheet, M52): the caller must be on the job. */
  async fieldFileLink(actor: Actor, documentId: string): Promise<SignedFileLink> {
    assertFieldSession(actor);
    return this.db.tx(async (tx) => {
      const [doc] = await tx
        .select({ jobId: jobDocuments.jobId })
        .from(jobDocuments)
        .where(and(eq(jobDocuments.id, documentId), eq(jobDocuments.companyId, actor.companyId!)))
        .limit(1);
      if (!doc) throw new NotFoundError('document', 'Document not found.');
      const job = await loadDocumentJob(tx, actor, doc.jobId, 'documents.read', { field: true });
      const row = await this.query.documentRow(tx, job, documentId);
      return this.link(tx, actor, job, row, 'field_view');
    });
  }

  private async link(tx: Tx, actor: Actor, job: DocumentJob, row: DocumentSqlRow, purpose: string): Promise<SignedFileLink> {
    const blocked = this.query.scanBlockedReason(row.scan_status);
    if (blocked) throw new BusinessRuleError(row.scan_status === 'pending' ? 'SCAN_PENDING' : 'FILE_BLOCKED', blocked);
    const minutes = await readDocumentSetting<number>(tx, 'documents.downloadUrlMinutes');
    const link = await this.storage.signedDownloadUrl(row.storage_key, {
      expiresInSeconds: minutes * 60,
      disposition: 'inline',
      filename: row.file_name,
      contentType: row.content_type,
    });
    const ctx = RequestContext.current();
    await tx.insert(fileAccessLog).values({
      companyId: job.companyId,
      userId: actor.userId,
      membershipId: actor.membershipId ?? null,
      actorType: actor.supportGrantId ? 'support' : 'user',
      resourceType: 'document',
      resourceId: row.id,
      jobId: job.id,
      action: 'signed_url',
      outcome: 'allowed',
      purpose,
      supportGrantId: actor.supportGrantId ?? null,
      deviceId: actor.surface === 'field' ? (actor.deviceId ?? null) : null,
      signedUrlExpiresAt: link.expiresAt,
      correlationId: ctx?.requestId ?? null,
      ip: ctx?.ip ?? null,
      userAgent: ctx?.userAgent ?? null,
    });
    return { url: link.url, expiresAt: link.expiresAt.toISOString() };
  }

  // ------------------------------------------------------------------ file safety check (outbox worker)

  /**
   * Reads the stored object back, checks it still matches the registered SHA-256, and runs the built-in
   * safety check. Clean → the version can be opened and reviewed; infected → blocked, the uploader is
   * told and the review item closes. Storage errors are retried by the outbox; the last attempt records
   * "failed" so the version shows "Blocked" with "Upload again".
   */
  async scan(event: OutboxEvent<ScanPayload>): Promise<void> {
    const companyId = event.companyId;
    if (!companyId) return;
    const doc = await this.db.tenantTx(companyId, async (tx) => {
      const [row] = await tx.select().from(jobDocuments).where(eq(jobDocuments.id, event.payload.documentId)).limit(1);
      return row ?? null;
    });
    if (!doc || doc.scanStatus !== 'pending') return;
    let buffer: Buffer;
    try {
      buffer = await this.storage.getBuffer(doc.storageKey);
    } catch (err) {
      if (event.attempts < event.maxAttempts) throw err;
      this.logger.warn(`Document ${doc.id} could not be read for the safety check: ${(err as Error).message}`);
      await this.recordScan(companyId, doc, 'failed', 'The stored file could not be read for the safety check.');
      return;
    }
    const hash = createHash('sha256').update(buffer).digest('hex');
    if (hash !== doc.sha256) {
      await this.recordScan(companyId, doc, 'infected', 'The stored file does not match the uploaded file.');
      return;
    }
    const result = scanDocument(buffer, doc.contentType);
    await this.recordScan(companyId, doc, result.clean ? 'clean' : 'infected', result.detail);
  }

  private async recordScan(companyId: string, doc: typeof jobDocuments.$inferSelect, status: 'clean' | 'infected' | 'failed', detail: string | null): Promise<void> {
    await this.db.tenantTx(companyId, async (tx) => {
      const now = new Date();
      const updated = await tx
        .update(jobDocuments)
        .set({ scanStatus: status, scanCheckedAt: now, scanDetail: detail, updatedAt: now, rowVersion: sql`${jobDocuments.rowVersion} + 1` })
        .where(and(eq(jobDocuments.id, doc.id), eq(jobDocuments.scanStatus, 'pending')))
        .returning({ id: jobDocuments.id });
      if (!updated.length) return;
      const job = firstRow<{ job_number: string }>(await tx.execute(sql`select job_number from jobs where id = ${doc.jobId}`));
      if (status !== 'clean') {
        await tx
          .update(reviewQueueItems)
          .set({ status: 'resolved', resolvedAt: now, updatedAt: now })
          .where(and(eq(reviewQueueItems.sourceType, 'document'), eq(reviewQueueItems.sourceId, doc.id), eq(reviewQueueItems.status, 'open')));
        await this.notifier.notify(
          {
            userIds: [doc.uploadedBy],
            companyId,
            type: 'document.rejected',
            title: 'File rejected: failed safety check',
            body: `${doc.fileName} on ${job?.job_number ?? 'the job'} was blocked by the file safety check. Upload the file again.`,
            severity: 'warning',
            link: `/jobs/${doc.jobId}/documents/${doc.id}`,
            entityType: 'job_document',
            entityId: doc.id,
            jobId: doc.jobId,
            requiresAction: 'response',
          },
          tx,
        );
      }
      await this.audit.record(
        {
          action: status === 'clean' ? 'document.scan_passed' : 'document.scan_blocked',
          entityType: 'job_document',
          entityId: doc.id,
          companyId,
          jobId: doc.jobId,
          actorType: 'system',
          actorUserId: null,
          summary: `${status === 'clean' ? 'File safety check passed for' : 'File safety check blocked'} ${doc.fileName}${job ? ` on ${job.job_number}` : ''}`,
          after: { scanStatus: status, scanDetail: detail },
          module: 'documents',
          referenceDisplay: job?.job_number ?? null,
        },
        tx,
      );
    });
  }

  // ------------------------------------------------------------------ helpers

  private owner(actor: Actor): UploadOwner {
    return { companyId: actor.companyId!, userId: actor.userId, deviceId: actor.surface === 'field' ? (actor.deviceId ?? null) : null };
  }

  private assertUploadable(job: DocumentJob, group: DocumentGroup, field: boolean): void {
    const locked = documentsLockedReason(job.status);
    if (locked) throw new BusinessRuleError('DOCUMENTS_LOCKED', locked);
    if (field && !FIELD_UPLOAD_GROUPS.includes(group)) {
      throw new ForbiddenError('STC forms are uploaded by the office.', 'GROUP_NOT_ALLOWED');
    }
  }

  /** 409 DUPLICATE_FILE: the same file cannot be attached twice to a job (job_documents_file_uq). */
  private async assertNotDuplicate(tx: Tx, job: DocumentJob, sha256: string): Promise<void> {
    const [dup] = await tx
      .select({ id: jobDocuments.id, fileName: jobDocuments.fileName, versionNo: jobDocuments.versionNo })
      .from(jobDocuments)
      .where(and(eq(jobDocuments.jobId, job.id), eq(jobDocuments.sha256, sha256)))
      .limit(1);
    if (dup) {
      throw new ConflictError('DUPLICATE_FILE', `This file is already on the job as ${dup.fileName} (v${dup.versionNo}).`, {
        documentId: dup.id,
        fileName: dup.fileName,
        versionLabel: `v${dup.versionNo}`,
      });
    }
  }

  /** C34 / M52 rules: CES forms need a reference and an issue date that is not in the future. */
  private validateMetadata(actor: Actor, group: DocumentGroup, reference: string | null, issueDate: string | null): { certificateReference: string | null; issueDate: string | null } {
    const errors: Record<string, string[]> = {};
    const ref = reference?.trim() || null;
    if (group === 'coes' && !ref) errors.certificateReference = ['Enter the certificate reference.'];
    else if (ref && !CERTIFICATE_REFERENCE_PATTERN.test(ref)) errors.certificateReference = ['Use 3–60 letters, digits, spaces, hyphens or slashes.'];
    if (group === 'coes' && !issueDate) errors.issueDate = ['Enter the issue date.'];
    else if (issueDate) {
      const parsed = new Date(`${issueDate}T00:00:00Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== issueDate) errors.issueDate = ['Enter a valid date.'];
      else if (issueDate > localIsoDate(new Date(), companyTimezone(actor))) errors.issueDate = ['The issue date can’t be in the future.'];
    }
    if (Object.keys(errors).length) throw new ValidationFailedError(errors);
    return { certificateReference: ref, issueDate: issueDate || null };
  }

  private async validateSubmitter(
    tx: Tx,
    job: DocumentJob,
    row: DocumentSqlRow,
    input: ReviewDocumentDto['submittedBy'],
    errors: Record<string, string[]>,
  ): Promise<{ userId: string | null; externalName: string | null }> {
    if (!input) return { userId: row.submitted_by_user_id, externalName: row.submitted_by_external_name };
    const external = input.externalName?.trim() || null;
    if (input.userId && external) {
      errors.submittedBy = ['Choose a team member or name an external issuer, not both.'];
      return { userId: null, externalName: null };
    }
    if (input.userId) {
      if (input.userId === row.uploaded_by) return { userId: input.userId, externalName: null };
      const onTeam = firstRow(await tx.execute(sql`select 1 from job_team where job_id = ${job.id} and user_id = ${input.userId} and status <> 'removed' limit 1`));
      if (!onTeam) errors.submittedBy = ['Choose someone on the job team.'];
      return { userId: input.userId, externalName: null };
    }
    return { userId: null, externalName: external };
  }

  /** Series a new version continues: the version it replaces, or the latest CES/STC form series of the job. */
  private async seriesFor(tx: Tx, job: DocumentJob, group: DocumentGroup, replacesId: string | null): Promise<{ seriesId: string; latestId: string; latestVersion: number } | null> {
    let seriesId: string | null = null;
    if (replacesId) {
      const [prev] = await tx
        .select({ seriesId: jobDocuments.seriesId, docType: jobDocuments.docType })
        .from(jobDocuments)
        .where(and(eq(jobDocuments.id, replacesId), eq(jobDocuments.jobId, job.id)))
        .limit(1);
      if (!prev) throw ValidationFailedError.field('replacesDocumentId', 'Choose a document of this job.');
      if (groupOf(prev.docType) !== group) throw ValidationFailedError.field('replacesDocumentId', 'A new version must stay in the same document group.');
      seriesId = prev.seriesId;
    } else if (group !== 'other') {
      const row = firstRow<{ series_id: string }>(
        await tx.execute(sql`select series_id from job_documents where job_id = ${job.id} and doc_type = ${group} order by uploaded_at desc, version_no desc limit 1`),
      );
      seriesId = row?.series_id ?? null;
    }
    if (!seriesId) return null;
    const latest = firstRow<{ id: string; version_no: number }>(
      await tx.execute(sql`select id, version_no from job_documents where series_id = ${seriesId} order by version_no desc limit 1`),
    )!;
    return { seriesId, latestId: latest.id, latestVersion: latest.version_no };
  }

  /** The DOC-01/DOC-02 task the document satisfies: the given task (validated) or the group's task. */
  private async taskFor(tx: Tx, job: DocumentJob, group: DocumentGroup, taskId: string | null): Promise<{ id: string; status: string } | null> {
    if (taskId) {
      const row = firstRow<{ id: string; status: string; code: string }>(await tx.execute(sql`select id, status, code from job_tasks where id = ${taskId} and job_id = ${job.id}`));
      if (!row || !['DOC-01', 'DOC-02'].includes(row.code)) throw ValidationFailedError.field('taskId', 'Choose a document task of this job.');
      return row;
    }
    const rows = rowsOf<{ id: string; status: string }>(
      await tx.execute(sql`select id, status from job_tasks where job_id = ${job.id} and code = ${GROUP_TASK[group]} and applicability = 'required' order by display_order limit 1`),
    );
    return rows[0] ?? null;
  }

  private async userOfMembership(tx: Tx, membershipId: string): Promise<string | null> {
    const [m] = await tx.select({ userId: memberships.userId }).from(memberships).where(eq(memberships.id, membershipId)).limit(1);
    return m?.userId ?? null;
  }
}

function toPlan(plan: UploadPlan): DocumentUploadPlan {
  return {
    uploadId: plan.uploadId,
    status: plan.status,
    mode: plan.mode,
    partSize: plan.partSize,
    partCount: plan.partCount,
    expiresAt: plan.expiresAt.toISOString(),
    resumed: plan.resumed,
    putUrl: plan.single?.url ?? null,
    headers: plan.single?.headers ?? {},
    parts: plan.parts.map((p) => ({ partNo: p.partNo, sizeBytes: p.sizeBytes, url: p.url, headers: p.headers, expiresAt: p.expiresAt.toISOString() })),
    uploadedParts: plan.uploadedParts.map((p) => ({ partNo: p.partNo, size: p.size })),
  };
}
