import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { OutboxService, type OutboxEvent } from '../../core/outbox/outbox.service';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import {
  evidenceAssets,
  jobTasks,
  reviewBulkDecisions,
  reviewDecisions,
  reviewQueueItems,
  serialRecords,
  taskAttemptItems,
  taskAttempts,
  type BulkDecisionSkip,
  type IssueReasonCode,
  type ReviewConfirmation,
} from '../../database/schema';
import type { JobRow } from '../jobs/job-types';
import { JobsService } from '../jobs/jobs.service';
import { attemptLabel } from './capture-rules';
import type { AssetDecisionDto, BulkDecisionDto, SerialDecisionDto } from './dto/evidence.dto';
import type { AssetDecisionResult, BulkDecisionResult, SerialDecisionResult } from './dto/evidence.response';
import { EVIDENCE_TOPICS, type EvidenceDecidedEvent, type EvidenceSubmittedEvent, type FieldTaskRow } from './evidence-support';
import { compressedCopies, jpegDeliveryCopy } from './media';

type AssetRow = typeof evidenceAssets.$inferSelect;
type SerialRow = typeof serialRecords.$inferSelect;
type AttemptRow = typeof taskAttempts.$inferSelect;

export type EvidenceListener<T> = (event: T) => Promise<void>;

/** Per-slot state of a task (C12, C13 missing slots, M05 checklist). A slot counts only once evidence is accepted. */
export type SlotState = 'not_required' | 'missing' | 'received' | 'restricted' | 'flagged' | 'duplicate' | 'accepted';

export interface SlotStatus {
  slotId: string;
  slotNo: number;
  label: string | null;
  state: SlotState;
  satisfied: boolean;
  assetId: string | null;
  serialId: string | null;
}

export interface TaskCounts {
  id: string;
  status: string;
  acceptedQuantity: number;
  requiredQuantity: number;
}

/** Job statuses in which evidence decisions are locked (approved package, exported or cancelled). */
export const LOCKED_JOB_STATUSES = new Set(['approved', 'exported', 'cancelled']);
const ACTIVE_ISSUE = sql`('open', 'resubmitted', 'under_assessment')`;

function noteOf(note: string | undefined): string | null {
  const t = note?.trim();
  return t ? t : null;
}

function requireNote(note: string | null, message: string): string {
  if (!note || note.length < 10 || note.length > 500) throw ValidationFailedError.field('note', message);
  return note;
}

/**
 * Attempt lifecycle, slot status and review decisions of evidence (BRD p8–p10, p14). Other modules
 * use the exported methods inside their own transactions:
 * - field (M51 hand-off) and review (M16 resubmission): openAttempt, submitAttempt, slotStatus;
 * - review (issues, approval): slotStatus, refreshTask, subscribe('evidence.decided' | 'evidence.submitted').
 */
