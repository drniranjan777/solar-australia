import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { ReferenceService, tenantCounter } from '../../core/references/reference.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { evidenceAssets, jobs, jobTasks, messageDeliveries, outboxEvents, reviewIssues, serialRecords, taskAttempts, type IssueReasonCode } from '../../database/schema';
import { STAGE_LABELS } from '../checklists/checklist-vocabulary';
import { AccessLogService } from '../audit/access-log.service';
import { companyTimezone, iso } from '../evidence/evidence-support';
import { EvidenceService } from '../evidence/evidence.service';
import { JobsService } from '../jobs/jobs.service';
import type { CreateIssueDto, IssueDecisionDto, IssueFormQueryDto, UpdateIssueDto } from './dto/review.dto';
import type {
  AttemptHistoryItem,
  IssueFieldPreviewResponse,
  IssueCreated,
  IssueDecisionResult,
  IssueDetail,
  IssueFormOptions,
  IssueResubmission,
  JobIssueList,
  NotificationRetryResult,
  ResubmissionItem,
} from './dto/review.response';
import { IssueWorkflowService } from './issue-workflow.service';
import {
  attemptName,
  DISPLAY_STATUS_LABELS,
  defaultDueAt,
  displayStatus,
  dueLabel,
  HOLD_REASON_CODES,
  independentReviewConflict,
  normaliseChannels,
  reasonLabel,
  shortStamp,
  timeLabel,
  zoneAbbreviation,
  type NotifyChannel,
} from './review-rules';
import {
  ACTIVE,
  assertVersion,
  companyRequiresIndependentReview,
  eligibleAssignees,
  loadIssue,
  loadTask,
  memberById,
  priorWork,
  reviewSettings,
  slotLabels,
  targetLabel,
  type IssueRow,
  type TaskInfo,
} from './review-support';
import { IssueQueryService } from './issue-query.service';

type JobRow = typeof jobs.$inferSelect;

/**
 * Office side of the correction loop (company-admin-2 C15, C40, C44, C45): create, autosave, discard and
 * send corrections, escalate to a compliance hold, decide on issues, retry failed notifications and
 * read the issue detail, field preview and the C15 form options. Reads follow jobs.read scope (404 outside it).
 */
