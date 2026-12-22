import { Injectable } from '@nestjs/common';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { OutboxService } from '../../core/outbox/outbox.service';
import { ReferenceService, tenantCounter } from '../../core/references/reference.service';
import { StorageService } from '../../core/storage/storage.service';
import { sameDeviceInstallation, UploadSessionsService, type UploadOwner, type UploadPlan } from '../../core/storage/upload-sessions.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import {
  captureEvents,
  evidenceAssets,
  evidenceRecoveryGrants,
  jobs,
  serialRecords,
  taskAttemptItems,
  taskAttempts,
  uploadSessions,
  type AssetFlag,
  type CaptureFix,
  type RestrictedReviewReason,
  type SerialDuplicateScope,
} from '../../database/schema';
import { AccessLogService } from '../audit/access-log.service';
import { JobsService } from '../jobs/jobs.service';
import { attemptLabel, captureFlags, conflictReason, evaluateLocation, galleryCaption, normaliseSerial, serialFormatCheck } from './capture-rules';
import type { CaptureEventDto, CompleteUploadDto, DuplicateCheckQueryDto, OpenAttemptDto, RegisterAssetDto, RegisterSerialDto, StartUploadDto, SubmitAttemptDto } from './dto/evidence.dto';
import type {
  AttemptResponse,
  CaptureEventResponse,
  DuplicateCheckResponse,
  FieldAssetResponse,
  RegisterAssetResponse,
  RegisterSerialResponse,
  UploadCompleteResponse,
  UploadPlanResponse,
  UploadStatusResponse,
} from './dto/evidence.response';
import {
  appliedPolicy,
  CAPTURE_JOB_STATUSES,
  captureSettings,
  companyTimezone,
  EVIDENCE_TOPICS,
  fieldAccess,
  type FieldTaskRow,
  iso,
  loadFieldTask,
  loadSlot,
  localStamp,
  logFileAccess,
  num,
  previewTtlSeconds,
} from './evidence-support';
import { EvidenceService } from './evidence.service';
import { isActiveFieldMember } from '../field/field-access';

type AssetRow = typeof evidenceAssets.$inferSelect;
type SerialRow = typeof serialRecords.$inferSelect;

const CAPTURE_SOURCES_ACCEPTED = new Set(['in_app_camera', 'scanner', 'recovery_upload']);