@Injectable()
export class EvidenceService implements OnModuleInit {
  private readonly logger = new Logger(EvidenceService.name);
  private readonly listeners = new Map<string, Array<EvidenceListener<never>>>();

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly jobs: JobsService,
    private readonly storage: StorageService,
  ) {}

  onModuleInit(): void {
    this.outbox.register<EvidenceSubmittedEvent>(EVIDENCE_TOPICS.submitted, (e) => this.fanOut(EVIDENCE_TOPICS.submitted, e.payload));
    this.outbox.register<EvidenceDecidedEvent>(EVIDENCE_TOPICS.decided, (e) => this.fanOut(EVIDENCE_TOPICS.decided, e.payload));
    this.outbox.register<{ assetId: string }>(EVIDENCE_TOPICS.variants, (e) => this.buildVariants(e));
  }

  /**
   * Subscribes another module to evidence events (call from its onModuleInit). Listeners run after the
   * change committed, in the outbox worker, and must be idempotent (a failed delivery is retried).
   */
  subscribe(topic: typeof EVIDENCE_TOPICS.submitted, listener: EvidenceListener<EvidenceSubmittedEvent>): void;
  subscribe(topic: typeof EVIDENCE_TOPICS.decided, listener: EvidenceListener<EvidenceDecidedEvent>): void;
  subscribe(topic: string, listener: EvidenceListener<never>): void {
    this.listeners.set(topic, [...(this.listeners.get(topic) ?? []), listener]);
  }

  private async fanOut(topic: string, payload: unknown): Promise<void> {
    for (const listener of this.listeners.get(topic) ?? []) await (listener as EvidenceListener<unknown>)(payload);
  }

  // ================================================================== slots and task counts

  /**
   * State of every slot of a task. Serial tasks are satisfied by an accepted serial record, other tasks
   * by an accepted capture; anything received but not accepted never counts (BRD p6 "no 0/0 success").
   */
  async slotStatus(tx: Tx, taskId: string): Promise<SlotStatus[]> {
    const rows = rowsOf<{
      id: string;
      slot_no: number;
      label: string | null;
      applicability: string;
      evidence_type: string;
      asset_id: string | null;
      review_status: string | null;
      restricted: boolean | null;
      serial_id: string | null;
      serial_status: string | null;
      serial_restricted: boolean | null;
    }>(
      await tx.execute(sql`
        select s.id, s.slot_no, s.label, s.applicability, t.evidence_type,
          a.id as asset_id, a.review_status, a.restricted, r.id as serial_id, r.status as serial_status, r.restricted as serial_restricted
        from job_task_slots s
        join job_tasks t on t.id = s.job_task_id
        left join lateral (select x.id, x.review_status, (x.restricted_reason is not null and x.restricted_released_at is null) as restricted
          from evidence_assets x where x.job_task_id = s.job_task_id and x.slot_no = s.slot_no and x.review_status not in ('superseded', 'duplicate_blocked')
          order by (x.review_status = 'accepted') desc, x.device_captured_at desc limit 1) a on true
        left join lateral (select y.id, y.status, (y.restricted_reason is not null) as restricted
          from serial_records y where y.job_task_id = s.job_task_id and y.slot_no = s.slot_no and y.status <> 'superseded'
          order by (y.status = 'accepted') desc, y.captured_at desc limit 1) r on true
        where s.job_task_id = ${taskId}
        order by s.slot_no`),
    );
    return rows.map((r) => {
      const serialTask = r.evidence_type === 'serial_scan';
      let state: SlotState;
      if (r.applicability === 'not_required') state = 'not_required';
      else if (serialTask ? r.serial_status === 'accepted' : r.review_status === 'accepted') state = 'accepted';
      else if (r.serial_status === 'duplicate' || r.review_status === 'duplicate_blocked') state = 'duplicate';
      else if (r.restricted || r.serial_restricted) state = 'restricted';
      else if (['flagged', 'returned', 'on_hold'].includes(r.review_status ?? '') || ['returned', 'on_hold', 'rejected'].includes(r.serial_status ?? '')) state = 'flagged';
      else if (r.asset_id || r.serial_id) state = 'received';
      else state = 'missing';
      return { slotId: r.id, slotNo: r.slot_no, label: r.label, state, satisfied: state === 'accepted', assetId: r.asset_id, serialId: r.serial_id };
    });
  }

  /** Recomputes accepted_quantity and the accepted state of a task from its slots. */
  async refreshTask(tx: Tx, taskId: string, actor?: Actor): Promise<TaskCounts> {
    const [task] = await tx.select().from(jobTasks).where(eq(jobTasks.id, taskId)).for('update');
    if (!task) throw new NotFoundError('task', 'Task not found.');
    const slots = await this.slotStatus(tx, taskId);
    const accepted = slots.filter((s) => s.satisfied).length;
    const required = task.requiredQuantity;
    let status = task.status;
    const set: Partial<typeof jobTasks.$inferInsert> = { acceptedQuantity: accepted, lastActivityAt: new Date(), updatedAt: new Date(), rowVersion: sql`${jobTasks.rowVersion} + 1` as never };
    if (task.applicability === 'required' && required > 0 && accepted >= required && status !== 'accepted') {
      status = 'accepted';
      Object.assign(set, { status, acceptedAt: new Date(), acceptedBy: actor?.userId ?? null });
    } else if (status === 'accepted' && accepted < required) {
      status = task.submittedAt ? 'submitted' : 'in_progress';
      Object.assign(set, { status, acceptedAt: null, acceptedBy: null });
    }
    await tx.update(jobTasks).set(set).where(eq(jobTasks.id, taskId));
    return { id: taskId, status, acceptedQuantity: accepted, requiredQuantity: required };
  }

  // ================================================================== attempts (BRD p9, M10–M16)

  /**
   * Opens the attempt a capture belongs to, or returns the one with the same client id (T05: a retry never
   * creates a second attempt). A returned task takes a resubmission that names the issue and what was
   * corrected (M16); everything else is an original.
   */
  async openAttempt(
    tx: Tx,
    actor: Actor,
    task: Pick<FieldTaskRow, 'id' | 'job_id' | 'status' | 'current_attempt_id'>,
    input: { clientAttemptId: string; jobVersion?: number | null; templateVersionId?: string | null; appVersion?: string | null; issueId?: string | null; reasonText?: string | null },
  ): Promise<{ attempt: AttemptRow; existing: boolean }> {
    const [existing] = await tx
      .select()
      .from(taskAttempts)
      .where(and(eq(taskAttempts.companyId, actor.companyId!), eq(taskAttempts.idempotencyKey, input.clientAttemptId)))
      .limit(1);
    if (existing) {
      if (existing.jobTaskId !== task.id || existing.submittedBy !== actor.userId) {
        throw new ConflictError('ATTEMPT_ID_IN_USE', 'This attempt id belongs to another task. Start a new attempt.');
      }
      return { attempt: existing, existing: true };
    }
    let issue: { id: string; round: number } | undefined;
    if (task.status === 'returned' || input.issueId) {
      if (!input.issueId || !input.reasonText?.trim()) {
        throw new BusinessRuleError('RESUBMISSION_DETAILS_REQUIRED', 'This task was returned. Open the correction request and say what you changed.');
      }
      if (!actor.permissions.has('evidence.correct')) throw new ForbiddenError('You don’t have permission to resubmit corrections.');
      issue = firstRow<{ id: string; round: number }>(
        await tx.execute(sql`select id, round from review_issues where id = ${input.issueId} and job_task_id = ${task.id} and status in ${ACTIVE_ISSUE}`),
      );
      if (!issue) throw new NotFoundError('issue', 'This correction request is not open for the task.');
    }
    const previous = firstRow<{ max: number | null; last_id: string | null }>(
      await tx.execute(sql`select max(attempt_no) as max, (select id from task_attempts where job_task_id = ${task.id} order by attempt_no desc limit 1) as last_id
        from task_attempts where job_task_id = ${task.id}`),
    );
    const [attempt] = await tx
      .insert(taskAttempts)
      .values({
        companyId: actor.companyId!,
        jobId: task.job_id,
        jobTaskId: task.id,
        attemptNo: Number(previous?.max ?? 0) + 1,
        kind: issue ? 'resubmission' : 'original',
        status: 'draft',
        submittedBy: actor.userId,
        membershipId: actor.membershipId!,
        deviceId: actor.deviceId ?? null,
        idempotencyKey: input.clientAttemptId,
        correctionOfAttemptId: issue ? (previous?.last_id ?? null) : null,
        issueId: issue?.id ?? null,
        issueRound: issue ? Number(issue.round) : null,
        reasonText: issue ? input.reasonText!.trim() : null,
        appVersion: input.appVersion ?? null,
        capturedJobVersion: input.jobVersion ?? null,
        capturedTemplateVersionId: input.templateVersionId ?? null,
      })
      .returning();
    await tx
      .update(jobTasks)
      .set({
        currentAttemptId: attempt!.id,
        status: sql`case when ${jobTasks.status} in ('not_started', 'returned') then 'in_progress' else ${jobTasks.status} end` as never,
        startedAt: sql`coalesce(${jobTasks.startedAt}, now())` as never,
        lastActivityAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(jobTasks.id, task.id));
    await this.audit.record(
      {
        action: 'attempt.opened',
        entityType: 'task_attempt',
        entityId: attempt!.id,
        jobId: task.job_id,
        summary: `Started attempt ${attemptLabel(attempt!.attemptNo, attempt!.kind)}`,
        after: { taskId: task.id, attemptNo: attempt!.attemptNo, kind: attempt!.kind, issueId: attempt!.issueId },
      },
      tx,
    );
    return { attempt: attempt!, existing: false };
  }

  /**
   * Submits a draft attempt (field hand-off M51, resubmission M16). Records what the attempt submitted in
   * task_attempt_items (carrying forward accepted records of earlier attempts for a resubmission), sets
   * the server submission time, keeps a conflict for restricted review and emits evidence.submitted.
   * Idempotent: an attempt that already left draft is returned unchanged.
   */
  async submitAttempt(tx: Tx, actor: Actor, attemptId: string, input: { deviceSubmittedAt?: Date | null; note?: string | null; changeKind?: 'serial_added' | 'evidence_replaced' | 'document_added' | null } = {}): Promise<AttemptRow> {
    const [attempt] = await tx.select().from(taskAttempts).where(and(eq(taskAttempts.id, attemptId), eq(taskAttempts.companyId, actor.companyId!))).for('update');
    if (!attempt) throw new NotFoundError('attempt', 'Attempt not found.');
    if (attempt.status !== 'draft') return attempt;
    if (attempt.submittedBy !== actor.userId) throw new ForbiddenError('Only the person who captured this attempt can submit it.', 'NOT_ATTEMPT_OWNER');
    const conflict = firstRow<{ reason: string }>(
      await tx.execute(sql`select restricted_reason as reason from evidence_assets where attempt_id = ${attemptId}
        and restricted_reason in ('job_version_changed', 'assignment_removed', 'template_changed', 'task_closed') limit 1`),
    );
    // Accepted records of the earlier attempts that this one does not replace are carried forward (BAT-03, REV-01).
    if (attempt.kind === 'resubmission') {
      const own = new Set(rowsOf<{ slot_no: number }>(await tx.execute(sql`select distinct slot_no from task_attempt_items where attempt_id = ${attemptId}`)).map((r) => r.slot_no));
      const carried = rowsOf<{ slot_no: number; asset_id: string | null; serial_record_id: string | null; attempt_id: string }>(
        await tx.execute(sql`
          select a.slot_no, a.id as asset_id, null::uuid as serial_record_id, a.attempt_id from evidence_assets a
          where a.job_task_id = ${attempt.jobTaskId} and a.review_status = 'accepted' and a.attempt_id <> ${attemptId}
          union all
          select r.slot_no, null::uuid, r.id, r.attempt_id from serial_records r
          where r.job_task_id = ${attempt.jobTaskId} and r.status = 'accepted' and r.attempt_id <> ${attemptId}`),
      ).filter((r) => !own.has(r.slot_no));
      if (carried.length) {
        await tx.insert(taskAttemptItems).values(
          carried.map((c) => ({
            companyId: attempt.companyId,
            jobId: attempt.jobId,
            jobTaskId: attempt.jobTaskId,
            attemptId,
            slotNo: c.slot_no,
            assetId: c.asset_id,
            serialRecordId: c.serial_record_id,
            carriedForward: true,
            carriedFromAttemptId: c.attempt_id,
          })),
        );
      }
    }
    const counts = firstRow<{ received: number; required: number }>(
      await tx.execute(sql`select (select count(distinct slot_no)::int from task_attempt_items where attempt_id = ${attemptId}) as received,
        (select required_quantity from job_tasks where id = ${attempt.jobTaskId}) as required`),
    );
    const now = new Date();
    const status = conflict ? 'conflict' : 'submitted';
    const [updated] = await tx
      .update(taskAttempts)
      .set({
        status,
        conflictReason: (conflict?.reason ?? null) as never,
        submittedAt: now < attempt.receivedAt ? attempt.receivedAt : now,
        note: input.note ?? attempt.note,
        changeKind: attempt.kind === 'resubmission' ? (input.changeKind ?? null) : null,
        resultReceivedCount: Number(counts?.received ?? 0),
        resultRequiredCount: Number(counts?.required ?? 0),
        updatedAt: now,
        rowVersion: sql`${taskAttempts.rowVersion} + 1` as never,
      })
      .where(eq(taskAttempts.id, attemptId))
      .returning();
    // Earlier returned attempts stay on file, superseded by the correction (BRD p9).
    if (attempt.correctionOfAttemptId) {
      await tx
        .update(taskAttempts)
        .set({ status: 'superseded', supersededByAttemptId: attemptId, supersededAt: now, updatedAt: now })
        .where(and(eq(taskAttempts.id, attempt.correctionOfAttemptId), inArray(taskAttempts.status, ['returned', 'on_hold', 'submitted', 'conflict'])));
    }
    await tx
      .update(jobTasks)
      .set({
        status: sql`case when ${jobTasks.status} in ('accepted', 'not_required', 'blocked') then ${jobTasks.status} else 'submitted' end` as never,
        submittedAt: now,
        submittedQuantity: Number(counts?.received ?? 0),
        lastActivityAt: now,
        updatedAt: now,
      })
      .where(eq(jobTasks.id, attempt.jobTaskId));
    if (status === 'conflict') {
      await this.queue(tx, { companyId: attempt.companyId, jobId: attempt.jobId, taskId: attempt.jobTaskId, itemType: 'restricted_review', sourceType: 'attempt', sourceId: attemptId, blocking: true });
    }
    await this.audit.record(
      {
        action: status === 'conflict' ? 'attempt.conflict_detected' : 'attempt.submitted',
        entityType: 'task_attempt',
        entityId: attemptId,
        jobId: attempt.jobId,
        summary: `Submitted attempt ${attemptLabel(attempt.attemptNo, attempt.kind)}${status === 'conflict' ? ' for restricted review' : ''}`,
        // device_submitted_at is fixed when the attempt is created; a device time sent with Submit is kept here as reported.
        after: { status, conflictReason: conflict?.reason ?? null, received: Number(counts?.received ?? 0), deviceSubmittedAt: input.deviceSubmittedAt?.toISOString() ?? null },
      },
      tx,
    );
    const event: EvidenceSubmittedEvent = {
      companyId: attempt.companyId,
      jobId: attempt.jobId,
      taskId: attempt.jobTaskId,
      attemptId,
      attemptNo: attempt.attemptNo,
      kind: attempt.kind,
      status,
      conflictReason: conflict?.reason ?? null,
      issueId: attempt.issueId,
      submittedBy: actor.userId,
      receivedCount: Number(counts?.received ?? 0),
      requiredCount: Number(counts?.required ?? 0),
    };
    await this.outbox.enqueue(EVIDENCE_TOPICS.submitted, { ...event }, { dedupeKey: `evidence.submitted:${attemptId}`, companyId: attempt.companyId }, tx);
    return updated!;
  }

  // ================================================================== review queue helpers

  async queue(
    tx: Tx,
    input: { companyId: string; jobId: string; taskId: string | null; itemType: 'location_flag' | 'restricted_review' | 'duplicate_serial'; sourceType: 'asset' | 'serial_record' | 'attempt'; sourceId: string; blocking: boolean },
  ): Promise<void> {
    const job = firstRow<{ reviewer_membership_id: string | null }>(await tx.execute(sql`select reviewer_membership_id from jobs where id = ${input.jobId}`));
    await tx
      .insert(reviewQueueItems)
      .values({
        companyId: input.companyId,
        jobId: input.jobId,
        itemType: input.itemType,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        blocking: input.blocking,
        jobTaskId: input.taskId,
        reviewerMembershipId: job?.reviewer_membership_id ?? null,
        waitingSince: new Date(),
        status: 'open',
      })
      .onConflictDoNothing();
  }

  async resolveQueue(tx: Tx, actor: Actor, sourceType: 'asset' | 'serial_record' | 'attempt', sourceId: string, itemTypes: string[]): Promise<void> {
    await tx
      .update(reviewQueueItems)
      .set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: actor.userId, updatedAt: new Date() })
      .where(and(eq(reviewQueueItems.sourceType, sourceType), eq(reviewQueueItems.sourceId, sourceId), eq(reviewQueueItems.status, 'open'), inArray(reviewQueueItems.itemType, itemTypes as never[])));
  }

  // ================================================================== asset decisions (C13, C14, C39, C41, C42)

  private async loadDecisionContext(tx: Tx, actor: Actor, jobId: string): Promise<JobRow> {
    const job = await this.jobs.loadForRead(tx, actor, jobId);
    if (LOCKED_JOB_STATUSES.has(job.status)) {
      throw new BusinessRuleError('JOB_LOCKED', job.status === 'cancelled' ? 'This job was cancelled; its evidence can no longer be reviewed.' : 'This job’s evidence is locked after approval. Reopen the job to change a decision.');
    }
    return job;
  }

  private async lockAsset(tx: Tx, jobId: string, assetId: string): Promise<AssetRow> {
    const [asset] = await tx.select().from(evidenceAssets).where(and(eq(evidenceAssets.id, assetId), eq(evidenceAssets.jobId, jobId))).for('update');
    if (!asset) throw new NotFoundError('evidence', 'Evidence not found.');
    return asset;
  }

  private async hasOpenIssue(tx: Tx, assetId: string): Promise<boolean> {
    return !!firstRow(await tx.execute(sql`select 1 from review_issues where asset_id = ${assetId} and status in ${ACTIVE_ISSUE} limit 1`));
  }

  /** Why an asset cannot be accepted, or null (shared by single and bulk decisions). */
  acceptBlocker(actor: Actor, asset: Pick<AssetRow, 'reviewStatus' | 'restrictedReason' | 'restrictedReleasedAt' | 'sha256' | 'deviceSha256' | 'capturedBy'>): BulkDecisionSkip['reason'] | null {
    if (asset.reviewStatus !== 'pending' && asset.reviewStatus !== 'flagged') return 'not_pending';
    if (asset.capturedBy === actor.userId) return 'own_capture';
    if (asset.restrictedReason && !asset.restrictedReleasedAt) return 'restricted_review';
    if (asset.sha256 !== asset.deviceSha256) return 'integrity_mismatch';
    return null;
  }

  async decideAsset(actor: Actor, jobId: string, assetId: string, dto: AssetDecisionDto, idempotencyKey?: string): Promise<AssetDecisionResult> {
    return this.db.tx(async (tx) => {
      const job = await this.loadDecisionContext(tx, actor, jobId);
      const asset = await this.lockAsset(tx, job.id, assetId);
      if (asset.rowVersion !== dto.expectedVersion) throw ConflictError.stale('evidence item');
      const note = noteOf(dto.note);
      if (dto.decision === 'accept') {
        const blocker = this.acceptBlocker(actor, asset);
        if (blocker === 'not_pending') throw new ConflictError('NOT_PENDING', `This item is ${asset.reviewStatus.replace(/_/g, ' ')} and can’t be accepted.`);
        if (blocker === 'own_capture') throw new ForbiddenError('You captured this item, so someone else must accept it.', 'OWN_CAPTURE');
        if (blocker === 'restricted_review') throw new BusinessRuleError('RESTRICTED_REVIEW', 'Release this capture from restricted review before accepting it.');
        if (blocker === 'integrity_mismatch') throw new BusinessRuleError('INTEGRITY_MISMATCH', 'The file’s checksum does not match the one recorded on the device, so it can’t be accepted.');
        if (await this.hasOpenIssue(tx, asset.id)) throw new BusinessRuleError('OPEN_ISSUE', 'A correction request is open for this item. Resolve it from the issue.');
        const exception = asset.locationStatus !== 'ok';
        if (exception) requireNote(note, 'Explain why this location is acceptable (10–500 characters).');
        const result = await this.acceptAsset(tx, actor, job, asset, { note, confirmations: dto.confirmations ?? [], idempotencyKey, bulkDecisionId: null });
        return result;
      }
      if (dto.decision === 'flag') {
        if (asset.reviewStatus !== 'pending' && asset.reviewStatus !== 'accepted') throw new ConflictError('NOT_PENDING', `This item is ${asset.reviewStatus.replace(/_/g, ' ')} and can’t be flagged.`);
        if (!dto.reasonCode && !note) throw ValidationFailedError.field('note', 'Choose a reason or add a note (10–500 characters).');
        if (note) requireNote(note, 'Notes are 10–500 characters.');
        const now = new Date();
        const [updated] = await tx
          .update(evidenceAssets)
          .set({ reviewStatus: 'flagged', reviewedBy: actor.userId, reviewedAt: now, reviewNote: note, locationExceptionAccepted: false, updatedAt: now, rowVersion: asset.rowVersion + 1 })
          .where(eq(evidenceAssets.id, asset.id))
          .returning();
        return this.afterAssetDecision(tx, actor, job, asset, updated!, { decision: 'flag', reasonCode: dto.reasonCode ?? null, note, confirmations: dto.confirmations ?? [], idempotencyKey, bulkDecisionId: null });
      }
      // release
      if (!asset.restrictedReason || asset.restrictedReleasedAt) throw new ConflictError('NOT_RESTRICTED', 'This capture is not held for restricted review.');
      if (asset.capturedBy === actor.userId) throw new ForbiddenError('You captured this item, so someone else must release it.', 'OWN_CAPTURE');
      requireNote(note, 'Say why this capture may count (10–500 characters).');
      const now = new Date();
      const [updated] = await tx
        .update(evidenceAssets)
        .set({ restrictedReleasedAt: now, restrictedReleasedBy: actor.userId, updatedAt: now, rowVersion: asset.rowVersion + 1 })
        .where(eq(evidenceAssets.id, asset.id))
        .returning();
      await this.resolveQueue(tx, actor, 'asset', asset.id, ['restricted_review']);
      return this.afterAssetDecision(tx, actor, job, asset, updated!, { decision: 'release', reasonCode: null, note, confirmations: dto.confirmations ?? [], idempotencyKey, bulkDecisionId: null });
    });
  }

  private async acceptAsset(
    tx: Tx,
    actor: Actor,
    job: JobRow,
    asset: AssetRow,
    opts: { note: string | null; confirmations: ReviewConfirmation[]; idempotencyKey?: string; bulkDecisionId: string | null },
  ): Promise<AssetDecisionResult> {
    const now = new Date();
    // One accepted capture per slot and kind: the earlier accepted one is superseded, never overwritten.
    const [previous] = await tx
      .select()
      .from(evidenceAssets)
      .where(and(eq(evidenceAssets.jobTaskId, asset.jobTaskId), eq(evidenceAssets.slotNo, asset.slotNo), eq(evidenceAssets.kind, asset.kind), eq(evidenceAssets.reviewStatus, 'accepted'), ne(evidenceAssets.id, asset.id)))
      .for('update');
    if (previous) {
      const sameAttempt = previous.attemptId === asset.attemptId;
      await tx
        .update(evidenceAssets)
        .set({ reviewStatus: 'superseded', supersededAt: now, supersededByAssetId: asset.id, supersededReason: sameAttempt ? 'retake' : 'resubmission', updatedAt: now, rowVersion: previous.rowVersion + 1 })
        .where(eq(evidenceAssets.id, previous.id));
    }
    const exception = asset.locationStatus !== 'ok';
    const [updated] = await tx
      .update(evidenceAssets)
      .set({
        reviewStatus: 'accepted',
        reviewedBy: actor.userId,
        reviewedAt: now,
        reviewNote: opts.note,
        locationExceptionAccepted: exception,
        updatedAt: now,
        rowVersion: asset.rowVersion + 1,
      })
      .where(eq(evidenceAssets.id, asset.id))
      .returning();
    await this.resolveQueue(tx, actor, 'asset', asset.id, ['location_flag', 'restricted_review']);
    const confirmations = exception && !opts.confirmations.includes('location_exception_reviewed') ? [...opts.confirmations, 'location_exception_reviewed' as const] : opts.confirmations;
    return this.afterAssetDecision(tx, actor, job, asset, updated!, { decision: 'accept', reasonCode: exception ? 'location_exception' : null, note: opts.note, confirmations, idempotencyKey: opts.idempotencyKey, bulkDecisionId: opts.bulkDecisionId });
  }

  private async afterAssetDecision(
    tx: Tx,
    actor: Actor,
    job: JobRow,
    before: AssetRow,
    after: AssetRow,
    d: { decision: 'accept' | 'flag' | 'release'; reasonCode: IssueReasonCode | null; note: string | null; confirmations: ReviewConfirmation[]; idempotencyKey?: string; bulkDecisionId: string | null },
  ): Promise<AssetDecisionResult> {
    await tx.insert(reviewDecisions).values({
      companyId: job.companyId,
      jobId: job.id,
      targetType: 'asset',
      jobTaskId: before.jobTaskId,
      attemptId: before.attemptId,
      assetId: before.id,
      bulkDecisionId: d.bulkDecisionId,
      decision: d.decision,
      reasonCode: d.reasonCode,
      reason: d.note,
      confirmations: d.confirmations,
      reviewerId: actor.userId,
      reviewerMembershipId: actor.membershipId ?? null,
      previousStatus: before.reviewStatus,
      resultingStatus: after.reviewStatus,
      selfReview: false,
      jobVersion: job.materialVersion,
      idempotencyKey: d.bulkDecisionId ? null : (d.idempotencyKey ?? null),
    });
    const task = await this.refreshTask(tx, before.jobTaskId, actor);
    const verb = d.decision === 'accept' ? 'accepted' : d.decision === 'flag' ? 'flagged' : 'released';
    await this.audit.record(
      {
        action: `evidence.${verb}`,
        entityType: 'evidence_asset',
        entityId: before.id,
        jobId: job.id,
        summary: `${verb[0]!.toUpperCase()}${verb.slice(1)} ${before.reference}${after.locationExceptionAccepted && d.decision === 'accept' ? ' with a location exception' : ''}`,
        before: { reviewStatus: before.reviewStatus, restricted: !!before.restrictedReason && !before.restrictedReleasedAt },
        after: { reference: before.reference, reviewStatus: after.reviewStatus, bulkDecisionId: d.bulkDecisionId, taskStatus: task.status },
        reason: d.note,
      },
      tx,
    );
    const event: EvidenceDecidedEvent = {
      companyId: job.companyId,
      jobId: job.id,
      taskId: before.jobTaskId,
      targetType: 'asset',
      targetId: before.id,
      decision: d.decision,
      previousStatus: before.reviewStatus,
      resultingStatus: after.reviewStatus,
      taskStatus: task.status,
      acceptedQuantity: task.acceptedQuantity,
      requiredQuantity: task.requiredQuantity,
      decidedBy: actor.userId,
      bulkDecisionId: d.bulkDecisionId,
    };
    await this.outbox.enqueue(EVIDENCE_TOPICS.decided, { ...event }, { dedupeKey: `evidence.decided:asset:${before.id}:${after.rowVersion}`, companyId: job.companyId }, tx);
    return {
      assetId: before.id,
      reviewStatus: after.reviewStatus,
      rowVersion: after.rowVersion,
      restrictedReason: after.restrictedReason,
      restrictedReleased: !!after.restrictedReleasedAt,
      task: { id: task.id, status: task.status, acceptedQuantity: task.acceptedQuantity, requiredQuantity: task.requiredQuantity },
    };
  }

  /**
   * C13 "Accept selected": accepts what can be accepted without a note and reports the rest with a
   * reason (location exceptions need an individual decision with a note).
   */
  async bulkAccept(actor: Actor, jobId: string, dto: BulkDecisionDto, idempotencyKey?: string): Promise<BulkDecisionResult> {
    return this.db.tx(async (tx) => {
      const job = await this.loadDecisionContext(tx, actor, jobId);
      const assets = await tx
        .select()
        .from(evidenceAssets)
        .where(and(eq(evidenceAssets.jobId, job.id), inArray(evidenceAssets.id, dto.assetIds)))
        .orderBy(evidenceAssets.deviceCapturedAt)
        .for('update');
      if (assets.length !== dto.assetIds.length) throw new NotFoundError('evidence', 'Some of the selected evidence was not found on this job.');
      const issueRows = rowsOf<{ asset_id: string }>(
        await tx.execute(sql`select distinct asset_id from review_issues where asset_id in (${sql.join(dto.assetIds.map((id) => sql`${id}`), sql`, `)}) and status in ${ACTIVE_ISSUE}`),
      );
      const withIssue = new Set(issueRows.map((r) => r.asset_id));
      const skipped: BulkDecisionSkip[] = [];
      const toAccept: AssetRow[] = [];
      const slotsTaken = new Set<string>();
      for (const a of assets) {
        const reason = this.acceptBlocker(actor, a) ?? (withIssue.has(a.id) ? 'open_issue' : a.locationStatus !== 'ok' ? 'location_exception' : null);
        const slotKey = `${a.jobTaskId}:${a.slotNo}:${a.kind}`;
        if (reason) skipped.push({ assetId: a.id, reason });
        else if (slotsTaken.has(slotKey)) skipped.push({ assetId: a.id, reason: 'version_conflict' });
        else {
          slotsTaken.add(slotKey);
          toAccept.push(a);
        }
      }
      const [bulk] = await tx
        .insert(reviewBulkDecisions)
        .values({ companyId: job.companyId, jobId: job.id, decision: 'accept', skipped, decidedBy: actor.userId, idempotencyKey: idempotencyKey ?? null, jobVersion: job.materialVersion })
        .returning();
      const accepted: string[] = [];
      for (const a of toAccept) {
        await this.acceptAsset(tx, actor, job, a, { note: null, confirmations: [], bulkDecisionId: bulk!.id });
        accepted.push(a.id);
      }
      await this.audit.record(
        {
          action: 'evidence.bulk_accepted',
          entityType: 'review_bulk_decision',
          entityId: bulk!.id,
          jobId: job.id,
          summary: `Accepted ${accepted.length} of ${assets.length} selected evidence items`,
          after: { accepted: accepted.length, skipped },
        },
        tx,
      );
      return { bulkDecisionId: bulk!.id, accepted, skipped };
    });
  }

  // ================================================================== serial verification (C11, C14 serial panel, C45)

  async decideSerial(actor: Actor, jobId: string, serialId: string, dto: SerialDecisionDto, idempotencyKey?: string): Promise<SerialDecisionResult> {
    return this.db.tx(async (tx) => {
      const job = await this.loadDecisionContext(tx, actor, jobId);
      const [serial] = await tx.select().from(serialRecords).where(and(eq(serialRecords.id, serialId), eq(serialRecords.jobId, job.id))).for('update');
      if (!serial) throw new NotFoundError('serial', 'Serial record not found.');
      if (serial.rowVersion !== dto.expectedVersion) throw ConflictError.stale('serial record');
      if (serial.capturedBy === actor.userId) throw new ForbiddenError('You captured this serial, so someone else must verify it.', 'OWN_CAPTURE');
      const note = noteOf(dto.note);
      const now = new Date();
      let set: Partial<typeof serialRecords.$inferInsert>;
      let itemTypes: string[] = [];
      if (dto.decision === 'accept') {
        if (serial.status === 'duplicate') throw new BusinessRuleError('DUPLICATE_SERIAL', 'This serial is already registered on another job of your company. Reject it or resolve the other record first.');
        if (serial.status !== 'pending_review') throw new ConflictError('NOT_PENDING', `This serial is ${serial.status.replace(/_/g, ' ')} and can’t be accepted.`);
        if (serial.restrictedReason) throw new BusinessRuleError('RESTRICTED_REVIEW', 'Release this serial from restricted review before accepting it.');
        const frame = firstRow<{ sha256: string; device_sha256: string }>(await tx.execute(sql`select sha256, device_sha256 from evidence_assets where id = ${serial.frameAssetId}`));
        if (frame && frame.sha256 !== frame.device_sha256) throw new BusinessRuleError('INTEGRITY_MISMATCH', 'The scan frame’s checksum does not match the device’s, so the serial can’t be accepted.');
        set = { status: 'accepted', reviewedAt: now, reviewedBy: actor.userId, reviewNote: note };
        itemTypes = ['duplicate_serial', 'restricted_review'];
      } else if (dto.decision === 'reject') {
        if (!['pending_review', 'duplicate', 'accepted', 'on_hold'].includes(serial.status)) throw new ConflictError('NOT_PENDING', `This serial is ${serial.status.replace(/_/g, ' ')} and can’t be rejected.`);
        requireNote(note, 'Say why the serial is rejected (10–500 characters).');
        set = { status: 'rejected', reviewedAt: now, reviewedBy: actor.userId, reviewNote: note };
        itemTypes = ['duplicate_serial', 'restricted_review'];
      } else {
        if (!serial.restrictedReason) throw new ConflictError('NOT_RESTRICTED', 'This serial is not held for restricted review.');
        if (serial.status === 'on_hold') throw new BusinessRuleError('ON_HOLD', 'This serial is on a compliance hold; resolve the hold instead.');
        requireNote(note, 'Say why this serial may count (10–500 characters).');
        set = { restrictedReason: null };
        itemTypes = ['restricted_review'];
      }
      const [updated] = await tx
        .update(serialRecords)
        .set({ ...set, updatedAt: now, rowVersion: serial.rowVersion + 1 })
        .where(eq(serialRecords.id, serial.id))
        .returning();
      await this.resolveQueue(tx, actor, 'serial_record', serial.id, itemTypes);
      await tx.insert(reviewDecisions).values({
        companyId: job.companyId,
        jobId: job.id,
        targetType: 'serial_record',
        jobTaskId: serial.jobTaskId,
        attemptId: serial.attemptId,
        serialRecordId: serial.id,
        decision: dto.decision,
        reason: note,
        confirmations: dto.confirmations ?? [],
        reviewerId: actor.userId,
        reviewerMembershipId: actor.membershipId ?? null,
        previousStatus: serial.status,
        resultingStatus: updated!.status,
        jobVersion: job.materialVersion,
        idempotencyKey: idempotencyKey ?? null,
      });
      const task = await this.refreshTask(tx, serial.jobTaskId, actor);
      const verb = dto.decision === 'accept' ? 'accepted' : dto.decision === 'reject' ? 'rejected' : 'released';
      await this.audit.record(
        {
          action: `serial.${verb}`,
          entityType: 'serial_record',
          entityId: serial.id,
          jobId: job.id,
          summary: `${verb[0]!.toUpperCase()}${verb.slice(1)} serial ${serial.serial}`,
          before: { status: serial.status, restrictedReason: serial.restrictedReason },
          after: { status: updated!.status, restrictedReason: updated!.restrictedReason, taskStatus: task.status },
          reason: note,
        },
        tx,
      );
      const event: EvidenceDecidedEvent = {
        companyId: job.companyId,
        jobId: job.id,
        taskId: serial.jobTaskId,
        targetType: 'serial_record',
        targetId: serial.id,
        decision: dto.decision,
        previousStatus: serial.status,
        resultingStatus: updated!.status,
        taskStatus: task.status,
        acceptedQuantity: task.acceptedQuantity,
        requiredQuantity: task.requiredQuantity,
        decidedBy: actor.userId,
        bulkDecisionId: null,
      };
      await this.outbox.enqueue(EVIDENCE_TOPICS.decided, { ...event }, { dedupeKey: `evidence.decided:serial:${serial.id}:${updated!.rowVersion}`, companyId: job.companyId }, tx);
      return { serialId: serial.id, status: updated!.status, rowVersion: updated!.rowVersion, task: { id: task.id, status: task.status, acceptedQuantity: task.acceptedQuantity, requiredQuantity: task.requiredQuantity } };
    });
  }

  // ================================================================== delivery copies (worker)

  /** Builds the compressed, metadata-free preview and thumbnail of an original (media.ts); the original stays as captured. */
  async buildVariants(event: OutboxEvent<{ assetId: string }>): Promise<void> {
    const companyId = event.companyId;
    if (!companyId) return;
    const asset = await this.db.tenantTx(companyId, async (tx) => {
      const [row] = await tx.select().from(evidenceAssets).where(eq(evidenceAssets.id, event.payload.assetId));
      return row;
    });
    if (!asset || asset.variantsStatus !== 'pending') return;
    const original = await this.storage.getBuffer(asset.storageKey);
    const compressed = await compressedCopies(original);
    const plain = compressed ? null : jpegDeliveryCopy(original);
    const copy = compressed ?? (plain && { preview: plain.bytes, thumbnail: null, widthPx: plain.widthPx, heightPx: plain.heightPx });
    const now = new Date();
    if (!copy) {
      await this.db.tenantTx(companyId, (tx) =>
        tx.update(evidenceAssets).set({ variantsStatus: 'failed', updatedAt: now }).where(and(eq(evidenceAssets.id, asset.id), eq(evidenceAssets.variantsStatus, 'pending'))),
      );
      this.logger.warn(`No delivery copy for ${asset.reference}: ${asset.contentType} is not an image this build can process`);
      return;
    }
    const key = StorageService.companyKey(companyId, 'evidence', asset.jobId, `${asset.id}-preview.jpg`);
    const options = { contentType: 'image/jpeg', metadata: { assetId: asset.id, derivedFrom: asset.sha256 } };
    await this.storage.put(key, copy.preview, options);
    let thumbnailKey = key;
    if (copy.thumbnail) {
      thumbnailKey = StorageService.companyKey(companyId, 'evidence', asset.jobId, `${asset.id}-thumb.jpg`);
      await this.storage.put(thumbnailKey, copy.thumbnail, options);
    }
    await this.db.tenantTx(companyId, (tx) =>
      tx
        .update(evidenceAssets)
        .set({
          previewKey: key,
          thumbnailKey,
          variantsStatus: 'ready',
          variantsReadyAt: now,
          widthPx: asset.widthPx ?? copy.widthPx,
          heightPx: asset.heightPx ?? copy.heightPx,
          updatedAt: now,
        })
        .where(and(eq(evidenceAssets.id, asset.id), eq(evidenceAssets.variantsStatus, 'pending'))),
    );
  }
}
