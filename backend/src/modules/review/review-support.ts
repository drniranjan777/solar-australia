/*
 * Shared reads of the review module: issues, assignees, settings and prior work. Every query runs in
 * the caller's tenant transaction (RLS) and also filters by company and job explicitly.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { companies, reviewIssues } from '../../database/schema';
import { JOB_ROLE_LABELS } from '../assignments/assignment-rules';
import { readSetting } from '../checklists/checklist-support';
import { sodPairs, type SodPair } from './review-rules';

export type IssueRow = typeof reviewIssues.$inferSelect;

/** Active issue statuses (blocking until resolved or cancelled). */
export const ACTIVE = sql`('open', 'resubmitted', 'under_assessment')`;

export async function loadIssue(tx: Tx, companyId: string, jobId: string, issueId: string, lock = false): Promise<IssueRow> {
  const q = tx
    .select()
    .from(reviewIssues)
    .where(and(eq(reviewIssues.id, issueId), eq(reviewIssues.jobId, jobId), eq(reviewIssues.companyId, companyId)));
  const [issue] = lock ? await q.for('update') : await q;
  if (!issue) throw new NotFoundError('issue', 'Issue not found.');
  return issue;
}

export function assertVersion(issue: IssueRow, expected: number): void {
  if (issue.rowVersion !== expected) throw new BusinessRuleError('STALE_VERSION', 'This issue changed while you were looking at it. Reload and try again.');
}

export interface MemberInfo {
  membershipId: string;
  userId: string;
  name: string;
  firstName: string;
  email: string | null;
  mobileVerified: boolean;
  jobRole: string | null;
  roleLabel: string | null;
}

/** A team member of the job (not removed) with an active membership, or null. */
export async function teamMember(tx: Tx, jobId: string, userId: string): Promise<(MemberInfo & { canCorrect: boolean }) | null> {
  const row = firstRow<{ membership_id: string; user_id: string; first_name: string; last_name: string; email: string | null; mobile_verified: boolean; job_role: string; can_correct: boolean }>(
    await tx.execute(sql`
      select m.id as membership_id, u.id as user_id, u.first_name, u.last_name, u.email, (u.mobile is not null and u.mobile_verified_at is not null) as mobile_verified, t.job_role,
        exists (select 1 from membership_roles mr join roles r on r.id = mr.role_id join role_permissions rp on rp.role_id = r.id
          where mr.membership_id = m.id and r.archived_at is null and rp.permission = 'evidence.correct') as can_correct
      from job_team t join memberships m on m.id = t.membership_id join users u on u.id = m.user_id
      where t.job_id = ${jobId} and t.user_id = ${userId} and t.status <> 'removed' and m.status = 'active'
      order by t.is_primary desc limit 1`),
  );
  if (!row) return null;
  return {
    membershipId: row.membership_id,
    userId: row.user_id,
    name: `${row.first_name} ${row.last_name}`.trim(),
    firstName: row.first_name,
    email: row.email,
    mobileVerified: !!row.mobile_verified,
    jobRole: row.job_role,
    roleLabel: JOB_ROLE_LABELS[row.job_role as keyof typeof JOB_ROLE_LABELS] ?? null,
    canCorrect: !!row.can_correct,
  };
}

