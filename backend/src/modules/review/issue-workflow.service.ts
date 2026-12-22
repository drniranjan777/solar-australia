import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { ReferenceService, tenantCounter } from '../../core/references/reference.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import {
  evidenceAssets,
  jobs,
  jobTasks,
  reviewDecisions,
  reviewIssues,
  reviewQueueItems,
  serialRecords,
  taskAttempts,
  type IssueFieldContext,
  type IssueReasonCode,
  type ReviewDecisionValue,
} from '../../database/schema';
import { channelsFor } from '../assignments/notification-channels';
import { companyTimezone } from '../evidence/evidence-support';
import { EvidenceService } from '../evidence/evidence.service';
import { JobsService } from '../jobs/jobs.service';
import { ReadinessService } from './readiness.service';
import { independentReviewConflict, longStamp, messageChannels, reasonLabel, type NotifyChannel } from './review-rules';
import {
  companyRequiresIndependentReview,
  independentReviewError,
  memberById,
  priorWork,
  reviewSettings,
  slotLabels,
  targetLabel,
  teamMember,
  type IssueRow,
  type MemberInfo,
  type TaskInfo,
} from './review-support';

type JobRow = typeof jobs.$inferSelect;

/** Job statuses from which a hold may be placed (jobs_on_hold_ck statusBeforeHold). */
const HOLDABLE = new Set(['assigned', 'in_progress', 'field_submitted', 'in_review', 'correction']);

/**
 * State changes of the correction loop and compliance holds, shared by the office (C15, C40, C44, C45),
 * field (M16, M30) and approval flows. Every method runs inside the caller's tenant transaction and
 * records review_decisions, audit entries, queue items and notifications in that transaction.
 */
@Injectable()
export class IssueWorkflowService {
  constructor(
    private readonly jobs: JobsService,
    private readonly evidence: EvidenceService,
    private readonly readiness: ReadinessService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly references: ReferenceService,
  ) {}

  /** Approved, exported and cancelled jobs are read-only; drafts have no checklist yet. */
  assertOpenJob(job: JobRow): void {
    if (job.status === 'draft') throw new BusinessRuleError('JOB_NOT_ASSIGNED', 'Assign the job before raising issues on it.');
    if (job.status === 'cancelled') throw new BusinessRuleError('JOB_LOCKED', 'This job was cancelled; its evidence can no longer be reviewed.');
    if (job.status === 'approved' || job.status === 'exported') {
      throw new BusinessRuleError('JOB_LOCKED', `Version v${job.approvedMaterialVersion ?? job.materialVersion} is approved and locked. A material change reopens review.`);
    }
  }

  async lockJob(tx: Tx, jobId: string): Promise<JobRow> {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    return job!;
  }

  /** Validates the assignee of a correction (C15 "Assign to"). */
  async assignee(tx: Tx, job: JobRow, userId: string | undefined): Promise<MemberInfo> {
    if (!userId) throw ValidationFailedError.field('assigneeUserId', 'Choose who must act on this request.');
    const member = await teamMember(tx, job.id, userId);
    if (!member) {
      const user = firstRow<{ name: string }>(
        await tx.execute(sql`select btrim(u.first_name || ' ' || u.last_name) as name from memberships m join users u on u.id = m.user_id
          where m.company_id = ${job.companyId} and m.user_id = ${userId} limit 1`),
      );
      if (!user) throw ValidationFailedError.field('assigneeUserId', 'Choose a member of the job team.');
      throw new BusinessRuleError('ASSIGNEE_NOT_ELIGIBLE', `${user.name} can’t take this task: they are not on the job team.`, { field: 'assigneeUserId' });
    }
    if (!member.canCorrect) {
      throw new BusinessRuleError('ASSIGNEE_NOT_ELIGIBLE', `${member.name} can’t take this task: their role can’t resubmit corrections.`, { field: 'assigneeUserId' });
    }
    return member;
  }

  /** Due time must be in the future (C15). */
  dueAt(value: string | undefined, now = new Date()): Date {
    if (!value) throw ValidationFailedError.field('dueAt', 'Choose a due date and time.');
    const due = new Date(value);
    if (Number.isNaN(due.getTime()) || due.getTime() <= now.getTime()) throw ValidationFailedError.field('dueAt', 'Choose a due time in the future.');
    return due;
  }

  instructions(value: string | undefined | null): string {
    const text = (value ?? '').trim();
    if (text.length < 10 || text.length > 1000) throw ValidationFailedError.field('instructions', 'Write instructions of 10 to 1,000 characters.');
    return text;
  }

  reason(value: string | undefined | null, field = 'reason', message = 'Give a reason of 10 to 1,000 characters.'): string {
    const text = (value ?? '').trim();
    if (text.length < 10 || text.length > 1000) throw ValidationFailedError.field(field, message);
    return text;
  }

  async allowedReason(tx: Tx, code: string): Promise<void> {
    const { reasonCodes } = await reviewSettings(tx);
    if (!reasonCodes.includes(code)) throw ValidationFailedError.field('reasonCode', 'Choose one of the listed reasons.');
  }

