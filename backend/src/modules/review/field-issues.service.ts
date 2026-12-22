import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { jobs, reviewIssues, taskAttemptItems, taskAttempts } from '../../database/schema';
import { STAGE_LABELS } from '../checklists/checklist-vocabulary';
import { iso, loadFieldTask } from '../evidence/evidence-support';
import { EvidenceService } from '../evidence/evidence.service';
import type { ComplianceHoldDto, EscalationDto, FieldIssuesQueryDto, ResubmissionDto } from './dto/review.dto';
import type { EscalationCreated, FieldIssueDetail, FieldIssueList, HoldCreated, ResubmissionResult } from './dto/review.response';
import { IssueQueryService } from './issue-query.service';
import { IssueWorkflowService } from './issue-workflow.service';
import { countWord, reasonLabel } from './review-rules';
import { loadTask, memberById, slotLabels, targetLabel, type IssueRow } from './review-support';
import { activeFieldMemberSql } from '../field/field-access';

type JobRow = typeof jobs.$inferSelect;

/**
 * Field side of the correction loop (field-app-1 M15/M16, field-app-2 M30/M35/M48): issues assigned to
 * me, resubmission as a new attempt linked to the issue, escalation of a correction to a compliance hold
 * and holds raised from a task. Only members on the job team see its issues (404 otherwise).
 */
@Injectable()
export class FieldIssuesService {
  constructor(
    private readonly db: DbService,
    private readonly evidence: EvidenceService,
    private readonly workflow: IssueWorkflowService,
    private readonly query: IssueQueryService,
  ) {}

  private field(actor: Actor): void {
    if (actor.surface !== 'field') throw new ForbiddenError('Use the field app for this action.', 'FIELD_ONLY');
  }

  async list(actor: Actor, q: FieldIssuesQueryDto): Promise<FieldIssueList> {
    this.field(actor);
    return this.db.tx(async (tx) => {
      const status = q.status ?? 'open';
      const statusSql = status === 'open' ? sql`i.status in ('open', 'resubmitted', 'under_assessment')` : status === 'closed' ? sql`i.status in ('resolved', 'cancelled')` : sql`i.status <> 'draft'`;
      const rows = rowsOf<{ id: string; reference: string; kind: string; job_id: string; job_number: string; target_label: string | null; reason_code: string; due_at: Date | string | null; status: string }>(
        await tx.execute(sql`
          select i.id, i.reference, i.kind, i.job_id, j.job_number,
            case when cardinality(i.slot_ids) = 1 then (select coalesce(nullif(btrim(ts.label), ''), 'Item ' || lpad(ts.slot_no::text, 2, '0')) from job_task_slots ts where ts.id = i.slot_ids[1])
                 when cardinality(i.slot_ids) > 1 then cardinality(i.slot_ids)::text || ' items' else t.label end as target_label,
            i.reason_code, i.due_at, i.status
          from review_issues i join jobs j on j.id = i.job_id left join job_tasks t on t.id = i.job_task_id
          where i.company_id = ${actor.companyId!} and i.kind in ('correction', 'hold') and ${statusSql}
            and (i.owner_membership_id = ${actor.membershipId ?? null}::uuid or (i.kind = 'hold' and i.raised_by = ${actor.userId}))
            and ${activeFieldMemberSql(actor, sql`i.job_id`)}
          order by i.due_at asc nulls last, i.raised_at desc
          limit 200`),
      );
      const now = Date.now();
      return {
        items: rows.map((r) => ({
          issueId: r.id,
          reference: r.reference,
          type: r.kind === 'hold' ? 'compliance_hold' : 'correction',
          jobId: r.job_id,
          jobNumber: r.job_number,
          targetLabel: r.target_label ?? reasonLabel(r.reason_code),
          reasonLabel: reasonLabel(r.reason_code),
          dueAt: iso(r.due_at),
          status: r.status,
          overdue: r.status === 'open' && !!r.due_at && new Date(r.due_at).getTime() < now,
        })),
      };
    });
  }

