import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ValidationFailedError, type FieldErrors } from '../../common/errors/app-errors';
import { formatLongDate, localIsoDate } from '../../common/utils/dates';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { jobAssignmentGroups, jobReassignmentItems, jobReassignments, jobs, jobTasks, jobTeam, jobVisitMembers, type JobRole, type JobStatus, type JobType, type TaskRoleType } from '../../database/schema';
import type { JobRow } from '../jobs/job-types';
import { JobsService } from '../jobs/jobs.service';
import { AssignmentPlanService, type PlanState } from './assignment-plan.service';
import { credentialAllowsDispatch, evaluateCredential, groupEligibleRoles, ineligibleReason, JOB_ROLE_LABELS } from './assignment-rules';
import { credentialRequirements, loadCrew } from './crew-data';
import { OPEN_TASK_STATUSES } from './dispatch.service';
import type { CreateReassignmentDto } from './dto/assignments.dto';
import type { ReassignmentResult } from './dto/assignments.response';
import { channelsFor } from './notification-channels';

/** Job statuses whose open work can still move between people (BRD p7 "Log reassignment"). */
const REASSIGNABLE: readonly JobStatus[] = ['assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'on_hold'];

interface MoveRecord {
  groupCode: string | null;
  jobTaskId: string | null;
  label: string;
  from: string | null;
  to: string;
  moved: number;
  previousDueAt: Date | null;
  newDueAt: Date | null;
}

/**
 * C07 edit mode / C10 "Reassign tasks" (BRD p7 "Log reassignment and notify the former and new
 * owners"): moves open task instances of a group or a single task to another crew member, optionally
 * adding people (credential check applies, T04) or taking people off the job. Accepted and submitted
 * evidence keeps its attribution. Appends job_reassignments + items, notifies both owners and audits
 * job.reassigned.
 */
@Injectable()
export class ReassignmentsService {
  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
    private readonly plans: AssignmentPlanService,
    private readonly notifier: NotifierService,
    private readonly audit: AuditService,
  ) {}

  async reassign(actor: Actor, jobId: string, dto: CreateReassignmentDto, idempotencyKey?: string): Promise<ReassignmentResult> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForAssignment(tx, actor, jobId);
      if (idempotencyKey) {
        const prior = firstRow<{ id: string; moved: number }>(
          await tx.execute(sql`select r.id, coalesce(sum(i.moved_task_count), 0)::int as moved from job_reassignments r left join job_reassignment_items i on i.reassignment_id = r.id
            where r.company_id = ${job.companyId} and r.idempotency_key = ${idempotencyKey} group by r.id`),
        );
        if (prior) return { job: await this.jobs.view(tx, actor, job, 'POST /jobs/:jobId/reassignments'), tasksMoved: prior.moved, reassignmentId: prior.id };
      }
      if (!REASSIGNABLE.includes(job.status)) {
        throw new BusinessRuleError(
          'REASSIGN_NOT_ALLOWED',
          job.status === 'draft' ? 'This job isn’t assigned yet. Change the team on the Team and assignments step.' : `A job that is ${job.status.replace(/_/g, ' ')} can’t be reassigned.`,
        );
      }
      if (job.rowVersion !== dto.expectedVersion) throw ConflictError.stale('job');
      if (!dto.changes.length && !dto.addMembers?.length && !dto.removeMemberIds?.length && !dto.leadMemberId) {
        throw ValidationFailedError.field('changes', 'Make at least one change.');
      }
      const now = new Date();
      const reason = dto.reason.trim();
      const errors: FieldErrors = {};
      const add = (field: string, message: string) => (errors[field] ??= []).push(message);

      // ---------------------------------------------------------- people added (credential check, T04)
      let state = await this.plans.loadState(tx, job);
      const addedUsers: Array<{ memberId: string; userId: string; firstName: string; name: string }> = [];
      if (dto.addMembers?.length) {
        const crew = await loadCrew(tx, job.companyId, { ids: dto.addMembers.map((m) => m.memberId) });
        const requirements = await credentialRequirements(tx);
        const today = localIsoDate(now, state.tz);
        for (const [i, m] of dto.addMembers.entries()) {
          const member = crew.find((c) => c.memberId === m.memberId);
          if (!member) {
            add(`addMembers.${i}.memberId`, 'Choose a member of your team.');
            continue;
          }
          if (!member.jobRoles.includes(m.jobRole)) {
            add(`addMembers.${i}.jobRole`, `${member.name} can’t take the ${JOB_ROLE_LABELS[m.jobRole].toLowerCase()} role.`);
            continue;
          }
          if (state.team.some((t) => t.row.membershipId === m.memberId && t.row.jobRole === m.jobRole)) continue;
          const check = evaluateCredential({
            name: member.name,
            jobRole: m.jobRole,
            jobType: job.jobType as JobType,
            siteState: state.siteState,
            installationDate: job.installationDate ?? null,
            today,
            membershipStatus: member.status,
            appAccess: member.appAccess,
            credentials: member.credentials,
            requirements,
          });
          if (!credentialAllowsDispatch(check.status)) throw new BusinessRuleError('CREDENTIAL_INVALID', check.issues[0]?.message ?? `${member.name} can’t be assigned.`, { memberId: member.memberId });
          const [row] = await tx
            .insert(jobTeam)
            .values({
              companyId: job.companyId,
              jobId: job.id,
              membershipId: member.memberId,
              userId: member.userId,
              jobRole: m.jobRole,
              status: 'active',
              credentialStatus: check.status,
              credentialCheck: check,
              credentialCheckedAt: now,
              credentialId: check.credentialId ?? null,
              assignedBy: actor.userId,
              notifiedAt: now,
            })
            .returning({ id: jobTeam.id });
          const visit = firstRow<{ id: string }>(
            await tx.execute(sql`select id from job_visits where job_id = ${job.id} and visit_type = 'installation' and status <> 'cancelled' limit 1`),
          );
          const onVisit = visit
            ? firstRow(await tx.execute(sql`select 1 from job_visit_members where visit_id = ${visit.id} and membership_id = ${member.memberId} and removed_at is null`))
            : undefined;
          if (visit && !onVisit) {
            await tx.insert(jobVisitMembers).values({ companyId: job.companyId, jobId: job.id, visitId: visit.id, membershipId: member.memberId, jobTeamId: row!.id, createdBy: actor.userId });
          }
          addedUsers.push({ memberId: member.memberId, userId: member.userId, firstName: member.firstName, name: member.name });
        }
        if (Object.keys(errors).length) throw new ValidationFailedError(errors);
        state = await this.plans.loadState(tx, job);
      }

      // ---------------------------------------------------------- lead installer
      if (dto.leadMemberId) {
        const installer = state.team.find((t) => t.row.membershipId === dto.leadMemberId && t.row.jobRole === 'installer');
        if (!installer) throw ValidationFailedError.field('leadMemberId', 'The lead must be an installer on this job.');
        if (!installer.row.isPrimary) {
          await tx.update(jobTeam).set({ isPrimary: false, updatedAt: now }).where(and(eq(jobTeam.jobId, job.id), eq(jobTeam.isPrimary, true)));
          await tx.update(jobTeam).set({ isPrimary: true, updatedAt: now }).where(eq(jobTeam.id, installer.row.id));
          // SYNC-01 and other lead tasks follow the lead (open instances only).
          await tx
            .update(jobTasks)
            .set({ assigneeMembershipId: installer.row.membershipId, assignedAt: now, assignedBy: actor.userId, updatedAt: now })
            .where(and(eq(jobTasks.jobId, job.id), inArray(jobTasks.assigneeRole, ['field_lead', 'assigned_field_user']), isNull(jobTasks.assignmentGroupCode), isNull(jobTasks.subjectMembershipId), inArray(jobTasks.status, [...OPEN_TASK_STATUSES])));
        }
        state = await this.plans.loadState(tx, job);
      }

      // ---------------------------------------------------------- moves
      const nameOf = (id: string | null) => (id ? (state.team.find((t) => t.row.membershipId === id)?.name ?? 'Team member') : 'Unassigned');
      const moves: MoveRecord[] = [];
      for (const [i, c] of dto.changes.entries()) {
        if (!!c.groupCode === !!c.taskId) {
          add(`changes.${i}`, 'Choose a task group or a single task.');
          continue;
        }
        const toRoles = state.team.filter((t) => t.row.membershipId === c.toMemberId).map((t) => t.row.jobRole);
        if (!toRoles.length) {
          add(`changes.${i}.toMemberId`, 'Add this person to the team first.');
          continue;
        }
        const newDue = c.dueAt ? new Date(c.dueAt) : null;
        if (c.groupCode) {
          const group = state.groups.find((g) => g.row.code === c.groupCode);
          const stored = group?.stored;
          if (!group || !stored) {
            add(`changes.${i}.groupCode`, 'This task group isn’t on the job.');
            continue;
          }
          if (!toRoles.some((r) => group.eligible.includes(r))) {
            add(`changes.${i}.toMemberId`, ineligibleReason(toRoles[0]!, group.eligible, group.row.label));
            continue;
          }
          if ((stored.assigneeMembershipId ?? null) !== (c.fromMemberId ?? null)) {
            throw new ConflictError('ASSIGNMENT_CHANGED', `${group.row.label} was reassigned by someone else. Reload to see the current owner.`);
          }
          const dueChanged = newDue !== null && newDue.getTime() !== stored.dueAt?.getTime();
          if (c.toMemberId === stored.assigneeMembershipId && !dueChanged) {
            add(`changes.${i}`, `${group.row.label} already belongs to ${nameOf(c.toMemberId)}.`);
            continue;
          }
          await tx
            .update(jobAssignmentGroups)
            .set({ assigneeMembershipId: c.toMemberId, dueAt: dueChanged ? newDue : stored.dueAt, updatedBy: actor.userId, updatedAt: now, rowVersion: sql`${jobAssignmentGroups.rowVersion} + 1` })
            .where(eq(jobAssignmentGroups.id, stored.id));
          // Per-installer instances stay with their installer; everything else open moves.
          const moved = await tx
            .update(jobTasks)
            .set({
              assigneeMembershipId: c.toMemberId,
              assignedAt: now,
              assignedBy: actor.userId,
              ...(dueChanged ? { dueAt: newDue } : {}),
              updatedAt: now,
              rowVersion: sql`${jobTasks.rowVersion} + 1`,
            })
            .where(
              and(
                eq(jobTasks.jobId, job.id),
                eq(jobTasks.assignmentGroupCode, c.groupCode),
                isNull(jobTasks.subjectMembershipId),
                inArray(jobTasks.status, [...OPEN_TASK_STATUSES]),
                c.fromMemberId ? eq(jobTasks.assigneeMembershipId, c.fromMemberId) : isNull(jobTasks.assigneeMembershipId),
              ),
            )
            .returning({ id: jobTasks.id });
          moves.push({ groupCode: c.groupCode, jobTaskId: null, label: group.row.label, from: c.fromMemberId ?? null, to: c.toMemberId, moved: moved.length, previousDueAt: stored.dueAt, newDueAt: dueChanged ? newDue : stored.dueAt });
        } else {
          const task = firstRow<{ id: string; label: string; status: string; assignee_membership_id: string | null; due_at: string | Date | null; definition_roles: string[] | null; group_code: string | null }>(
            await tx.execute(sql`select t.id, t.label, t.status, t.assignee_membership_id, t.due_at, d.eligible_roles as definition_roles, t.assignment_group_code as group_code
              from job_tasks t join task_definitions d on d.id = t.task_definition_id where t.id = ${c.taskId!} and t.job_id = ${job.id}`),
          );
          if (!task) {
            add(`changes.${i}.taskId`, 'This task isn’t on the job.');
            continue;
          }
          if (!(OPEN_TASK_STATUSES as readonly string[]).includes(task.status)) {
            add(`changes.${i}.taskId`, `${task.label} is ${task.status.replace(/_/g, ' ')} and keeps its owner.`);
            continue;
          }
          const group = task.group_code ? state.groups.find((g) => g.row.code === task.group_code) : undefined;
          const eligible: JobRole[] = group?.eligible ?? groupEligibleRoles(null, [{ code: task.label, eligibleRoles: (task.definition_roles ?? []) as TaskRoleType[], quantityRule: 'fixed' }]);
          if (eligible.length && !toRoles.some((r) => eligible.includes(r))) {
            add(`changes.${i}.toMemberId`, ineligibleReason(toRoles[0]!, eligible, task.label));
            continue;
          }
          if ((task.assignee_membership_id ?? null) !== (c.fromMemberId ?? null)) {
            throw new ConflictError('ASSIGNMENT_CHANGED', `${task.label} was reassigned by someone else. Reload to see the current owner.`);
          }
          const previousDue = task.due_at ? new Date(task.due_at) : null;
          const dueChanged = newDue !== null && newDue.getTime() !== previousDue?.getTime();
          if (c.toMemberId === task.assignee_membership_id && !dueChanged) {
            add(`changes.${i}`, `${task.label} already belongs to ${nameOf(c.toMemberId)}.`);
            continue;
          }
          await tx
            .update(jobTasks)
            .set({ assigneeMembershipId: c.toMemberId, assignedAt: now, assignedBy: actor.userId, ...(dueChanged ? { dueAt: newDue } : {}), updatedAt: now, rowVersion: sql`${jobTasks.rowVersion} + 1` })
            .where(eq(jobTasks.id, task.id));
          moves.push({ groupCode: null, jobTaskId: task.id, label: task.label, from: c.fromMemberId ?? null, to: c.toMemberId, moved: 1, previousDueAt: previousDue, newDueAt: dueChanged ? newDue : previousDue });
        }
      }
      if (Object.keys(errors).length) throw new ValidationFailedError(errors);

      // ---------------------------------------------------------- people taken off the job
      const removed: Array<{ memberId: string; userId: string; name: string }> = [];
      for (const [i, memberId] of (dto.removeMemberIds ?? []).entries()) {
        const rows = state.team.filter((t) => t.row.membershipId === memberId);
        if (!rows.length) {
          add(`removeMemberIds.${i}`, 'This person isn’t on the job.');
          continue;
        }
        if (rows.some((r) => r.row.isPrimary)) {
          add(`removeMemberIds.${i}`, 'Choose another lead installer before taking the lead off the job.');
          continue;
        }
        const open = firstRow<{ n: number }>(
          await tx.execute(sql`select count(*)::int as n from job_tasks where job_id = ${job.id} and assignee_membership_id = ${memberId}
            and status in ('not_started', 'in_progress', 'returned', 'on_hold', 'blocked')`),
        );
        if ((open?.n ?? 0) > 0) {
          add(`removeMemberIds.${i}`, `${rows[0]!.name} still has ${open!.n} open ${open!.n === 1 ? 'task' : 'tasks'}. Move them first.`);
          continue;
        }
        await tx
          .update(jobTeam)
          .set({ status: 'removed', isPrimary: false, removedAt: now, removedBy: actor.userId, removalReason: reason, updatedAt: now })
          .where(and(eq(jobTeam.jobId, job.id), eq(jobTeam.membershipId, memberId), ne(jobTeam.status, 'removed')));
        await tx
          .update(jobVisitMembers)
          .set({ removedAt: now, removedBy: actor.userId })
          .where(and(eq(jobVisitMembers.jobId, job.id), eq(jobVisitMembers.membershipId, memberId), isNull(jobVisitMembers.removedAt)));
        await tx
          .update(jobAssignmentGroups)
          .set({ assigneeMembershipId: null, updatedBy: actor.userId, updatedAt: now, rowVersion: sql`${jobAssignmentGroups.rowVersion} + 1` })
          .where(and(eq(jobAssignmentGroups.jobId, job.id), eq(jobAssignmentGroups.assigneeMembershipId, memberId)));
        removed.push({ memberId, userId: rows[0]!.row.userId, name: rows[0]!.name });
      }
      if (Object.keys(errors).length) throw new ValidationFailedError(errors);

      // ---------------------------------------------------------- history, job version, package
      const [record] = await tx
        .insert(jobReassignments)
        .values({ companyId: job.companyId, jobId: job.id, reason, materialVersion: job.materialVersion, idempotencyKey: idempotencyKey ?? null, changedBy: actor.userId, changedByMembershipId: actor.membershipId ?? null })
        .returning({ id: jobReassignments.id });
      if (moves.length) {
        await tx.insert(jobReassignmentItems).values(
          moves.map((m) => ({
            companyId: job.companyId,
            reassignmentId: record!.id,
            jobId: job.id,
            groupCode: m.groupCode,
            jobTaskId: m.jobTaskId,
            fromMembershipId: m.from,
            toMembershipId: m.to,
            movedTaskCount: m.moved,
            previousDueAt: m.previousDueAt,
            newDueAt: m.newDueAt,
          })),
        );
      }
      const [updated] = await tx
        .update(jobs)
        .set({ packageVersion: sql`${jobs.packageVersion} + 1`, packageUpdatedAt: now, updatedBy: actor.userId, updatedAt: now, rowVersion: sql`${jobs.rowVersion} + 1` })
        .where(and(eq(jobs.id, job.id), eq(jobs.rowVersion, job.rowVersion)))
        .returning();
      if (!updated) throw ConflictError.stale('job');

      await this.notifyOwners(tx, state, updated, moves, addedUsers, removed);
      const tasksMoved = moves.reduce((n, m) => n + m.moved, 0);
      await this.audit.record(
        {
          action: 'job.reassigned',
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          module: 'assignments',
          referenceDisplay: job.jobNumber,
          reason,
          summary: moves.length
            ? moves.map((m) => `${m.label}: ${nameOf(m.from)} → ${nameOf(m.to)}`).join('; ')
            : `Crew changed on ${job.jobNumber}`,
          after: {
            reassignmentId: record!.id,
            moves: moves.map((m) => ({ groupCode: m.groupCode, taskId: m.jobTaskId, fromMemberId: m.from, toMemberId: m.to, tasksMoved: m.moved, dueAt: m.newDueAt?.toISOString() ?? null })),
            added: addedUsers.map((a) => a.memberId),
            removed: removed.map((r) => r.memberId),
            leadMemberId: dto.leadMemberId ?? null,
          },
        },
        tx,
      );
      return { job: await this.jobs.view(tx, actor, updated, 'POST /jobs/:jobId/reassignments'), tasksMoved, reassignmentId: record!.id };
    });
  }

  /** Former and new owners of every move, people added (assignment message) and people taken off. */
  private async notifyOwners(
    tx: Tx,
    state: PlanState,
    job: JobRow,
    moves: MoveRecord[],
    added: Array<{ memberId: string; userId: string; firstName: string; name: string }>,
    removed: Array<{ memberId: string; userId: string; name: string }>,
  ): Promise<void> {
    const channels = await channelsFor(tx, job.companyId, 'job_reassignment');
    const members = rowsOf<{ id: string; user_id: string; name: string }>(
      await tx.execute(sql`select m.id, m.user_id, btrim(u.first_name || ' ' || u.last_name) as name from memberships m join users u on u.id = m.user_id where m.company_id = ${job.companyId}
        and m.id in (${sql.join([...new Set([...moves.flatMap((m) => [m.from, m.to]), ...removed.map((r) => r.memberId)].filter((x): x is string => !!x))].map((id) => sql`${id}::uuid`).concat(sql`null::uuid`), sql`, `)})`),
    );
    const person = (id: string | null) => members.find((m) => m.id === id);
    const send = async (userId: string, summary: string, change: string) =>
      this.notifier.notify(
        {
          userIds: [userId],
          companyId: job.companyId,
          type: 'job.reassigned',
          title: `Assignment changed on ${job.jobNumber}`,
          body: `${summary} was ${change}.`,
          link: `/jobs/${job.id}`,
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          channels,
          templateKey: 'job_reassignment',
          variables: { 'job.number': job.jobNumber, 'company.name': state.company.name, 'task.summary': summary, 'change.summary': change },
        },
        tx,
      );
    for (const m of moves) {
      const from = person(m.from);
      const to = person(m.to);
      if (m.from !== m.to && from) await send(from.user_id, m.label, `moved to ${to?.name ?? 'another team member'}`);
      if (to) await send(to.user_id, m.label, m.from === m.to ? 'given a new due time' : `assigned to you${from ? ` (from ${from.name})` : ''}`);
    }
    for (const r of removed) {
      const user = person(r.memberId)?.user_id ?? r.userId;
      await send(user, 'Your place on this job', 'removed');
    }
    if (added.length) {
      const assignChannels = await channelsFor(tx, job.companyId, 'job_assignment');
      for (const a of added) {
        await this.notifier.notify(
          {
            userIds: [a.userId],
            companyId: job.companyId,
            type: 'job.assigned',
            title: `New job ${job.jobNumber}`,
            body: `You were added to the crew of ${job.jobNumber}.`,
            link: `/jobs/${job.id}`,
            entityType: 'job',
            entityId: job.id,
            jobId: job.id,
            channels: assignChannels,
            templateKey: 'job_assignment',
            variables: {
              'job.number': job.jobNumber,
              'company.name': state.company.name,
              'job.installation_date': job.installationDate ? formatLongDate(job.installationDate) : '',
              'task.summary': 'Installation team',
              'due.time': '',
            },
          },
          tx,
        );
      }
    }
  }
}
