import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { formatLongDate, localIsoDate } from '../../common/utils/dates';
import { AccessLogService } from '../audit/access-log.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import type { JobRole, TaskStage } from '../../database/schema';
import { STAGE_LABELS } from '../checklists/checklist-vocabulary';
import { readSetting } from '../checklists/checklist-support';
import type { JobRow } from '../jobs/job-types';
import { JobsService } from '../jobs/jobs.service';
import { addDays } from '../team/credential-status';
import { CREDENTIAL_TYPE_LABELS } from '../team/credentials.service';
import { AssignmentPlanService } from './assignment-plan.service';
import { assignmentSummary, JOB_ROLE_LABELS, scopeLabel } from './assignment-rules';
import { companyContext } from './crew-data';
import type {
  AssignmentHistoryItem,
  FieldPreviewResponse,
  InstallerRecord,
  JobTeamAssignment,
  JobTeamResponse,
  RequirementGroup,
  RequirementSlot,
  RequirementsResponse,
  TaskDetail,
} from './dto/assignments.response';

type RequirementState = 'complete' | 'attention' | 'in_progress' | 'on_hold' | 'not_required' | 'not_started';

interface TaskRow {
  id: string;
  code: string;
  label: string;
  stage: TaskStage;
  display_order: number;
  evidence_type: string;
  status: string;
  applicability: 'required' | 'not_required';
  not_required_reason: string | null;
  required_quantity: number;
  accepted_quantity: number;
  submitted_quantity: number;
  received: number;
  due_at: string | Date | null;
  assignee_membership_id: string | null;
  subject_membership_id: string | null;
  assignee_name: string | null;
  group_code: string | null;
  group_label: string | null;
  time_sensitive: boolean;
  stage_closed_at: string | Date | null;
}

const POST_FIELD_STATUSES = new Set(['field_submitted', 'in_review', 'correction', 'approved', 'exported']);

/** State of one task for C12 (BRD p6 "no 0/0 success"; p8 missing vs waiting). */
export function taskState(t: Pick<TaskRow, 'applicability' | 'status' | 'received' | 'required_quantity' | 'due_at'>, now = new Date()): RequirementState {
  if (t.applicability === 'not_required' || t.status === 'not_required') return 'not_required';
  if (t.status === 'returned' || t.status === 'blocked') return 'attention';
  if (t.status === 'accepted' || (t.required_quantity > 0 && t.received >= t.required_quantity)) return 'complete';
  if (t.due_at && new Date(t.due_at) < now) return 'attention';
  if (t.status === 'on_hold') return 'on_hold';
  if (t.received > 0 || t.status === 'in_progress' || t.status === 'submitted') return 'in_progress';
  return 'not_started';
}

/** State of a checklist group from its tasks. */
export function groupState(states: readonly RequirementState[]): RequirementState {
  if (!states.length || states.every((s) => s === 'not_required')) return 'not_required';
  if (states.includes('attention')) return 'attention';
  if (states.includes('on_hold')) return 'on_hold';
  if (states.every((s) => s === 'complete' || s === 'not_required')) return 'complete';
  if (states.some((s) => s === 'in_progress' || s === 'complete')) return 'in_progress';
  return 'not_started';
}

/**
 * Read models of an assigned job’s crew and work: C10 Installation team, C12 Evidence requirements
 * (checklist groups with received/required counts, the focused task with its slots) and the read-only
 * field view preview. Readers with jobs.read at "assigned" scope see only jobs they are on.
 */