  /** An issue the field user may see: owner, raiser or lead installer of a job they are on. */
  private async visibleIssue(tx: Tx, actor: Actor, issueId: string, lock = false): Promise<{ issue: IssueRow; job: JobRow; lead: boolean }> {
    const q = tx.select().from(reviewIssues).where(and(eq(reviewIssues.id, issueId), eq(reviewIssues.companyId, actor.companyId!)));
    const [issue] = lock ? await q.for('update') : await q;
    if (!issue || issue.status === 'draft') throw new NotFoundError('issue', 'Issue not found.');
    const team = firstRow<{ is_primary: boolean }>(
      // Assigned work only (field-access.ts): the caller's membership, active on a job that has left draft.
      await tx.execute(sql`select bool_or(x.is_primary) as is_primary from job_team x join jobs j on j.id = x.job_id
        where x.job_id = ${issue.jobId} and x.user_id = ${actor.userId} and x.membership_id = ${actor.membershipId ?? null}::uuid
          and x.status = 'active' and x.removed_at is null and j.status <> 'draft' having count(*) > 0`),
    );
    const owner = !!actor.membershipId && issue.ownerMembershipId === actor.membershipId;
    if (!team || !(owner || issue.raisedBy === actor.userId || team.is_primary)) throw new NotFoundError('issue', 'Issue not found.');
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, issue.jobId));
    return { issue, job: job!, lead: !!team.is_primary };
  }

  async detail(actor: Actor, issueId: string): Promise<FieldIssueDetail> {
    this.field(actor);
    return this.db.tx(async (tx) => {
      const { issue, job } = await this.visibleIssue(tx, actor, issueId);
      const task = issue.jobTaskId ? await loadTask(tx, job.id, issue.jobTaskId) : null;
      const labels = task ? await slotLabels(tx, task.id) : new Map();
      const owner = await memberById(tx, issue.ownerMembershipId);
      const reviewer = await memberById(tx, issue.reviewerMembershipId);
      const names = await this.query.names(tx, [issue.raisedBy, issue.resolvedBy]);
      const raiser = (issue.raisedBy && names.get(issue.raisedBy)) || null;
      const resolver = (issue.resolvedBy && names.get(issue.resolvedBy)) || null;
      const attemptNo = issue.attemptId ? firstRow<{ n: number }>(await tx.execute(sql`select attempt_no as n from task_attempts where id = ${issue.attemptId}`))?.n ?? null : null;
      const latest = task
        ? firstRow<{ attempt_no: number; submitted_at: Date | string | null; status: string; received: number | null; required: number | null }>(
            await tx.execute(sql`select attempt_no, submitted_at, status, result_received_count as received, result_required_count as required
              from task_attempts where issue_id = ${issue.id} and status <> 'draft' order by attempt_no desc limit 1`),
          )
        : undefined;
      const target = task ? targetLabel(task.label, issue.slotIds, labels) : reasonLabel(issue.reasonCode);
      return {
        issueId: issue.id,
        reference: issue.reference,
        type: issue.kind === 'hold' ? 'compliance_hold' : 'correction',
        status: issue.status,
        jobId: job.id,
        jobNumber: job.jobNumber,
        taskId: issue.jobTaskId,
        slotId: issue.slotIds.length === 1 ? issue.slotIds[0]! : null,
        slotIds: issue.slotIds,
        targetLabel: target,
        reasonCode: issue.reasonCode,
        reasonLabel: reasonLabel(issue.reasonCode),
        instructions: issue.instructions ?? issue.reasonText,
        requestedBy: raiser ? { name: raiser } : null,
        requestedAt: iso(issue.sentAt ?? issue.raisedAt),
        assignee: owner ? { name: owner.name } : null,
        dueAt: iso(issue.dueAt),
        countLabel: task?.evidence_type === 'serial_scan' ? 'Accepted serials' : 'Accepted photos',
        acceptedCount: task?.accepted_quantity ?? 0,
        requiredCount: task?.required_quantity ?? 0,
        returnedAttemptNo: attemptNo === null ? null : Number(attemptNo),
        correctionPolicy: issue.correctionPath,
        reviewer: reviewer ? { name: reviewer.name, firstName: reviewer.firstName } : null,
        resolution: issue.resolution,
        resolutionNote: issue.resolutionNote,
        resolvedBy: resolver ? { name: resolver } : null,
        resolvedAt: iso(issue.resolvedAt),
        submissionBlocked: issue.severity === 'blocker' && ['open', 'resubmitted', 'under_assessment'].includes(issue.status),
        stageLabel: task ? (STAGE_LABELS[task.stage as keyof typeof STAGE_LABELS] ?? task.stage) : '',
        taskLabel: task?.label ?? '',
        raisedAt: issue.raisedAt.toISOString(),
        raisedByName: raiser,
        canAct: !!actor.membershipId && issue.ownerMembershipId === actor.membershipId && issue.kind === 'correction' && issue.status === 'open',
        latestResubmission: latest
          ? {
              attemptLabel: String(latest.attempt_no).padStart(2, '0'),
              serverReceivedAt: iso(latest.submitted_at),
              decision: latest.status === 'accepted' ? 'accepted' : latest.status === 'returned' || latest.status === 'superseded' ? 'returned' : 'pending',
              task: { label: task!.label, received: Number(latest.received ?? 0), required: Number(latest.required ?? task!.required_quantity) },
            }
          : null,
      };
    });
  }

  // ================================================================== M16 resubmission

  async resubmit(actor: Actor, issueId: string, dto: ResubmissionDto): Promise<ResubmissionResult> {
    this.field(actor);
    return this.db.tx(async (tx) => {
      const { issue, job } = await this.visibleIssue(tx, actor, issueId, true);
      if (issue.kind !== 'correction') throw new ConflictError('ISSUE_CLOSED', 'A compliance hold is assessed by the office; there is nothing to resubmit.');
      if (issue.ownerMembershipId !== actor.membershipId) throw new ForbiddenError('This request is assigned to someone else.', 'NOT_ASSIGNED_TASK');
      const fieldTask = await loadFieldTask(tx, actor, issue.jobTaskId!);
      // A repeat of a resubmission that already went through returns the same answer.
      const [replay] = await tx
        .select()
        .from(taskAttempts)
        .where(and(eq(taskAttempts.companyId, job.companyId), eq(taskAttempts.idempotencyKey, dto.clientResubmissionId), eq(taskAttempts.issueId, issue.id)))
        .limit(1);
      if (replay && replay.status !== 'draft') return this.result(tx, issue, replay, dto);
      const handedIn = await this.handedInAttempt(tx, actor, issue, dto);
      if (handedIn) return this.result(tx, issue, handedIn, dto);
      if (issue.status !== 'open') throw new ConflictError('ISSUE_CLOSED', issue.status === 'resubmitted' ? 'This task was already resubmitted.' : 'This correction is closed.');
      const note = dto.note?.trim() || null;
      if (note && note.length < 10) throw ValidationFailedError.field('note', 'Add a note explaining the change.');
      const task = await loadTask(tx, job.id, issue.jobTaskId!);
      const labels = await slotLabels(tx, task.id);
      const target = targetLabel(task.label, issue.slotIds, labels);

      // The attempt: the draft resubmission the user opened for new captures, or a new one now.
      const draft = firstRow<{ id: string }>(
        await tx.execute(sql`select id from task_attempts where issue_id = ${issue.id} and submitted_by = ${actor.userId} and status = 'draft' order by attempt_no desc limit 1`),
      );
      const attemptId =
        draft?.id ??
        (
          await this.evidence.openAttempt(tx, actor, fieldTask, {
            clientAttemptId: dto.clientResubmissionId,
            issueId: issue.id,
            reasonText: note ?? `Resubmitted ${target} for ${issue.reference}.`,
            jobVersion: job.materialVersion,
          })
        ).attempt.id;
      const [attempt] = await tx.select().from(taskAttempts).where(eq(taskAttempts.id, attemptId));
      if (attempt!.status !== 'draft') return this.result(tx, issue, attempt!, dto);

      // Items recovered from earlier attempts (an original synced late) are linked to this attempt.
      for (const item of dto.items) {
        const slot = labels.get(item.slotId);
        if (!slot) throw ValidationFailedError.field('items', 'Choose items of the returned task.');
        if (!item.assetId && !item.serialId) throw ValidationFailedError.field('items', 'Each item needs the captured photo or serial.');
        if (item.assetId) await this.linkItem(tx, attemptId, task.id, slot.slotNo, 'asset', item.assetId, actor);
        if (item.serialId) await this.linkItem(tx, attemptId, task.id, slot.slotNo, 'serial', item.serialId, actor);
      }

      // Every targeted slot must now be accepted or answered by this attempt (M16 REQUIREMENT_INCOMPLETE).
      const answered = new Set(rowsOf<{ slot_no: number }>(await tx.execute(sql`select distinct slot_no from task_attempt_items where attempt_id = ${attemptId}`)).map((r) => Number(r.slot_no)));
      const states = await this.evidence.slotStatus(tx, task.id);
      const targets = issue.slotIds.length ? states.filter((s) => issue.slotIds.includes(s.slotId)) : states.filter((s) => s.state !== 'not_required');
      const missing = targets.filter((s) => s.state !== 'accepted' && !answered.has(s.slotNo));
      if (missing.length) {
        throw new ConflictError('REQUIREMENT_INCOMPLETE', `${countWord(missing.length)[0]!.toUpperCase()}${countWord(missing.length).slice(1)} item${missing.length === 1 ? '' : 's'} still missing.`, {
          missingSlots: missing.map((s) => ({ slotId: s.slotId, label: labels.get(s.slotId)?.label ?? `Item ${s.slotNo}` })),
        });
      }
      if (!note && answered.size) {
        const recaptured = firstRow(
          await tx.execute(sql`select 1 from task_attempt_items i left join evidence_assets a on a.id = i.asset_id left join serial_records r on r.id = i.serial_record_id
            where i.attempt_id = ${attemptId} and not i.carried_forward and (r.capture_method = 'manual_correction' or coalesce(a.device_captured_at, r.captured_at) > ${issue.sentAt ?? issue.raisedAt}) limit 1`),
        );
        if (recaptured) throw ValidationFailedError.field('note', 'Add a note explaining the change.');
      }
      const changeKind = task.evidence_type === 'serial_scan' ? 'serial_added' : 'evidence_replaced';
      const submitted = await this.evidence.submitAttempt(tx, actor, attemptId, { note, changeKind });
      await this.workflow.markResubmitted(tx, actor, issue.id, { id: submitted.id, submittedBy: actor.userId, submittedAt: submitted.submittedAt, attemptNo: submitted.attemptNo });
      return this.result(tx, (await tx.select().from(reviewIssues).where(eq(reviewIssues.id, issue.id)))[0]!, submitted, dto);
    });
  }

  /**
   * The attempt this person already handed in for the issue with exactly these items. New captures open their attempt
   * under its own client id, so a repeat after a lost answer is not found by clientResubmissionId alone.
   */
  private async handedInAttempt(tx: Tx, actor: Actor, issue: IssueRow, dto: ResubmissionDto): Promise<typeof taskAttempts.$inferSelect | null> {
    if (issue.status === 'open' || !issue.resubmittedAttemptId || !dto.items.length) return null;
    const [attempt] = await tx.select().from(taskAttempts).where(and(eq(taskAttempts.id, issue.resubmittedAttemptId), eq(taskAttempts.submittedBy, actor.userId)));
    if (!attempt) return null;
    const items = await tx.select({ assetId: taskAttemptItems.assetId, serialId: taskAttemptItems.serialRecordId }).from(taskAttemptItems).where(eq(taskAttemptItems.attemptId, attempt.id));
    const held = new Set(items.flatMap((i) => [i.assetId, i.serialId]).filter(Boolean));
    const wanted = dto.items.flatMap((i) => [i.assetId, i.serialId]).filter((id): id is string => !!id);
    return wanted.length && wanted.every((id) => held.has(id)) ? attempt : null;
  }

  private async linkItem(tx: Tx, attemptId: string, taskId: string, slotNo: number, type: 'asset' | 'serial', id: string, actor: Actor): Promise<void> {
    const row =
      type === 'asset'
        ? firstRow<{ attempt_id: string; slot_no: number; status: string; captured_by: string }>(
            await tx.execute(sql`select attempt_id, slot_no, review_status as status, captured_by from evidence_assets where id = ${id} and job_task_id = ${taskId}`),
          )
        : firstRow<{ attempt_id: string; slot_no: number; status: string; captured_by: string }>(
            await tx.execute(sql`select attempt_id, slot_no, status, captured_by from serial_records where id = ${id} and job_task_id = ${taskId}`),
          );
    if (!row || Number(row.slot_no) !== slotNo) throw ValidationFailedError.field('items', 'An item does not belong to the returned task.');
    if (['superseded', 'rejected', 'duplicate_blocked', 'returned'].includes(row.status)) throw new BusinessRuleError('ITEM_NOT_USABLE', 'An item was already returned or replaced. Capture it again.');
    if (row.attempt_id === attemptId) return;
    const exists = firstRow(
      await tx.execute(type === 'asset' ? sql`select 1 from task_attempt_items where attempt_id = ${attemptId} and asset_id = ${id}` : sql`select 1 from task_attempt_items where attempt_id = ${attemptId} and serial_record_id = ${id}`),
    );
    if (exists) return;
    const [ctx] = await tx.select({ companyId: taskAttempts.companyId, jobId: taskAttempts.jobId }).from(taskAttempts).where(eq(taskAttempts.id, attemptId));
    await tx.insert(taskAttemptItems).values({
      companyId: ctx!.companyId,
      jobId: ctx!.jobId,
      jobTaskId: taskId,
      attemptId,
      slotNo,
      assetId: type === 'asset' ? id : null,
      serialRecordId: type === 'serial' ? id : null,
      carriedForward: true,
      carriedFromAttemptId: row.attempt_id,
    });
    void actor;
  }

  private async result(tx: Tx, issue: IssueRow, attempt: typeof taskAttempts.$inferSelect, _dto: ResubmissionDto): Promise<ResubmissionResult> {
    const task = await loadTask(tx, issue.jobId, issue.jobTaskId!);
    const labels = await slotLabels(tx, task.id);
    const reviewer = await memberById(tx, issue.reviewerMembershipId);
    return {
      attemptNo: attempt.attemptNo,
      attemptLabel: String(attempt.attemptNo).padStart(2, '0'),
      issueStatus: issue.status,
      taskStatus: 'pending_review',
      reviewer: reviewer ? { name: reviewer.name } : null,
      submittedAt: (attempt.submittedAt ?? attempt.receivedAt).toISOString(),
      serverReceivedAt: attempt.receivedAt.toISOString(),
      task: { label: task.label, received: attempt.resultReceivedCount ?? 0, required: attempt.resultRequiredCount ?? task.required_quantity },
      targetLabel: targetLabel(task.label, issue.slotIds, labels),
      changeKind: attempt.changeKind,
    };
  }

  // ================================================================== M30 holds

  /** "No original available" on a correction (M15 → M30 correction_escalation). */
  async escalate(actor: Actor, issueId: string, dto: EscalationDto): Promise<EscalationCreated> {
    this.field(actor);
    return this.db.tx(async (tx) => {
      const { issue, job } = await this.visibleIssue(tx, actor, issueId, true);
      const [replay] = await tx.select().from(reviewIssues).where(and(eq(reviewIssues.companyId, job.companyId), eq(reviewIssues.idempotencyKey, dto.clientRequestId))).limit(1);
      if (replay) return { holdIssueId: replay.id, holdReference: replay.reference, status: replay.status };
      if (issue.kind !== 'correction') throw new ConflictError('ISSUE_CLOSED', 'Only a correction request can be escalated.');
      if (issue.ownerMembershipId !== actor.membershipId) throw new ForbiddenError('This request is assigned to someone else.', 'NOT_ASSIGNED_TASK');
      if (issue.status !== 'open') throw new ConflictError('ISSUE_CLOSED', 'This correction is no longer waiting for you.');
      const locked = await this.workflow.lockJob(tx, job.id);
      const task = await loadTask(tx, job.id, issue.jobTaskId!);
      const now = new Date();
      await tx
        .update(reviewIssues)
        .set({ status: 'under_assessment', assessmentStartedAt: now, updatedAt: now, rowVersion: issue.rowVersion + 1 })
        .where(eq(reviewIssues.id, issue.id));
      await this.workflow.decision(tx, actor, issue, 'escalate', { previousStatus: 'open', resultingStatus: 'under_assessment', reasonCode: dto.reasonCode, reason: dto.details, jobVersion: job.materialVersion, idempotencyKey: `${dto.clientRequestId}:escalate` });
      const { issue: hold } = await this.workflow.placeHold(tx, actor, locked, task, {
        reasonCode: dto.reasonCode,
        details: dto.details,
        slotIds: issue.slotIds,
        raisedVia: 'field',
        idempotencyKey: dto.clientRequestId,
        escalatedFrom: issue,
      });
      return { holdIssueId: hold.id, holdReference: hold.reference, status: hold.status };
    });
  }

  /** M30 stage evidence: compliance hold raised on a task. */
  async hold(actor: Actor, taskId: string, dto: ComplianceHoldDto): Promise<HoldCreated> {
    this.field(actor);
    return this.db.tx(async (tx) => {
      const fieldTask = await loadFieldTask(tx, actor, taskId);
      const [replay] = await tx.select().from(reviewIssues).where(and(eq(reviewIssues.companyId, fieldTask.company_id), eq(reviewIssues.idempotencyKey, dto.clientRequestId))).limit(1);
      if (replay) return { issueId: replay.id, reference: replay.reference, status: replay.status, blocksApproval: true, taskStatus: 'held' };
      if (!(fieldTask.assignee_membership_id === actor.membershipId || fieldTask.subject_membership_id === actor.membershipId) || fieldTask.team_status !== 'active') {
        throw new ForbiddenError('This task is assigned to someone else.', 'NOT_ASSIGNED_TASK');
      }
      if (fieldTask.applicability === 'not_required') throw new BusinessRuleError('TASK_NOT_REQUIRED', 'This task is not required for the job.');
      const task = await loadTask(tx, fieldTask.job_id, taskId);
      if (task.status === 'accepted' || (task.required_quantity > 0 && task.accepted_quantity >= task.required_quantity)) {
        const received = firstRow<{ at: Date | string | null }>(await tx.execute(sql`select max(submitted_at) as at from task_attempts where job_task_id = ${taskId}`));
        throw new ConflictError('TASK_COMPLETE', 'This task is already complete.', { receivedAt: iso(received?.at ?? null) });
      }
      const labels = await slotLabels(tx, taskId);
      for (const id of dto.slotIds ?? []) if (!labels.has(id)) throw ValidationFailedError.field('slotIds', 'Choose items of this task.');
      const job = await this.workflow.lockJob(tx, fieldTask.job_id);
      const { issue } = await this.workflow.placeHold(tx, actor, job, task, {
        reasonCode: dto.reasonCode,
        details: dto.details,
        slotIds: dto.slotIds ?? [],
        raisedVia: 'field',
        idempotencyKey: dto.clientRequestId,
        fieldContext: { deviceTime: dto.deviceTime, localSearch: dto.localSearch ? { originalFound: dto.localSearch.originalFound, queueCount: dto.localSearch.queueCount } : undefined },
      });
      return { issueId: issue.id, reference: issue.reference, status: issue.status, blocksApproval: true, taskStatus: 'held' };
    });
  }
}