/** Eligible assignees of a correction on the job (C15 "Assign to"): active team members who can resubmit. */
export async function eligibleAssignees(tx: Tx, jobId: string): Promise<Array<MemberInfo & { canCorrect: boolean }>> {
  const rows = rowsOf<{ user_id: string }>(await tx.execute(sql`select distinct user_id from job_team where job_id = ${jobId} and status <> 'removed'`));
  const out: Array<MemberInfo & { canCorrect: boolean }> = [];
  for (const r of rows) {
    const m = await teamMember(tx, jobId, r.user_id);
    if (m?.canCorrect) out.push(m);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Member details by membership id (reviewers, owners). */
export async function memberById(tx: Tx, membershipId: string | null | undefined): Promise<MemberInfo | null> {
  if (!membershipId) return null;
  const row = firstRow<{ id: string; user_id: string; first_name: string; last_name: string; email: string | null; mobile_verified: boolean }>(
    await tx.execute(sql`select m.id, u.id as user_id, u.first_name, u.last_name, u.email, (u.mobile is not null and u.mobile_verified_at is not null) as mobile_verified
      from memberships m join users u on u.id = m.user_id where m.id = ${membershipId}`),
  );
  if (!row) return null;
  return { membershipId: row.id, userId: row.user_id, name: `${row.first_name} ${row.last_name}`.trim(), firstName: row.first_name, email: row.email, mobileVerified: !!row.mobile_verified, jobRole: null, roleLabel: null };
}

export interface ReviewSettings {
  dueHours: number;
  reasonCodes: string[];
  pairs: SodPair[];
}

export async function reviewSettings(tx: Tx): Promise<ReviewSettings> {
  const dueHours = Number(await readSetting<number>(tx, 'review.correctionDefaultDueHours')) || 3;
  const codes = await readSetting<string[]>(tx, 'review.correctionReasonCodes');
  const pairs = await readSetting<unknown>(tx, 'roles.separationOfDutiesPairs');
  return { dueHours, reasonCodes: Array.isArray(codes) ? codes.filter((c) => typeof c === 'string') : [], pairs: sodPairs(pairs) };
}

/** companies.settings.independentReviewRequired (default on). */
export async function companyRequiresIndependentReview(tx: Tx, companyId: string): Promise<boolean> {
  const [row] = await tx.select({ settings: companies.settings }).from(companies).where(eq(companies.id, companyId)).limit(1);
  return (row?.settings as { independentReviewRequired?: boolean } | null)?.independentReviewRequired !== false;
}

/** Whether the user captured evidence or submitted a resubmission on the job (or on one attempt). */
export async function priorWork(tx: Tx, jobId: string, userId: string, attemptId?: string | null): Promise<{ captured: boolean; resubmitted: boolean }> {
  const scope = attemptId ? sql`and attempt_id = ${attemptId}` : sql``;
  const scopeAttempt = attemptId ? sql`and id = ${attemptId}` : sql``;
  const row = firstRow<{ captured: boolean; resubmitted: boolean }>(
    await tx.execute(sql`select
      (exists (select 1 from evidence_assets where job_id = ${jobId} and captured_by = ${userId} ${scope})
        or exists (select 1 from serial_records where job_id = ${jobId} and captured_by = ${userId} ${scope})
        or exists (select 1 from task_attempts where job_id = ${jobId} and submitted_by = ${userId} and kind = 'original' and status <> 'draft' ${scopeAttempt})) as captured,
      exists (select 1 from task_attempts where job_id = ${jobId} and submitted_by = ${userId} and kind = 'resubmission' and status <> 'draft' ${scopeAttempt}) as resubmitted`),
  );
  return { captured: !!row?.captured, resubmitted: !!row?.resubmitted };
}

export function independentReviewError(): ForbiddenError {
  return new ForbiddenError('You submitted this work. Another reviewer must approve it.', 'INDEPENDENT_REVIEW_REQUIRED');
}

/** Task of the job with its definition (correction policy, time sensitivity). */
export interface TaskInfo {
  id: string;
  job_id: string;
  code: string;
  label: string;
  stage: string;
  evidence_type: string;
  status: string;
  applicability: string;
  required_quantity: number;
  accepted_quantity: number;
  assignee_membership_id: string | null;
  current_attempt_id: string | null;
  stage_closed_at: Date | string | null;
  correction_policy: string;
  time_sensitive: boolean;
}

export async function loadTask(tx: Tx, jobId: string, taskId: string): Promise<TaskInfo> {
  const row = firstRow<TaskInfo>(
    await tx.execute(sql`select t.id, t.job_id, t.code, t.label, t.stage, t.evidence_type, t.status, t.applicability, t.required_quantity, t.accepted_quantity,
        t.assignee_membership_id, t.current_attempt_id, t.stage_closed_at, d.correction_policy, d.time_sensitive
      from job_tasks t join task_definitions d on d.id = t.task_definition_id where t.id = ${taskId} and t.job_id = ${jobId}`),
  );
  if (!row) throw new NotFoundError('task', 'Task not found.');
  return { ...row, required_quantity: Number(row.required_quantity), accepted_quantity: Number(row.accepted_quantity) };
}

/** Membership of the actor (company sessions always carry one). */
export function membershipOf(actor: Actor): string | null {
  return actor.membershipId ?? null;
}

/** Slot labels of a task keyed by slot id ("Module 06"). */
export async function slotLabels(tx: Tx, taskId: string): Promise<Map<string, { slotNo: number; label: string }>> {
  const rows = rowsOf<{ id: string; slot_no: number; label: string | null }>(await tx.execute(sql`select id, slot_no, label from job_task_slots where job_task_id = ${taskId} order by slot_no`));
  return new Map(rows.map((r) => [r.id, { slotNo: Number(r.slot_no), label: r.label?.trim() || `Item ${String(r.slot_no).padStart(2, '0')}` }]));
}

/** "Module 06", "Module 06 and Module 07", "3 items", or the task label for the whole task. */
export function targetLabel(taskLabel: string, slotIds: readonly string[], labels: Map<string, { label: string }>): string {
  if (!slotIds.length) return taskLabel;
  const names = slotIds.map((id) => labels.get(id)?.label).filter((v): v is string => !!v);
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.length} items`;
}