@Injectable()
export class JobWorkService {
  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
    private readonly plans: AssignmentPlanService,
    private readonly accessLog: AccessLogService,
  ) {}

  // ================================================================== C10
  async team(actor: Actor, jobId: string): Promise<JobTeamResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const state = await this.plans.loadState(tx, job);
      const company = state.company;
      const warningDays = await this.warningDays(tx, job.companyId);
      const today = localIsoDate(new Date(), state.tz);
      const soon = addDays(today, warningDays);
      const removedRows = rowsOf<{ membership_id: string; job_role: JobRole; name: string; removed_at: string | Date }>(
        await tx.execute(sql`select t.membership_id, t.job_role, btrim(u.first_name || ' ' || u.last_name) as name, t.removed_at
          from job_team t join users u on u.id = t.user_id where t.job_id = ${job.id} and t.status = 'removed' order by t.removed_at desc`),
      );
      const alerts: string[] = [];
      const assignments: JobTeamAssignment[] = state.team.map((t) => {
        const owned = this.plans.memberGroups(state, t.row.membershipId, t.row.jobRole);
        const dues = owned.map((g) => g.dueAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime());
        const check = t.credential;
        let credentialStatus: JobTeamAssignment['credentialStatus'];
        if (check.status === 'verified') credentialStatus = check.expiresOn && check.expiresOn <= soon ? 'expiring' : 'verified';
        else if (check.status === 'not_required') credentialStatus = 'active';
        else if (check.status === 'expired') credentialStatus = 'expired';
        else credentialStatus = 'unverified';
        if (credentialStatus === 'expired') {
          const label = check.credentialType ? CREDENTIAL_TYPE_LABELS[check.credentialType] : 'accreditation';
          alerts.push(`${t.name}’s ${label} expired${check.expiresOn ? ` on ${formatLongDate(check.expiresOn)}` : ''}. Reassign their tasks before dispatch.`);
        }
        return {
          memberId: t.row.membershipId,
          name: t.name,
          jobRole: t.row.jobRole,
          jobRoleLabel: JOB_ROLE_LABELS[t.row.jobRole],
          isPrimary: t.row.isPrimary,
          credentialStatus,
          credentialExpiresOn: check.expiresOn ?? null,
          assignmentSummary: assignmentSummary(owned.map((g) => ({ kind: g.row.kind, shortLabel: g.row.shortLabel }))),
          dueAt: dues[0]?.toISOString() ?? null,
          status: t.row.status,
          notifiedAt: t.row.notifiedAt?.toISOString() ?? null,
        };
      });
      for (const r of removedRows) {
        if (assignments.some((a) => a.memberId === r.membership_id && a.jobRole === r.job_role)) continue;
        assignments.push({
          memberId: r.membership_id,
          name: r.name,
          jobRole: r.job_role,
          jobRoleLabel: JOB_ROLE_LABELS[r.job_role],
          isPrimary: false,
          credentialStatus: 'removed',
          credentialExpiresOn: null,
          assignmentSummary: null,
          dueAt: null,
          status: 'removed',
          notifiedAt: null,
        });
      }
      const credentialsVisible = can(actor, 'team.read');
      const installerRecords: InstallerRecord[] = credentialsVisible
        ? state.team
            .filter((t) => t.row.jobRole === 'installer')
            .map((t) => {
              const cred = t.member?.credentials.find((c) => c.id === t.credential.credentialId) ?? null;
              const label = cred ? (cred.issuer?.trim() || CREDENTIAL_TYPE_LABELS[cred.type]) : null;
              return {
                memberId: t.row.membershipId,
                name: t.name,
                isPrimary: t.row.isPrimary,
                accreditation: cred ? `${label} • ${cred.number.slice(-4)}` : null,
                scope: cred?.scope ?? null,
                scopeLabel: scopeLabel(cred?.scope ?? null),
                validUntil: cred?.expiresOn ?? null,
              };
            })
        : [];
      const history = await this.history(tx, job);
      return { assignments, installerRecords, credentialsVisible, history, alerts, timezone: state.tz || company.timezone };
    });
  }

  private async warningDays(tx: Tx, companyId: string): Promise<number> {
    const row = firstRow<{ days: unknown }>(await tx.execute(sql`select settings -> 'credentialExpiryWarningDays' as days from companies where id = ${companyId}`));
    const override = typeof row?.days === 'number' ? row.days : Number(row?.days);
    if (Number.isInteger(override) && override > 0) return override;
    const platform = await readSetting<number>(tx, 'team.credentialExpiringSoonDays');
    return typeof platform === 'number' && platform > 0 ? platform : 0;
  }

  private async history(tx: Tx, job: JobRow): Promise<AssignmentHistoryItem[]> {
    const rows = rowsOf<{ id: string; action: string; summary: string | null; reason: string | null; created_at: string | Date; actor_name: string | null }>(
      await tx.execute(sql`select a.id, a.action, a.summary, a.reason, a.created_at, coalesce(nullif(btrim(u.first_name || ' ' || u.last_name), ''), a.actor_label) as actor_name
        from audit_logs a left join users u on u.id = a.actor_user_id
        where a.job_id = ${job.id} and a.action in ('job.assigned', 'job.reassigned', 'job.assignment_plan_updated')
        order by a.created_at desc limit 25`),
    );
    return rows.map((r) => {
      const at = new Date(r.created_at).toISOString();
      if (r.action === 'job.assigned') return { id: r.id, type: 'crew_notified', title: 'Crew notified', detail: r.summary, at, actorName: r.actor_name, state: 'sent' };
      if (r.action === 'job.reassigned') return { id: r.id, type: 'task_reassigned', title: 'Task reassigned', detail: [r.summary, r.reason].filter(Boolean).join(' • ') || null, at, actorName: r.actor_name, state: 'reassigned' };
      return { id: r.id, type: 'plan_updated', title: 'Team plan updated', detail: r.summary, at, actorName: r.actor_name, state: 'saved' };
    });
  }

  // ================================================================== C12
  private async taskRows(tx: Tx, jobId: string): Promise<TaskRow[]> {
    return rowsOf<TaskRow>(
      await tx.execute(sql`
        select t.id, t.code, t.label, t.stage, t.display_order, t.evidence_type, t.status, t.applicability, t.not_required_reason,
          t.required_quantity, t.accepted_quantity, t.submitted_quantity, t.due_at, t.assignee_membership_id, t.subject_membership_id,
          t.stage_closed_at, d.checklist_group_code as group_code, d.checklist_group_label as group_label, d.time_sensitive,
          nullif(btrim(u.first_name || ' ' || u.last_name), '') as assignee_name,
          greatest(t.submitted_quantity, t.accepted_quantity, (
            select count(distinct s.slot_no)::int from (
              select a.slot_no from evidence_assets a where a.job_task_id = t.id and a.review_status not in ('superseded', 'duplicate_blocked')
              union select r.slot_no from serial_records r where r.job_task_id = t.id and r.superseded_at is null and r.status <> 'rejected'
            ) s)) as received
        from job_tasks t
        join task_definitions d on d.id = t.task_definition_id
        left join memberships m on m.id = t.assignee_membership_id
        left join users u on u.id = m.user_id
        where t.job_id = ${jobId}
        order by t.display_order, t.created_at`),
    ).map((r) => ({ ...r, received: Number(r.received) || 0, required_quantity: Number(r.required_quantity) }));
  }

  async requirements(actor: Actor, jobId: string, focus?: string): Promise<RequirementsResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const company = await companyContext(tx, job.companyId);
      const tasks = await this.taskRows(tx, job.id);
      const version = job.templateVersionId
        ? firstRow<{ id: string; version_no: number }>(await tx.execute(sql`select id, version_no from template_versions where id = ${job.templateVersionId}`))
        : undefined;
      const title = `${job.jobType} checklist`;
      if (!tasks.length) {
        return {
          title,
          jobType: job.jobType,
          completedGroups: 0,
          totalGroups: 0,
          groups: [],
          focus: null,
          generated: false,
          templateVersion: version ? { id: version.id, versionNo: version.version_no, label: `${job.jobType} v${version.version_no}` } : null,
          timezone: company.timezone,
        };
      }
      const now = new Date();
      const byGroup = new Map<string, TaskRow[]>();
      for (const t of tasks) {
        const key = t.group_code ?? t.code;
        byGroup.set(key, [...(byGroup.get(key) ?? []), t]);
      }
      const groups: RequirementGroup[] = [...byGroup.entries()].map(([key, list]) => {
        const states = list.map((t) => taskState(t, now));
        const state = groupState(states);
        const applicable = list.filter((t) => t.applicability === 'required');
        const primary = list[states.findIndex((s) => s === 'attention')] ?? list[states.findIndex((s) => s === 'in_progress')] ?? applicable[0] ?? list[0]!;
        return {
          key,
          label: list[0]!.group_label ?? list[0]!.label,
          stage: list[0]!.stage,
          taskIds: list.map((t) => t.id),
          primaryTaskId: primary.id,
          state,
          received: applicable.reduce((n, t) => n + Math.min(t.received, t.required_quantity), 0),
          required: applicable.reduce((n, t) => n + t.required_quantity, 0),
          notRequiredReason: state === 'not_required' ? (list[0]!.not_required_reason ?? null) : null,
        };
      });
      const counted = groups.filter((g) => g.state !== 'not_required');
      let focusTaskId = focus && tasks.some((t) => t.id === focus) ? focus : undefined;
      if (!focusTaskId) {
        focusTaskId = (counted.find((g) => g.state === 'attention') ?? counted.find((g) => g.state === 'in_progress') ?? counted[0] ?? groups[0])?.primaryTaskId;
      }
      const detail = focusTaskId ? await this.detail(tx, job, focusTaskId, tasks, 'GET /jobs/:jobId/requirements') : null;
      return {
        title,
        jobType: job.jobType,
        completedGroups: counted.filter((g) => g.state === 'complete').length,
        totalGroups: counted.length,
        groups,
        focus: detail,
        generated: true,
        templateVersion: version ? { id: version.id, versionNo: version.version_no, label: `${job.jobType} v${version.version_no}` } : null,
        timezone: company.timezone,
      };
    });
  }

  async task(actor: Actor, jobId: string, taskId: string): Promise<TaskDetail> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const tasks = await this.taskRows(tx, job.id);
      if (!tasks.some((t) => t.id === taskId)) throw new NotFoundError('task', 'Task not found.');
      return this.detail(tx, job, taskId, tasks, 'GET /jobs/:jobId/tasks/:taskId');
    });
  }

  private async detail(tx: Tx, job: JobRow, taskId: string, tasks: TaskRow[], endpoint: string): Promise<TaskDetail> {
    const t = tasks.find((x) => x.id === taskId)!;
    const state = taskState(t);
    const slotRows = rowsOf<{
      slot_no: number;
      label: string;
      applicability: string;
      category: string | null;
      serial_unit: string | null;
      asset_id: string | null;
      review_status: string | null;
      caption: string | null;
      serial: string | null;
      serial_status: string | null;
    }>(
      await tx.execute(sql`
        select s.slot_no, s.label, s.applicability, e.category, e.snapshot ->> 'serialUnit' as serial_unit,
          a.id as asset_id, a.review_status, a.caption, r.serial, r.status as serial_status
        from job_task_slots s
        left join job_equipment e on e.id = s.job_equipment_id
        left join lateral (select id, review_status, caption from evidence_assets x where x.job_task_id = s.job_task_id and x.slot_no = s.slot_no
          and x.review_status not in ('superseded', 'duplicate_blocked') order by x.device_captured_at desc limit 1) a on true
        left join lateral (select serial, status from serial_records y where y.job_task_id = s.job_task_id and y.slot_no = s.slot_no
          and y.superseded_at is null order by y.captured_at desc limit 1) r on true
        where s.job_task_id = ${taskId} order by s.slot_no`),
    );
    const slots: RequirementSlot[] = slotRows.map((s) => {
      let slotState: RequirementSlot['state'];
      if (s.applicability === 'not_required') slotState = 'not_required';
      else if (s.serial_status === 'duplicate' || s.review_status === 'duplicate_blocked') slotState = 'duplicate';
      else if (s.review_status === 'flagged' || s.review_status === 'returned' || s.serial_status === 'returned' || s.serial_status === 'on_hold') slotState = 'flagged';
      else if (s.review_status === 'accepted' || s.serial_status === 'accepted') slotState = 'complete';
      else if (s.asset_id || s.serial) slotState = 'received';
      else slotState = 'missing';
      return { slotNo: s.slot_no, label: s.label, record: s.serial ?? s.caption ?? null, state: slotState, assetId: s.asset_id };
    });
    const latest = firstRow<{ id: string; slot_no: number | null; captured_at: string | Date; distance_m: number | null; name: string | null; serial: string | null; slot_label: string | null }>(
      await tx.execute(sql`
        select a.id, a.slot_no, a.device_captured_at as captured_at, a.distance_m,
          nullif(btrim(u.first_name || ' ' || u.last_name), '') as name,
          (select r.serial from serial_records r where r.job_task_id = a.job_task_id and r.slot_no = a.slot_no and r.superseded_at is null order by r.captured_at desc limit 1) as serial,
          (select s.label from job_task_slots s where s.job_task_id = a.job_task_id and s.slot_no = a.slot_no) as slot_label
        from evidence_assets a left join users u on u.id = a.captured_by
        where a.job_task_id = ${taskId} and a.review_status not in ('superseded', 'duplicate_blocked')
        order by a.device_captured_at desc limit 1`),
    );
    if (latest && latest.distance_m !== null) {
      // BRD p14-39: a computed distance to the site is location data.
      await this.accessLog.record({ subjectType: 'evidence_asset', subjectId: latest.id, dataKinds: ['distance'], purpose: 'requirements_review', jobId: job.id, endpoint }, tx);
    }
    const unit = slotRows.find((s) => s.category);
    const slotNoun =
      t.evidence_type === 'serial_scan' || t.evidence_type === 'label_photo'
        ? unit?.category === 'battery'
          ? unit.serial_unit === 'module'
            ? 'Modules'
            : 'Batteries'
          : unit?.category === 'inverter'
            ? 'Inverters'
            : unit?.category === 'panel'
              ? 'Panels'
              : 'Items'
        : t.evidence_type === 'signature'
          ? 'Signatures'
          : t.evidence_type === 'document'
            ? 'Documents'
            : t.evidence_type === 'photo' || t.evidence_type === 'selfie'
              ? 'Photos'
              : 'Items';
    const groupKey = t.group_code ?? t.code;
    const siblings = tasks.filter((x) => (x.group_code ?? x.code) === groupKey && x.id !== t.id).map((x) => x.id);
    const historicMissing = t.time_sensitive && t.applicability === 'required' && t.received < t.required_quantity && (!!t.stage_closed_at || POST_FIELD_STATUSES.has(job.status));
    return {
      taskId: t.id,
      code: t.code,
      label: t.label,
      groupLabel: t.group_label ?? t.label,
      stage: t.stage,
      evidenceType: t.evidence_type,
      status: t.status,
      state,
      received: t.received,
      required: t.required_quantity,
      notRequiredReason: t.not_required_reason,
      assigneeName: t.assignee_name,
      dueAt: t.due_at ? new Date(t.due_at).toISOString() : null,
      slotNoun,
      slots,
      latest: latest
        ? {
            assetId: latest.id,
            slotNo: latest.slot_no,
            slotLabel: latest.slot_label,
            serial: latest.serial,
            capturedByName: latest.name,
            capturedAt: new Date(latest.captured_at).toISOString(),
            distanceM: latest.distance_m === null ? null : Math.round(Number(latest.distance_m)),
          }
        : null,
      historicMissing,
      siblingTaskIds: siblings,
    };
  }

  // ================================================================== field preview
  async fieldPreview(actor: Actor, jobId: string, userId?: string): Promise<FieldPreviewResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const company = await companyContext(tx, job.companyId);
      const people = rowsOf<{ membership_id: string; user_id: string; name: string; job_role: JobRole }>(
        await tx.execute(sql`select distinct on (t.membership_id) t.membership_id, t.user_id, btrim(u.first_name || ' ' || u.last_name) as name, t.job_role
          from job_team t join users u on u.id = t.user_id
          where t.job_id = ${job.id} and t.status <> 'removed'
          order by t.membership_id, t.is_primary desc, t.assigned_at`),
      ).map((p) => ({ memberId: p.membership_id, userId: p.user_id, name: p.name, jobRole: p.job_role }));
      people.sort((a, b) => a.name.localeCompare(b.name, 'en-AU'));
      let viewAs = userId ? people.find((p) => p.memberId === userId || p.userId === userId) : people[0];
      if (userId && !viewAs) throw new NotFoundError('member', 'This person isn’t on the job.');
      viewAs = viewAs ?? undefined;
      const tasks = viewAs ? (await this.taskRows(tx, job.id)).filter((t) => t.assignee_membership_id === viewAs!.memberId || t.subject_membership_id === viewAs!.memberId) : [];
      const stages = new Map<TaskStage, FieldPreviewResponse['stages'][number]>();
      for (const t of tasks) {
        const entry = stages.get(t.stage) ?? { stage: t.stage, label: STAGE_LABELS[t.stage] ?? t.stage, tasks: [] };
        entry.tasks.push({
          taskId: t.id,
          code: t.code,
          label: t.label,
          state: taskState(t),
          received: t.received,
          required: t.required_quantity,
          dueAt: t.due_at ? new Date(t.due_at).toISOString() : null,
          notRequiredReason: t.not_required_reason,
        });
        stages.set(t.stage, entry);
      }
      return { people, viewAs: viewAs ?? null, stages: [...stages.values()], timezone: company.timezone };
    });
  }
}
