import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError } from '../../common/errors/app-errors';
import { formatLongDate, formatLocalTime } from '../../common/utils/dates';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import {
  jobAssignmentGroups,
  jobDuplicateWarnings,
  jobs,
  jobTaskSlots,
  jobTasks,
  jobTeam,
  jobVisitMembers,
  jobVisits,
  type JobType,
  type TaskRoleType,
} from '../../database/schema';
import { TemplateService } from '../checklists/template.service';
import type { JobRow } from '../jobs/job-types';
import { JobsService } from '../jobs/jobs.service';
import { AssignmentPlanService, jobConditions, type PlanState } from './assignment-plan.service';
import { credentialAllowsDispatch } from './assignment-rules';
import type { CreateAssignmentDto } from './dto/assignments.dto';
import type { AssignmentResult } from './dto/assignments.response';
import { channelsFor } from './notification-channels';
import { instancesFor, jobQuantities, type PlanInstance } from './task-plan';

/** Task statuses whose evidence may still move to another person (reassignment, dispatch replays). */
export const OPEN_TASK_STATUSES = ['not_started', 'in_progress', 'returned', 'on_hold', 'blocked'] as const;

/**
 * C08 "Assign job" (BRD p7 step 6, p6 instantiation, p15 "validate the job and materialise standard tasks
 * once"): one transaction that locks and re-validates the job, pins the checklist version, materialises
 * the tasks and their slots, applies the group assignees and due times, notifies the crew, creates the
 * installation visit and moves the job from draft to assigned. Nothing is ever partly created.
 */
