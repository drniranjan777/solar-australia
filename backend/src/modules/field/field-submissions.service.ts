import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { formatLocalDateTime } from '../../common/utils/dates';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { fieldSubmissions, jobs, jobTasks, jobVisits, reviewQueueItems, type JobStatus } from '../../database/schema';
import { JobsService } from '../jobs/jobs.service';
import { IssueWorkflowService } from '../review/issue-workflow.service';
import type { FieldSubmissionDto } from './dto/field.dto';
import type { FieldHandoffIncomplete, FieldHandoffIssue, FieldHandoffResponse, FieldHandoffRow, FieldSubmissionResponse } from './dto/field.response';
import { assertFieldSession, loadFieldJob, memberName, membersWithPermission, type FieldJob } from './field-access';
import { handoffRows, isoOrNull, reviewState, SUBMITTABLE_JOB_STATUSES } from './field-rules';
import { hasAcceptedCheckIn, loadWork, type WorkTask } from './field-work';
import { HANDOFF_TASK_CODE } from './field-rules';

type SubmissionRow = typeof fieldSubmissions.$inferSelect;

interface IssueRow {
  id: string;
  reference: string;
  kind: string;
  status: string;
  task_label: string | null;
  due_at: Date | string | null;
}

/** Everything M51 shows and the submission re-validates, computed from server-acknowledged records only. */
interface Readiness {
  rows: FieldHandoffRow[];
  incomplete: FieldHandoffIncomplete[];
  corrections: FieldHandoffIssue[];
  holds: FieldHandoffIssue[];
  checkedIn: boolean;
  work: WorkTask[];
}

/**
 * Field hand-off (M51 → M56, SYNC-01, BRD p8 "Before leaving the site", p10 "Field work → Checks"). The
 * field lead submits once every required field capture is on the server and no correction is open; held
 * items are listed but never block. Submission moves the job to field_submitted through JobsService so
 * the status trigger, history and optimistic locking apply.
 */
