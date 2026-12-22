/*
 * Task read model of one job for the field app (M05, M34, M36, M50, M51, package). Every figure is
 * server-acknowledged: a slot counts as received when the server holds a live capture (or, for serial
 * tasks, a live serial record), and CHK-01 counts when an accepted check-in is on the server. Nothing
 * here writes.
 */
import { sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import type { LocationPolicyConfig, TaskHandoffGroup, TaskStage } from '../../database/schema';
import type { AppliedLocationPolicy } from '../evidence/capture-rules';
import { appliedPolicy } from '../evidence/evidence-support';
import { FIELD_CAPTURE_EVIDENCE_TYPES, FIELD_WORK_JOB_STATUSES, requirementState, type RequirementState } from './field-rules';

export interface WorkTask {
  id: string;
  taskDefinitionId: string;
  code: string;
  label: string;
  stage: TaskStage;
  stageLabel: string | null;
  displayOrder: number;
  evidenceType: string;
  status: string;
  applicability: string;
  notRequiredReason: string | null;
  required: number;
  accepted: number;
  received: number;
  held: number;
  assigneeMembershipId: string | null;
  subjectMembershipId: string | null;
  assigneeName: string | null;
  jobEquipmentId: string | null;
  dueAt: string | null;
  stageClosedAt: string | null;
  currentAttemptId: string | null;
  instructions: string;
  cameraDefault: string | null;
  correctionPolicy: string;
  locationPolicy: LocationPolicyConfig | null;
  timeSensitive: boolean;
  requiredBefore: string;
  handoffGroup: TaskHandoffGroup;
  groupCode: string | null;
  groupLabel: string | null;
  acceptsBarcode: boolean;
  assignmentGroupCode: string | null;
  openIssue: { id: string; kind: 'correction' | 'hold'; reference: string; status: string } | null;
  holdReferences: string[];
  /** Required prerequisites not yet satisfied → "Complete {label} first". */
  lockedReason: string | null;
  state: RequirementState;
  /** Counts towards field submission (capture evidence type, required before field submission). */
  fieldCapture: boolean;
}

interface TaskSqlRow {
  id: string;
  task_definition_id: string;
  code: string;
  label: string;
  stage: TaskStage;
  stage_label: string | null;
  display_order: number;
  evidence_type: string;
  status: string;
  applicability: string;
  not_required_reason: string | null;
  required_quantity: number;
  accepted_quantity: number;
  assignee_membership_id: string | null;
  subject_membership_id: string | null;
  assignee_name: string | null;
  job_equipment_id: string | null;
  due_at: Date | string | null;
  stage_closed_at: Date | string | null;
  current_attempt_id: string | null;
  instructions: string;
  camera_default: string | null;
  correction_policy: string;
  location_policy: LocationPolicyConfig | null;
  time_sensitive: boolean;
  required_before: string;
  handoff_group: TaskHandoffGroup;
  checklist_group_code: string | null;
  checklist_group_label: string | null;
  accepts_barcode: boolean;
  assignment_group_code: string | null;
  received: number;
  held: number;
}

const iso = (v: Date | string | null | undefined): string | null => (v ? new Date(v).toISOString() : null);

/** True when the job has an accepted arrival on the server (CHK-01), not counting held arrivals. */
export async function hasAcceptedCheckIn(tx: Tx, jobId: string): Promise<boolean> {
  return !!firstRow(await tx.execute(sql`select 1 from field_check_ins where job_id = ${jobId} and accepted and not ('assignment_removed' = any(flags)) limit 1`));
}

/** Every task of the job with server-acknowledged counts, open issues and dependency locks. */
export async function loadWork(tx: Tx, jobId: string): Promise<WorkTask[]> {
  const rows = rowsOf<TaskSqlRow>(
    await tx.execute(sql`
      select t.id, t.task_definition_id, t.code, t.label, t.stage, d.stage_label, t.display_order, t.evidence_type, t.status, t.applicability, t.not_required_reason,
        t.required_quantity, t.accepted_quantity, t.assignee_membership_id, t.subject_membership_id, t.job_equipment_id, t.due_at, t.stage_closed_at,
        t.current_attempt_id, t.assignment_group_code, d.instructions, d.camera_default, d.correction_policy, d.location_policy, d.time_sensitive, d.required_before,
        d.handoff_group, d.checklist_group_code, d.checklist_group_label, d.accepts_barcode,
        nullif(btrim(u.first_name || ' ' || u.last_name), '') as assignee_name,
        coalesce(rs.received, 0) as received, coalesce(rs.held, 0) as held
      from job_tasks t
      join task_definitions d on d.id = t.task_definition_id
      left join memberships m on m.id = t.assignee_membership_id
      left join users u on u.id = m.user_id
      left join lateral (
        select
          count(*) filter (where
            (t.evidence_type <> 'serial_scan' and exists (select 1 from evidence_assets a where a.job_task_id = s.job_task_id and a.slot_no = s.slot_no and a.review_status not in ('superseded', 'duplicate_blocked')))
            or exists (select 1 from serial_records r where r.job_task_id = s.job_task_id and r.slot_no = s.slot_no and r.status not in ('superseded', 'rejected', 'duplicate'))
          )::int as received,
          count(*) filter (where
            exists (select 1 from evidence_assets a where a.job_task_id = s.job_task_id and a.slot_no = s.slot_no and a.review_status not in ('superseded', 'duplicate_blocked')
              and a.restricted_reason is not null and a.restricted_released_at is null)
            or exists (select 1 from serial_records r where r.job_task_id = s.job_task_id and r.slot_no = s.slot_no and r.status not in ('superseded', 'rejected') and r.restricted_reason is not null)
          )::int as held
        from job_task_slots s where s.job_task_id = t.id and s.applicability = 'required'
      ) rs on true
      where t.job_id = ${jobId}
      order by t.display_order, t.created_at`),
  );
  const issues = rowsOf<{ id: string; job_task_id: string; kind: 'correction' | 'hold'; reference: string; status: string }>(
    await tx.execute(sql`select id, job_task_id, kind, reference, status from review_issues
      where job_id = ${jobId} and job_task_id is not null and ((kind = 'correction' and status = 'open') or (kind = 'hold' and status in ('open', 'under_assessment')))
      order by (kind = 'correction') desc, raised_at desc`),
  );
  const deps = rowsOf<{ definition_id: string; depends_on_id: string }>(
    await tx.execute(sql`select dp.definition_id, dp.depends_on_id from task_dependencies dp
      where dp.required and dp.definition_id in (select task_definition_id from job_tasks where job_id = ${jobId})`),
  );
  const checkedIn = await hasAcceptedCheckIn(tx, jobId);

  const tasks: WorkTask[] = rows.map((r) => {
    const required = Number(r.required_quantity);
    let received = Number(r.received) || 0;
    if (r.evidence_type === 'location') received = checkedIn ? required : 0;
    const issue = issues.find((i) => i.job_task_id === r.id) ?? null;
    return {
      id: r.id,
      taskDefinitionId: r.task_definition_id,
      code: r.code,
      label: r.label,
      stage: r.stage,
      stageLabel: r.stage_label,
      displayOrder: Number(r.display_order),
      evidenceType: r.evidence_type,
      status: r.status,
      applicability: r.applicability,
      notRequiredReason: r.not_required_reason,
      required,
      accepted: Number(r.accepted_quantity),
      received,
      held: Number(r.held) || 0,
      assigneeMembershipId: r.assignee_membership_id,
      subjectMembershipId: r.subject_membership_id,
      assigneeName: r.assignee_name,
      jobEquipmentId: r.job_equipment_id,
      dueAt: iso(r.due_at),
      stageClosedAt: iso(r.stage_closed_at),
      currentAttemptId: r.current_attempt_id,
      instructions: r.instructions ?? '',
      cameraDefault: r.camera_default,
      correctionPolicy: r.correction_policy,
      locationPolicy: r.location_policy,
      timeSensitive: !!r.time_sensitive,
      requiredBefore: r.required_before,
      handoffGroup: r.handoff_group,
      groupCode: r.checklist_group_code,
      groupLabel: r.checklist_group_label,
      acceptsBarcode: !!r.accepts_barcode,
      assignmentGroupCode: r.assignment_group_code,
      openIssue: issue ? { id: issue.id, kind: issue.kind, reference: issue.reference, status: issue.status } : null,
      holdReferences: issues.filter((i) => i.job_task_id === r.id && i.kind === 'hold').map((i) => i.reference),
      lockedReason: null,
      state: 'not_started',
      fieldCapture: FIELD_CAPTURE_EVIDENCE_TYPES.has(r.evidence_type) && r.required_before === 'field_submission',
    };
  });

  const satisfied = (t: WorkTask) =>
    t.applicability === 'not_required' || ['submitted', 'accepted', 'not_required'].includes(t.status) || (t.required > 0 && t.received >= t.required);
  for (const t of tasks) {
    const prereqDefs = deps.filter((d) => d.definition_id === t.taskDefinitionId).map((d) => d.depends_on_id);
    for (const defId of prereqDefs) {
      let candidates = tasks.filter((x) => x.taskDefinitionId === defId && x.applicability === 'required');
      if (t.subjectMembershipId && candidates.some((x) => x.subjectMembershipId)) candidates = candidates.filter((x) => x.subjectMembershipId === t.subjectMembershipId);
      if (candidates.length && !candidates.every(satisfied)) {
        t.lockedReason = `Complete ${candidates[0]!.label} first`;
        break;
      }
    }
    t.state = requirementState({ ...t, openIssue: t.openIssue?.kind ?? null, stageClosed: !!t.stageClosedAt });
  }
  return tasks;
}

/** The caller owns the task: its assignee, or the subject of a per-person task (selfies). */
export function isMine(actor: Actor, t: Pick<WorkTask, 'assigneeMembershipId' | 'subjectMembershipId'>): boolean {
  return !!actor.membershipId && (t.assigneeMembershipId === actor.membershipId || t.subjectMembershipId === actor.membershipId);
}

export type CaptureBlockedReason = 'NOT_ASSIGNED_TASK' | 'JOB_NOT_ACTIVE' | 'TASK_NOT_REQUIRED' | 'TASK_ACCEPTED' | 'TASK_ON_HOLD' | 'STAGE_CLOSED' | 'DEPENDENCY_UNMET' | 'NOT_CAPTURED_IN_APP';

/** Whether the caller may start a capture on the task now, and why not (M05 locked rows, M07 pre-checks §0.7). */
export function captureBlock(actor: Actor, jobStatus: string, t: WorkTask): CaptureBlockedReason | null {
  if (!FIELD_CAPTURE_EVIDENCE_TYPES.has(t.evidenceType) || t.evidenceType === 'location') return 'NOT_CAPTURED_IN_APP';
  if (!isMine(actor, t)) return 'NOT_ASSIGNED_TASK';
  if (!FIELD_WORK_JOB_STATUSES.has(jobStatus)) return 'JOB_NOT_ACTIVE';
  if (t.applicability === 'not_required' || t.status === 'not_required') return 'TASK_NOT_REQUIRED';
  if (t.status === 'accepted') return 'TASK_ACCEPTED';
  if (t.status === 'on_hold' || t.openIssue?.kind === 'hold') return 'TASK_ON_HOLD';
  if (t.stageClosedAt) return 'STAGE_CLOSED';
  if (t.lockedReason) return 'DEPENDENCY_UNMET';
  return null;
}

export interface NextAction {
  type: 'check_in' | 'resubmit' | 'capture' | 'handoff' | 'none';
  label: string;
  taskId: string | null;
  issueId: string | null;
}

/**
 * The single next step shown on M03/M05: check in first, then answer a returned item, then the first
 * capture the caller owns in checklist order, then the hand-off for the field lead.
 */
export function nextAction(actor: Actor, job: { status: string; isLead: boolean; canCapture: boolean }, tasks: readonly WorkTask[]): NextAction {
  const none: NextAction = { type: 'none', label: 'Nothing to do right now', taskId: null, issueId: null };
  if (!FIELD_WORK_JOB_STATUSES.has(job.status) || !job.canCapture) return none;
  const checkIn = tasks.find((t) => t.evidenceType === 'location' && t.applicability === 'required');
  if (checkIn && checkIn.received < checkIn.required && job.status !== 'field_submitted' && job.status !== 'in_review') {
    return { type: 'check_in', label: 'Check in on site', taskId: checkIn.id, issueId: null };
  }
  const returned = tasks.find((t) => isMine(actor, t) && t.openIssue?.kind === 'correction');
  if (returned) return { type: 'resubmit', label: `Fix ${returned.label}`, taskId: returned.id, issueId: returned.openIssue!.id };
  const capture = tasks.find((t) => t.fieldCapture && t.state !== 'complete' && !captureBlock(actor, job.status, t));
  if (capture) return { type: 'capture', label: `Capture ${capture.label}`, taskId: capture.id, issueId: null };
  if (job.isLead && (job.status === 'in_progress' || job.status === 'correction')) return { type: 'handoff', label: 'Check field evidence and send to the office', taskId: null, issueId: null };
  return none;
}

/** Location rule applied to a task (its own policy, else the platform settings). */
export function taskLocationPolicy(t: Pick<WorkTask, 'locationPolicy'>, defaults: AppliedLocationPolicy): AppliedLocationPolicy & { required: boolean } {
  return { ...appliedPolicy(t.locationPolicy, defaults), required: !!t.locationPolicy?.required };
}
