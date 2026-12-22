/*
 * Shared reads and small writes of the evidence module: settings, the field user's access to a task,
 * file access logging and the outbox topics. Everything runs inside the caller's transaction.
 */
import { sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { RequestContext } from '../../common/context/request-context';
import { ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { DEFAULT_TIMEZONE, formatAuDate, localIsoDate, formatLocalTime } from '../../common/utils/dates';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { fileAccessLog, type LocationPolicyConfig, type TaskStage } from '../../database/schema';
import { readSetting } from '../checklists/checklist-support';
import type { AppliedLocationPolicy } from './capture-rules';
import { isActiveFieldMember } from '../field/field-access';

/** Outbox topics owned by the evidence module. */
export const EVIDENCE_TOPICS = {
  /** An attempt left draft (payload EvidenceSubmittedEvent). */
  submitted: 'evidence.submitted',
  /** A reviewer decided an asset or serial (payload EvidenceDecidedEvent). */
  decided: 'evidence.decided',
  /** Build the metadata-free delivery copy of an original. */
  variants: 'evidence.asset.variants',
  /** Build an originals archive. */
  exportBuild: 'evidence.export.build',
} as const;

export interface EvidenceSubmittedEvent {
  companyId: string;
  jobId: string;
  taskId: string;
  attemptId: string;
  attemptNo: number;
  kind: 'original' | 'resubmission';
  status: 'submitted' | 'conflict';
  conflictReason: string | null;
  issueId: string | null;
  submittedBy: string;
  receivedCount: number;
  requiredCount: number;
}

export interface EvidenceDecidedEvent {
  companyId: string;
  jobId: string;
  taskId: string;
  targetType: 'asset' | 'serial_record';
  targetId: string;
  decision: string;
  previousStatus: string;
  resultingStatus: string;
  taskStatus: string;
  acceptedQuantity: number;
  requiredQuantity: number;
  decidedBy: string;
  bulkDecisionId: string | null;
}

export interface CaptureSettings {
  defaults: AppliedLocationPolicy;
  clockDriftToleranceS: number;
  distanceMismatchM: number;
}

export async function captureSettings(tx: Tx): Promise<CaptureSettings> {
  const [radiusM, accuracyLimitM, maxFixAgeS, clockDriftToleranceS, distanceMismatchM] = await Promise.all([
    readSetting<number>(tx, 'field.siteRadiusM'),
    readSetting<number>(tx, 'field.accuracyLimitM'),
    readSetting<number>(tx, 'field.maxFixAgeSeconds'),
    readSetting<number>(tx, 'field.clockDriftToleranceSeconds'),
    readSetting<number>(tx, 'field.distanceMismatchMetres'),
  ]);
  return { defaults: { radiusM: Number(radiusM), accuracyLimitM: Number(accuracyLimitM), maxFixAgeS: Number(maxFixAgeS) }, clockDriftToleranceS: Number(clockDriftToleranceS), distanceMismatchM: Number(distanceMismatchM) };
}

/** The task's own location rule wins; platform settings fill what it leaves out (S12, BRD p9). */
export function appliedPolicy(rule: LocationPolicyConfig | null | undefined, defaults: AppliedLocationPolicy): AppliedLocationPolicy {
  const positive = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
  return {
    radiusM: positive(rule?.radiusMetres) ?? defaults.radiusM,
    accuracyLimitM: positive(rule?.maxAccuracyMetres) ?? defaults.accuracyLimitM,
    maxFixAgeS: positive(rule?.maxFixAgeSeconds) ?? defaults.maxFixAgeS,
  };
}

export async function previewTtlSeconds(tx: Tx): Promise<number> {
  return Number(await readSetting<number>(tx, 'evidence.previewUrlTtlSeconds')) || 300;
}

export async function companyTimezone(tx: Tx, companyId: string): Promise<string> {
  const row = firstRow<{ timezone: string | null }>(await tx.execute(sql`select timezone from companies where id = ${companyId}`));
  return row?.timezone || DEFAULT_TIMEZONE;
}

/** "19 Dec 2026, 10:42 AEDT" in the company's time zone. */
export function localStamp(instant: Date | string | null | undefined, timeZone: string): string {
  if (!instant) return '';
  const d = instant instanceof Date ? instant : new Date(instant);
  return `${formatAuDate(localIsoDate(d, timeZone))}, ${formatLocalTime(d, timeZone)}`;
}

export const iso = (v: Date | string | null | undefined): string | null => (v ? (v instanceof Date ? v : new Date(v)).toISOString() : null);
export const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Records a signed URL or download of an evidence file (file_access_log, BRD p13). */
export async function logFileAccess(
  tx: Tx,
  actor: Actor,
  input: { resourceType: 'evidence_original' | 'evidence_preview' | 'evidence_export'; resourceIds: string[]; jobId: string; purpose: string; expiresAt: Date },
): Promise<void> {
  if (!input.resourceIds.length) return;
  const ctx = RequestContext.current();
  await tx.insert(fileAccessLog).values(
    input.resourceIds.map((resourceId) => ({
      companyId: actor.companyId!,
      userId: actor.userId,
      membershipId: actor.membershipId ?? null,
      actorType: actor.supportGrantId ? ('support' as const) : ('user' as const),
      resourceType: input.resourceType,
      resourceId,
      jobId: input.jobId,
      action: 'signed_url' as const,
      outcome: 'allowed' as const,
      purpose: input.purpose,
      supportGrantId: actor.supportGrantId ?? null,
      deviceId: actor.deviceId ?? null,
      signedUrlExpiresAt: input.expiresAt,
      correlationId: ctx?.requestId ?? null,
      ip: ctx?.ip ?? null,
      userAgent: ctx?.userAgent ?? null,
    })),
  );
}

// ================================================================== field access

export interface FieldTaskRow {
  id: string;
  company_id: string;
  job_id: string;
  code: string;
  label: string;
  stage: TaskStage;
  evidence_type: string;
  status: string;
  applicability: string;
  required_quantity: number;
  accepted_quantity: number;
  assignee_membership_id: string | null;
  subject_membership_id: string | null;
  assigned_at: Date | string | null;
  job_equipment_id: string | null;
  template_version_id: string;
  current_attempt_id: string | null;
  stage_closed_at: Date | string | null;
  location_policy: LocationPolicyConfig | null;
  time_sensitive: boolean;
  correction_policy: string;
  viewer_title: string | null;
  gallery_caption: string | null;
  def_label: string;
  job_status: string;
  job_number: string;
  job_sequence_no: number;
  material_version: number;
  job_row_version: number;
  job_template_version_id: string | null;
  site_id: string;
  reviewer_membership_id: string | null;
  team_status: string | null;
  team_removed_at: Date | string | null;
  /** The actor held this task before (current assignee or the "from" side of a reassignment). */
  was_assignee: boolean;
}

/** Statuses in which a job accepts field captures (BRD p10). */
export const CAPTURE_JOB_STATUSES = new Set(['assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'on_hold']);

/**
 * A task of the actor's company on a job the actor is (or was) on the team of. Anything else is a 404
 * so another tenant's or another crew's ids are never confirmed (BRD p15).
 */
export async function loadFieldTask(tx: Tx, actor: Actor, taskId: string): Promise<FieldTaskRow> {
  const row = firstRow<FieldTaskRow>(
    await tx.execute(sql`
      select t.id, t.company_id, t.job_id, t.code, t.label, t.stage, t.evidence_type, t.status, t.applicability, t.required_quantity, t.accepted_quantity,
        t.assignee_membership_id, t.subject_membership_id, t.assigned_at, t.job_equipment_id, t.template_version_id, t.current_attempt_id, t.stage_closed_at,
        d.location_policy, d.time_sensitive, d.correction_policy, d.viewer_title, d.gallery_caption, d.label as def_label,
        j.status as job_status, j.job_number, j.job_sequence_no, j.material_version, j.row_version as job_row_version, j.template_version_id as job_template_version_id,
        j.site_id, j.reviewer_membership_id, tm.status as team_status, tm.removed_at as team_removed_at,
        (t.assignee_membership_id = ${actor.membershipId ?? null}::uuid or t.subject_membership_id = ${actor.membershipId ?? null}::uuid or exists (
          select 1 from job_reassignment_items ri where ri.job_id = t.job_id and ri.from_membership_id = ${actor.membershipId ?? null}::uuid
            and (ri.job_task_id = t.id or (ri.group_code is not null and ri.group_code = t.assignment_group_code)))) as was_assignee
      from job_tasks t
      join jobs j on j.id = t.job_id
      join task_definitions d on d.id = t.task_definition_id
      left join lateral (select status, removed_at from job_team x where x.job_id = t.job_id and x.user_id = ${actor.userId}
        order by (x.status <> 'removed') desc, x.assigned_at desc limit 1) tm on true
      where t.id = ${taskId} and t.company_id = ${actor.companyId!} and j.company_id = ${actor.companyId!}`),
  );
  if (!row || !row.team_status) throw new NotFoundError('task', 'Task not found.');
  return { ...row, required_quantity: Number(row.required_quantity), accepted_quantity: Number(row.accepted_quantity) };
}

/** True when the actor currently owns the task (assignee, or the subject of a per-person task). */
export function ownsTask(actor: Actor, task: Pick<FieldTaskRow, 'assignee_membership_id' | 'subject_membership_id' | 'team_status'>): boolean {
  // Only an active (dispatched, not removed) place on the team owns work; planned members do not yet.
  if (task.team_status !== 'active') return false;
  return !!actor.membershipId && (task.assignee_membership_id === actor.membershipId || task.subject_membership_id === actor.membershipId);
}

/**
 * Field access to a task for a new capture: the current owner always; a former owner only for a capture
 * taken before the change (the offline "assignment removed" conflict, kept for restricted review).
 */
export function fieldAccess(actor: Actor, task: FieldTaskRow, capturedAt?: Date): 'owner' | 'former_owner' {
  if (ownsTask(actor, task)) return 'owner';
  if (capturedAt && task.was_assignee) {
    const changedAt = task.team_status === 'removed' ? task.team_removed_at : task.assigned_at;
    if (changedAt && capturedAt.getTime() < new Date(changedAt).getTime()) return 'former_owner';
  }
  throw new ForbiddenError('This task is assigned to someone else.', 'NOT_ASSIGNED_TASK');
}

/** A job the actor is an active field member of (field reads; field-access.ts rule). */
export async function assertOnTeam(tx: Tx, actor: Actor, jobId: string): Promise<void> {
  if (!(await isActiveFieldMember(tx, actor, jobId))) throw new NotFoundError('job', 'Job not found.');
}

/** Slot of a task by its id (the field API's slotId). */
export async function loadSlot(tx: Tx, taskId: string, slotId: string): Promise<{ id: string; slot_no: number; label: string | null; applicability: string; job_equipment_id: string | null }> {
  const slot = firstRow<{ id: string; slot_no: number; label: string | null; applicability: string; job_equipment_id: string | null }>(
    await tx.execute(sql`select id, slot_no, label, applicability, job_equipment_id from job_task_slots where id = ${slotId} and job_task_id = ${taskId}`),
  );
  if (!slot) throw new NotFoundError('slot', 'This checklist slot is not part of the task.');
  return slot;
}

/** Display name of users, keyed by id. */
export async function userNames(tx: Tx, userIds: Array<string | null | undefined>): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter((v): v is string => !!v))];
  if (!ids.length) return new Map();
  const rows = rowsOf<{ id: string; name: string }>(
    await tx.execute(sql`select id, btrim(first_name || ' ' || last_name) as name from users where id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`),
  );
  return new Map(rows.map((r) => [r.id, r.name]));
}
