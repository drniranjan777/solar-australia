import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { jobs, reviewDecisions, reviewQueueItems } from '../../database/schema';
import { channelsFor } from '../assignments/notification-channels';
import { normaliseSerial } from '../evidence/capture-rules';
import { EVIDENCE_TOPICS, type EvidenceDecidedEvent, type EvidenceSubmittedEvent } from '../evidence/evidence-support';
import { EvidenceService } from '../evidence/evidence.service';
import { JobsService } from '../jobs/jobs.service';
import type { ApproveJobDto } from './dto/review.dto';
import type { ApproveJobResponse } from './dto/review.response';
import { IssueWorkflowService } from './issue-workflow.service';
import { ReadinessService } from './readiness.service';
import { independentReviewConflict } from './review-rules';
import { companyRequiresIndependentReview, independentReviewError, loadIssue, priorWork, reviewSettings } from './review-support';

type JobRow = typeof jobs.$inferSelect;

/**
 * Job approval (company-admin-2 C19 "Approve report", C45 "Confirm match and approve"; BRD p10 Review →
 * Approved): every gate of ReadinessService must pass, the approver must not have captured or resubmitted
 * work on the job (independent review, roles.separationOfDutiesPairs), and the revision is locked with the
 * approving reviewer recorded. Also keeps issues in step with evidence events from the field.
 */