/** UTC offset in minutes of an ISO 8601 timestamp ("…+10:00" → 600, "Z" → 0). */
export function offsetMinutes(value: string): number {
  const m = /([+-])(\d{2}):(\d{2})$/.exec(value);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/**
 * Field-app evidence API (M07–M14, M27–M29, M45–M47, M49, M50, M55): attempts, resumable uploads,
 * asset registration with server-side GPS evaluation, metadata-only discards and serial capture.
 * Every call is limited to the field user's own assigned tasks.
 */
@Injectable()
export class FieldEvidenceService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly refs: ReferenceService,
    private readonly storage: StorageService,
    private readonly uploads: UploadSessionsService,
    private readonly accessLog: AccessLogService,
    private readonly jobs: JobsService,
    private readonly evidence: EvidenceService,
  ) {}

  private owner(actor: Actor): UploadOwner {
    return { companyId: actor.companyId!, userId: actor.userId, deviceId: actor.deviceId ?? null };
  }

  private assertCapturable(task: FieldTaskRow): void {
    if (!CAPTURE_JOB_STATUSES.has(task.job_status)) throw new BusinessRuleError('JOB_NOT_ACTIVE', 'This job is not open for field work.');
    if (task.applicability === 'not_required' || task.status === 'not_required') throw new BusinessRuleError('TASK_NOT_REQUIRED', 'This requirement is not required for this job.');
  }

  // ================================================================== attempts

  async openAttempt(actor: Actor, taskId: string, dto: OpenAttemptDto): Promise<AttemptResponse> {
    return this.db.tx(async (tx) => {
      const task = await loadFieldTask(tx, actor, taskId);
      this.assertCapturable(task);
      fieldAccess(actor, task);
      const { attempt, existing } = await this.evidence.openAttempt(tx, actor, task, {
        clientAttemptId: dto.clientAttemptId,
        jobVersion: dto.jobVersion,
        templateVersionId: dto.templateVersionId,
        appVersion: dto.appVersion,
        issueId: dto.issueId,
        reasonText: dto.reasonText,
      });
      return { attemptId: attempt.id, attemptNo: attempt.attemptNo, kind: attempt.kind, status: attempt.status, label: attemptLabel(attempt.attemptNo, attempt.kind), existing };
    });
  }

  /**
   * Submit the attempt (M-screens "Submit task"): status becomes submitted, or conflict when an item is
   * held for an offline conflict; idempotent once submitted. An attempt with nothing captured is refused.
   */
  async submitAttempt(actor: Actor, taskId: string, attemptId: string, dto: SubmitAttemptDto): Promise<AttemptResponse> {
    return this.db.tx(async (tx) => {
      const task = await loadFieldTask(tx, actor, taskId);
      fieldAccess(actor, task);
      const [row] = await tx.select().from(taskAttempts).where(and(eq(taskAttempts.id, attemptId), eq(taskAttempts.jobTaskId, task.id)));
      if (!row) throw new NotFoundError('attempt', 'Attempt not found.');
      if (row.status === 'draft') {
        const items = firstRow<{ n: number }>(await tx.execute(sql`select count(*)::int as n from task_attempt_items where attempt_id = ${row.id}`));
        if (!items?.n) throw new BusinessRuleError('NOTHING_TO_SUBMIT', 'Capture at least one item before submitting.');
        if (dto.changeKind && row.kind !== 'resubmission') throw ValidationFailedError.field('changeKind', 'Only a resubmission has a change kind.');
      }
      const attempt = await this.evidence.submitAttempt(tx, actor, row.id, {
        deviceSubmittedAt: dto.deviceSubmittedAt ? new Date(dto.deviceSubmittedAt) : null,
        note: dto.note?.trim() || null,
        changeKind: dto.changeKind ?? null,
      });
      return { attemptId: attempt.id, attemptNo: attempt.attemptNo, kind: attempt.kind, status: attempt.status, label: attemptLabel(attempt.attemptNo, attempt.kind), existing: row.status !== 'draft' };
    });
  }

  // ================================================================== uploads

  private planResponse(plan: UploadPlan): UploadPlanResponse {
    return {
      status: plan.status,
      uploadId: plan.uploadId,
      assetId: null,
      mode: plan.mode,
      partSize: plan.partSize,
      partCount: plan.partCount,
      expiresAt: plan.expiresAt.toISOString(),
      resumed: plan.resumed,
      single: plan.single ? { method: 'PUT', url: plan.single.url, headers: plan.single.headers, expiresAt: plan.single.expiresAt.toISOString() } : null,
      parts: plan.parts.map((p) => ({ method: 'PUT', url: p.url, headers: p.headers, expiresAt: p.expiresAt.toISOString(), partNo: p.partNo, sizeBytes: p.sizeBytes })),
      uploadedParts: plan.uploadedParts.map((p) => p.partNo),
    };
  }

  async startUpload(actor: Actor, dto: StartUploadDto): Promise<UploadPlanResponse> {
    return this.db.tx(async (tx) => {
      const [asset] = await tx
        .select({ id: evidenceAssets.id, uploadSessionId: evidenceAssets.uploadSessionId, capturedBy: evidenceAssets.capturedBy })
        .from(evidenceAssets)
        .where(and(eq(evidenceAssets.companyId, actor.companyId!), eq(evidenceAssets.idempotencyKey, dto.clientAssetId)));
      if (asset) {
        if (asset.capturedBy !== actor.userId) throw new ConflictError('ASSET_ID_IN_USE', 'This capture id is already in use.');
        return { status: 'verified', uploadId: asset.uploadSessionId, assetId: asset.id, mode: null, partSize: 0, partCount: 0, expiresAt: null, resumed: true, single: null, parts: [], uploadedParts: [] };
      }
      let jobId: string | null = null;
      if (dto.taskId) {
        const task = await loadFieldTask(tx, actor, dto.taskId);
        this.assertCapturable(task);
        jobId = task.job_id;
      }
      const plan = await this.uploads.open(tx, this.owner(actor), {
        idempotencyKey: dto.clientAssetId,
        purpose: 'evidence',
        contentType: dto.mimeType,
        sizeBytes: dto.sizeBytes,
        sha256: dto.sha256,
        fileName: null,
        jobId,
        jobTaskId: dto.taskId ?? null,
        recoveryGrantId: dto.recoveryGrantId ?? null,
        deviceQueuedAt: dto.deviceQueuedAt ? new Date(dto.deviceQueuedAt) : null,
        keyParts: ['evidence', jobId ?? 'unfiled'],
      });
      return this.planResponse(plan);
    });
  }

  async resumeUpload(actor: Actor, uploadId: string): Promise<UploadPlanResponse> {
    return this.db.tx(async (tx) => this.planResponse(await this.uploads.resume(tx, this.owner(actor), uploadId)));
  }

  /**
   * Assembles the parts and recomputes the SHA-256 server-side. A failed verification is stored (the
   * session records the error) before the 422 CHECKSUM_MISMATCH is returned.
   */
  async completeUpload(actor: Actor, uploadId: string, dto: CompleteUploadDto): Promise<UploadCompleteResponse> {
    const state = await this.db.tx((tx) =>
      this.uploads.complete(tx, this.owner(actor), uploadId, { parts: dto.parts, clientAttemptCount: dto.clientAttemptCount, clientLastErrorCode: dto.clientLastErrorCode ?? null }),
    );
    this.uploads.assertVerified(state);
    return {
      uploadId: state.uploadId,
      verified: state.verified,
      status: state.status,
      sha256: state.sha256,
      serverReceivedAt: (state.row.verifiedAt ?? state.row.completedAt ?? new Date()).toISOString(),
    };
  }

  async abortUpload(actor: Actor, uploadId: string): Promise<{ uploadId: string; status: string }> {
    return this.db.tx(async (tx) => {
      const state = await this.uploads.abort(tx, this.owner(actor), uploadId, 'Cancelled on the device');
      return { uploadId: state.uploadId, status: state.status };
    });
  }

  async uploadStatus(actor: Actor, clientAssetIds: string[]): Promise<UploadStatusResponse> {
    return this.db.tx(async (tx) => {
      const sessions = await tx
        .select()
        .from(uploadSessions)
        .where(and(eq(uploadSessions.companyId, actor.companyId!), eq(uploadSessions.userId, actor.userId), eq(uploadSessions.purpose, 'evidence'), inArray(uploadSessions.idempotencyKey, clientAssetIds)));
      const assets = await tx
        .select({ id: evidenceAssets.id, key: evidenceAssets.idempotencyKey, serverReceivedAt: evidenceAssets.serverReceivedAt })
        .from(evidenceAssets)
        .where(and(eq(evidenceAssets.companyId, actor.companyId!), eq(evidenceAssets.capturedBy, actor.userId), inArray(evidenceAssets.idempotencyKey, clientAssetIds)));
      const byKey = new Map(sessions.map((s) => [s.idempotencyKey, s]));
      const assetByKey = new Map(assets.map((a) => [a.key, a]));
      return {
        items: clientAssetIds.map((clientAssetId) => {
          const s = byKey.get(clientAssetId);
          const a = assetByKey.get(clientAssetId);
          const state = a ? 'registered' : !s ? 'not_found' : s.status === 'verified' ? 'verified' : s.status === 'open' || s.status === 'completed' ? 'uploading' : 'failed';
          return {
            clientAssetId,
            state,
            uploadId: s?.id ?? null,
            assetId: a?.id ?? null,
            serverReceivedAt: iso(a?.serverReceivedAt ?? s?.verifiedAt ?? null),
            errorCode: state === 'failed' ? (s?.lastErrorCode ?? s?.status.toUpperCase() ?? null) : null,
          };
        }),
      };
    });
  }

  // ================================================================== assets (field-app §0.7)

  private assetResult(asset: AssetRow, attemptId: string, existing: boolean): { status: 201 | 202; body: RegisterAssetResponse } {
    const restricted = !!asset.restrictedReason && !asset.restrictedReleasedAt;
    const distance = num(asset.distanceM);
    return {
      status: restricted ? 202 : 201,
      body: {
        assetId: asset.id,
        reference: asset.reference,
        reviewState: restricted ? 'restricted_review' : asset.reviewStatus,
        restrictedReason: restricted ? asset.restrictedReason : null,
        locationStatus: asset.locationStatus,
        distanceMServer: distance,
        withinRadius: distance === null || asset.radiusPolicyM === null ? null : distance <= asset.radiusPolicyM,
        flags: [...(asset.qualityFlags ?? [])],
        serverReceivedAt: asset.serverReceivedAt.toISOString(),
        attemptId,
        existing,
      },
    };
  }

  async registerAsset(actor: Actor, taskId: string, dto: RegisterAssetDto): Promise<{ status: 201 | 202; body: RegisterAssetResponse }> {
    if (!CAPTURE_SOURCES_ACCEPTED.has(dto.captureSource)) {
      throw new BusinessRuleError('CAMERA_ONLY', 'Evidence must come from the in-app camera or scanner. Photos from the gallery or files can’t be used.', { field: 'captureSource' });
    }
    const capturedAt = new Date(dto.deviceCapturedAt);
    if (Number.isNaN(capturedAt.getTime())) throw ValidationFailedError.field('deviceCapturedAt', 'Capture time is not a valid date.');
    const tzOffset = offsetMinutes(dto.deviceCapturedAt);
    if (tzOffset < -720 || tzOffset > 840) throw ValidationFailedError.field('deviceCapturedAt', 'The time zone offset is out of range.');
    if (dto.captureSource === 'recovery_upload' && !dto.recoveryGrantId) throw ValidationFailedError.field('recoveryGrantId', 'Recovery uploads name their authorisation.');
    if (dto.captureSource !== 'recovery_upload' && dto.recoveryGrantId) throw ValidationFailedError.field('recoveryGrantId', 'Only recovery uploads carry a recovery authorisation.');

    return this.db.tx(async (tx) => {
      const [existing] = await tx.select().from(evidenceAssets).where(and(eq(evidenceAssets.companyId, actor.companyId!), eq(evidenceAssets.idempotencyKey, dto.clientAssetId)));
      if (existing) {
        if (existing.capturedBy !== actor.userId || existing.jobTaskId !== taskId) throw new ConflictError('ASSET_ID_IN_USE', 'This capture id is already in use.');
        await this.logDistance(tx, existing, 'field_capture_receipt', 'POST /field/tasks/:taskId/assets');
        return this.assetResult(existing, existing.attemptId, true);
      }
      const task = await loadFieldTask(tx, actor, taskId);
      this.assertCapturable(task);
      const access = fieldAccess(actor, task, capturedAt);
      const slot = await loadSlot(tx, task.id, dto.slotId);
      if (slot.applicability === 'not_required') throw new BusinessRuleError('SLOT_NOT_REQUIRED', 'This slot is not required.');

      // Stage policy (BRD p8–p9): time-sensitive evidence cannot be taken after its stage closed; a capture
      // taken before the close but received after it is kept for restricted review.
      let taskClosed = task.status === 'accepted';
      if (task.stage_closed_at) {
        const closedAt = new Date(task.stage_closed_at);
        if (capturedAt.getTime() >= closedAt.getTime()) {
          if (task.time_sensitive) throw new ForbiddenError('This stage has closed, so this photo can no longer be taken.', 'STAGE_CLOSED');
        } else taskClosed = true;
      }

      let grant: typeof evidenceRecoveryGrants.$inferSelect | undefined;
      if (dto.recoveryGrantId) {
        [grant] = await tx
          .select()
          .from(evidenceRecoveryGrants)
          .where(and(eq(evidenceRecoveryGrants.id, dto.recoveryGrantId), eq(evidenceRecoveryGrants.companyId, actor.companyId!), eq(evidenceRecoveryGrants.status, 'active'), gt(evidenceRecoveryGrants.expiresAt, new Date())))
          .for('update');
        if (!grant || grant.userId !== actor.userId || (grant.deviceId && !(await sameDeviceInstallation(tx, grant.deviceId, actor.deviceId))) || (grant.jobId && grant.jobId !== task.job_id)) {
          throw new ForbiddenError('There is no active recovery authorisation for this upload.', 'RECOVERY_NOT_AUTHORISED');
        }
        if (grant.maxAssets !== null && grant.uploadedCount >= grant.maxAssets) throw new BusinessRuleError('RECOVERY_LIMIT_REACHED', 'The recovery authorisation has been used for all its files.');
      }

      const upload = await this.uploads.get(tx, this.owner(actor), dto.uploadId);
      if (upload.row.purpose !== 'evidence') throw new BusinessRuleError('UPLOAD_WRONG_PURPOSE', 'This upload is not an evidence upload.');
      if (!upload.verified) throw new BusinessRuleError('UPLOAD_NOT_VERIFIED', 'The file has not been verified yet. Complete the upload first.');
      if (upload.row.resultId) throw new ConflictError('UPLOAD_ALREADY_USED', 'This file is already attached to another capture.');
      if (upload.row.jobTaskId && upload.row.jobTaskId !== task.id) throw new BusinessRuleError('UPLOAD_OTHER_TASK', 'This upload was started for another task.');
      if ((upload.row.recoveryGrantId ?? null) !== (grant?.id ?? null)) throw new BusinessRuleError('UPLOAD_GRANT_MISMATCH', 'The upload and the capture name different recovery authorisations.');

      const { attempt } = await this.evidence.openAttempt(tx, actor, task, {
        clientAttemptId: dto.clientAttemptId,
        jobVersion: dto.jobVersion ?? null,
        templateVersionId: dto.templateVersionId ?? null,
        appVersion: dto.appVersion ?? null,
      });
      if (attempt.status !== 'draft') throw new ConflictError('ATTEMPT_CLOSED', 'This attempt was already submitted. Start a new attempt for further captures.');

      const site = firstRow<{ latitude: number | null; longitude: number | null; pin_version: number | null; current_pin_history_id: string | null; timezone: string | null }>(
        await tx.execute(sql`select latitude, longitude, pin_version, current_pin_history_id, timezone from sites where id = ${task.site_id}`),
      );
      const pin = site && site.latitude !== null && site.longitude !== null && site.current_pin_history_id && Number(site.pin_version) >= 1 ? { lat: Number(site.latitude), lng: Number(site.longitude) } : null;
      const settings = await captureSettings(tx);
      const policy = appliedPolicy(task.location_policy, settings.defaults);
      const fix = dto.fix ?? null;
      const evaluation = evaluateLocation(fix ? { lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracyM, fixAgeS: fix.fixAgeS ?? null, mock: fix.mock ?? false } : null, pin, policy, dto.locationPermission ?? 'granted');
      const computedSha = upload.row.computedSha256 ?? upload.sha256;
      const reused = !!firstRow(await tx.execute(sql`select 1 from evidence_assets where company_id = ${actor.companyId!} and sha256 = ${computedSha} limit 1`));
      const serverReceivedAt = upload.row.verifiedAt ?? new Date();
      const flags: AssetFlag[] = captureFlags({
        clockDriftS: dto.clockDriftS ?? null,
        clockDriftToleranceS: settings.clockDriftToleranceS,
        deviceCapturedAt: capturedAt,
        serverReceivedAt,
        deviceDistanceM: dto.distanceMDevice ?? null,
        serverDistanceM: evaluation.distanceM,
        distanceMismatchM: settings.distanceMismatchM,
        imageReused: reused,
        advisory: dto.advisory ?? null,
        kind: dto.kind,
      });
      const conflict = conflictReason({
        capturedJobVersion: dto.jobVersion ?? attempt.capturedJobVersion,
        jobMaterialVersion: task.material_version,
        stillAssigned: access === 'owner',
        capturedTemplateVersionId: dto.templateVersionId ?? attempt.capturedTemplateVersionId,
        taskTemplateVersionId: task.template_version_id,
        taskClosed,
      });
      // An authorised recovery upload is always reviewed as such; otherwise the first offline conflict applies.
      const restricted: RestrictedReviewReason | null = grant ? 'recovery_upload' : conflict;
      const reference = await this.refs.next(tenantCounter(`evidence.asset.${task.job_id}`, actor.companyId!), `IMG-${task.job_sequence_no}`, { pad: 2 }, tx);
      const captureFix: CaptureFix | null = fix ? { lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracyM } : null;
      const [asset] = await tx
        .insert(evidenceAssets)
        .values({
          companyId: actor.companyId!,
          jobId: task.job_id,
          jobTaskId: task.id,
          attemptId: attempt.id,
          reference,
          slotNo: slot.slot_no,
          kind: dto.kind,
          captureSource: dto.captureSource as 'in_app_camera' | 'scanner' | 'recovery_upload',
          recoveryGrantId: grant?.id ?? null,
          uploadSessionId: upload.uploadId,
          storageKey: upload.storageKey!,
          variantsStatus: 'pending',
          contentType: upload.detectedContentType ?? upload.contentType,
          byteSize: upload.sizeBytes,
          sha256: computedSha,
          deviceSha256: dto.sha256,
          widthPx: dto.width ?? null,
          heightPx: dto.height ?? null,
          capturedBy: actor.userId,
          membershipId: actor.membershipId!,
          deviceId: actor.deviceId ?? null,
          cameraFacing: dto.cameraFacing ?? null,
          deviceCapturedAt: capturedAt,
          deviceLocalTime: dto.deviceCapturedAt,
          deviceTzOffsetMinutes: tzOffset,
          siteTimezone: dto.siteTimezone ?? site?.timezone ?? null,
          serverReceivedAt,
          clockDriftS: dto.clockDriftS ?? null,
          latitude: captureFix?.lat ?? null,
          longitude: captureFix?.lng ?? null,
          accuracyM: captureFix?.accuracyM ?? null,
          fixAt: fix?.fixAt ? new Date(fix.fixAt) : null,
          fixAgeS: fix?.fixAgeS ?? null,
          altitudeM: fix?.altitudeM ?? null,
          locationProvider: fix?.provider ?? null,
          mockLocation: !!fix?.mock,
          sitePinHistoryId: pin ? site!.current_pin_history_id : null,
          sitePinVersion: pin ? Number(site!.pin_version) : null,
          siteLatitude: pin?.lat ?? null,
          siteLongitude: pin?.lng ?? null,
          distanceM: evaluation.distanceM,
          deviceDistanceM: dto.distanceMDevice ?? null,
          radiusPolicyM: Math.round(policy.radiusM),
          accuracyLimitM: Math.round(policy.accuracyLimitM),
          maxFixAgeS: Math.round(policy.maxFixAgeS),
          locationStatus: evaluation.status,
          connectivity: dto.connectivity,
          networkType: dto.networkType ?? null,
          appVersion: dto.appVersion ?? null,
          capturedJobVersion: dto.jobVersion ?? null,
          capturedTemplateVersionId: dto.templateVersionId ?? null,
          deviceAdvisory: dto.advisory ? { ...dto.advisory } : null,
          qualityFlags: flags,
          restrictedReason: restricted,
          caption: galleryCaption({ galleryCaption: task.gallery_caption, viewerTitle: task.viewer_title, label: task.label }, { label: slot.label }, task.required_quantity, null),
          reviewStatus: 'pending',
          idempotencyKey: dto.clientAssetId,
        })
        .returning();
      await this.uploads.consume(tx, this.owner(actor), upload.uploadId, asset!.id);
      await tx.insert(taskAttemptItems).values({ companyId: asset!.companyId, jobId: asset!.jobId, jobTaskId: asset!.jobTaskId, attemptId: attempt.id, slotNo: slot.slot_no, assetId: asset!.id, carriedForward: false });
      if (grant) {
        const now = new Date();
        await tx
          .update(evidenceRecoveryGrants)
          .set({ uploadedCount: sql`${evidenceRecoveryGrants.uploadedCount} + 1` as never, firstUsedAt: grant.firstUsedAt ?? now, lastUsedAt: now, updatedAt: now })
          .where(eq(evidenceRecoveryGrants.id, grant.id));
      }
      await this.markFirstFieldActivity(tx, actor, task.job_id);
      if (restricted) {
        await this.evidence.queue(tx, { companyId: asset!.companyId, jobId: asset!.jobId, taskId: task.id, itemType: 'restricted_review', sourceType: 'asset', sourceId: asset!.id, blocking: true });
      } else if (evaluation.status !== 'ok') {
        await this.evidence.queue(tx, { companyId: asset!.companyId, jobId: asset!.jobId, taskId: task.id, itemType: 'location_flag', sourceType: 'asset', sourceId: asset!.id, blocking: false });
      }
      await this.audit.record(
        {
          action: dto.captureSource === 'recovery_upload' ? 'evidence.recovered' : 'evidence.captured',
          entityType: 'evidence_asset',
          entityId: asset!.id,
          jobId: task.job_id,
          summary: `Received ${reference} for ${task.code} slot ${slot.slot_no}${restricted ? ' (restricted review)' : ''}`,
          after: { reference, taskId: task.id, slotNo: slot.slot_no, kind: dto.kind, locationStatus: evaluation.status, restrictedReason: restricted, flags, sha256: computedSha },
        },
        tx,
      );
      await this.outbox.enqueue(EVIDENCE_TOPICS.variants, { assetId: asset!.id }, { dedupeKey: `evidence.variants:${asset!.id}`, companyId: asset!.companyId }, tx);
      await this.logDistance(tx, asset!, 'field_capture_receipt', 'POST /field/tasks/:taskId/assets');
      return this.assetResult(asset!, attempt.id, false);
    });
  }

  /** First accepted field activity moves an assigned job to in progress (JOB_STATUS_TRANSITIONS). */
  private async markFirstFieldActivity(tx: Tx, actor: Actor, jobId: string): Promise<void> {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    if (!job) return;
    if (job.status === 'assigned') {
      await this.jobs.transition(tx, actor, job, 'in_progress', { set: { firstFieldActivityAt: job.firstFieldActivityAt ?? new Date(), firstFieldActivityBy: job.firstFieldActivityBy ?? actor.userId } });
    } else if (!job.firstFieldActivityAt) {
      await tx.update(jobs).set({ firstFieldActivityAt: new Date(), firstFieldActivityBy: actor.userId }).where(eq(jobs.id, jobId));
    }
  }

  private async logDistance(tx: Tx, asset: Pick<AssetRow, 'id' | 'jobId' | 'distanceM'>, purpose: string, endpoint: string): Promise<void> {
    if (asset.distanceM === null || asset.distanceM === undefined) return;
    await this.accessLog.record({ subjectType: 'evidence_asset', subjectId: asset.id, dataKinds: ['distance'], purpose, jobId: asset.jobId, endpoint }, tx);
  }

  async getAsset(actor: Actor, assetId: string): Promise<FieldAssetResponse> {
    return this.db.tx(async (tx) => {
      const [asset] = await tx.select().from(evidenceAssets).where(and(eq(evidenceAssets.id, assetId), eq(evidenceAssets.companyId, actor.companyId!)));
      if (!asset) throw new NotFoundError('evidence', 'Evidence not found.');
      // Assigned work only: an active member of the job's team on a dispatched job (field-access.ts).
      if (!(await isActiveFieldMember(tx, actor, asset.jobId))) throw new NotFoundError('evidence', 'Evidence not found.');
      const tz = await companyTimezone(tx, asset.companyId);
      const slot = firstRow<{ label: string | null }>(await tx.execute(sql`select label from job_task_slots where job_task_id = ${asset.jobTaskId} and slot_no = ${asset.slotNo}`));
      const serial = firstRow<{ serial: string }>(
        await tx.execute(sql`select serial from serial_records where (frame_asset_id = ${asset.id} or label_asset_id = ${asset.id}) and status <> 'superseded' order by captured_at desc limit 1`),
      );
      // A metadata-free copy for everyone on the job; the person who captured it may see their own original meanwhile.
      const key = asset.previewKey ?? (asset.capturedBy === actor.userId ? asset.storageKey : null);
      let preview: { url: string; expiresAt: Date } | null = null;
      if (key) {
        preview = await this.storage.signedDownloadUrl(key, { expiresInSeconds: await previewTtlSeconds(tx), disposition: 'inline', contentType: asset.previewKey ? 'image/jpeg' : asset.contentType });
        await logFileAccess(tx, actor, { resourceType: asset.previewKey ? 'evidence_preview' : 'evidence_original', resourceIds: [asset.id], jobId: asset.jobId, purpose: 'field_view', expiresAt: preview.expiresAt });
      }
      await this.logDistance(tx, asset, 'field_view', 'GET /field/assets/:assetId');
      const restricted = !!asset.restrictedReason && !asset.restrictedReleasedAt;
      const distance = num(asset.distanceM);
      return {
        assetId: asset.id,
        reference: asset.reference,
        jobId: asset.jobId,
        taskId: asset.jobTaskId,
        slotNo: asset.slotNo,
        slotLabel: slot?.label ?? null,
        kind: asset.kind,
        caption: asset.caption ?? asset.reference,
        status: restricted ? 'restricted_review' : asset.reviewStatus,
        restrictedReason: restricted ? asset.restrictedReason : null,
        locationStatus: asset.locationStatus,
        distanceM: distance,
        withinRadius: distance === null || asset.radiusPolicyM === null ? null : distance <= asset.radiusPolicyM,
        accuracyM: num(asset.accuracyM),
        deviceCapturedAt: asset.deviceCapturedAt.toISOString(),
        capturedAtLocal: localStamp(asset.deviceCapturedAt, tz),
        serverReceivedAt: asset.serverReceivedAt.toISOString(),
        serverReceivedAtLocal: localStamp(asset.serverReceivedAt, tz),
        sha256: asset.sha256,
        flags: [...(asset.qualityFlags ?? [])],
        serial: serial?.serial ?? null,
        previewUrl: preview?.url ?? null,
        previewExpiresAt: preview ? preview.expiresAt.toISOString() : null,
        timezone: tz,
      };
    });
  }

  // ================================================================== capture events (Q7 metadata-only discards)

  async captureEvent(actor: Actor, taskId: string, dto: CaptureEventDto): Promise<CaptureEventResponse> {
    return this.db.tx(async (tx) => {
      const task = await loadFieldTask(tx, actor, taskId);
      fieldAccess(actor, task, new Date(dto.deviceCapturedAt ?? dto.deviceTime));
      const slot = dto.slotId ? await loadSlot(tx, task.id, dto.slotId) : null;
      const attempt = dto.clientAttemptId
        ? firstRow<{ id: string }>(await tx.execute(sql`select id from task_attempts where company_id = ${actor.companyId!} and idempotency_key = ${dto.clientAttemptId} and job_task_id = ${task.id}`))
        : undefined;
      const fix: CaptureFix | null = dto.fix
        ? {
            lat: dto.fix.lat,
            lng: dto.fix.lng,
            accuracyM: dto.fix.accuracyM,
            ...(dto.fix.fixAt ? { fixAt: dto.fix.fixAt } : {}),
            ...(dto.fix.fixAgeS !== undefined ? { fixAgeS: dto.fix.fixAgeS } : {}),
            ...(dto.fix.altitudeM !== undefined ? { altitudeM: dto.fix.altitudeM } : {}),
            ...(dto.fix.provider ? { provider: dto.fix.provider } : {}),
            ...(dto.fix.mock !== undefined ? { mock: dto.fix.mock } : {}),
          }
        : null;
      const inserted = await tx
        .insert(captureEvents)
        .values({
          companyId: actor.companyId!,
          jobId: task.job_id,
          jobTaskId: task.id,
          attemptId: attempt?.id ?? null,
          slotNo: slot?.slot_no ?? null,
          eventType: 'discarded',
          discardReason: dto.reason ?? 'retake',
          assetKind: dto.kind ?? null,
          clientAssetId: dto.clientAssetId,
          sha256: dto.sha256,
          appVersion: dto.appVersion ?? null,
          deviceCapturedAt: dto.deviceCapturedAt ? new Date(dto.deviceCapturedAt) : null,
          deviceEventAt: new Date(dto.deviceTime),
          fix,
          userId: actor.userId,
          membershipId: actor.membershipId!,
          deviceId: actor.deviceId ?? null,
        })
        .onConflictDoNothing()
        .returning({ id: captureEvents.id, serverReceivedAt: captureEvents.serverReceivedAt });
      if (inserted[0]) return { eventId: inserted[0].id, serverReceivedAt: inserted[0].serverReceivedAt.toISOString(), existing: false };
      const [prior] = await tx
        .select({ id: captureEvents.id, serverReceivedAt: captureEvents.serverReceivedAt, userId: captureEvents.userId })
        .from(captureEvents)
        .where(and(eq(captureEvents.companyId, actor.companyId!), eq(captureEvents.clientAssetId, dto.clientAssetId), eq(captureEvents.eventType, 'discarded')));
      if (!prior || prior.userId !== actor.userId) throw new ConflictError('ASSET_ID_IN_USE', 'This capture id is already in use.');
      return { eventId: prior.id, serverReceivedAt: prior.serverReceivedAt.toISOString(), existing: true };
    });
  }

  // ================================================================== serials (M12, M13, C45)

  private async equipmentLine(tx: Tx, jobId: string, lineId: string | null): Promise<{ id: string; product_id: string; product_version_id: string | null; category: string; serial_pattern: string | null; label: string }> {
    if (!lineId) throw new BusinessRuleError('NO_EQUIPMENT_LINE', 'This slot is not linked to an equipment line, so serials can’t be checked.');
    const line = firstRow<{ id: string; product_id: string; product_version_id: string | null; category: string; serial_pattern: string | null; label: string }>(
      await tx.execute(sql`select id, product_id, product_version_id, category, snapshot ->> 'serialPattern' as serial_pattern,
          btrim(coalesce(snapshot ->> 'brand', '') || ' ' || coalesce(snapshot ->> 'model', '')) as label
        from job_equipment where id = ${lineId} and job_id = ${jobId} and removed_at is null`),
    );
    if (!line) throw new NotFoundError('equipment line', 'Equipment line not found on this job.');
    return line;
  }

  private async findDuplicates(
    tx: Tx,
    companyId: string,
    jobId: string,
    productId: string,
    normalized: string,
    excludeSlot?: { taskId: string; slotNo: number },
  ): Promise<{ scope: SerialDuplicateScope; record: { id: string; job_number: string; slot_label: string | null; captured_at: Date | string; name: string | null; status: string } | null } | null> {
    const same = (scope: 'job' | 'company') => sql`
      select r.id, j.job_number, s.label as slot_label, r.captured_at, btrim(u.first_name || ' ' || u.last_name) as name, r.status
      from serial_records r join jobs j on j.id = r.job_id
      left join job_task_slots s on s.job_task_id = r.job_task_id and s.slot_no = r.slot_no
      left join users u on u.id = r.captured_by
      where r.company_id = ${companyId} and r.product_id = ${productId} and r.normalized_serial = ${normalized}
        and r.status in ('pending_review', 'accepted', 'returned', 'on_hold')
        and ${scope === 'job' ? sql`r.job_id = ${jobId}` : sql`r.job_id <> ${jobId}`}
        ${excludeSlot ? sql`and not (r.job_task_id = ${excludeSlot.taskId} and r.slot_no = ${excludeSlot.slotNo})` : sql``}
      order by r.captured_at limit 1`;
    const inJob = firstRow<{ id: string; job_number: string; slot_label: string | null; captured_at: Date | string; name: string | null; status: string }>(await tx.execute(same('job')));
    if (inJob) return { scope: 'job', record: inJob };
    const inCompany = firstRow<{ id: string; job_number: string; slot_label: string | null; captured_at: Date | string; name: string | null; status: string }>(await tx.execute(same('company')));
    if (inCompany) return { scope: 'company', record: inCompany };
    const elsewhere = firstRow<{ found: boolean }>(await tx.execute(sql`select serial_registered_elsewhere(${productId}::uuid, ${normalized}) as found`));
    if (elsewhere?.found) return { scope: 'platform', record: null };
    return null;
  }

  async duplicateCheck(actor: Actor, q: DuplicateCheckQueryDto): Promise<DuplicateCheckResponse> {
    return this.db.tx(async (tx) => {
      const task = await loadFieldTask(tx, actor, q.taskId);
      fieldAccess(actor, task);
      const slot = q.slotId ? await loadSlot(tx, task.id, q.slotId) : null;
      const line = await this.equipmentLine(tx, task.job_id, slot?.job_equipment_id ?? task.job_equipment_id);
      const normalized = normaliseSerial(q.value);
      if (!normalized) throw ValidationFailedError.field('value', 'Enter a serial number.');
      const tz = await companyTimezone(tx, actor.companyId!);
      const dup = await this.findDuplicates(tx, actor.companyId!, task.job_id, line.product_id, normalized, slot ? { taskId: task.id, slotNo: slot.slot_no } : undefined);
      return {
        duplicate: !!dup,
        scope: dup ? (dup.scope === 'company' ? 'tenant' : dup.scope) : null,
        existing:
          dup?.record && dup.scope !== 'platform'
            ? { jobNumber: dup.record.job_number, slotLabel: dup.record.slot_label, capturedAtLocal: localStamp(dup.record.captured_at, tz), recordedByName: dup.record.name, status: dup.record.status }
            : null,
        normalizedValue: normalized,
        formatCheck: serialFormatCheck(q.value, line.serial_pattern).check,
      };
    });
  }

  async registerSerial(actor: Actor, taskId: string, dto: RegisterSerialDto): Promise<RegisterSerialResponse> {
    const capturedAt = new Date(dto.capturedAt);
    const manual = dto.decodeMethod === 'manual_correction';
    const note = dto.note?.trim() || null;
    if (manual) {
      if (!actor.permissions.has('evidence.manual_serial')) throw new ForbiddenError('You don’t have permission to type serial numbers.', 'MANUAL_SERIAL_NOT_ALLOWED');
      const errors: Record<string, string[]> = {};
      if (!dto.correctionReason) errors.correctionReason = ['Choose why the serial was typed.'];
      if (!note || note.length < 10) errors.note = ['Describe the label (10–500 characters).'];
      if (Object.keys(errors).length) throw new ValidationFailedError(errors);
    } else if (!dto.symbology) {
      throw ValidationFailedError.field('symbology', 'Scanned serials record the barcode symbology.');
    }
    return this.db.tx(async (tx) => {
      const [existing] = await tx.select().from(serialRecords).where(and(eq(serialRecords.companyId, actor.companyId!), eq(serialRecords.idempotencyKey, dto.clientSerialId)));
      if (existing) {
        if (existing.capturedBy !== actor.userId || existing.jobTaskId !== taskId) throw new ConflictError('SERIAL_ID_IN_USE', 'This serial id is already in use.');
        return this.serialResult(tx, existing, null, true);
      }
      const task = await loadFieldTask(tx, actor, taskId);
      this.assertCapturable(task);
      fieldAccess(actor, task, capturedAt);
      const slot = await loadSlot(tx, task.id, dto.slotId);
      if (slot.applicability === 'not_required') throw new BusinessRuleError('SLOT_NOT_REQUIRED', 'This slot is not required.');
      const line = await this.equipmentLine(tx, task.job_id, dto.equipmentLineId ?? slot.job_equipment_id ?? task.job_equipment_id);
      const asset = async (clientAssetId: string) => {
        const [row] = await tx
          .select()
          .from(evidenceAssets)
          .where(and(eq(evidenceAssets.companyId, actor.companyId!), eq(evidenceAssets.idempotencyKey, clientAssetId), eq(evidenceAssets.jobTaskId, task.id)));
        return row;
      };
      const frame = await asset(dto.sourceClientAssetId);
      if (!frame) throw new BusinessRuleError('DEPENDENCY_UNMET', 'Send the scan frame before the serial.', { dependsOn: dto.sourceClientAssetId });
      if (frame.slotNo !== slot.slot_no) throw new BusinessRuleError('FRAME_OTHER_SLOT', 'The scan frame was taken for another slot.');
      const label = dto.labelClientAssetId ? await asset(dto.labelClientAssetId) : undefined;
      if (dto.labelClientAssetId && !label) throw new BusinessRuleError('DEPENDENCY_UNMET', 'Send the label photo before the serial.', { dependsOn: dto.labelClientAssetId });

      const normalized = normaliseSerial(dto.value);
      if (!normalized) throw ValidationFailedError.field('value', 'Enter a serial number.');
      const dup = await this.findDuplicates(tx, actor.companyId!, task.job_id, line.product_id, normalized, { taskId: task.id, slotNo: slot.slot_no });
      if (dup?.scope === 'job') {
        const tz = await companyTimezone(tx, actor.companyId!);
        throw new ConflictError('DUPLICATE_SERIAL', `This serial is already recorded on this job${dup.record?.slot_label ? ` for ${dup.record.slot_label}` : ''}.`, {
          scope: 'job',
          existing: dup.record ? { jobNumber: dup.record.job_number, slotLabel: dup.record.slot_label, capturedAtLocal: localStamp(dup.record.captured_at, tz), recordedByName: dup.record.name, status: dup.record.status } : null,
        });
      }
      const [current] = await tx
        .select()
        .from(serialRecords)
        .where(and(eq(serialRecords.jobTaskId, task.id), eq(serialRecords.slotNo, slot.slot_no), inArray(serialRecords.status, ['pending_review', 'accepted', 'returned', 'on_hold'])))
        .for('update');
      if (current?.status === 'accepted') throw new ConflictError('SLOT_ALREADY_ACCEPTED', 'The serial for this slot has already been accepted.');
      if (current?.status === 'on_hold') throw new ConflictError('SLOT_ON_HOLD', 'This slot is on a compliance hold.');
      const now = new Date();
      const supersedeReason = manual ? 'manual_correction' : 'rescan';
      if (current) {
        await tx
          .update(serialRecords)
          .set({ status: 'superseded', supersededAt: now, supersededBy: actor.userId, supersededReason: supersedeReason, updatedAt: now, rowVersion: current.rowVersion + 1 })
          .where(eq(serialRecords.id, current.id));
      }
      const format = serialFormatCheck(dto.value, line.serial_pattern);
      const status = dup?.scope === 'company' ? 'duplicate' : 'pending_review';
      const restrictedReason = dup?.scope === 'platform' ? 'external_duplicate' : null;
      const [record] = await tx
        .insert(serialRecords)
        .values({
          companyId: actor.companyId!,
          jobId: task.job_id,
          jobTaskId: task.id,
          attemptId: frame.attemptId,
          jobEquipmentId: line.id,
          productId: line.product_id,
          category: line.category as never,
          slotNo: slot.slot_no,
          serial: dto.value.trim(),
          normalizedSerial: normalized,
          decodedValue: manual ? null : (dto.decodedValue ?? dto.value),
          captureMethod: dto.decodeMethod,
          symbology: manual ? null : dto.symbology!,
          frameAssetId: frame.id,
          labelAssetId: label?.id ?? null,
          formatCheck: format.check,
          productVersionId: line.product_version_id,
          serialPatternApplied: format.applied,
          status,
          restrictedReason,
          duplicateOfId: dup?.scope === 'company' ? dup.record!.id : null,
          duplicateScope: dup?.scope ?? null,
          duplicateCheckedAt: now,
          correctionReason: manual ? dto.correctionReason! : null,
          correctionNote: manual ? note : null,
          capturedBy: actor.userId,
          membershipId: actor.membershipId ?? null,
          capturedAt,
          deviceId: actor.deviceId ?? null,
          idempotencyKey: dto.clientSerialId,
        })
        .returning();
      if (current) await tx.update(serialRecords).set({ supersededById: record!.id }).where(eq(serialRecords.id, current.id));
      await tx.insert(taskAttemptItems).values({ companyId: record!.companyId, jobId: record!.jobId, jobTaskId: record!.jobTaskId, attemptId: frame.attemptId, slotNo: slot.slot_no, serialRecordId: record!.id, carriedForward: false });
      // The scan frame's caption carries the serial (C13 "Panel 03 • JA123").
      await tx
        .update(evidenceAssets)
        .set({ caption: galleryCaption({ galleryCaption: task.gallery_caption, viewerTitle: task.viewer_title, label: task.label }, { label: slot.label }, task.required_quantity, record!.serial), updatedAt: now })
        .where(eq(evidenceAssets.id, frame.id));
      if (status === 'duplicate') {
        await this.evidence.queue(tx, { companyId: record!.companyId, jobId: record!.jobId, taskId: task.id, itemType: 'duplicate_serial', sourceType: 'serial_record', sourceId: record!.id, blocking: true });
      } else if (restrictedReason) {
        await this.evidence.queue(tx, { companyId: record!.companyId, jobId: record!.jobId, taskId: task.id, itemType: 'restricted_review', sourceType: 'serial_record', sourceId: record!.id, blocking: true });
      }
      await this.audit.record(
        {
          action: manual ? 'serial.entered_manually' : 'serial.captured',
          entityType: 'serial_record',
          entityId: record!.id,
          jobId: task.job_id,
          summary: `Recorded serial ${record!.serial} for ${task.code} slot ${slot.slot_no}${status === 'duplicate' ? ' (duplicate in company)' : restrictedReason ? ' (restricted review)' : ''}`,
          after: { serial: record!.serial, method: dto.decodeMethod, formatCheck: format.check, status, duplicateScope: dup?.scope ?? null, supersededSerialId: current?.id ?? null },
          reason: manual ? note : null,
        },
        tx,
      );
      return this.serialResult(tx, record!, current?.id ?? null, false);
    });
  }

  private async serialResult(tx: Tx, r: SerialRow, supersededId: string | null, existing: boolean): Promise<RegisterSerialResponse> {
    return {
      serialId: r.id,
      status: r.status,
      formatCheck: r.formatCheck,
      duplicateScope: r.duplicateScope === 'company' ? 'tenant' : r.duplicateScope,
      restrictedReason: r.restrictedReason,
      supersededSerialId: supersededId,
      existing,
      duplicateOf: r.duplicateScope === 'company' && r.duplicateOfId ? await this.duplicateRecord(tx, r.companyId, r.duplicateOfId) : null,
    };
  }

  /** The company's own earlier record of a duplicated serial. Never used for another company's record. */
  private async duplicateRecord(tx: Tx, companyId: string, serialId: string): Promise<RegisterSerialResponse['duplicateOf']> {
    const row = firstRow<{ job_number: string; slot_label: string | null; captured_at: Date | string; name: string | null; status: string }>(
      await tx.execute(sql`
        select j.job_number, s.label as slot_label, r.captured_at, btrim(u.first_name || ' ' || u.last_name) as name, r.status
        from serial_records r join jobs j on j.id = r.job_id
        left join job_task_slots s on s.job_task_id = r.job_task_id and s.slot_no = r.slot_no
        left join users u on u.id = r.captured_by
        where r.id = ${serialId} and r.company_id = ${companyId}`),
    );
    if (!row) return null;
    const tz = await companyTimezone(tx, companyId);
    return { jobNumber: row.job_number, slotLabel: row.slot_label, capturedAtLocal: localStamp(row.captured_at, tz), recordedByName: row.name, status: row.status };
  }
}