@Injectable()
export class FieldSubmissionsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly jobs: JobsService,
    private readonly reviewWorkflow: IssueWorkflowService,
  ) {}

  private issueOut(i: IssueRow): FieldHandoffIssue {
    return { issueId: i.id, reference: i.reference, status: i.status, taskLabel: i.task_label, dueAt: isoOrNull(i.due_at) };
  }

  private async readiness(tx: Tx, job: FieldJob): Promise<Readiness> {
    const work = await loadWork(tx, job.id);
    const capture = work.filter((t) => t.fieldCapture && t.applicability === 'required' && t.required > 0);
    const rows = handoffRows(
      capture.map((t) => ({ handoffGroup: t.handoffGroup, required: t.required, received: t.received, held: t.held, applicable: true, holdReferences: t.holdReferences })),
    );
    const incomplete = capture
      .filter((t) => t.received < t.required && t.status !== 'accepted')
      .map((t) => ({ taskId: t.id, code: t.code, label: t.label, captured: Math.min(t.received, t.required), required: t.required, assigneeName: t.assigneeName }));
    const issues = rowsOf<IssueRow>(
      await tx.execute(sql`select i.id, i.reference, i.kind, i.status, t.label as task_label, i.due_at
        from review_issues i left join job_tasks t on t.id = i.job_task_id
        where i.job_id = ${job.id} and ((i.kind = 'correction' and i.status = 'open') or (i.kind = 'hold' and i.status in ('open', 'under_assessment')))
        order by i.raised_at`),
    );
    return {
      rows,
      incomplete,
      corrections: issues.filter((i) => i.kind === 'correction').map((i) => this.issueOut(i)),
      holds: issues.filter((i) => i.kind === 'hold').map((i) => this.issueOut(i)),
      checkedIn: await hasAcceptedCheckIn(tx, job.id),
      work,
    };
  }

  private async reviewerName(tx: Tx, job: FieldJob): Promise<string | null> {
    if (!job.reviewer_membership_id) return null;
    return (await memberName(tx, job.reviewer_membership_id))?.name ?? null;
  }

  private blockedReasons(actor: Actor, job: FieldJob, r: Readiness, latest: SubmissionRow | null): string[] {
    const reasons: string[] = [];
    if (!job.is_lead || !can(actor, 'evidence.capture')) reasons.push('NOT_FIELD_LEAD');
    if (latest && latest.materialVersion === job.material_version && job.status !== 'correction') reasons.push('ALREADY_SUBMITTED');
    else if (!SUBMITTABLE_JOB_STATUSES.has(job.status as JobStatus)) reasons.push('JOB_NOT_ACTIVE');
    if (!r.checkedIn) reasons.push('NOT_CHECKED_IN');
    if (r.incomplete.length) reasons.push('FIELD_WORK_INCOMPLETE');
    if (r.corrections.length) reasons.push('OPEN_CORRECTION');
    return reasons;
  }

  private async latest(tx: Tx, jobId: string): Promise<SubmissionRow | null> {
    const [row] = await tx
      .select()
      .from(fieldSubmissions)
      .where(and(eq(fieldSubmissions.jobId, jobId), eq(fieldSubmissions.status, 'submitted')))
      .orderBy(sql`${fieldSubmissions.submittedAt} desc`)
      .limit(1);
    return row ?? null;
  }

  // ================================================================== M51 hand-off

  async handoff(actor: Actor, jobId: string): Promise<FieldHandoffResponse> {
    return this.db.tx(async (tx) => {
      const job = await loadFieldJob(tx, actor, jobId);
      const r = await this.readiness(tx, job);
      const latest = await this.latest(tx, job.id);
      const lead = firstRow<{ user_id: string; name: string }>(
        await tx.execute(sql`select x.user_id, btrim(u.first_name || ' ' || u.last_name) as name from job_team x join users u on u.id = x.user_id
          where x.job_id = ${job.id} and x.is_primary and x.status = 'active' and x.removed_at is null limit 1`),
      );
      const blocked = this.blockedReasons(actor, job, r, latest);
      return {
        rows: r.rows,
        otherIncomplete: r.incomplete,
        openCorrections: r.corrections,
        holds: r.holds,
        lead: lead ? { userId: lead.user_id, name: lead.name } : null,
        isLead: job.is_lead,
        checkedIn: r.checkedIn,
        canSubmit: blocked.length === 0,
        blockedReasons: blocked,
        submittedAt: isoOrNull(job.field_submitted_at),
        review: { status: reviewState(job.status), reviewerName: await this.reviewerName(tx, job) },
        materialVersion: job.material_version,
      };
    });
  }

  // ================================================================== submit (M51 step 3 → M56)

  async submit(actor: Actor, jobId: string, dto: FieldSubmissionDto): Promise<FieldSubmissionResponse> {
    assertFieldSession(actor);
    const deviceTime = new Date(dto.deviceTime);
    if (Number.isNaN(deviceTime.getTime())) throw ValidationFailedError.field('deviceTime', 'deviceTime must be a valid date and time.');
    return this.db.tx(async (tx) => {
      const job = await loadFieldJob(tx, actor, jobId, { lock: true });
      const [replay] = await tx
        .select()
        .from(fieldSubmissions)
        .where(and(eq(fieldSubmissions.companyId, actor.companyId!), eq(fieldSubmissions.clientSubmissionId, dto.clientSubmissionId)));
      if (replay) {
        if (replay.jobId !== job.id) throw new ConflictError('CLIENT_ID_IN_USE', 'This submission id was already used for another job.');
        return this.response(tx, job, replay, true);
      }
      if (!job.is_lead) throw new ForbiddenError('Only the field lead can send this job to the office.', 'NOT_FIELD_LEAD');
      const previous = await this.latest(tx, job.id);
      if (previous && previous.materialVersion === job.material_version && job.status !== 'correction') {
        throw new ConflictError('ALREADY_SUBMITTED', 'This job was already sent to the office.', { submittedAt: previous.submittedAt.toISOString(), submissionId: previous.id });
      }
      if (!SUBMITTABLE_JOB_STATUSES.has(job.status as JobStatus)) {
        throw new BusinessRuleError('JOB_NOT_ACTIVE', `A job that is ${job.status.replace(/_/g, ' ')} can’t be sent to the office.`, { status: job.status });
      }
      const r = await this.readiness(tx, job);
      if (!r.checkedIn) throw new ConflictError('NOT_CHECKED_IN', 'Check in at the site before sending the job to the office.');
      if (r.incomplete.length) {
        throw new ConflictError('FIELD_WORK_INCOMPLETE', 'Some required items are not on the server yet.', { rows: r.rows, tasks: r.incomplete });
      }
      if (r.corrections.length) {
        throw new ConflictError('OPEN_CORRECTION', 'Resubmit the returned items before sending the job to the office.', { issues: r.corrections });
      }
      const now = new Date();
      if (previous) {
        await tx.update(fieldSubmissions).set({ status: 'superseded', supersededAt: now, updatedAt: now }).where(eq(fieldSubmissions.id, previous.id));
      }
      const [row] = await tx
        .insert(fieldSubmissions)
        .values({
          companyId: job.company_id,
          jobId: job.id,
          materialVersion: job.material_version,
          clientSubmissionId: dto.clientSubmissionId,
          submittedBy: actor.userId,
          submittedByMembershipId: actor.membershipId!,
          deviceId: actor.deviceId!,
          deviceTime,
          deviceSummary: {
            rows: dto.deviceSummary.rows.map((d) => ({ key: d.key, label: d.label, captured: d.captured, required: d.required, synced: d.synced, held: d.held })),
            queueCount: dto.deviceSummary.queueCount,
          },
          serverSummary: {
            rows: r.rows.map((x) => ({ key: x.key, label: x.label, captured: x.captured, required: x.required, synced: x.synced, held: x.heldCount, holdReferences: x.holdReferences })),
            openCorrectionCount: 0,
            holdCount: r.holds.length,
          },
          heldIssueIds: r.holds.map((h) => h.issueId),
          reviewerMembershipId: job.reviewer_membership_id,
        })
        .returning();
      if (previous) await tx.update(fieldSubmissions).set({ supersededById: row!.id }).where(eq(fieldSubmissions.id, previous.id));

      const [locked] = await tx.select().from(jobs).where(eq(jobs.id, job.id));
      if (!locked) throw new NotFoundError('job', 'Job not found.');
      await this.jobs.transition(tx, actor, locked, 'field_submitted', {
        set: { fieldSubmittedAt: now, fieldSubmittedBy: actor.userId, latestFieldSubmissionId: row!.id, firstFieldActivityAt: locked.firstFieldActivityAt ?? now, firstFieldActivityBy: locked.firstFieldActivityBy ?? actor.userId },
      });
      await this.closeFieldStage(tx, r.work, now);
      await tx
        .update(jobVisits)
        .set({ status: 'completed', completedAt: now, completedBy: actor.userId, checkOutAt: sql`coalesce(${jobVisits.checkOutAt}, ${now.toISOString()}::timestamptz)` as never, updatedAt: now, rowVersion: sql`${jobVisits.rowVersion} + 1` as never })
        .where(and(eq(jobVisits.jobId, job.id), sql`${jobVisits.status} in ('scheduled', 'in_progress')`, sql`${jobVisits.checkInAt} is not null`));
      await tx
        .update(reviewQueueItems)
        .set({ status: 'resolved', resolvedAt: now, resolvedBy: actor.userId, updatedAt: now })
        .where(and(eq(reviewQueueItems.jobId, job.id), eq(reviewQueueItems.itemType, 'field_submitted'), eq(reviewQueueItems.status, 'open')));
      await tx.insert(reviewQueueItems).values({
        companyId: job.company_id,
        jobId: job.id,
        itemType: 'field_submitted',
        sourceType: 'field_submission',
        sourceId: row!.id,
        blocking: false,
        reviewerMembershipId: job.reviewer_membership_id,
        waitingSince: now,
        status: 'open',
      });
      const unsent = dto.deviceSummary.queueCount;
      const unsentText = unsent > 0 ? `${unsent} record${unsent === 1 ? '' : 's'} on the phone ${unsent === 1 ? 'was' : 'were'} not received` : null;
      await this.audit.record(
        {
          action: 'field.submitted',
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          summary: `${job.job_number} field work sent to the office${r.holds.length ? ` with ${r.holds.length} held item${r.holds.length === 1 ? '' : 's'}` : ''}${unsentText ? `; ${unsentText}` : ''}`,
          before: { status: job.status },
          after: { status: 'field_submitted', submissionId: row!.id, materialVersion: job.material_version, heldIssueIds: row!.heldIssueIds, queueCount: dto.deviceSummary.queueCount },
          module: 'jobs',
          referenceDisplay: job.job_number,
        },
        tx,
      );
      // Feed the review queue (C18): a job whose gates are all met on hand-off is listed as ready for approval.
      await this.reviewWorkflow.syncReadyItem(tx, job.id, actor.userId);
      const recipients = new Set<string>();
      if (job.reviewer_membership_id) {
        const m = await memberName(tx, job.reviewer_membership_id);
        if (m) recipients.add(m.userId);
      } else {
        for (const m of await membersWithPermission(tx, job.company_id, 'evidence.review')) recipients.add(m.userId);
      }
      recipients.delete(actor.userId);
      await this.notifier.notify(
        {
          userIds: [...recipients],
          companyId: job.company_id,
          type: 'field.submitted',
          title: `Field work submitted • ${job.job_number}`,
          body: ['Ready for checks.', r.holds.length ? `${r.holds.length} item${r.holds.length === 1 ? ' is' : 's are'} on hold.` : null, unsentText ? `${unsentText}. Ask the installer about ${unsent === 1 ? 'it' : 'them'}.` : null].filter(Boolean).join(' '),
          link: `/jobs/${job.id}`,
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          requiresAction: 'approval',
        },
        tx,
      );
      const after = await loadFieldJob(tx, actor, job.id);
      return this.response(tx, after, row!, false);
    });
  }

  /**
   * Time-sensitive stage requirements (arrival, mid-job, end-of-job) cannot be captured once the crew has
   * left; mark those not yet satisfied as stage-closed so the office sees why (BRD p8). SYNC-01 is the
   * submission itself and is marked submitted.
   */
  private async closeFieldStage(tx: Tx, work: WorkTask[], now: Date): Promise<void> {
    const toClose = work.filter((t) => t.timeSensitive && !t.stageClosedAt && !['accepted', 'not_required'].includes(t.status) && t.applicability === 'required').map((t) => t.id);
    for (const id of toClose) {
      await tx.update(jobTasks).set({ stageClosedAt: now, stageClosedReason: 'field_submitted', updatedAt: now }).where(eq(jobTasks.id, id));
    }
    // Only the hand-off task itself: another checklist requirement stays pending until it is completed and reviewed.
    const sync = work.filter(
      (t) => t.code === HANDOFF_TASK_CODE && t.evidenceType === 'checklist' && ['not_started', 'in_progress', 'returned'].includes(t.status) && t.applicability === 'required',
    );
    for (const t of sync) {
      await tx
        .update(jobTasks)
        .set({ status: 'submitted', submittedAt: now, submittedQuantity: t.required, lastActivityAt: now, updatedAt: now, rowVersion: sql`${jobTasks.rowVersion} + 1` as never })
        .where(eq(jobTasks.id, t.id));
    }
  }

  private async response(tx: Tx, job: FieldJob, row: SubmissionRow, replayed: boolean): Promise<FieldSubmissionResponse> {
    const site = job.site_id ? firstRow<{ suburb: string | null; timezone: string | null }>(await tx.execute(sql`select suburb, timezone from sites where id = ${job.site_id}`)) : null;
    const holds = row.heldIssueIds.length
      ? rowsOf<{ reference: string }>(await tx.execute(sql`select reference from review_issues where id in (${sql.join(row.heldIssueIds.map((id) => sql`${id}`), sql`, `)}) order by reference`)).map((h) => h.reference)
      : [];
    const tz = site?.timezone || job.company_timezone || 'Australia/Melbourne';
    return {
      submissionId: row.id,
      submittedAt: row.submittedAt.toISOString(),
      submittedLocal: formatLocalDateTime(row.submittedAt, tz),
      jobStatus: job.status,
      materialVersion: row.materialVersion,
      review: { status: reviewState(job.status), reviewerName: await this.reviewerName(tx, job) },
      suburb: site?.suburb ?? null,
      heldReferences: holds,
      rows: row.serverSummary.rows.map((x) => ({ key: x.key, label: x.label ?? x.key, captured: x.captured, required: x.required, synced: x.synced, heldCount: x.held, holdReferences: x.holdReferences ?? [] })),
      replayed,
    };
  }

  /** Latest active submission of the job (M56 after a restart). */
  async latestSubmission(actor: Actor, jobId: string): Promise<FieldSubmissionResponse> {
    return this.db.tx(async (tx) => {
      const job = await loadFieldJob(tx, actor, jobId);
      const row = await this.latest(tx, job.id);
      if (!row) throw new NotFoundError('field_submission', 'This job has not been sent to the office yet.');
      return this.response(tx, job, row, false);
    });
  }
}