@Injectable()
export class ReviewsService implements OnModuleInit {
  private readonly logger = new Logger(ReviewsService.name);

  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
    private readonly evidence: EvidenceService,
    private readonly workflow: IssueWorkflowService,
    private readonly readiness: ReadinessService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
  ) {}

  onModuleInit(): void {
    // A resubmission submitted through the generic evidence submit route still moves its issue (M16 backstop).
    this.evidence.subscribe(EVIDENCE_TOPICS.submitted, (e) => this.onSubmitted(e));
    // Any evidence decision may complete the last gate (C18 "Ready").
    this.evidence.subscribe(EVIDENCE_TOPICS.decided, (e) => this.onDecided(e));
  }

  private async onSubmitted(e: EvidenceSubmittedEvent): Promise<void> {
    if (e.kind !== 'resubmission' || !e.issueId) return;
    await this.db.tenantTx(e.companyId, async (tx) => {
      const attempt = firstRow<{ submitted_at: Date | string | null }>(await tx.execute(sql`select submitted_at from task_attempts where id = ${e.attemptId}`));
      await this.workflow.markResubmitted(tx, null, e.issueId!, { id: e.attemptId, submittedBy: e.submittedBy, submittedAt: attempt?.submitted_at ? new Date(attempt.submitted_at) : null, attemptNo: e.attemptNo });
    });
  }

  private async onDecided(e: EvidenceDecidedEvent): Promise<void> {
    await this.db.tenantTx(e.companyId, (tx) => this.workflow.syncReadyItem(tx, e.jobId, null));
  }

  async approve(actor: Actor, jobId: string, dto: ApproveJobDto, idempotencyKey?: string): Promise<ApproveJobResponse> {
    return this.db.tx(async (tx) => {
      const read = await this.jobs.loadForRead(tx, actor, jobId);
      let job = await this.workflow.lockJob(tx, read.id);
      if (job.rowVersion !== dto.expectedVersion) throw ConflictError.stale('job');
      if (job.status === 'approved' || job.status === 'exported') throw new BusinessRuleError('JOB_LOCKED', `Version v${job.approvedMaterialVersion ?? job.materialVersion} is already approved and locked.`);
      if (!['field_submitted', 'in_review', 'correction'].includes(job.status)) {
        throw new BusinessRuleError('NOT_IN_REVIEW', `A job that is ${job.status.replace(/_/g, ' ')} can’t be approved.`);
      }
      const { pairs } = await reviewSettings(tx);
      const requires = await companyRequiresIndependentReview(tx, job.companyId);
      if (independentReviewConflict('jobs.approve', await priorWork(tx, job.id, actor.userId), pairs, requires)) throw independentReviewError();

      let resolvedIssueId: string | null = null;
      if (dto.resolveIssueId) {
        if (!actor.permissions.has('evidence.review')) throw new ForbiddenError('You don’t have permission to accept resubmissions.');
        const issue = await loadIssue(tx, job.companyId, job.id, dto.resolveIssueId, true);
        if (dto.serialId) await this.checkSerial(tx, job, issue.resubmittedAttemptId, issue.jobTaskId, dto);
        await this.workflow.acceptResubmission(tx, actor, job, issue, { idempotencyKey: idempotencyKey ?? null, confirmations: dto.confirmation ? [dto.confirmation] : [] });
        resolvedIssueId = issue.id;
        job = await this.workflow.lockJob(tx, job.id);
      } else if (dto.serialId) {
        throw ValidationFailedError.field('resolveIssueId', 'Name the correction this serial closes.');
      }

      const readiness = await this.readiness.compute(tx, job);
      if (readiness.overall !== 'ready') {
        throw new ConflictError('GATES_NOT_MET', `${readiness.openItemCount} item${readiness.openItemCount === 1 ? '' : 's'} remain open.`, { openItems: readiness.openItems });
      }
      if (job.status !== 'in_review') {
        job = await this.jobs.transition(tx, actor, job, 'in_review', { reasonCode: 'review_started', reason: 'Final review', set: { reviewStartedAt: new Date(), reviewStartedBy: actor.userId } });
      }
      const now = new Date();
      job = await this.jobs.transition(tx, actor, job, 'approved', {
        reasonCode: 'approved',
        reason: `Approved version v${job.materialVersion}`,
        set: { approvedAt: now, approvedBy: actor.userId, approvedMaterialVersion: job.materialVersion },
      });
      await tx.insert(reviewDecisions).values({
        companyId: job.companyId,
        jobId: job.id,
        targetType: 'job',
        decision: 'approve_job',
        confirmations: (dto.confirmation ? [dto.confirmation] : []) as never,
        reviewerId: actor.userId,
        reviewerMembershipId: actor.membershipId ?? null,
        previousStatus: 'in_review',
        resultingStatus: 'approved',
        jobVersion: job.materialVersion,
        idempotencyKey: idempotencyKey ? `${idempotencyKey}:job` : null,
      });
      await tx
        .update(reviewQueueItems)
        .set({ status: 'resolved', resolvedAt: now, resolvedBy: actor.userId, updatedAt: now })
        .where(and(eq(reviewQueueItems.jobId, job.id), eq(reviewQueueItems.status, 'open'), eq(reviewQueueItems.itemType, 'ready_for_approval')));
      // The live document versions are locked with the approved revision (C34: description and review fixed).
      await tx.execute(sql`update job_documents set locked_at = ${now}, locked_for_job_version = ${job.materialVersion}
        where job_id = ${job.id} and superseded_at is null and locked_at is null`);
      await this.audit.record(
        {
          action: 'job.approved',
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          summary: `Approved ${job.jobNumber} version v${job.materialVersion}`,
          before: { status: read.status },
          after: { status: 'approved', approvedRevision: job.materialVersion, resolvedIssueId },
          referenceDisplay: job.jobNumber,
        },
        tx,
      );
      await this.notifyTeam(tx, actor, job);
      return { status: 'approved', approvedRevision: job.materialVersion, jobNumber: job.jobNumber, rowVersion: job.rowVersion, resolvedIssueId };
    });
  }

  /** C45: the serial must belong to the correction and its label must read the registered value. */
  private async checkSerial(tx: Tx, job: JobRow, attemptId: string | null, taskId: string | null, dto: ApproveJobDto): Promise<void> {
    const serial = firstRow<{ id: string; decoded_value: string | null; normalized_serial: string; in_attempt: boolean }>(
      await tx.execute(sql`select r.id, r.decoded_value, r.normalized_serial,
          exists (select 1 from task_attempt_items i where i.attempt_id = ${attemptId} and i.serial_record_id = r.id) as in_attempt
        from serial_records r where r.id = ${dto.serialId} and r.job_id = ${job.id} and r.job_task_id = ${taskId}`),
    );
    if (!serial || !serial.in_attempt) throw new NotFoundError('serial', 'Serial record not found on this correction.');
    if (dto.confirmation !== 'label_matches_register') throw ValidationFailedError.field('confirmation', 'Confirm that the label matches the serial register.');
    if (serial.decoded_value !== null && normaliseSerial(serial.decoded_value) !== serial.normalized_serial) {
      throw new BusinessRuleError('SERIAL_MISMATCH', 'The label does not match the registered serial. Report a mismatch instead.');
    }
  }

  private async notifyTeam(tx: Tx, actor: Actor, job: JobRow): Promise<void> {
    const team = rowsOf<{ user_id: string }>(await tx.execute(sql`select distinct user_id from job_team where job_id = ${job.id} and status <> 'removed'`))
      .map((r) => r.user_id)
      .filter((id) => id !== actor.userId);
    if (!team.length) return;
    const configured = await channelsFor(tx, job.companyId, 'job_decision');
    const company = firstRow<{ name: string }>(await tx.execute(sql`select trading_name as name from companies where id = ${job.companyId}`));
    for (const userId of team) {
      const person = firstRow<{ first_name: string; email: string | null }>(await tx.execute(sql`select first_name, email from users where id = ${userId}`));
      await this.notifier.notify(
        {
          userIds: [userId],
          companyId: job.companyId,
          type: 'job.approved',
          title: `${job.jobNumber} approved`,
          body: `Version v${job.materialVersion} was approved by ${actor.name}.`,
          severity: 'success',
          link: `/jobs/${job.id}`,
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          channels: configured.filter((c) => c === 'push' || (c === 'email' && !!person?.email)),
          templateKey: 'job_decision',
          variables: {
            'recipient.first_name': person?.first_name ?? '',
            'job.number': job.jobNumber,
            'company.name': company?.name ?? '',
            'decision.outcome': 'approved',
            'decision.by': actor.name,
          },
        },
        tx,
      );
    }
  }
}