  /** Slots a correction acts on: the named ones, or every applicable slot of the task. */
  private async targetSlotNos(tx: Tx, issue: Pick<IssueRow, 'jobTaskId' | 'slotIds'>): Promise<number[]> {
    const rows = issue.slotIds.length
      ? rowsOf<{ slot_no: number }>(await tx.execute(sql`select slot_no from job_task_slots where job_task_id = ${issue.jobTaskId} and id in (${sql.join(issue.slotIds.map((id) => sql`${id}::uuid`), sql`, `)})`))
      : rowsOf<{ slot_no: number }>(await tx.execute(sql`select slot_no from job_task_slots where job_task_id = ${issue.jobTaskId} and applicability <> 'not_required'`));
    return rows.map((r) => Number(r.slot_no));
  }

  /** Moves the named attempt and the unaccepted records of the targeted slots to returned. */
  private async returnRecords(tx: Tx, actor: Actor, issue: IssueRow, note: string): Promise<void> {
    const now = new Date();
    if (issue.attemptId) {
      await tx
        .update(taskAttempts)
        .set({ status: 'returned', returnedAt: now, returnedBy: actor.userId, updatedAt: now })
        .where(and(eq(taskAttempts.id, issue.attemptId), inArray(taskAttempts.status, ['submitted', 'conflict'])));
    }
    const slotNos = await this.targetSlotNos(tx, issue);
    if (slotNos.length) {
      await tx
        .update(evidenceAssets)
        .set({ reviewStatus: 'returned', reviewedAt: now, reviewedBy: actor.userId, reviewNote: note.slice(0, 1000), updatedAt: now })
        .where(and(eq(evidenceAssets.jobTaskId, issue.jobTaskId!), inArray(evidenceAssets.slotNo, slotNos), inArray(evidenceAssets.reviewStatus, ['pending', 'flagged'])));
      await tx
        .update(serialRecords)
        .set({ status: 'returned', reviewedAt: now, reviewedBy: actor.userId, reviewNote: note.slice(0, 500), updatedAt: now, rowVersion: sql`${serialRecords.rowVersion} + 1` as never })
        .where(and(eq(serialRecords.jobTaskId, issue.jobTaskId!), inArray(serialRecords.slotNo, slotNos), eq(serialRecords.status, 'pending_review')));
    }
    await tx
      .update(jobTasks)
      .set({ status: 'returned', returnedAt: now, lastActivityAt: now, updatedAt: now, rowVersion: sql`${jobTasks.rowVersion} + 1` as never })
      .where(and(eq(jobTasks.id, issue.jobTaskId!), sql`${jobTasks.status} not in ('not_required', 'blocked', 'on_hold')`));
  }

  /** Job → correction (when allowed) and the read-model issue flag. */
  private async jobToCorrection(tx: Tx, actor: Actor, job: JobRow, reference: string): Promise<JobRow> {
    let current = job;
    if (this.jobs.canTransition(job.status, 'correction')) {
      current = await this.jobs.transition(tx, actor, job, 'correction', {
        reasonCode: 'correction_requested',
        reason: `Correction ${reference} requested`,
        set: { correctionRequestedAt: new Date(), correctionRequestedBy: actor.userId },
      });
    }
    await this.refreshIssueState(tx, current.id);
    return current;
  }

  /** jobs.audit_issue_state from the active issues (none, open, escalated). */
  async refreshIssueState(tx: Tx, jobId: string): Promise<void> {
    const row = firstRow<{ holds: number; others: number }>(
      await tx.execute(sql`select count(*) filter (where kind = 'hold')::int as holds, count(*) filter (where kind <> 'hold')::int as others
        from review_issues where job_id = ${jobId} and status in ('open', 'resubmitted', 'under_assessment')`),
    );
    const state = Number(row?.holds ?? 0) > 0 ? 'escalated' : Number(row?.others ?? 0) > 0 ? 'open' : 'none';
    await tx.update(jobs).set({ auditIssueState: state, readModelUpdatedAt: new Date() }).where(eq(jobs.id, jobId));
  }

  /** Correction → review once nothing waits on the field (no open corrections remain). */
  async jobBackToReview(tx: Tx, actor: Actor, jobId: string): Promise<JobRow> {
    const job = await this.lockJob(tx, jobId);
    const waiting = firstRow<{ n: number }>(
      await tx.execute(sql`select count(*)::int as n from review_issues where job_id = ${jobId} and kind <> 'hold' and status = 'open'`),
    );
    if (job.status === 'correction' && Number(waiting?.n ?? 0) === 0) {
      return this.jobs.transition(tx, actor, job, 'in_review', { reasonCode: 'corrections_answered', reason: 'Corrections answered', set: { reviewStartedAt: new Date(), reviewStartedBy: actor.userId } });
    }
    return job;
  }