@Injectable()
export class IssuesService {
  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
    private readonly evidence: EvidenceService,
    private readonly workflow: IssueWorkflowService,
    private readonly query: IssueQueryService,
    private readonly audit: AuditService,
    private readonly references: ReferenceService,
    private readonly accessLog: AccessLogService,
    private readonly notifier: NotifierService,
  ) {}

  // ================================================================== reads

  async list(actor: Actor, jobId: string): Promise<JobIssueList> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const tz = await companyTimezone(tx, job.companyId);
      const items = await this.query.summaries(tx, sql`i.job_id = ${job.id}`, tz, { limit: 500, offset: 0, order: sql`i.raised_at desc` });
      return { items, timezone: tz };
    });
  }

  async detail(actor: Actor, jobId: string, issueId: string): Promise<IssueDetail> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const issue = await loadIssue(tx, job.companyId, job.id, issueId);
      return this.view(tx, actor, job, issue);
    });
  }

  private async view(tx: Tx, actor: Actor, job: JobRow, issue: IssueRow): Promise<IssueDetail> {
    const tz = await companyTimezone(tx, job.companyId);
    const now = new Date();
    const task = issue.jobTaskId ? await loadTask(tx, job.id, issue.jobTaskId) : null;
    const labels = task ? await slotLabels(tx, task.id) : new Map<string, { slotNo: number; label: string }>();
    const slotState = task ? await this.evidence.slotStatus(tx, task.id) : [];
    const requested = new Set(issue.slotIds);
    const slots = slotState.map((s) => ({
      slotId: s.slotId,
      slotNo: s.slotNo,
      label: labels.get(s.slotId)?.label ?? `Item ${String(s.slotNo).padStart(2, '0')}`,
      state: s.state,
      requested: requested.size ? requested.has(s.slotId) : s.state !== 'accepted' && s.state !== 'not_required',
    }));
    const owner = await memberById(tx, issue.ownerMembershipId);
    const ownerRole = issue.ownerMembershipId
      ? firstRow<{ job_role: string }>(await tx.execute(sql`select job_role from job_team where job_id = ${job.id} and membership_id = ${issue.ownerMembershipId} order by is_primary desc limit 1`))?.job_role
      : undefined;
    const names = await this.query.names(tx, [issue.raisedBy, issue.resolvedBy]);
    const attemptNo = issue.attemptId ? firstRow<{ n: number }>(await tx.execute(sql`select attempt_no as n from task_attempts where id = ${issue.attemptId}`))?.n ?? null : null;
    const failed = rowsOf<{ channel: string; failed_at: Date | string }>(
      await tx.execute(sql`select channel, failed_at from message_deliveries where related_entity_type = 'review_issue' and related_entity_id = ${issue.id}
        and status in ('failed', 'bounced') and company_id = ${job.companyId} order by failed_at desc`),
    );
    const resubmission = issue.resubmittedAttemptId ? await this.resubmission(tx, actor, job, issue, tz, labels) : null;
    const attempts = task ? await this.attemptHistory(tx, task, tz) : [];
    const related = async (id: string | null) => {
      if (!id) return null;
      const r = firstRow<{ id: string; reference: string; kind: string; status: string }>(await tx.execute(sql`select id, reference, kind, status from review_issues where id = ${id}`));
      return r ? { issueId: r.id, issueNumber: r.reference, displayStatus: displayStatus(r.kind, r.status) } : null;
    };
    const toRow = firstRow<{ id: string }>(await tx.execute(sql`select id from review_issues where escalated_from_issue_id = ${issue.id} order by raised_at desc limit 1`));
    const preserved = slotState.filter((s) => s.state === 'accepted').length;
    const shown = displayStatus(issue.kind, issue.status);
    return {
      issueId: issue.id,
      issueNumber: issue.reference,
      rowVersion: issue.rowVersion,
      jobId: job.id,
      jobNumber: job.jobNumber,
      jobStatus: job.status,
      kind: issue.kind,
      status: issue.status,
      displayStatus: shown,
      statusLabel: DISPLAY_STATUS_LABELS[shown],
      reasonCode: issue.reasonCode,
      reasonLabel: reasonLabel(issue.reasonCode),
      reasonText: issue.reasonText,
      instructions: issue.instructions,
      correctionPath: issue.correctionPath,
      round: issue.round,
      task: task
        ? {
            taskId: task.id,
            code: task.code,
            label: task.label,
            stage: task.stage,
            stageLabel: STAGE_LABELS[task.stage as keyof typeof STAGE_LABELS] ?? task.stage,
            evidenceType: task.evidence_type,
            status: task.status,
            acceptedQuantity: task.accepted_quantity,
            requiredQuantity: task.required_quantity,
            timeSensitive: !!task.time_sensitive,
            correctionPolicy: task.correction_policy,
          }
        : null,
      slots,
      slotIds: issue.slotIds,
      targetLabel: task ? targetLabel(task.label, issue.slotIds, labels) : reasonLabel(issue.reasonCode),
      attemptId: issue.attemptId,
      attemptNo: attemptNo === null ? null : Number(attemptNo),
      assetId: issue.assetId,
      serialId: issue.serialRecordId,
      assignee: owner ? { userId: owner.userId, membershipId: owner.membershipId, name: owner.name, roleLabel: ownerRole ? ownerRole[0]!.toUpperCase() + ownerRole.slice(1).replace(/_/g, ' ') : null } : null,
      raisedBy: issue.raisedBy ? { userId: issue.raisedBy, name: names.get(issue.raisedBy) ?? '' } : null,
      raisedAt: issue.raisedAt.toISOString(),
      raisedAtLocal: shortStamp(issue.raisedAt, tz)!,
      dueAt: iso(issue.dueAt),
      dueAtLocal: shortStamp(issue.dueAt, tz),
      overdue: !!issue.dueAt && issue.status === 'open' && issue.dueAt.getTime() < now.getTime(),
      notifyChannels: issue.notifyChannels,
      sentAt: iso(issue.sentAt),
      preservedCount: preserved,
      failedDeliveries: failed.map((f) => ({ channel: f.channel, failedAt: new Date(f.failed_at).toISOString(), failedAtLocal: timeLabel(f.failed_at, tz)! })),
      resubmission,
      attempts,
      resolution: issue.resolution,
      resolutionNote: issue.resolutionNote,
      resolvedBy: issue.resolvedBy ? { userId: issue.resolvedBy, name: names.get(issue.resolvedBy) ?? '' } : null,
      resolvedAt: iso(issue.resolvedAt),
      resolvedAtLocal: shortStamp(issue.resolvedAt, tz),
      escalatedFrom: await related(issue.escalatedFromIssueId),
      escalatedTo: await related(toRow?.id ?? null),
      allowedActions: this.allowedActions(actor, job, issue, resubmission?.ownWork ?? false),
      timezone: tz,
    };
  }

  private allowedActions(actor: Actor, job: JobRow, issue: IssueRow, ownWork: boolean): string[] {
    const out: string[] = [];
    if (['approved', 'exported', 'cancelled'].includes(job.status)) return out;
    const has = (c: string) => actor.permissions.has(c);
    if (issue.kind === 'hold') {
      if (['open', 'under_assessment'].includes(issue.status) && has('compliance.assess')) out.push('accept_records', 'mark_eligibility_unresolved');
      return out;
    }
    if (issue.kind === 'site_review') {
      if (issue.status === 'open' && has('evidence.review')) out.push('resolve_site_review');
      return out;
    }
    if (issue.kind === 'declaration_issue' || issue.kind === 'design_mismatch') {
      if (issue.status === 'open' && has('evidence.review')) out.push('resolve_field_request');
      return out;
    }
    if (issue.status === 'draft' && has('evidence.return')) out.push('send', 'discard');
    if (issue.status === 'open' && has('evidence.return')) out.push('cancel', 'retry_notification');
    if (issue.status === 'resubmitted') {
      if (has('evidence.review') && !ownWork) out.push('accept_resubmission');
      if (has('evidence.return')) out.push('return', 'report_mismatch');
      if (has('jobs.approve') && !ownWork) out.push('approve');
    }
    return out;
  }

  private async resubmission(tx: Tx, actor: Actor, job: JobRow, issue: IssueRow, tz: string, labels: Map<string, { slotNo: number; label: string }>): Promise<IssueResubmission | null> {
    const attempt = (await tx.select().from(taskAttempts).where(eq(taskAttempts.id, issue.resubmittedAttemptId!)).limit(1))[0];
    if (!attempt) return null;
    const bySlotNo = new Map([...labels.entries()].map(([id, v]) => [v.slotNo, { id, label: v.label }]));
    const rows = rowsOf<{
      slot_no: number;
      carried_forward: boolean;
      asset_id: string | null;
      reference: string | null;
      review_status: string | null;
      device_captured_at: Date | string | null;
      distance_m: string | number | null;
      accuracy_m: string | number | null;
      serial_id: string | null;
      serial: string | null;
      serial_status: string | null;
      serial_version: number | null;
      label_asset_id: string | null;
      serial_captured_at: Date | string | null;
      duplicate_scope: string | null;
      duplicate_job: string | null;
    }>(
      await tx.execute(sql`
        select i.slot_no, i.carried_forward, a.id as asset_id, a.reference, a.review_status, a.device_captured_at, a.distance_m, a.accuracy_m,
          r.id as serial_id, r.serial, r.status as serial_status, r.row_version as serial_version, coalesce(r.label_asset_id, r.frame_asset_id) as label_asset_id,
          r.captured_at as serial_captured_at, r.duplicate_scope, dj.job_number as duplicate_job
        from task_attempt_items i
        left join evidence_assets a on a.id = i.asset_id
        left join serial_records r on r.id = i.serial_record_id
        left join serial_records d on d.id = r.duplicate_of_id
        left join jobs dj on dj.id = d.job_id
        where i.attempt_id = ${attempt.id}
        order by i.carried_forward, i.slot_no`),
    );
    const items: ResubmissionItem[] = rows.map((r) => ({
      slotId: bySlotNo.get(Number(r.slot_no))?.id ?? '',
      slotLabel: bySlotNo.get(Number(r.slot_no))?.label ?? `Item ${String(r.slot_no).padStart(2, '0')}`,
      assetId: r.asset_id,
      assetReference: r.reference,
      assetStatus: r.review_status,
      serialId: r.serial_id,
      serialValue: r.serial,
      serialStatus: r.serial_status,
      serialRowVersion: r.serial_version === null ? null : Number(r.serial_version),
      labelAssetId: r.label_asset_id,
      capturedAt: iso(r.device_captured_at ?? r.serial_captured_at),
      capturedAtLocal: timeLabel(r.device_captured_at ?? r.serial_captured_at, tz),
      distanceM: r.distance_m === null ? null : Number(r.distance_m),
      accuracyM: r.accuracy_m === null ? null : Number(r.accuracy_m),
      carriedForward: !!r.carried_forward,
      duplicateCheck: r.serial_status !== 'duplicate' && r.duplicate_scope === null ? 'clear' : r.duplicate_scope === 'platform' ? 'possible_duplicate_external' : r.duplicate_scope === 'job' ? 'duplicate_in_job' : r.duplicate_scope ? 'duplicate_in_company' : 'clear',
      duplicateJobNumber: r.duplicate_scope === 'platform' ? null : r.duplicate_job,
    }));
    const withDistance = items.filter((i) => i.distanceM !== null).length;
    if (withDistance) {
      await this.accessLog.record({ subjectType: 'evidence_asset', itemCount: withDistance, dataKinds: ['distance'], purpose: 'correction_review', jobId: job.id, endpoint: 'GET /jobs/:jobId/issues/:issueId' }, tx);
    }
    const { pairs } = await reviewSettings(tx);
    const own = await priorWork(tx, job.id, actor.userId, attempt.id);
    const names = await this.query.names(tx, [attempt.submittedBy]);
    return {
      attemptId: attempt.id,
      attemptNo: attempt.attemptNo,
      attemptStatus: attempt.status,
      submittedAt: iso(attempt.submittedAt),
      submittedAtLocal: timeLabel(attempt.submittedAt, tz),
      submittedBy: { userId: attempt.submittedBy, name: names.get(attempt.submittedBy) ?? '' },
      note: attempt.note,
      reasonText: attempt.reasonText,
      changeKind: attempt.changeKind,
      receivedCount: attempt.resultReceivedCount ?? 0,
      requiredCount: attempt.resultRequiredCount ?? 0,
      items,
      ownWork: attempt.submittedBy === actor.userId || independentReviewConflict('evidence.review', own, pairs, await companyRequiresIndependentReview(tx, job.companyId)),
    };
  }

  private async attemptHistory(tx: Tx, task: TaskInfo, tz: string): Promise<AttemptHistoryItem[]> {
    const rows = rowsOf<{
      id: string;
      attempt_no: number;
      kind: string;
      status: string;
      submitted_at: Date | string | null;
      returned_at: Date | string | null;
      accepted_at: Date | string | null;
      submitted_by: string;
      returned_by: string | null;
      accepted_by: string | null;
      received: number | null;
      required: number | null;
    }>(
      await tx.execute(sql`select id, attempt_no, kind, status, submitted_at, returned_at, accepted_at, submitted_by, returned_by, accepted_by,
          result_received_count as received, result_required_count as required
        from task_attempts where job_task_id = ${task.id} and status <> 'draft' order by attempt_no`),
    );
    const names = await this.query.names(tx, rows.flatMap((r) => [r.submitted_by, r.returned_by, r.accepted_by]));
    return rows.map((r) => {
      const received = Number(r.received ?? 0);
      const required = Number(r.required ?? task.required_quantity);
      const complete = received >= required;
      let outcome = r.kind === 'resubmission' ? (complete ? 'resubmission complete' : 'resubmission incomplete') : complete ? 'original synced' : 'incomplete';
      let at = r.submitted_at;
      let actorLabel = names.get(r.submitted_by) ?? '';
      let tone = complete ? 'g' : 'y';
      if (r.status === 'returned' || (r.status === 'superseded' && r.returned_at)) {
        outcome = complete ? 'returned' : 'incomplete';
        at = r.returned_at ?? r.submitted_at;
        actorLabel = `Returned by ${names.get(r.returned_by ?? '') ?? 'a reviewer'}`;
        tone = 'r';
      } else if (r.status === 'accepted') {
        outcome = 'accepted';
        at = r.accepted_at ?? r.submitted_at;
        actorLabel = `Accepted by ${names.get(r.accepted_by ?? '') ?? 'a reviewer'}`;
        tone = 'g';
      } else if (r.status === 'on_hold') {
        outcome = 'on hold';
        tone = 'r';
      }
      return {
        attemptId: r.id,
        attemptNo: Number(r.attempt_no),
        kind: r.kind,
        status: r.status,
        outcomeLabel: outcome,
        at: iso(at),
        atLocal: timeLabel(at, tz)?.replace(/ \S+$/, '') ?? null,
        actorLabel,
        resultCount: `${received} / ${required}`,
        tone,
      };
    });
  }

  async fieldPreview(actor: Actor, jobId: string, issueId: string): Promise<IssueFieldPreviewResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const issue = await loadIssue(tx, job.companyId, job.id, issueId);
      const tz = await companyTimezone(tx, job.companyId);
      const task = issue.jobTaskId ? await loadTask(tx, job.id, issue.jobTaskId) : null;
      const labels = task ? await slotLabels(tx, task.id) : new Map();
      const owner = await memberById(tx, issue.ownerMembershipId);
      const raiser = issue.raisedBy ? (await this.query.names(tx, [issue.raisedBy])).get(issue.raisedBy) : null;
      const attemptNo = issue.attemptId ? firstRow<{ n: number }>(await tx.execute(sql`select attempt_no as n from task_attempts where id = ${issue.attemptId}`))?.n : null;
      const serialTask = task?.evidence_type === 'serial_scan';
      return {
        title: issue.kind === 'hold' ? 'Compliance hold' : 'Correction request',
        statusLabel: issue.status === 'resubmitted' ? 'Resubmitted' : issue.status === 'resolved' ? 'Resolved' : issue.status === 'cancelled' ? 'Cancelled' : issue.kind === 'hold' ? 'Under assessment' : 'Action required',
        jobNumber: job.jobNumber,
        targetLabel: task ? targetLabel(task.label, issue.slotIds, labels) : reasonLabel(issue.reasonCode),
        requestedLine: `Requested by ${raiser ?? 'the office'} at ${timeLabel(issue.sentAt ?? issue.raisedAt, tz)}`,
        instructions: issue.instructions ?? issue.reasonText,
        assigneeName: owner?.name ?? null,
        dueLabel: dueLabel(issue.dueAt, new Date(), tz),
        dueTime: timeLabel(issue.dueAt, tz),
        countLabel: serialTask ? 'Accepted serials' : 'Accepted photos',
        acceptedCount: task?.accepted_quantity ?? 0,
        requiredCount: task?.required_quantity ?? 0,
        attemptLabel: attemptNo ? String(attemptNo).padStart(2, '0') : null,
      };
    });
  }

  /** C15 form: tasks with slots, eligible assignees, reasons, defaults, task activity, draft and open issues. */
  async formOptions(actor: Actor, jobId: string, q: IssueFormQueryDto): Promise<IssueFormOptions> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const tz = await companyTimezone(tx, job.companyId);
      const settings = await reviewSettings(tx);
      let taskFilter = q.taskId ?? null;
      if (q.returnIssueId) {
        const ret = await loadIssue(tx, job.companyId, job.id, q.returnIssueId);
        taskFilter = ret.jobTaskId;
      }
      const taskRows = rowsOf<{ id: string }>(
        await tx.execute(sql`select t.id from job_tasks t where t.job_id = ${job.id} and t.applicability = 'required' and t.required_quantity > 0
          and t.evidence_type in ('location', 'photo', 'selfie', 'serial_scan', 'label_photo', 'checklist')
          ${taskFilter ? sql`and t.id = ${taskFilter}` : sql``}
          order by t.display_order, t.code`),
      );
      if (taskFilter && !taskRows.length) throw new NotFoundError('task', 'Task not found.');
      const now = new Date();
      const tasks = [];
      for (const r of taskRows) {
        const t = await loadTask(tx, job.id, r.id);
        const labels = await slotLabels(tx, t.id);
        const states = await this.evidence.slotStatus(tx, t.id);
        const latest = firstRow<{ id: string; attempt_no: number }>(
          await tx.execute(sql`select id, attempt_no from task_attempts where job_task_id = ${t.id} and status <> 'draft' order by attempt_no desc limit 1`),
        );
        const assignee = t.assignee_membership_id ? await memberById(tx, t.assignee_membership_id) : null;
        const context = firstRow<{ id: string }>(
          await tx.execute(sql`select id from evidence_assets where job_task_id = ${t.id} and review_status not in ('superseded', 'duplicate_blocked')
            order by (review_status in ('flagged', 'returned', 'pending')) desc, device_captured_at desc limit 1`),
        );
        tasks.push({
          taskId: t.id,
          label: t.label,
          stageLabel: STAGE_LABELS[t.stage as keyof typeof STAGE_LABELS] ?? t.stage,
          evidenceType: t.evidence_type,
          status: t.status,
          acceptedQuantity: t.accepted_quantity,
          requiredQuantity: t.required_quantity,
          latestAttemptId: latest?.id ?? null,
          latestAttemptNo: latest ? Number(latest.attempt_no) : null,
          assigneeUserId: assignee?.userId ?? null,
          stagePassed: !!t.stage_closed_at,
          timeSensitive: !!t.time_sensitive,
          slots: states.map((s) => ({ slotId: s.slotId, slotNo: s.slotNo, label: labels.get(s.slotId)?.label ?? `Item ${s.slotNo}`, state: s.state })),
          contextAssetId: context?.id ?? null,
        });
      }
      const assignees = (await eligibleAssignees(tx, job.id)).map((m) => ({ userId: m.userId, name: m.name, roleLabel: m.roleLabel, hasEmail: !!m.email, hasVerifiedMobile: m.mobileVerified }));
      const reasons = settings.reasonCodes.map((code) => ({ code, label: reasonLabel(code) }));
      const holdReasons = HOLD_REASON_CODES.map((code) => ({ code, label: reasonLabel(code) }));
      let draft: IssueFormOptions['draft'] = null;
      let openIssues: IssueFormOptions['openIssues'] = [];
      const activity: IssueFormOptions['activity'] = [];
      if (taskFilter) {
        const d = firstRow<{ id: string; reference: string; row_version: number }>(
          await tx.execute(sql`select id, reference, row_version from review_issues where job_task_id = ${taskFilter} and status = 'draft' and raised_by = ${actor.userId} order by raised_at desc limit 1`),
        );
        draft = d ? { issueId: d.id, issueNumber: d.reference, displayStatus: 'draft', rowVersion: Number(d.row_version) } : null;
        openIssues = rowsOf<{ id: string; reference: string; kind: string; status: string }>(
          await tx.execute(sql`select id, reference, kind, status from review_issues where job_task_id = ${taskFilter} and status in ${ACTIVE} order by raised_at`),
        ).map((r) => ({ issueId: r.id, issueNumber: r.reference, displayStatus: displayStatus(r.kind, r.status) }));
        const attempts = rowsOf<{ attempt_no: number; submitted_at: Date | string | null; submitted_by: string; received: number | null; required: number | null; status: string }>(
          await tx.execute(sql`select attempt_no, submitted_at, submitted_by, result_received_count as received, result_required_count as required, status
            from task_attempts where job_task_id = ${taskFilter} and status <> 'draft' order by attempt_no`),
        );
        const issues = rowsOf<{ reference: string; sent_at: Date | string | null; raised_by: string | null; status: string; kind: string }>(
          await tx.execute(sql`select reference, sent_at, raised_by, status, kind from review_issues where job_task_id = ${taskFilter} and status <> 'draft' order by raised_at`),
        );
        const names = await this.query.names(tx, [...attempts.map((a) => a.submitted_by), ...issues.map((i) => i.raised_by)]);
        for (const a of attempts) {
          const complete = Number(a.received ?? 0) >= Number(a.required ?? 0);
          activity.push({
            kind: 'attempt',
            label: `${attemptName(a.attempt_no)} submitted`,
            atLocal: timeLabel(a.submitted_at, tz)?.replace(/ \S+$/, '') ?? null,
            actorName: names.get(a.submitted_by) ?? null,
            tone: complete ? 'g' : 'r',
            pill: complete ? 'Synced' : `${Math.max(0, Number(a.required ?? 0) - Number(a.received ?? 0))} missing`,
          });
        }
        for (const i of issues) {
          const s = displayStatus(i.kind, i.status);
          activity.push({ kind: 'issue', label: `${i.kind === 'hold' ? 'Compliance hold' : 'Requested correction'} ${i.reference}`, atLocal: timeLabel(i.sent_at, tz)?.replace(/ \S+$/, '') ?? null, actorName: names.get(i.raised_by ?? '') ?? null, tone: s === 'closed' ? 'g' : s === 'cancelled' ? 'n' : s === 'resubmitted' ? 'b' : 'r', pill: DISPLAY_STATUS_LABELS[s] });
        }
        if (draft) activity.push({ kind: 'draft', label: 'Reviewer note', atLocal: null, actorName: actor.name, tone: 'b', pill: 'Draft' });
      }
      const locked = ['approved', 'exported', 'cancelled'].includes(job.status);
      return {
        tasks,
        assignees,
        reasons,
        holdReasons,
        defaults: { dueAt: defaultDueAt(now, settings.dueHours).toISOString(), notifyChannels: ['in_app', 'email'] },
        activity,
        draft,
        openIssues,
        locked,
        lockedReason: locked ? (job.status === 'cancelled' ? 'This job was cancelled.' : `Version v${job.approvedMaterialVersion ?? job.materialVersion} is approved and locked. A material change reopens review.`) : null,
        timezone: tz,
        timezoneAbbreviation: zoneAbbreviation(now, tz),
      };
    });
  }

  // ================================================================== create, autosave, discard, send (C15)

  async create(actor: Actor, jobId: string, dto: CreateIssueDto, idempotencyKey?: string): Promise<IssueCreated> {
    return this.db.tx(async (tx) => {
      const read = await this.jobs.loadForRead(tx, actor, jobId);
      const job = await this.workflow.lockJob(tx, read.id);
      this.workflow.assertOpenJob(job);
      if (idempotencyKey) {
        const [existing] = await tx.select().from(reviewIssues).where(and(eq(reviewIssues.companyId, job.companyId), eq(reviewIssues.idempotencyKey, idempotencyKey))).limit(1);
        if (existing) return this.created(existing, job);
      }
      const task = await this.taskOf(tx, job, dto.taskId);
      const slotIds = await this.validSlots(tx, task, dto.slots ?? []);
      if ((dto.kind ?? 'correction') === 'compliance_hold') {
        if (!(HOLD_REASON_CODES as readonly string[]).includes(dto.reasonCode)) throw ValidationFailedError.field('reasonCode', 'Choose why the original is unavailable.');
        const details = (dto.details ?? '').trim();
        if (details.length < 10 || details.length > 500) throw ValidationFailedError.field('details', 'Describe what happened (10–500 characters).');
        const { issue, job: after } = await this.workflow.placeHold(tx, actor, job, task, { reasonCode: dto.reasonCode, details, slotIds, raisedVia: 'office', idempotencyKey: idempotencyKey ?? null });
        return this.created(issue, after);
      }
      await this.workflow.allowedReason(tx, dto.reasonCode);
      const attemptId = await this.attemptOf(tx, task, dto.attemptId);
      if (dto.assetId) await this.assetOf(tx, task, dto.assetId);
      const send = dto.send !== false;
      const reasonText = this.reasonText(dto.reasonCode, dto.details, send);
      const now = new Date();
      const channels = normaliseChannels(dto.notifyChannels);
      let ownerMembershipId: string | null = null;
      let dueAt: Date | null = dto.dueAt ? new Date(dto.dueAt) : null;
      let instructions = dto.instructions?.trim() || null;
      let owner = null;
      if (send) {
        instructions = this.workflow.instructions(dto.instructions);
        owner = await this.workflow.assignee(tx, job, dto.assigneeUserId);
        ownerMembershipId = owner.membershipId;
        dueAt = this.workflow.dueAt(dto.dueAt, now);
        await this.assertSendable(tx, task, slotIds, null);
      } else {
        if (instructions && instructions.length < 10) instructions = null;
        if (dto.assigneeUserId) ownerMembershipId = (await this.workflow.assignee(tx, job, dto.assigneeUserId)).membershipId;
        if (dueAt && Number.isNaN(dueAt.getTime())) dueAt = null;
      }
      const reference = await this.references.next(tenantCounter('issue.aud', job.companyId), 'AUD', { pad: 2 }, tx);
      const serialId = dto.assetId ? null : slotIds.length === 1 ? await this.serialOfSlot(tx, task, slotIds[0]!) : null;
      const [issue] = await tx
        .insert(reviewIssues)
        .values({
          reference,
          companyId: job.companyId,
          jobId: job.id,
          jobTaskId: task.id,
          attemptId,
          assetId: dto.assetId ?? null,
          serialRecordId: serialId,
          slotIds,
          kind: 'correction',
          severity: 'blocker',
          reasonCode: dto.reasonCode,
          reasonText,
          instructions,
          correctionPath: (task.correction_policy as never) ?? 'retake_current_stage',
          raisedVia: 'office',
          idempotencyKey: idempotencyKey ?? null,
          ownerMembershipId,
          reviewerMembershipId: actor.membershipId ?? null,
          dueAt,
          notifyChannels: channels,
          jobVersion: job.materialVersion,
          status: send ? 'open' : 'draft',
          raisedBy: actor.userId,
          raisedByMembershipId: actor.membershipId ?? null,
          sentBy: send ? actor.userId : null,
          sentAt: send ? now : null,
        })
        .returning();
      if (send) {
        const { job: after } = await this.workflow.send(tx, actor, job, issue!, task, owner!, { idempotencyKey: idempotencyKey ?? null, previousStatus: 'none' });
        return this.created(issue!, after);
      }
      await this.audit.record(
        { action: 'issue.drafted', entityType: 'review_issue', entityId: issue!.id, jobId: job.id, summary: `Saved draft correction ${reference} on ${task.label}`, after: { taskId: task.id, slots: slotIds }, referenceDisplay: reference },
        tx,
      );
      return this.created(issue!, job);
    });
  }

  async update(actor: Actor, jobId: string, issueId: string, dto: UpdateIssueDto): Promise<IssueCreated> {
    return this.db.tx(async (tx) => {
      const read = await this.jobs.loadForRead(tx, actor, jobId);
      const job = await this.workflow.lockJob(tx, read.id);
      const issue = await loadIssue(tx, job.companyId, job.id, issueId, true);
      if (issue.status !== 'draft') throw new ConflictError('ISSUE_NOT_DRAFT', 'This request was already sent. Use the issue’s decisions instead.');
      if (issue.raisedBy !== actor.userId) throw new ForbiddenError('Only the person who started this draft can change it.', 'NOT_DRAFT_OWNER');
      assertVersion(issue, dto.expectedVersion);
      this.workflow.assertOpenJob(job);
      const task = await loadTask(tx, job.id, issue.jobTaskId!);
      const slotIds = dto.slots ? await this.validSlots(tx, task, dto.slots) : issue.slotIds;
      if (dto.reasonCode) await this.workflow.allowedReason(tx, dto.reasonCode);
      const reasonCode = (dto.reasonCode ?? issue.reasonCode) as IssueReasonCode;
      const attemptId = dto.attemptId === undefined ? issue.attemptId : dto.attemptId === null ? null : await this.attemptOf(tx, task, dto.attemptId);
      let ownerMembershipId = issue.ownerMembershipId;
      let owner = null;
      if (dto.assigneeUserId) {
        owner = await this.workflow.assignee(tx, job, dto.assigneeUserId);
        ownerMembershipId = owner.membershipId;
      }
      const now = new Date();
      const instructionsIn = dto.instructions === undefined ? issue.instructions : dto.instructions.trim() || null;
      let dueAt = dto.dueAt === undefined ? issue.dueAt : new Date(dto.dueAt);
      const channels = dto.notifyChannels ? normaliseChannels(dto.notifyChannels) : (issue.notifyChannels as NotifyChannel[]);
      const send = dto.send === true;
      let instructions = instructionsIn;
      if (send) {
        instructions = this.workflow.instructions(instructionsIn);
        if (!owner) {
          const current = await memberById(tx, ownerMembershipId);
          owner = await this.workflow.assignee(tx, job, current?.userId);
        }
        dueAt = this.workflow.dueAt(dueAt?.toISOString(), now);
        await this.assertSendable(tx, task, slotIds, issue.id);
      } else if (instructions && instructions.length < 10) {
        instructions = null;
      }
      const reasonText = this.reasonText(reasonCode, dto.details ?? issue.reasonText ?? undefined, send);
      const [updated] = await tx
        .update(reviewIssues)
        .set({
          slotIds,
          reasonCode,
          reasonText,
          instructions,
          attemptId,
          ownerMembershipId,
          dueAt,
          notifyChannels: channels,
          status: send ? 'open' : 'draft',
          sentAt: send ? now : null,
          sentBy: send ? actor.userId : null,
          updatedAt: now,
          rowVersion: issue.rowVersion + 1,
        })
        .where(eq(reviewIssues.id, issue.id))
        .returning();
      if (send) {
        const { job: after } = await this.workflow.send(tx, actor, job, updated!, task, owner!, { previousStatus: 'draft' });
        return this.created(updated!, after);
      }
      return this.created(updated!, job);
    });
  }

  async discard(actor: Actor, jobId: string, issueId: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const issue = await loadIssue(tx, job.companyId, job.id, issueId, true);
      if (issue.status !== 'draft') throw new ConflictError('ISSUE_NOT_DRAFT', 'Only an unsent draft can be discarded. Cancel a sent request instead.');
      if (issue.raisedBy !== actor.userId) throw new ForbiddenError('Only the person who started this draft can discard it.', 'NOT_DRAFT_OWNER');
      await tx.delete(reviewIssues).where(eq(reviewIssues.id, issue.id));
      await this.audit.record({ action: 'issue.draft_discarded', entityType: 'review_issue', entityId: issue.id, jobId: job.id, summary: `Discarded draft correction ${issue.reference}`, referenceDisplay: issue.reference }, tx);
    });
  }

  // ================================================================== decisions (C40, C44, C45)

  async decide(actor: Actor, jobId: string, issueId: string, dto: IssueDecisionDto, idempotencyKey?: string): Promise<IssueDecisionResult> {
    return this.db.tx(async (tx) => {
      const read = await this.jobs.loadForRead(tx, actor, jobId);
      const job = await this.workflow.lockJob(tx, read.id);
      const issue = await loadIssue(tx, job.companyId, job.id, issueId, true);
      assertVersion(issue, dto.expectedVersion);
      this.workflow.assertOpenJob(job);
      let result: IssueRow;
      switch (dto.action) {
        case 'accept_resubmission':
          result = await this.workflow.acceptResubmission(tx, actor, job, issue, { idempotencyKey });
          break;
        case 'return':
        case 'report_mismatch':
          result = await this.returnAgain(tx, actor, job, issue, dto, idempotencyKey);
          break;
        case 'cancel':
          result = await this.cancel(tx, actor, job, issue, dto, idempotencyKey);
          break;
        case 'accept_records':
        case 'mark_eligibility_unresolved':
          result = await this.workflow.assessHold(tx, actor, job, issue, dto.action, this.workflow.reason(dto.reason), idempotencyKey);
          break;
        case 'resolve_site_review':
          result = await this.resolveSiteReview(tx, actor, job, issue, dto, idempotencyKey);
          break;
        case 'resolve_field_request':
          result = await this.resolveFieldRequest(tx, actor, job, issue, dto, idempotencyKey);
          break;
      }
      const after = (await tx.select({ status: jobs.status }).from(jobs).where(eq(jobs.id, job.id)))[0]!;
      return { issueId: result.id, status: result.status, displayStatus: displayStatus(result.kind, result.status), round: result.round, rowVersion: result.rowVersion, jobStatus: after.status };
    });
  }

  /**
   * Office answer to a field site review (M09/M30, REQ-): the reviewer confirms the site pin or moves it
   * on the site first; the outcome is derived from the pin version (moved → corrected, else no_change).
   * Resolving clears the blocking field_request queue item; later arrivals are measured against the
   * current pin.
   */
  private async resolveSiteReview(tx: Tx, actor: Actor, job: JobRow, issue: IssueRow, dto: IssueDecisionDto, key?: string): Promise<IssueRow> {
    if (!actor.permissions.has('evidence.review')) throw new ForbiddenError('You don’t have permission to resolve site reviews.');
    if (issue.kind !== 'site_review') throw new ConflictError('NOT_SITE_REVIEW', 'Only a site review request can be resolved this way.');
    if (issue.status !== 'open') throw new ConflictError('ISSUE_CLOSED', 'This site review is already resolved.');
    const reason = this.workflow.reason(dto.reason, 'reason', 'Say how the site location was checked (10–1,000 characters).');
    const pin = firstRow<{ requested_version: number; current_version: number | null }>(
      await tx.execute(sql`select r.site_pin_version_no as requested_version, s.pin_version as current_version
        from site_review_requests r left join sites s on s.id = r.site_id where r.id = ${issue.siteReviewRequestId}`),
    );
    const moved = !!pin && pin.current_version !== null && Number(pin.current_version) > Number(pin.requested_version);
    const now = new Date();
    const [updated] = await tx
      .update(reviewIssues)
      .set({ status: 'resolved', resolution: moved ? 'corrected' : 'no_change', resolutionNote: reason, resolvedAt: now, resolvedBy: actor.userId, updatedAt: now, rowVersion: issue.rowVersion + 1 })
      .where(eq(reviewIssues.id, issue.id))
      .returning();
    await tx.execute(sql`update review_queue_items set status = 'resolved', resolved_at = ${now}, resolved_by = ${actor.userId}, updated_at = ${now}
      where job_id = ${job.id} and source_id = ${issue.id} and item_type = 'field_request' and status = 'open'`);
    await this.workflow.decision(tx, actor, issue, 'accept', { previousStatus: 'open', resultingStatus: 'resolved', reason, jobVersion: job.materialVersion, idempotencyKey: key ?? null });
    await this.workflow.refreshIssueState(tx, job.id);
    await this.workflow.syncReadyItem(tx, job.id, actor.userId);
    await this.audit.record(
      {
        action: 'site_review.resolved',
        entityType: 'review_issue',
        entityId: issue.id,
        jobId: job.id,
        summary: `${moved ? 'Moved' : 'Confirmed'} the site pin for ${issue.reference}`,
        before: { status: 'open' },
        after: { status: 'resolved', resolution: moved ? 'corrected' : 'no_change', pinVersion: pin?.current_version ?? null },
        reason,
        referenceDisplay: issue.reference,
      },
      tx,
    );
    if (issue.raisedBy && issue.raisedBy !== actor.userId) {
      await this.notifier.notify(
        {
          userIds: [issue.raisedBy],
          companyId: job.companyId,
          type: 'site_review.resolved',
          title: `${issue.reference} answered`,
          body: moved ? `The office moved the site pin for ${job.jobNumber}. Check in again against the updated location.` : `The office confirmed the site pin for ${job.jobNumber}.`,
          entityType: 'review_issue',
          entityId: issue.id,
          jobId: job.id,
        },
        tx,
      );
    }
    return updated!;
  }

  /**
   * Office answer to a declaration correction or design mismatch reported from the app (REQ-, M18 / M25 /
   * M44 / M53 → M30). The outcome follows the job revision: details changed since the report (a material
   * edit re-issued the declaration) → corrected, else no_change. The signer is told to open the declaration.
   */
  private async resolveFieldRequest(tx: Tx, actor: Actor, job: JobRow, issue: IssueRow, dto: IssueDecisionDto, key?: string): Promise<IssueRow> {
    if (!actor.permissions.has('evidence.review')) throw new ForbiddenError('You don’t have permission to answer field requests.');
    if (issue.kind !== 'declaration_issue' && issue.kind !== 'design_mismatch') throw new ConflictError('NOT_FIELD_REQUEST', 'Only a declaration correction or design mismatch can be resolved this way.');
    if (issue.status !== 'open') throw new ConflictError('ISSUE_CLOSED', 'This request is already resolved.');
    const reason = this.workflow.reason(dto.reason, 'reason', 'Say what was checked or corrected (10–1,000 characters).');
    const corrected = job.materialVersion > issue.jobVersion;
    const now = new Date();
    const [updated] = await tx
      .update(reviewIssues)
      .set({ status: 'resolved', resolution: corrected ? 'corrected' : 'no_change', resolutionNote: reason, resolvedAt: now, resolvedBy: actor.userId, updatedAt: now, rowVersion: issue.rowVersion + 1 })
      .where(eq(reviewIssues.id, issue.id))
      .returning();
    await tx.execute(sql`update review_queue_items set status = 'resolved', resolved_at = ${now}, resolved_by = ${actor.userId}, updated_at = ${now}
      where job_id = ${job.id} and source_id = ${issue.id} and item_type = 'field_request' and status = 'open'`);
    await this.workflow.decision(tx, actor, issue, 'accept', { previousStatus: 'open', resultingStatus: 'resolved', reason, jobVersion: job.materialVersion, idempotencyKey: key ?? null });
    await this.workflow.refreshIssueState(tx, job.id);
    await this.workflow.syncReadyItem(tx, job.id, actor.userId);
    await this.audit.record(
      {
        action: 'signature.issue_resolved',
        entityType: 'review_issue',
        entityId: issue.id,
        jobId: job.id,
        summary: `Answered ${issue.reference} on ${job.jobNumber} (${corrected ? 'details corrected' : 'no change'})`,
        before: { status: 'open' },
        after: { status: 'resolved', resolution: corrected ? 'corrected' : 'no_change' },
        reason,
        referenceDisplay: issue.reference,
      },
      tx,
    );
    if (issue.raisedBy && issue.raisedBy !== actor.userId) {
      await this.notifier.notify(
        {
          userIds: [issue.raisedBy],
          companyId: job.companyId,
          type: 'signature.issue_resolved',
          title: `${issue.reference} answered`,
          body: corrected ? `The office corrected the details on ${job.jobNumber}. Review the new declaration before signing.` : `The office checked the details on ${job.jobNumber}: ${reason}`,
          entityType: 'review_issue',
          entityId: issue.id,
          jobId: job.id,
        },
        tx,
      );
    }
    return updated!;
  }

  /** "Return task" (C44) / "Report a mismatch" (C45): round + 1, waiting for the assignee again. */
  private async returnAgain(tx: Tx, actor: Actor, job: JobRow, issue: IssueRow, dto: IssueDecisionDto, key?: string): Promise<IssueRow> {
    if (!actor.permissions.has('evidence.return')) throw new ForbiddenError('You don’t have permission to return evidence.');
    if (issue.kind === 'hold') throw new ConflictError('NOT_RESUBMITTED', 'A compliance hold is assessed, not returned.');
    if (issue.status !== 'resubmitted' || !issue.resubmittedAttemptId) throw new ConflictError('NOT_RESUBMITTED', 'There is no resubmission to return.');
    const reasonCode = (dto.reasonCode ?? (dto.action === 'report_mismatch' ? 'invalid_serial' : issue.reasonCode)) as IssueReasonCode;
    await this.workflow.allowedReason(tx, reasonCode);
    const instructions = this.workflow.instructions(dto.instructions);
    const currentOwner = await memberById(tx, issue.ownerMembershipId);
    const owner = await this.workflow.assignee(tx, job, dto.assigneeUserId ?? currentOwner?.userId);
    const dueAt = this.workflow.dueAt(dto.dueAt);
    const task = await loadTask(tx, job.id, issue.jobTaskId!);
    const now = new Date();
    const [updated] = await tx
      .update(reviewIssues)
      .set({
        status: 'open',
        round: issue.round + 1,
        reasonCode,
        instructions,
        ownerMembershipId: owner.membershipId,
        dueAt,
        dueReminderSentAt: null,
        overdueNotifiedAt: null,
        notifyChannels: dto.notifyChannels ? normaliseChannels(dto.notifyChannels) : issue.notifyChannels,
        attemptId: issue.resubmittedAttemptId,
        resubmittedAttemptId: null,
        resubmittedAt: null,
        sentAt: now,
        sentBy: actor.userId,
        updatedAt: now,
        rowVersion: issue.rowVersion + 1,
      })
      .where(eq(reviewIssues.id, issue.id))
      .returning();
    await this.workflow.resolveQueue(tx, actor, issue.id, ['resubmission']);
    await this.workflow.send(tx, actor, job, updated!, task, owner, { idempotencyKey: key ?? null, previousStatus: 'resubmitted', decision: dto.action === 'report_mismatch' ? 'report_mismatch' : 'return' });
    return updated!;
  }

  /** C40 "Cancel issue" while waiting for the assignee: returned records go back to review. */
  private async cancel(tx: Tx, actor: Actor, job: JobRow, issue: IssueRow, dto: IssueDecisionDto, key?: string): Promise<IssueRow> {
    if (!actor.permissions.has('evidence.return')) throw new ForbiddenError('You don’t have permission to cancel correction requests.');
    if (issue.kind === 'hold' || issue.status !== 'open') throw new ConflictError('ISSUE_NOT_CANCELLABLE', 'Only a request that is waiting for the assignee can be cancelled.');
    const reason = this.workflow.reason(dto.reason, 'reason', 'Say why the request is cancelled (10–1,000 characters).');
    const now = new Date();
    const [updated] = await tx
      .update(reviewIssues)
      .set({ status: 'cancelled', resolution: 'cancelled', resolutionNote: reason, resolvedAt: now, resolvedBy: actor.userId, updatedAt: now, rowVersion: issue.rowVersion + 1 })
      .where(eq(reviewIssues.id, issue.id))
      .returning();
    const slots = issue.slotIds.length
      ? rowsOf<{ slot_no: number }>(await tx.execute(sql`select slot_no from job_task_slots where id in (${sql.join(issue.slotIds.map((id) => sql`${id}::uuid`), sql`, `)})`)).map((r) => Number(r.slot_no))
      : null;
    const slotWhere = slots ? inArray(evidenceAssets.slotNo, slots) : sql`true`;
    await tx
      .update(evidenceAssets)
      .set({ reviewStatus: 'pending', reviewedAt: null, reviewedBy: null, reviewNote: null, updatedAt: now })
      .where(and(eq(evidenceAssets.jobTaskId, issue.jobTaskId!), eq(evidenceAssets.reviewStatus, 'returned'), slotWhere));
    await tx
      .update(serialRecords)
      .set({ status: 'pending_review', reviewedAt: null, reviewedBy: null, reviewNote: null, updatedAt: now, rowVersion: sql`${serialRecords.rowVersion} + 1` as never })
      .where(and(eq(serialRecords.jobTaskId, issue.jobTaskId!), eq(serialRecords.status, 'returned'), slots ? inArray(serialRecords.slotNo, slots) : sql`true`));
    if (issue.attemptId) {
      await tx.update(taskAttempts).set({ status: 'submitted', returnedAt: null, returnedBy: null, updatedAt: now }).where(and(eq(taskAttempts.id, issue.attemptId), eq(taskAttempts.status, 'returned')));
    }
    const other = firstRow(await tx.execute(sql`select 1 from review_issues where job_task_id = ${issue.jobTaskId} and id <> ${issue.id} and status = 'open' and kind <> 'hold' limit 1`));
    if (!other) {
      await tx
        .update(jobTasks)
        .set({ status: sql`case when ${jobTasks.submittedAt} is not null then 'submitted' else 'in_progress' end` as never, returnedAt: null, updatedAt: now, rowVersion: sql`${jobTasks.rowVersion} + 1` as never })
        .where(and(eq(jobTasks.id, issue.jobTaskId!), eq(jobTasks.status, 'returned')));
    }
    await this.evidence.refreshTask(tx, issue.jobTaskId!, actor);
    await this.workflow.decision(tx, actor, issue, 'cancel', { previousStatus: 'open', resultingStatus: 'cancelled', reason, jobVersion: job.materialVersion, idempotencyKey: key ?? null });
    await this.workflow.jobBackToReview(tx, actor, job.id);
    await this.workflow.refreshIssueState(tx, job.id);
    await this.audit.record(
      { action: 'issue.cancelled', entityType: 'review_issue', entityId: issue.id, jobId: job.id, summary: `Cancelled correction ${issue.reference}`, before: { status: 'open' }, after: { status: 'cancelled' }, reason, referenceDisplay: issue.reference },
      tx,
    );
    const owner = await memberById(tx, issue.ownerMembershipId);
    if (owner) {
      await this.workflowNotifyCancelled(tx, job, issue, owner.userId);
    }
    return updated!;
  }

  private async workflowNotifyCancelled(tx: Tx, job: JobRow, issue: IssueRow, userId: string): Promise<void> {
    // In-app only: the request no longer needs action.
    await this.notifier.notify(
      { userIds: [userId], companyId: job.companyId, type: 'issue.cancelled', title: `${issue.reference} cancelled`, body: `The correction request on ${job.jobNumber} was cancelled. No action is needed.`, link: `/issues/${issue.id}`, entityType: 'review_issue', entityId: issue.id, jobId: job.id },
      tx,
    );
  }

  // ================================================================== notification retry (C40)

  /** Re-queues the failed out-of-app deliveries of the issue (BRD p12: retried independently of the action). */
  async retryNotifications(actor: Actor, jobId: string, issueId: string): Promise<NotificationRetryResult> {
    // Phase 1 (tenant scope): the issue and its failed deliveries, visible to this member.
    const found = await this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const issue = await loadIssue(tx, job.companyId, job.id, issueId, false);
      if (!['open', 'resubmitted'].includes(issue.status)) throw new ConflictError('ISSUE_CLOSED', 'This issue is closed; its notifications are no longer retried.');
      const failed = await tx
        .select()
        .from(messageDeliveries)
        .where(and(eq(messageDeliveries.relatedEntityType, 'review_issue'), eq(messageDeliveries.relatedEntityId, issue.id), eq(messageDeliveries.companyId, job.companyId), inArray(messageDeliveries.status, ['failed', 'bounced'])));
      if (!failed.length) throw new BusinessRuleError('NOTHING_TO_RETRY', 'Every notification of this issue was delivered or is still being sent.');
      return { job, issue, ids: failed.map((d) => d.id) };
    });
    // Phase 2 (system scope): the outbox is platform-private, so the re-arm runs in system scope, limited to
    // the delivery ids found above and to events of this company.
    return this.db.systemTx(async (tx) => {
      const now = new Date();
      const channels: string[] = [];
      const failed = await tx
        .select()
        .from(messageDeliveries)
        .where(and(inArray(messageDeliveries.id, found.ids), eq(messageDeliveries.companyId, found.job.companyId), inArray(messageDeliveries.status, ['failed', 'bounced'])))
        .for('update');
      for (const d of failed) {
        const eventId = d.dedupeKey?.startsWith('outbox:') ? d.dedupeKey.slice('outbox:'.length) : null;
        const [event] =
          eventId && /^[0-9a-f-]{36}$/i.test(eventId)
            ? await tx.select().from(outboxEvents).where(and(eq(outboxEvents.id, eventId), eq(outboxEvents.companyId, found.job.companyId))).limit(1).for('update')
            : [];
        if (!event) continue;
        await tx.update(outboxEvents).set({ status: 'pending', availableAt: now, maxAttempts: event.attempts + 1, lockedAt: null, lockedBy: null, lastError: null }).where(eq(outboxEvents.id, event.id));
        await tx
          .update(messageDeliveries)
          .set({ status: 'queued', manualRetryCount: d.manualRetryCount + 1, lastManualRetryBy: actor.userId, lastManualRetryAt: now, nextAttemptAt: null, updatedAt: now })
          .where(eq(messageDeliveries.id, d.id));
        channels.push(d.channel);
      }
      if (!channels.length) throw new BusinessRuleError('MESSAGE_NOT_RETRYABLE', 'These notifications can no longer be retried. Return the task again to send a new request.');
      await this.audit.record(
        {
          action: 'issue.notification_retried',
          entityType: 'review_issue',
          entityId: found.issue.id,
          jobId: found.job.id,
          companyId: found.job.companyId,
          summary: `Retried ${channels.join(' and ')} notification for ${found.issue.reference}`,
          after: { channels },
          referenceDisplay: found.issue.reference,
        },
        tx,
      );
      return { retried: channels.length, channels };
    });
  }

  // ================================================================== helpers

  private created(issue: IssueRow, job: Pick<JobRow, 'status'>): IssueCreated {
    return { issueId: issue.id, issueNumber: issue.reference, status: issue.status, displayStatus: displayStatus(issue.kind, issue.status), rowVersion: issue.rowVersion, jobStatus: job.status };
  }

  private async taskOf(tx: Tx, job: JobRow, taskId: string): Promise<TaskInfo> {
    const task = await loadTask(tx, job.id, taskId).catch(() => {
      throw ValidationFailedError.field('taskId', 'Choose a task of this job.');
    });
    if (task.applicability === 'not_required') throw new BusinessRuleError('TASK_NOT_REQUIRED', 'This task is not required for the job.');
    return task;
  }

  private async validSlots(tx: Tx, task: TaskInfo, slots: string[]): Promise<string[]> {
    if (!slots.length) return [];
    const labels = await slotLabels(tx, task.id);
    for (const id of slots) if (!labels.has(id)) throw ValidationFailedError.field('slots', 'Choose items of this task.');
    return [...slots].sort((a, b) => labels.get(a)!.slotNo - labels.get(b)!.slotNo);
  }

  private async attemptOf(tx: Tx, task: TaskInfo, attemptId: string | undefined): Promise<string | null> {
    if (attemptId) {
      const row = firstRow<{ id: string }>(await tx.execute(sql`select id from task_attempts where id = ${attemptId} and job_task_id = ${task.id} and status <> 'draft'`));
      if (!row) throw ValidationFailedError.field('attemptId', 'Choose a submitted attempt of this task.');
      return row.id;
    }
    const latest = firstRow<{ id: string }>(await tx.execute(sql`select id from task_attempts where job_task_id = ${task.id} and status <> 'draft' order by attempt_no desc limit 1`));
    return latest?.id ?? null;
  }

  private async assetOf(tx: Tx, task: TaskInfo, assetId: string): Promise<void> {
    const [asset] = await tx.select({ id: evidenceAssets.id }).from(evidenceAssets).where(and(eq(evidenceAssets.id, assetId), eq(evidenceAssets.jobTaskId, task.id))).limit(1);
    if (!asset) throw ValidationFailedError.field('assetId', 'Choose evidence of this task.');
  }

  private async serialOfSlot(tx: Tx, task: TaskInfo, slotId: string): Promise<string | null> {
    if (task.evidence_type !== 'serial_scan') return null;
    const row = firstRow<{ id: string }>(
      await tx.execute(sql`select r.id from serial_records r join job_task_slots s on s.job_task_id = r.job_task_id and s.slot_no = r.slot_no
        where s.id = ${slotId} and r.status not in ('superseded') order by r.captured_at desc limit 1`),
    );
    return row?.id ?? null;
  }

  private reasonText(code: string, details: string | undefined, required: boolean): string | null {
    const text = details?.trim() || null;
    if (code === 'other' && required && (!text || text.length < 10)) throw ValidationFailedError.field('details', 'Describe the reason (10–500 characters).');
    if (code === 'other' && !text) return 'Other';
    return text;
  }

  /** Accepted work is never returned; one active issue per slot (C15 "AUD-79 is already open for module 06"). */
  private async assertSendable(tx: Tx, task: TaskInfo, slotIds: string[], selfId: string | null): Promise<void> {
    const states = await this.evidence.slotStatus(tx, task.id);
    const named = slotIds.length ? states.filter((s) => slotIds.includes(s.slotId)) : states.filter((s) => s.state !== 'not_required');
    if (slotIds.length && named.some((s) => s.state === 'accepted')) {
      throw new BusinessRuleError('ACCEPTED_WORK_PROTECTED', 'Accepted items stay untouched. Choose only the items that need action.', { field: 'slots' });
    }
    if (!slotIds.length && named.length && named.every((s) => s.state === 'accepted')) {
      throw new BusinessRuleError('ACCEPTED_WORK_PROTECTED', 'Every item of this task is accepted. Accepted work stays untouched.', { field: 'slots' });
    }
    const active = rowsOf<{ id: string; reference: string; kind: string; slot_ids: string[] }>(
      await tx.execute(sql`select id, reference, kind, slot_ids from review_issues where job_task_id = ${task.id} and status in ${ACTIVE} ${selfId ? sql`and id <> ${selfId}` : sql``}`),
    );
    for (const a of active) {
      const theirs: string[] = a.slot_ids ?? [];
      const overlap = !theirs.length || !slotIds.length || theirs.some((id) => slotIds.includes(id));
      if (!overlap) continue;
      if (a.kind === 'hold') throw new ConflictError('HOLD_EXISTS', `${a.reference} holds this task for compliance review.`, { issueId: a.id, issueNumber: a.reference });
      const labels = await slotLabels(tx, task.id);
      throw new ConflictError('ISSUE_EXISTS', `${a.reference} is already open for ${targetLabel(task.label, theirs.length ? theirs : slotIds, labels).toLowerCase()}.`, { issueId: a.id, issueNumber: a.reference });
    }
  }
}