@Injectable()
export class DispatchService {
  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
    private readonly plans: AssignmentPlanService,
    private readonly templates: TemplateService,
    private readonly notifier: NotifierService,
    private readonly audit: AuditService,
  ) {}

  async assign(actor: Actor, jobId: string, dto: CreateAssignmentDto, idempotencyKey?: string): Promise<AssignmentResult> {
    return this.db.tx(async (tx) => {
      // 1. Lock and re-validate.
      const locked = await this.jobs.loadForAssignment(tx, actor, jobId);
      if (locked.status !== 'draft') {
        if (idempotencyKey && locked.assignIdempotencyKey === idempotencyKey) return this.replay(tx, actor, locked);
        throw new BusinessRuleError('JOB_ALREADY_ASSIGNED', `${locked.jobNumber} is already assigned.`, { status: locked.status });
      }
      if (locked.rowVersion !== dto.expectedVersion) throw ConflictError.stale('job');
      const now = new Date();
      await this.acknowledgeDuplicates(tx, actor, locked, dto.acknowledgedDuplicateJobIds, now);

      const state = await this.plans.loadState(tx, locked);
      if (state.groups.some((g) => g.stored && state.version && g.stored.templateVersionId !== state.version.id) || (await this.staleGroups(tx, locked.id, state))) {
        throw new ConflictError('TEMPLATE_CHANGED', `The shared checklist changed to ${state.version?.label ?? 'a new version'}. Review the task assignments.`, {
          templateVersion: state.version,
        });
      }
      const validation = await this.plans.mergedValidation(tx, actor, state);
      if (!validation.canAssign) {
        const blocking = validation.issues.filter((i) => i.severity !== 'warning' && i.severity !== 'before_approval');
        const credentialOnly = blocking.length > 0 && blocking.every((i) => i.code === 'team.credential_invalid');
        throw new BusinessRuleError(
          credentialOnly ? 'CREDENTIAL_INVALID' : 'ASSIGNMENT_BLOCKED',
          credentialOnly ? blocking[0]!.message : `Fix ${blocking.length} ${blocking.length === 1 ? 'item' : 'items'} before assigning.`,
          { issues: blocking },
        );
      }
      // T04: the credential check is re-evaluated now and recorded with the notification.
      const invalid = state.team.find((t) => !credentialAllowsDispatch(t.credential.status));
      if (invalid) throw new BusinessRuleError('CREDENTIAL_INVALID', invalid.credential.issues[0]?.message ?? `${invalid.name} can’t be assigned.`);

      // 2. Pin the version published now (T01).
      const installers = this.plans.installersOf(state);
      const counts = jobQuantities(state.lines, installers.length, locked.requiredBoardCount ?? null);
      const checklist = await this.templates.materialise(locked.jobType as JobType, jobConditions(locked), { tx, counts });
      if (!state.version || checklist.version.id !== state.version.id) {
        throw new ConflictError('TEMPLATE_CHANGED', `The shared checklist changed to ${locked.jobType} v${checklist.version.versionNo}. Review the task assignments.`, {
          templateVersion: { id: checklist.version.id, versionNo: checklist.version.versionNo, label: `${locked.jobType} v${checklist.version.versionNo}` },
        });
      }
      await tx.update(jobs).set({ templateVersionId: checklist.version.id }).where(eq(jobs.id, locked.id));

      // 3. Materialise the tasks once (unique per job + definition + subject + equipment line).
      const groupByCode = new Map(state.groups.map((g) => [g.row.code, g]));
      const lead = state.team.find((t) => t.row.isPrimary && t.row.jobRole === 'installer') ?? state.team.find((t) => t.row.jobRole === 'installer');
      let tasksCreated = 0;
      for (const m of checklist.definitions) {
        const d = m.definition;
        const instances = instancesFor(
          {
            id: d.id,
            code: d.code,
            label: d.label,
            slotLabel: d.slotLabel,
            quantityRule: d.quantityRule,
            quantityCategory: d.quantityCategory,
            minCount: d.minCount,
            applicable: m.applicable,
            notRequiredReason: m.notRequiredReason,
          },
          { lines: state.lines, installers, counts },
        );
        for (const instance of instances) {
          // 4. Apply the group assignee and due time (per-installer tasks belong to their installer).
          const group = d.assignmentGroupCode ? groupByCode.get(d.assignmentGroupCode) : undefined;
          const role = (d.eligibleRoles[0] ?? null) as TaskRoleType | null;
          const assignee = this.assigneeFor(instance, d.eligibleRoles as TaskRoleType[], group?.assigneeMemberId ?? null, state, lead?.row.membershipId ?? null);
          const office = role === 'reviewer' || role === 'company_user' || role === 'customer';
          const dueAt = instance.applicability === 'not_required' ? null : (group?.dueAt ?? (office ? null : state.arrival.end));
          const inserted = await tx
            .insert(jobTasks)
            .values({
              companyId: locked.companyId,
              jobId: locked.id,
              taskDefinitionId: d.id,
              templateVersionId: checklist.version.id,
              code: d.code,
              label: d.label,
              stage: d.stage,
              displayOrder: d.displayOrder,
              evidenceType: d.evidenceType,
              assignmentGroupCode: d.assignmentGroupCode,
              addedInMaterialVersion: locked.materialVersion,
              subjectMembershipId: instance.subjectMembershipId,
              jobEquipmentId: instance.jobEquipmentId,
              requiredQuantity: instance.requiredQuantity,
              applicability: instance.applicability,
              notRequiredReason: instance.notRequiredReason,
              status: instance.applicability === 'not_required' ? 'not_required' : 'not_started',
              assigneeMembershipId: instance.applicability === 'not_required' ? null : assignee,
              assigneeRole: role,
              assignedAt: assignee && instance.applicability !== 'not_required' ? now : null,
              assignedBy: assignee && instance.applicability !== 'not_required' ? actor.userId : null,
              dueAt,
            })
            .onConflictDoNothing()
            .returning({ id: jobTasks.id });
          const taskId = inserted[0]?.id;
          if (!taskId) continue;
          tasksCreated += 1;
          if (instance.slots.length) {
            await tx.insert(jobTaskSlots).values(
              instance.slots.map((s) => ({
                companyId: locked.companyId,
                jobId: locked.id,
                jobTaskId: taskId,
                slotNo: s.slotNo,
                label: s.label,
                jobEquipmentId: s.jobEquipmentId,
                unitNo: s.unitNo,
                moduleNo: s.moduleNo,
                subjectMembershipId: s.subjectMembershipId,
                addedInMaterialVersion: locked.materialVersion,
              })),
            );
          }
        }
      }
      for (const g of state.groups.filter((x) => x.applicable)) {
        const values = { assigneeMembershipId: g.perInstaller ? (g.assigneeMemberId ?? lead?.row.membershipId ?? null) : g.assigneeMemberId, dueAt: g.dueAt, appliedAt: now, updatedBy: actor.userId, updatedAt: now };
        if (g.stored) {
          await tx.update(jobAssignmentGroups).set({ ...values, rowVersion: sql`${jobAssignmentGroups.rowVersion} + 1` }).where(eq(jobAssignmentGroups.id, g.stored.id));
        } else {
          await tx.insert(jobAssignmentGroups).values({ companyId: locked.companyId, jobId: locked.id, templateVersionId: checklist.version.id, groupCode: g.row.code, createdBy: actor.userId, ...values });
        }
      }

      // 5. Team and visit: record the credential check with the notification (T04).
      for (const t of state.team) {
        await tx
          .update(jobTeam)
          .set({
            credentialStatus: t.credential.status,
            credentialCheck: t.credential,
            credentialCheckedAt: now,
            credentialId: t.credential.credentialId ?? null,
            availabilityStatus: t.availability.status,
            availabilityCheckedAt: now,
            notifiedAt: now,
            status: 'active',
            updatedAt: now,
            rowVersion: sql`${jobTeam.rowVersion} + 1`,
          })
          .where(eq(jobTeam.id, t.row.id));
      }
      const start = state.arrival.start!;
      const end = state.arrival.end!;
      const [visit] = await tx
        .insert(jobVisits)
        .values({ companyId: locked.companyId, jobId: locked.id, visitNo: 1, visitType: 'installation', label: 'Installation', startsAt: start, endsAt: end, createdBy: actor.userId, updatedBy: actor.userId })
        .returning({ id: jobVisits.id });
      const visitMembers = new Map<string, string>();
      for (const t of state.team) if (!visitMembers.has(t.row.membershipId)) visitMembers.set(t.row.membershipId, t.row.id);
      if (visitMembers.size) {
        await tx
          .insert(jobVisitMembers)
          .values([...visitMembers].map(([membershipId, jobTeamId]) => ({ companyId: locked.companyId, jobId: locked.id, visitId: visit!.id, membershipId, jobTeamId, createdBy: actor.userId })));
      }

      // 6. Status draft → assigned (job_state_history recorded by transition()).
      const [current] = await tx.select().from(jobs).where(eq(jobs.id, locked.id));
      const assigned = await this.jobs.transition(tx, actor, current!, 'assigned', {
        reasonCode: 'assigned',
        set: {
          assignedAt: now,
          assignedBy: actor.userId,
          templateVersionId: checklist.version.id,
          assignIdempotencyKey: idempotencyKey ?? null,
          scheduledStartAt: start,
          scheduledEndAt: end,
          wizardStep: 'review',
          packageVersion: sql`${jobs.packageVersion} + 1` as unknown as number,
          packageUpdatedAt: now,
        },
      });

      // 7. Notify each person once with their own summary and earliest due time.
      const notified = await this.notifyCrew(tx, state, assigned);

      // 8. Audit.
      await this.audit.record(
        {
          action: 'job.assigned',
          entityType: 'job',
          entityId: locked.id,
          jobId: locked.id,
          module: 'assignments',
          referenceDisplay: locked.jobNumber,
          summary: `${locked.jobNumber} assigned to ${notified} ${notified === 1 ? 'person' : 'people'}`,
          after: {
            templateVersionId: checklist.version.id,
            templateVersion: state.version.label,
            team: state.team.map((t) => ({ memberId: t.row.membershipId, jobRole: t.row.jobRole, isPrimary: t.row.isPrimary, credential: t.credential.status, credentialId: t.credential.credentialId ?? null })),
            groups: state.groups.filter((g) => g.applicable).map((g) => ({ code: g.row.code, assigneeMemberId: g.assigneeMemberId, dueAt: g.dueAt?.toISOString() ?? null })),
            tasksCreated,
            acknowledgedDuplicateJobIds: dto.acknowledgedDuplicateJobIds,
            scheduledStartAt: start.toISOString(),
            scheduledEndAt: end.toISOString(),
          },
        },
        tx,
      );
      const view = await this.jobs.view(tx, actor, assigned, 'POST /jobs/:jobId/assignments');
      return { job: view, tasksCreated, notified };
    });
  }

  /** True when stored plan groups were made for another version than the one in effect now. */
  private async staleGroups(tx: Tx, jobId: string, state: PlanState): Promise<boolean> {
    if (!state.version) return false;
    const row = firstRow<{ n: number }>(
      await tx.execute(sql`select count(*)::int as n from job_assignment_groups where job_id = ${jobId} and template_version_id <> ${state.version.id}`),
    );
    return (row?.n ?? 0) > 0;
  }

  private assigneeFor(instance: PlanInstance, eligible: readonly TaskRoleType[], groupAssignee: string | null, state: PlanState, lead: string | null): string | null {
    if (instance.subjectMembershipId) return instance.subjectMembershipId;
    if (groupAssignee) return groupAssignee;
    const first = eligible[0];
    if (!first) return null;
    if (first === 'assigned_field_user' || first === 'field_lead') return lead;
    if (first === 'installer' || first === 'technician' || first === 'designer' || first === 'electrician') {
      const holder = state.team.find((t) => t.row.jobRole === first && t.row.isPrimary) ?? state.team.find((t) => t.row.jobRole === first);
      return holder?.row.membershipId ?? null;
    }
    // Office and customer tasks have no field assignee.
    return null;
  }

  private async acknowledgeDuplicates(tx: Tx, actor: Actor, job: JobRow, ids: readonly string[], now: Date): Promise<void> {
    await this.jobs.refreshDuplicates(tx, job);
    if (!ids.length) return;
    await tx
      .update(jobDuplicateWarnings)
      .set({ status: 'acknowledged', acknowledgedAt: now, acknowledgedBy: actor.userId, updatedAt: now })
      .where(and(eq(jobDuplicateWarnings.jobId, job.id), inArray(jobDuplicateWarnings.duplicateJobId, [...ids]), eq(jobDuplicateWarnings.status, 'open')));
  }

  private async notifyCrew(tx: Tx, state: PlanState, job: JobRow): Promise<number> {
    const channels = await channelsFor(tx, job.companyId, 'job_assignment');
    const site = job.siteId ? firstRow<{ suburb: string | null }>(await tx.execute(sql`select suburb from sites where id = ${job.siteId}`)) : undefined;
    const people = new Map<string, { userId: string; firstName: string; groups: string[]; due: Date | null }>();
    for (const t of state.team) {
      const owned = this.plans.memberGroups(state, t.row.membershipId, t.row.jobRole);
      const entry = people.get(t.row.membershipId) ?? { userId: t.row.userId, firstName: t.member?.firstName ?? t.name, groups: [], due: null };
      for (const g of owned) {
        if (!entry.groups.includes(g.row.label)) entry.groups.push(g.row.label);
        if (g.dueAt && (!entry.due || g.dueAt < entry.due)) entry.due = g.dueAt;
      }
      people.set(t.row.membershipId, entry);
    }
    const date = job.installationDate ? formatLongDate(job.installationDate) : '';
    const arrival = job.scheduledStartAt ? formatLocalTime(job.scheduledStartAt, state.tz) : '';
    for (const p of people.values()) {
      const summary = p.groups.length ? p.groups.join(', ') : 'Installation team';
      const due = p.due ?? job.scheduledEndAt;
      await this.notifier.notify(
        {
          userIds: [p.userId],
          companyId: job.companyId,
          type: 'job.assigned',
          title: `New job ${job.jobNumber}`,
          body: [site?.suburb, date, arrival].filter(Boolean).join(' • ') || summary,
          link: `/jobs/${job.id}`,
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          channels,
          templateKey: 'job_assignment',
          variables: {
            'job.number': job.jobNumber,
            'company.name': state.company.name,
            'job.installation_date': date,
            'task.summary': summary,
            'due.time': due ? formatLocalTime(due, state.tz) : '',
          },
        },
        tx,
      );
    }
    return people.size;
  }

  /** A repeat of a dispatch that already committed (same Idempotency-Key). */
  private async replay(tx: Tx, actor: Actor, job: JobRow): Promise<AssignmentResult> {
    const counts = firstRow<{ tasks: number; people: number }>(
      await tx.execute(sql`select (select count(*)::int from job_tasks where job_id = ${job.id}) as tasks,
        (select count(distinct membership_id)::int from job_team where job_id = ${job.id} and notified_at is not null) as people`),
    );
    return { job: await this.jobs.view(tx, actor, job, 'POST /jobs/:jobId/assignments'), tasksCreated: counts?.tasks ?? 0, notified: counts?.people ?? 0 };
  }
}