  async decision(
    tx: Tx,
    actor: Actor,
    issue: IssueRow,
    decision: ReviewDecisionValue,
    opts: { previousStatus: string; resultingStatus: string; reasonCode?: string | null; reason?: string | null; jobVersion: number; idempotencyKey?: string | null; confirmations?: string[]; selfReview?: boolean },
  ): Promise<void> {
    await tx.insert(reviewDecisions).values({
      companyId: issue.companyId,
      jobId: issue.jobId,
      targetType: 'issue',
      jobTaskId: issue.jobTaskId,
      attemptId: issue.attemptId,
      assetId: issue.assetId,
      serialRecordId: issue.serialRecordId,
      issueId: issue.id,
      decision,
      reasonCode: (opts.reasonCode ?? null) as IssueReasonCode | null,
      reason: opts.reason ?? null,
      confirmations: (opts.confirmations ?? []) as never,
      reviewerId: actor.userId,
      reviewerMembershipId: actor.membershipId ?? null,
      previousStatus: opts.previousStatus,
      resultingStatus: opts.resultingStatus,
      issueRound: issue.round,
      selfReview: opts.selfReview ?? false,
      jobVersion: opts.jobVersion,
      idempotencyKey: opts.idempotencyKey ?? null,
    });
  }

  async resolveQueue(tx: Tx, actor: Actor, issueId: string, itemTypes: string[]): Promise<void> {
    await tx
      .update(reviewQueueItems)
      .set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: actor.userId, updatedAt: new Date() })
      .where(and(eq(reviewQueueItems.sourceType, 'issue'), eq(reviewQueueItems.sourceId, issueId), eq(reviewQueueItems.status, 'open'), inArray(reviewQueueItems.itemType, itemTypes as never[])));
  }

  async queue(tx: Tx, issue: IssueRow, itemType: 'resubmission' | 'compliance_hold'): Promise<void> {
    await tx
      .insert(reviewQueueItems)
      .values({
        companyId: issue.companyId,
        jobId: issue.jobId,
        itemType,
        sourceType: 'issue',
        sourceId: issue.id,
        blocking: true,
        jobTaskId: issue.jobTaskId,
        dueAt: issue.dueAt,
        reviewerMembershipId: issue.reviewerMembershipId,
        waitingSince: new Date(),
        status: 'open',
      })
      .onConflictDoNothing();
  }

  /** Adds (or keeps) the C18 "Ready" item when every approval gate passes; resolves it otherwise. */
  async syncReadyItem(tx: Tx, jobId: string, actorUserId: string | null): Promise<void> {
    const job = (await tx.select().from(jobs).where(eq(jobs.id, jobId)).limit(1))[0];
    if (!job) return;
    const eligible = job.status === 'in_review' || job.status === 'field_submitted';
    const ready = eligible && (await this.readiness.compute(tx, job)).overall === 'ready';
    if (ready) {
      await tx
        .insert(reviewQueueItems)
        .values({
          companyId: job.companyId,
          jobId: job.id,
          itemType: 'ready_for_approval',
          sourceType: 'job',
          sourceId: job.id,
          blocking: false,
          reviewerMembershipId: job.reviewerMembershipId,
          waitingSince: new Date(),
          status: 'open',
        })
        .onConflictDoNothing();
    } else {
      await tx
        .update(reviewQueueItems)
        .set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: actorUserId, updatedAt: new Date() })
        .where(and(eq(reviewQueueItems.sourceType, 'job'), eq(reviewQueueItems.sourceId, job.id), eq(reviewQueueItems.itemType, 'ready_for_approval'), eq(reviewQueueItems.status, 'open')));
    }
  }

  // ================================================================== correction sent (C15)

  /**
   * Sends a correction: issue open, the named attempt and unaccepted records of the targeted slots
   * returned, the task returned, the job moved to correction, the assignee notified per channel.
   * Accepted records are never touched (BRD p9).
   */
  async send(tx: Tx, actor: Actor, job: JobRow, issue: IssueRow, task: TaskInfo, owner: MemberInfo, opts: { idempotencyKey?: string | null; previousStatus: string; decision?: ReviewDecisionValue }): Promise<{ issue: IssueRow; job: JobRow }> {
    await this.returnRecords(tx, actor, issue, issue.instructions ?? '');
    const current = await this.jobToCorrection(tx, actor, job, issue.reference);
    await this.decision(tx, actor, issue, opts.decision ?? 'return', {
      previousStatus: opts.previousStatus,
      resultingStatus: 'open',
      reasonCode: issue.reasonCode,
      reason: issue.instructions,
      jobVersion: job.materialVersion,
      idempotencyKey: opts.idempotencyKey ?? null,
    });
    const labels = await slotLabels(tx, task.id);
    const target = targetLabel(task.label, issue.slotIds, labels);
    const attemptNo = issue.attemptId ? firstRow<{ attempt_no: number }>(await tx.execute(sql`select attempt_no from task_attempts where id = ${issue.attemptId}`))?.attempt_no : null;
    await this.audit.record(
      {
        action: issue.round > 1 ? 'issue.returned_again' : 'issue.sent',
        entityType: 'review_issue',
        entityId: issue.id,
        jobId: job.id,
        summary: `Requested correction ${issue.reference} on ${task.label}${attemptNo ? ` (attempt ${String(attemptNo).padStart(2, '0')})` : ''}`,
        after: { reference: issue.reference, round: issue.round, taskId: task.id, slots: issue.slotIds, attemptId: issue.attemptId, reasonCode: issue.reasonCode, owner: owner.name, dueAt: issue.dueAt?.toISOString() ?? null },
        reason: issue.instructions,
        referenceDisplay: issue.reference,
      },
      tx,
    );
    await this.notifyOwner(tx, job, issue, owner, target);
    return { issue, job: current };
  }

  /** Correction request to the assignee: in-app always, plus the chosen channels the person can receive (C15 Notification). */
  async notifyOwner(tx: Tx, job: JobRow, issue: IssueRow, owner: MemberInfo, target: string): Promise<void> {
    const tz = await companyTimezone(tx, job.companyId);
    const configured = await channelsFor(tx, job.companyId, 'correction_request');
    const chosen = messageChannels(issue.notifyChannels as NotifyChannel[], { email: owner.email, mobileVerified: owner.mobileVerified });
    const channels = [...chosen, ...(configured.includes('push') ? (['push'] as const) : [])];
    const company = firstRow<{ name: string }>(await tx.execute(sql`select trading_name as name from companies where id = ${job.companyId}`));
    await this.notifier.notify(
      {
        userIds: [owner.userId],
        companyId: job.companyId,
        type: 'issue.correction_requested',
        title: `Correction requested on ${job.jobNumber}`,
        body: `${target}: ${issue.instructions ?? reasonLabel(issue.reasonCode)}`.slice(0, 500),
        severity: 'warning',
        link: `/issues/${issue.id}`,
        entityType: 'review_issue',
        entityId: issue.id,
        jobId: job.id,
        requiresAction: 'response',
        channels,
        templateKey: 'correction_request',
        variables: {
          'recipient.first_name': owner.firstName,
          'job.number': job.jobNumber,
          'company.name': company?.name ?? '',
          'issue.title': `${issue.reference} ${reasonLabel(issue.reasonCode)}`,
          'issue.summary': issue.instructions ?? '',
          'issue.item': target,
          'due.time': longStamp(issue.dueAt, tz) ?? '',
        },
      },
      tx,
    );
  }

  // ================================================================== resubmission received (M16)

  /**
   * Marks a correction resubmitted by an attempt that left draft: queue item for the reviewer, job back
   * to review when nothing else waits on the field, reviewer notified. Idempotent per attempt.
   */
  async markResubmitted(tx: Tx, actor: Actor | null, issueId: string, attempt: { id: string; submittedBy: string; submittedAt: Date | null; attemptNo: number }): Promise<IssueRow | null> {
    const [issue] = await tx.select().from(reviewIssues).where(eq(reviewIssues.id, issueId)).for('update');
    if (!issue || issue.status !== 'open' || issue.resubmittedAttemptId === attempt.id) return issue ?? null;
    const now = new Date();
    const [updated] = await tx
      .update(reviewIssues)
      .set({ status: 'resubmitted', resubmittedAttemptId: attempt.id, resubmittedAt: attempt.submittedAt ?? now, updatedAt: now, rowVersion: issue.rowVersion + 1 })
      .where(eq(reviewIssues.id, issue.id))
      .returning();
    await this.queue(tx, updated!, 'resubmission');
    if (actor) await this.jobBackToReview(tx, actor, issue.jobId);
    else await this.systemBackToReview(tx, issue.jobId);
    await this.refreshIssueState(tx, issue.jobId);
    const job = (await tx.select().from(jobs).where(eq(jobs.id, issue.jobId)))[0]!;
    const task = issue.jobTaskId ? firstRow<{ label: string }>(await tx.execute(sql`select label from job_tasks where id = ${issue.jobTaskId}`)) : undefined;
    const submitter = firstRow<{ name: string }>(await tx.execute(sql`select btrim(first_name || ' ' || last_name) as name from users where id = ${attempt.submittedBy}`));
    await this.audit.record(
      {
        action: 'issue.resubmitted',
        entityType: 'review_issue',
        entityId: issue.id,
        jobId: issue.jobId,
        companyId: issue.companyId,
        summary: `${submitter?.name ?? 'The assignee'} resubmitted ${task?.label ?? 'the task'} (attempt ${String(attempt.attemptNo).padStart(2, '0')}) for ${issue.reference}`,
        after: { attemptId: attempt.id, attemptNo: attempt.attemptNo },
        referenceDisplay: issue.reference,
        ...(actor ? {} : { actorType: 'system' as const, actorLabel: 'Field sync' }),
      },
      tx,
    );
    const reviewer = await memberById(tx, issue.reviewerMembershipId);
    if (reviewer) {
      const configured = await channelsFor(tx, issue.companyId, 'resubmission_received');
      const channels = configured.filter((c) => (c === 'email' ? !!reviewer.email : c === 'sms' ? reviewer.mobileVerified : c !== 'push'));
      const company = firstRow<{ name: string }>(await tx.execute(sql`select trading_name as name from companies where id = ${issue.companyId}`));
      await this.notifier.notify(
        {
          userIds: [reviewer.userId],
          companyId: issue.companyId,
          type: 'issue.resubmitted',
          title: `${submitter?.name ?? 'The assignee'} resubmitted ${task?.label ?? 'a task'} on ${job.jobNumber}`,
          body: `Review the new attempt for ${issue.reference} before approving.`,
          link: `/jobs/${issue.jobId}/audit/${issue.id}/review`,
          entityType: 'review_issue',
          entityId: issue.id,
          jobId: issue.jobId,
          requiresAction: 'approval',
          channels,
          templateKey: 'resubmission_received',
          variables: {
            'recipient.first_name': reviewer.firstName,
            'job.number': job.jobNumber,
            'company.name': company?.name ?? '',
            'issue.title': `${issue.reference} ${reasonLabel(issue.reasonCode)}`,
            'issue.summary': updated!.instructions ?? '',
            'issue.item': task?.label ?? '',
            'due.time': '',
            'submitted.by': submitter?.name ?? '',
          },
        },
        tx,
      );
    }
    return updated!;
  }

  /** Worker variant of jobBackToReview (no user actor): writes the state history as the system. */
  private async systemBackToReview(tx: Tx, jobId: string): Promise<void> {
    const job = await this.lockJob(tx, jobId);
    const waiting = firstRow<{ n: number }>(await tx.execute(sql`select count(*)::int as n from review_issues where job_id = ${jobId} and kind <> 'hold' and status = 'open'`));
    if (job.status !== 'correction' || Number(waiting?.n ?? 0) > 0) return;
    const rows = await tx
      .update(jobs)
      .set({ status: 'in_review', reviewStartedAt: new Date(), updatedAt: new Date(), rowVersion: sql`${jobs.rowVersion} + 1` })
      .where(and(eq(jobs.id, jobId), eq(jobs.status, 'correction')))
      .returning();
    if (rows.length) {
      await tx.execute(sql`insert into job_state_history (company_id, job_id, from_status, to_status, material_version, reason_code, reason, actor_type)
        values (${job.companyId}, ${jobId}, 'correction', 'in_review', ${rows[0]!.materialVersion}, 'corrections_answered', 'Corrections answered', 'system')`);
    }
  }

  // ================================================================== accept resubmission (C44, C45)

  /**
   * Accepts the resubmitted attempt: its pending records are accepted (each with its own decision row),
   * the task recounted, the attempt accepted and the issue closed. Refuses own work (independent review)
   * and records that cannot count (duplicate, restricted, integrity, unresolved location exception).
   */
  async acceptResubmission(tx: Tx, actor: Actor, job: JobRow, issue: IssueRow, opts: { idempotencyKey?: string | null; confirmations?: string[] } = {}): Promise<IssueRow> {
    if (!actor.permissions.has('evidence.review')) throw new ForbiddenError('You don’t have permission to accept resubmissions.');
    if (issue.status !== 'resubmitted' || !issue.resubmittedAttemptId) throw new ConflictError('NOT_RESUBMITTED', 'There is no resubmission to accept.');
    const { pairs } = await reviewSettings(tx);
    const own = await priorWork(tx, job.id, actor.userId, issue.resubmittedAttemptId);
    if (independentReviewConflict('evidence.review', own, pairs, await companyRequiresIndependentReview(tx, job.companyId))) throw independentReviewError();
    const now = new Date();
    const assets = rowsOf<{ id: string; review_status: string; restricted: boolean; sha_ok: boolean; location_open: boolean; captured_by: string; slot_no: number; attempt_id: string }>(
      await tx.execute(sql`select a.id, a.review_status, (a.restricted_reason is not null and a.restricted_released_at is null) as restricted, (a.sha256 = a.device_sha256) as sha_ok,
          (a.location_status <> 'ok' and not a.location_exception_accepted) as location_open, a.captured_by, a.slot_no, a.attempt_id
        from task_attempt_items i join evidence_assets a on a.id = i.asset_id
        where i.attempt_id = ${issue.resubmittedAttemptId} and a.review_status in ('pending', 'flagged') for update of a`),
    );
    const serials = rowsOf<{ id: string; status: string; restricted: boolean; captured_by: string; attempt_id: string }>(
      await tx.execute(sql`select r.id, r.status, (r.restricted_reason is not null) as restricted, r.captured_by, r.attempt_id
        from task_attempt_items i join serial_records r on r.id = i.serial_record_id
        where i.attempt_id = ${issue.resubmittedAttemptId} and r.status in ('pending_review', 'duplicate') for update of r`),
    );
    if (assets.some((a) => a.captured_by === actor.userId) || serials.some((s) => s.captured_by === actor.userId)) throw independentReviewError();
    if (serials.some((s) => s.status === 'duplicate')) throw new BusinessRuleError('DUPLICATE_SERIAL', 'A serial of this resubmission is already registered on another job. Resolve the duplicate before accepting.');
    if (serials.some((s) => s.restricted) || assets.some((a) => a.restricted)) throw new BusinessRuleError('RESTRICTED_REVIEW', 'Release the restricted records of this resubmission before accepting it.');
    if (assets.some((a) => !a.sha_ok)) throw new BusinessRuleError('INTEGRITY_MISMATCH', 'A file’s checksum does not match the device’s, so the resubmission can’t be accepted.');
    if (assets.some((a) => a.location_open)) throw new BusinessRuleError('LOCATION_EXCEPTION', 'Review the location exception on the evidence item before accepting the resubmission.');

    for (const a of assets) {
      await tx.update(evidenceAssets).set({ reviewStatus: 'accepted', reviewedAt: now, reviewedBy: actor.userId, updatedAt: now }).where(eq(evidenceAssets.id, a.id));
      await tx.insert(reviewDecisions).values({
        companyId: job.companyId, jobId: job.id, targetType: 'asset', jobTaskId: issue.jobTaskId, attemptId: a.attempt_id, assetId: a.id, issueId: issue.id,
        decision: 'accept', reviewerId: actor.userId, reviewerMembershipId: actor.membershipId ?? null, previousStatus: a.review_status, resultingStatus: 'accepted', issueRound: issue.round, jobVersion: job.materialVersion,
      });
    }
    for (const s of serials) {
      await tx.update(serialRecords).set({ status: 'accepted', reviewedAt: now, reviewedBy: actor.userId, updatedAt: now, rowVersion: sql`${serialRecords.rowVersion} + 1` as never }).where(eq(serialRecords.id, s.id));
      await tx.insert(reviewDecisions).values({
        companyId: job.companyId, jobId: job.id, targetType: 'serial_record', jobTaskId: issue.jobTaskId, attemptId: s.attempt_id, serialRecordId: s.id, issueId: issue.id,
        decision: 'accept', confirmations: (opts.confirmations ?? []) as never, reviewerId: actor.userId, reviewerMembershipId: actor.membershipId ?? null, previousStatus: s.status, resultingStatus: 'accepted', issueRound: issue.round, jobVersion: job.materialVersion,
      });
    }
    await tx
      .update(taskAttempts)
      .set({ status: 'accepted', acceptedAt: now, acceptedBy: actor.userId, updatedAt: now })
      .where(and(eq(taskAttempts.id, issue.resubmittedAttemptId), inArray(taskAttempts.status, ['submitted', 'conflict'])));
    const task = await this.evidence.refreshTask(tx, issue.jobTaskId!, actor);
    const [resolved] = await tx
      .update(reviewIssues)
      .set({ status: 'resolved', resolution: 'accepted_resubmission', resolvedAt: now, resolvedBy: actor.userId, updatedAt: now, rowVersion: issue.rowVersion + 1 })
      .where(eq(reviewIssues.id, issue.id))
      .returning();
    await this.resolveQueue(tx, actor, issue.id, ['resubmission']);
    for (const s of serials) await this.evidence.resolveQueue(tx, actor, 'serial_record', s.id, ['duplicate_serial', 'restricted_review']);
    await this.decision(tx, actor, issue, 'accept_resubmission', {
      previousStatus: 'resubmitted',
      resultingStatus: 'resolved',
      jobVersion: job.materialVersion,
      idempotencyKey: opts.idempotencyKey ?? null,
      confirmations: opts.confirmations,
    });
    await this.jobBackToReview(tx, actor, job.id);
    await this.refreshIssueState(tx, job.id);
    const attemptNo = firstRow<{ attempt_no: number }>(await tx.execute(sql`select attempt_no from task_attempts where id = ${issue.resubmittedAttemptId}`))?.attempt_no ?? 0;
    await this.audit.record(
      {
        action: 'issue.resolved',
        entityType: 'review_issue',
        entityId: issue.id,
        jobId: job.id,
        summary: `Approved resubmission ${issue.reference} (attempt ${String(attemptNo).padStart(2, '0')})`,
        before: { status: 'resubmitted' },
        after: { status: 'resolved', resolution: 'accepted_resubmission', acceptedAssets: assets.length, acceptedSerials: serials.length, taskStatus: task.status },
        referenceDisplay: issue.reference,
      },
      tx,
    );
    const owner = await memberById(tx, issue.ownerMembershipId);
    if (owner) {
      await this.notifier.notify(
        { userIds: [owner.userId], companyId: job.companyId, type: 'issue.resolved', title: `${issue.reference} accepted`, body: `Your resubmission on ${job.jobNumber} was accepted.`, severity: 'success', link: `/issues/${issue.id}`, entityType: 'review_issue', entityId: issue.id, jobId: job.id },
        tx,
      );
    }
    await this.syncReadyItem(tx, job.id, actor.userId);
    return resolved!;
  }

  // ================================================================== compliance holds (C15 escalate, M30, M48)

  async placeHold(
    tx: Tx,
    actor: Actor,
    job: JobRow,
    task: TaskInfo,
    input: { reasonCode: IssueReasonCode; details: string; slotIds: string[]; raisedVia: 'office' | 'field'; idempotencyKey?: string | null; fieldContext?: IssueFieldContext | null; escalatedFrom?: IssueRow | null },
  ): Promise<{ issue: IssueRow; job: JobRow }> {
    this.assertOpenJob(job);
    const existing = firstRow<{ id: string; reference: string }>(
      await tx.execute(sql`select id, reference from review_issues where job_task_id = ${task.id} and kind = 'hold' and status in ('open', 'under_assessment') limit 1`),
    );
    if (existing) throw new ConflictError('HOLD_EXISTS', `${existing.reference} already holds this task for compliance review.`, { issueId: existing.id, reference: existing.reference });
    const now = new Date();
    const reference = await this.references.next(tenantCounter('issue.hold', job.companyId), 'HOLD', { pad: 2 }, tx);
    const [issue] = await tx
      .insert(reviewIssues)
      .values({
        reference,
        companyId: job.companyId,
        jobId: job.id,
        jobTaskId: task.id,
        attemptId: input.escalatedFrom?.attemptId ?? null,
        slotIds: input.slotIds,
        kind: 'hold',
        severity: 'blocker',
        reasonCode: input.reasonCode,
        reasonText: input.details,
        correctionPath: 'escalate_historic',
        raisedVia: input.raisedVia,
        idempotencyKey: input.idempotencyKey ?? null,
        ownerMembershipId: input.escalatedFrom?.ownerMembershipId ?? (input.raisedVia === 'field' ? (actor.membershipId ?? null) : null),
        reviewerMembershipId: job.reviewerMembershipId ?? input.escalatedFrom?.reviewerMembershipId ?? (input.raisedVia === 'office' ? (actor.membershipId ?? null) : null),
        jobVersion: job.materialVersion,
        status: 'under_assessment',
        raisedBy: actor.userId,
        raisedByMembershipId: actor.membershipId ?? null,
        deviceId: input.raisedVia === 'field' ? (actor.deviceId ?? null) : null,
        sentBy: actor.userId,
        sentAt: now,
        assessmentStartedAt: now,
        escalatedFromIssueId: input.escalatedFrom?.id ?? null,
        fieldContext: input.fieldContext ?? null,
      })
      .returning();
    await tx
      .update(jobTasks)
      .set({ status: 'on_hold', lastActivityAt: now, updatedAt: now, rowVersion: sql`${jobTasks.rowVersion} + 1` as never })
      .where(and(eq(jobTasks.id, task.id), sql`${jobTasks.status} not in ('accepted', 'not_required')`));
    if (task.current_attempt_id) {
      await tx.update(taskAttempts).set({ status: 'on_hold', heldAt: now, updatedAt: now }).where(and(eq(taskAttempts.id, task.current_attempt_id), inArray(taskAttempts.status, ['submitted', 'conflict', 'returned'])));
    }
    let current = job;
    if (job.status !== 'on_hold' && HOLDABLE.has(job.status)) {
      current = await this.jobs.transition(tx, actor, job, 'on_hold', {
        reasonCode: 'compliance_hold',
        reason: `${reference}: ${reasonLabel(input.reasonCode)}`,
        set: { onHoldAt: now, onHoldBy: actor.userId, holdReason: `${reference}: ${reasonLabel(input.reasonCode)} — ${input.details}`.slice(0, 500), statusBeforeHold: job.status as never },
      });
    }
    await this.queue(tx, issue!, 'compliance_hold');
    await this.decision(tx, actor, issue!, 'hold', { previousStatus: 'none', resultingStatus: 'under_assessment', reasonCode: input.reasonCode, reason: input.details, jobVersion: job.materialVersion, idempotencyKey: input.idempotencyKey ?? null });
    await this.refreshIssueState(tx, job.id);
    await this.audit.record(
      {
        action: 'issue.hold_placed',
        entityType: 'review_issue',
        entityId: issue!.id,
        jobId: job.id,
        summary: `Placed compliance hold ${reference} on ${task.label}${input.escalatedFrom ? ` (escalated from ${input.escalatedFrom.reference})` : ''}`,
        after: { reference, taskId: task.id, reasonCode: input.reasonCode, raisedVia: input.raisedVia, localSearch: input.fieldContext?.localSearch ?? null },
        reason: input.details,
        referenceDisplay: reference,
      },
      tx,
    );
    const assessors = rowsOf<{ user_id: string }>(
      await tx.execute(sql`select distinct m.user_id from memberships m join membership_roles mr on mr.membership_id = m.id join roles r on r.id = mr.role_id
        join role_permissions rp on rp.role_id = r.id where m.company_id = ${job.companyId} and m.status = 'active' and m.web_access and r.archived_at is null and rp.permission = 'compliance.assess'`),
    ).map((r) => r.user_id);
    await this.notifier.notify(
      {
        userIds: assessors.filter((id) => id !== actor.userId),
        companyId: job.companyId,
        type: 'issue.hold_placed',
        title: `Compliance hold ${reference} on ${job.jobNumber}`,
        body: `${task.label}: ${reasonLabel(input.reasonCode)}. Approval is blocked until the hold is assessed.`,
        severity: 'warning',
        link: `/jobs/${job.id}/audit/${issue!.id}`,
        entityType: 'review_issue',
        entityId: issue!.id,
        jobId: job.id,
        requiresAction: 'approval',
      },
      tx,
    );
    return { issue: issue!, job: current };
  }

  /**
   * Assessment of a compliance hold (BRD p9 "accept authentic contemporaneous records or mark eligibility
   * unresolved", gap BRD-p09-32). Both close the hold; eligibility_unresolved keeps approval blocked.
   */
  async assessHold(tx: Tx, actor: Actor, job: JobRow, issue: IssueRow, action: 'accept_records' | 'mark_eligibility_unresolved', reason: string, key?: string | null): Promise<IssueRow> {
    if (!actor.permissions.has('compliance.assess')) throw new ForbiddenError('You don’t have permission to assess compliance holds.');
    if (issue.kind !== 'hold' || !['open', 'under_assessment'].includes(issue.status)) throw new ConflictError('NOT_UNDER_ASSESSMENT', 'Only an active compliance hold can be assessed.');
    const now = new Date();
    const resolution = action === 'accept_records' ? 'records_accepted' : 'eligibility_unresolved';
    const [resolved] = await tx
      .update(reviewIssues)
      .set({ status: 'resolved', resolution, resolutionNote: reason, resolvedAt: now, resolvedBy: actor.userId, updatedAt: now, rowVersion: issue.rowVersion + 1 })
      .where(eq(reviewIssues.id, issue.id))
      .returning();
    if (issue.escalatedFromIssueId) {
      await tx
        .update(reviewIssues)
        .set({ status: 'resolved', resolution, resolutionNote: `Closed with ${issue.reference}: ${reason}`.slice(0, 1000), resolvedAt: now, resolvedBy: actor.userId, updatedAt: now, rowVersion: sql`${reviewIssues.rowVersion} + 1` as never })
        .where(and(eq(reviewIssues.id, issue.escalatedFromIssueId), inArray(reviewIssues.status, ['open', 'resubmitted', 'under_assessment'])));
      await this.resolveQueue(tx, actor, issue.escalatedFromIssueId, ['resubmission']);
    }
    await this.resolveQueue(tx, actor, issue.id, ['compliance_hold']);
    await this.decision(tx, actor, issue, action, { previousStatus: issue.status, resultingStatus: 'resolved', reason, jobVersion: job.materialVersion, idempotencyKey: key ?? null });
    // The task leaves the hold; its slots count again from the accepted records.
    await tx
      .update(jobTasks)
      .set({ status: sql`case when ${jobTasks.submittedAt} is not null then 'submitted' else 'in_progress' end` as never, updatedAt: now, rowVersion: sql`${jobTasks.rowVersion} + 1` as never })
      .where(and(eq(jobTasks.id, issue.jobTaskId!), eq(jobTasks.status, 'on_hold')));
    await this.evidence.refreshTask(tx, issue.jobTaskId!, actor);
    let current = await this.lockJob(tx, job.id);
    const holds = firstRow<{ n: number }>(await tx.execute(sql`select count(*)::int as n from review_issues where job_id = ${job.id} and kind = 'hold' and status in ('open', 'under_assessment')`));
    if (current.status === 'on_hold' && Number(holds?.n ?? 0) === 0) {
      const back = (current.statusBeforeHold ?? 'in_review') as JobRow['status'];
      current = await this.jobs.transition(tx, actor, current, back, {
        reasonCode: 'hold_released',
        reason: `${issue.reference} ${resolution === 'records_accepted' ? 'records accepted' : 'eligibility unresolved'}`,
        set: { onHoldAt: null, onHoldBy: null, holdReason: null, statusBeforeHold: null },
      });
    }
    await this.refreshIssueState(tx, job.id);
    await this.audit.record(
      {
        action: action === 'accept_records' ? 'issue.records_accepted' : 'issue.eligibility_unresolved',
        entityType: 'review_issue',
        entityId: issue.id,
        jobId: job.id,
        summary: action === 'accept_records' ? `Accepted contemporaneous records for ${issue.reference}` : `Marked eligibility unresolved for ${issue.reference}`,
        before: { status: issue.status },
        after: { status: 'resolved', resolution, jobStatus: current.status },
        reason,
        referenceDisplay: issue.reference,
      },
      tx,
    );
    const people = [issue.raisedBy, (await memberById(tx, issue.ownerMembershipId))?.userId].filter((v): v is string => !!v && v !== actor.userId);
    await this.notifier.notify(
      {
        userIds: people,
        companyId: job.companyId,
        type: 'issue.hold_resolved',
        title: `${issue.reference} assessed`,
        body: action === 'accept_records' ? `The records were accepted. ${job.jobNumber} can continue.` : `Eligibility is unresolved. ${job.jobNumber} can’t be approved.`,
        severity: action === 'accept_records' ? 'success' : 'warning',
        link: `/issues/${issue.id}`,
        entityType: 'review_issue',
        entityId: issue.id,
        jobId: job.id,
      },
      tx,
    );
    await this.syncReadyItem(tx, job.id, actor.userId);
    return resolved!;
  }
}
