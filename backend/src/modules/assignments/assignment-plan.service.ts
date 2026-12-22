import { Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import { scopeOf } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ValidationFailedError, type FieldErrors } from '../../common/errors/app-errors';
import { localIsoDate } from '../../common/utils/dates';
import type { AuState } from '../../common/validation/au';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import {
  jobAssignmentGroups,
  jobTeam,
  jobs,
  taskAssignmentGroups,
  taskDefinitions,
  templateVersions,
  type JobRole,
  type JobTeamCredentialCheck,
  type JobType,
} from '../../database/schema';
import { applicability } from '../checklists/checklist-rules';
import { toRuleDefinition, type DefinitionRow, type GroupRow } from '../checklists/checklist-support';
import { TemplateService } from '../checklists/template.service';
import type { JobValidation, ValidationIssue } from '../jobs/dto/jobs.response';
import type { JobRow } from '../jobs/job-types';
import { JobsService } from '../jobs/jobs.service';
import {
  assignmentSummary,
  type AvailabilityResult,
  CREDENTIAL_CHECK_LABELS,
  CREDENTIAL_CHECK_TONES,
  credentialReason,
  evaluateAvailability,
  evaluateCredential,
  formatHm,
  groupEligibleRoles,
  ineligibleReason,
  JOB_ROLE_LABELS,
  localInstant,
  localMinutes,
  parseHm,
  planIssues,
} from './assignment-rules';
import { type CompanyContext, companyContext, type CrewMember, credentialRequirements, loadBookings, loadCrew } from './crew-data';
import type { PutAssignmentPlanDto, TeamCandidatesQueryDto } from './dto/assignments.dto';
import type {
  AssignmentPlanResponse,
  AssignmentPlanSaveResult,
  AvailabilityView,
  CredentialCheckView,
  DispatchCheck,
  PlanGroupView,
  PlanTeamMemberView,
  PreviewTask,
  TeamCandidate,
  TeamCandidateList,
} from './dto/assignments.response';
import { instancesFor, jobQuantities, type PlanLine } from './task-plan';

type TeamRow = typeof jobTeam.$inferSelect;
type StoredGroupRow = typeof jobAssignmentGroups.$inferSelect;

export interface StateDefinition {
  definition: DefinitionRow;
  applicable: boolean;
  notRequiredReason: string | null;
}

export interface StateGroup {
  row: GroupRow;
  definitions: DefinitionRow[];
  applicable: boolean;
  notRequiredReason: string | null;
  eligible: JobRole[];
  perInstaller: boolean;
  stored: StoredGroupRow | null;
  /** Effective assignee: stored, else the holder of the fixed job role, else the only eligible member. */
  assigneeMemberId: string | null;
  /** Effective due: stored, else the installation date at the group’s default due time or business hours end. */
  dueAt: Date | null;
}

export interface StateMember {
  row: TeamRow;
  member: CrewMember | undefined;
  name: string;
  credential: JobTeamCredentialCheck;
  availability: AvailabilityResult;
}

/** Everything the plan, dispatch and reassignment flows read about one job. */
export interface PlanState {
  job: JobRow;
  tz: string;
  company: CompanyContext;
  siteState: AuState | null;
  version: { id: string; versionNo: number; label: string } | null;
  templateMessage: string | null;
  definitions: StateDefinition[];
  groups: StateGroup[];
  lines: PlanLine[];
  team: StateMember[];
  arrival: { start: Date | null; end: Date | null; stored: boolean };
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Conditions of conditional checklist rows, read from the job (BRD p6 "Conditional"). */
export function jobConditions(job: JobRow): Record<string, boolean> {
  return {
    meter_box_separate: job.meterBoxSeparate === true,
    coes_required: job.coesRequired === true,
    // Set by review corrections after assignment; never true at dispatch.
    returned_item: false,
    // No STC form or attachment configuration exists for companies yet (documents module).
    documents_configured: false,
  };
}

/**
 * C07 assignment plan (company-admin-1): the crew with credential and availability checks, the
 * template’s assignment groups with assignees and due times, the arrival window and the dispatch
 * preview. The plan is draft-only (job_team rows without notifiedAt and job_assignment_groups); the
 * dispatch service turns it into tasks.
 */
@Injectable()
export class AssignmentPlanService implements OnModuleInit {
  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
    private readonly templates: TemplateService,
    private readonly audit: AuditService,
  ) {}

  /** C38, the stored validation status (C02) and every wizard save show the same team blockers as C08. */
  onModuleInit(): void {
    this.jobs.registerValidationExtension(async (tx, actor, job, base) => this.mergeInto(base, await this.loadState(tx, job)));
  }

  // ================================================================== state
  async loadState(tx: Tx, job: JobRow): Promise<PlanState> {
    const company = await companyContext(tx, job.companyId);
    const site = job.siteId ? firstRow<{ state: AuState | null; timezone: string | null }>(await tx.execute(sql`select state, timezone from sites where id = ${job.siteId}`)) : undefined;
    const tz = site?.timezone || company.timezone;
    const conditions = jobConditions(job);

    // Checklist version: the pinned one once assigned, else the one a dispatch now would pin.
    let version: PlanState['version'] = null;
    let templateMessage: string | null = null;
    let definitions: StateDefinition[] = [];
    let groupRows: GroupRow[] = [];
    const versionId = job.status === 'draft' ? await this.templates.effectiveVersionId(job.jobType, new Date(), tx) : job.templateVersionId;
    if (versionId) {
      const [v] = await tx.select({ id: templateVersions.id, versionNo: templateVersions.versionNo }).from(templateVersions).where(eq(templateVersions.id, versionId));
      if (v) {
        version = { id: v.id, versionNo: v.versionNo, label: `${job.jobType} v${v.versionNo}` };
        const defs = await tx.select().from(taskDefinitions).where(eq(taskDefinitions.templateVersionId, v.id)).orderBy(asc(taskDefinitions.displayOrder));
        definitions = defs.map((d) => {
          const a = applicability(toRuleDefinition(d), job.jobType as JobType, conditions);
          return { definition: d, applicable: a.applicable, notRequiredReason: a.reason };
        });
        groupRows = await tx.select().from(taskAssignmentGroups).where(eq(taskAssignmentGroups.templateVersionId, v.id)).orderBy(asc(taskAssignmentGroups.displayOrder));
      }
    }
    if (!version) templateMessage = `No published checklist for ${job.jobType === 'PVB' ? 'PV + battery' : 'PV'}. Assignment is blocked until the platform team publishes one.`;

    const lines = await this.planLines(tx, job.id);
    const teamRows = await tx.select().from(jobTeam).where(and(eq(jobTeam.jobId, job.id), ne(jobTeam.status, 'removed'))).orderBy(desc(jobTeam.isPrimary), asc(jobTeam.assignedAt));
    const crew = await loadCrew(tx, job.companyId, { ids: [...new Set(teamRows.map((r) => r.membershipId))], includeRemoved: true });
    const crewById = new Map(crew.map((c) => [c.memberId, c]));
    const requirements = await credentialRequirements(tx);

    const date = job.installationDate ?? null;
    const hours = company.businessHours;
    const storedArrival = !!(job.scheduledStartAt && job.scheduledEndAt);
    const arrival = {
      start: job.scheduledStartAt ?? (date && hours ? localInstant(date, parseHm(hours.start)!, tz) : null),
      end: job.scheduledEndAt ?? (date && hours ? localInstant(date, parseHm(hours.end)!, tz) : null),
      stored: storedArrival,
    };
    const window = arrival.start && arrival.end && arrival.end > arrival.start ? { start: arrival.start, end: arrival.end } : null;
    const bookings = window ? await loadBookings(tx, job.companyId, crew.map((c) => c.memberId), window.start, window.end, job.id) : new Map();
    const today = localIsoDate(new Date(), tz);
    const team: StateMember[] = teamRows.map((row) => {
      const member = crewById.get(row.membershipId);
      const name = member?.name ?? 'Team member';
      const credential = member
        ? evaluateCredential({
            name,
            jobRole: row.jobRole,
            jobType: job.jobType as JobType,
            siteState: site?.state ?? null,
            installationDate: date,
            today,
            membershipStatus: member.status,
            appAccess: member.appAccess,
            credentials: member.credentials,
            requirements,
          })
        : { status: 'suspended' as const, evaluatedFor: { installationDate: date, jobType: job.jobType as JobType, siteState: site?.state ?? null }, issues: [{ code: 'member_missing', message: 'This person is no longer a member.' }] };
      const availability = evaluateAvailability({ availability: member?.availability ?? null, date, window, timeZone: tz, bookings: bookings.get(row.membershipId) ?? [] });
      return { row, member, name, credential, availability };
    });

    const storedGroups = await tx.select().from(jobAssignmentGroups).where(eq(jobAssignmentGroups.jobId, job.id));
    const groups: StateGroup[] = groupRows
      .filter((g) => g.jobTypes.includes(job.jobType as JobType))
      .map((g) => {
        const defs = definitions.filter((d) => d.definition.assignmentGroupCode === g.code);
        const applicableDefs = defs.filter((d) => d.applicable);
        const eligible = groupEligibleRoles(g.fixedJobRole, defs.map((d) => d.definition));
        const stored = storedGroups.find((s) => s.groupCode === g.code && s.templateVersionId === g.templateVersionId) ?? null;
        const perInstaller = defs.length > 0 && defs.every((d) => d.definition.quantityRule === 'per_installer');
        const holders = team.filter((t) => eligible.includes(t.row.jobRole));
        const fixedHolder = g.fixedJobRole ? (holders.find((t) => t.row.isPrimary) ?? holders[0]) : undefined;
        const storedAssignee = stored?.assigneeMembershipId && holders.some((h) => h.row.membershipId === stored.assigneeMembershipId) ? stored.assigneeMembershipId : null;
        const assignee = storedAssignee ?? fixedHolder?.row.membershipId ?? (holders.length === 1 ? holders[0]!.row.membershipId : null);
        const dueMinutes = parseHm(g.defaultDueTime) ?? parseHm(hours?.end);
        const dueAt = stored?.dueAt ?? (date && dueMinutes !== null ? localInstant(date, dueMinutes, tz) : null);
        return {
          row: g,
          definitions: defs.map((d) => d.definition),
          applicable: applicableDefs.length > 0,
          notRequiredReason: applicableDefs.length ? null : (defs[0]?.notRequiredReason ?? 'Not required for this job.'),
          eligible,
          perInstaller,
          stored,
          assigneeMemberId: assignee,
          dueAt,
        };
      });

    return { job, tz, company, siteState: site?.state ?? null, version, templateMessage, definitions, groups, lines, team, arrival };
  }

  async planLines(tx: Tx, jobId: string): Promise<PlanLine[]> {
    const lines = await this.jobs.activeLines(tx, jobId);
    return lines
      .filter((l) => l.category === 'panel' || l.category === 'inverter' || l.category === 'battery')
      .map((l) => ({
        id: l.id,
        category: l.category as PlanLine['category'],
        quantity: l.quantity,
        moduleCount: l.snapshot.moduleCount ?? 1,
        serialUnit: l.snapshot.serialUnit ?? null,
        modelLabel: `${l.snapshot.brand || l.snapshot.manufacturer} ${l.snapshot.model}`.trim(),
      }));
  }

  /** Installers of the plan (lead first): per-installer tasks are created for each. */
  installersOf(state: PlanState): Array<{ memberId: string; name: string }> {
    return state.team.filter((t) => t.row.jobRole === 'installer').map((t) => ({ memberId: t.row.membershipId, name: t.name }));
  }

  /** Team issues (step "team") from the plan rules. */
  teamIssues(state: PlanState): ValidationIssue[] {
    return planIssues({
      team: state.team.map((t) => ({ memberId: t.row.membershipId, name: t.name, jobRole: t.row.jobRole, isPrimary: t.row.isPrimary, credential: t.credential, availability: t.availability })),
      groups: state.groups.map((g) => ({
        code: g.row.code,
        label: g.row.label,
        kind: g.row.kind,
        applicable: g.applicable,
        eligibleRoles: g.eligible,
        fixedJobRole: g.row.fixedJobRole,
        assigneeMemberId: g.perInstaller ? (g.assigneeMemberId ?? state.team.find((t) => t.row.jobRole === 'installer')?.row.membershipId ?? null) : g.assigneeMemberId,
        dueAt: g.dueAt,
      })),
      arrival: state.arrival,
      timeZone: state.tz,
      templateAvailable: !!state.version,
    }).map((i) => ({ code: i.code, step: 'team', field: i.field, severity: i.severity, message: i.message }));
  }

  /** The job validation with the team issues merged in (canAssign covers both). */
  async mergedValidation(tx: Tx, actor: Actor, state: PlanState): Promise<JobValidation> {
    return this.mergeInto(await this.jobs.baseValidationFor(tx, actor, state.job), state);
  }

  private mergeInto(base: JobValidation, state: PlanState): JobValidation {
    const team = this.teamIssues(state);
    const seen = new Set(base.issues.map((i) => `${i.code}|${i.field ?? ''}`));
    const extra = team.filter((i) => !seen.has(`${i.code}|${i.field ?? ''}`));
    const blocking = extra.filter((i) => i.severity !== 'warning' && i.severity !== 'before_approval');
    const issues = [...base.issues, ...extra];
    const teamIssueCount = issues.filter((i) => i.step === 'team' && i.severity !== 'warning').length;
    return {
      ...base,
      canAssign: base.canAssign && blocking.length === 0 && !!state.version,
      steps: { ...base.steps, team: { complete: teamIssueCount === 0 && state.team.length > 0, issueCount: teamIssueCount } },
      issues,
      missingRequiredCount: base.missingRequiredCount + blocking.length,
    };
  }

  // ================================================================== views
  credentialView(check: JobTeamCredentialCheck): CredentialCheckView {
    return {
      status: check.status,
      label: CREDENTIAL_CHECK_LABELS[check.status],
      tone: CREDENTIAL_CHECK_TONES[check.status],
      reason: credentialReason(check),
      expiresOn: check.expiresOn ?? null,
      credentialType: check.credentialType ?? null,
    };
  }

  availabilityView(a: AvailabilityResult): AvailabilityView {
    return { status: a.status, conflicts: a.conflicts.map((c) => ({ jobId: c.jobId, jobNumber: c.jobNumber, startsAt: c.startsAt.toISOString(), endsAt: c.endsAt.toISOString() })), note: a.note };
  }

  /** Groups each member effectively owns (per-installer groups count for every installer). */
  memberGroups(state: PlanState, memberId: string, jobRole: JobRole): StateGroup[] {
    return state.groups.filter((g) => g.applicable && (g.perInstaller ? jobRole === 'installer' : g.assigneeMemberId === memberId));
  }

  async planView(tx: Tx, actor: Actor, state: PlanState): Promise<AssignmentPlanResponse> {
    const job = state.job;
    const validation = await this.mergedValidation(tx, actor, state);
    const teamIssues = validation.issues.filter((i) => i.step === 'team');
    const team: PlanTeamMemberView[] = state.team.map((t) => {
      const owned = this.memberGroups(state, t.row.membershipId, t.row.jobRole);
      const dues = owned.map((g) => g.dueAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime());
      return {
        memberId: t.row.membershipId,
        name: t.name,
        jobRole: t.row.jobRole,
        jobRoleLabel: JOB_ROLE_LABELS[t.row.jobRole],
        isPrimary: t.row.isPrimary,
        credentialCheck: this.credentialView(t.credential),
        availability: this.availabilityView(t.availability),
        assignmentSummary: assignmentSummary(owned.map((g) => ({ kind: g.row.kind, shortLabel: g.row.shortLabel }))),
        dueAt: iso(dues[0]),
        notified: !!t.row.notifiedAt,
      };
    });
    const groups: PlanGroupView[] = state.groups.map((g) => ({
      code: g.row.code,
      label: g.row.label,
      shortLabel: g.row.shortLabel,
      kind: g.row.kind,
      eligibleRoles: g.eligible,
      taskCodes: g.definitions.map((d) => d.code),
      perInstaller: g.perInstaller,
      assigneeMemberId: g.assigneeMemberId,
      dueAt: iso(g.dueAt),
      applicable: g.applicable,
      notRequiredReason: g.notRequiredReason,
      defaultDueTime: g.row.defaultDueTime ? g.row.defaultDueTime.slice(0, 5) : null,
    }));
    const preview = await this.preview(tx, state);
    const editable = job.status === 'draft' && scopeOf(actor, 'jobs.assign') !== undefined;
    return {
      jobId: job.id,
      version: job.rowVersion,
      status: job.status,
      editable,
      reassignment: job.status !== 'draft' && job.status !== 'cancelled' && job.status !== 'approved' && job.status !== 'exported' && scopeOf(actor, 'jobs.assign') !== undefined,
      templateVersion: state.version,
      templateMessage: state.templateMessage,
      timezone: state.tz,
      installationDate: job.installationDate ?? null,
      team,
      groups,
      arrival: {
        scheduledStartAt: iso(state.arrival.start),
        scheduledEndAt: iso(state.arrival.end),
        defaultStart: state.company.businessHours?.start ?? null,
        defaultEnd: state.company.businessHours?.end ?? null,
      },
      preview,
      issues: teamIssues,
      validation,
      checks: this.checks(state, validation),
      estimate: { status: job.estimateStatus, totalStcs: job.estimatedStcs ?? null, reason: null },
    };
  }

  /** Dispatch preview: task quantities from the equipment and crew (stored tasks once assigned). */
  async preview(tx: Tx, state: PlanState): Promise<AssignmentPlanResponse['preview']> {
    const crewCount = new Set(state.team.map((t) => t.row.membershipId)).size;
    let tasks: PreviewTask[];
    if (state.job.status === 'draft') {
      const counts = jobQuantities(state.lines, this.installersOf(state).length, state.job.requiredBoardCount ?? null);
      const installers = this.installersOf(state);
      tasks = state.definitions.map((d) => {
        const instances = instancesFor(
          {
            id: d.definition.id,
            code: d.definition.code,
            label: d.definition.label,
            slotLabel: d.definition.slotLabel,
            quantityRule: d.definition.quantityRule,
            quantityCategory: d.definition.quantityCategory,
            minCount: d.definition.minCount,
            applicable: d.applicable,
            notRequiredReason: d.notRequiredReason,
          },
          { lines: state.lines, installers, counts },
        );
        const qty = instances.reduce((n, i) => n + i.requiredQuantity, 0);
        return {
          code: d.definition.code,
          label: d.definition.label,
          stage: d.definition.stage,
          requiredQuantity: qty,
          applicability: qty > 0 ? 'required' : 'not_required',
          notRequiredReason: qty > 0 ? null : (instances[0]?.notRequiredReason ?? d.notRequiredReason),
          groupCode: d.definition.assignmentGroupCode,
        };
      });
    } else {
      const rows = rowsOf<{ code: string; label: string; stage: string; qty: number; applicable: boolean; reason: string | null; group_code: string | null }>(
        await tx.execute(sql`
          select code, min(label) as label, min(stage) as stage, sum(required_quantity)::int as qty,
            bool_or(applicability = 'required') as applicable, min(not_required_reason) as reason, min(assignment_group_code) as group_code
          from job_tasks where job_id = ${state.job.id} group by code order by min(display_order)`),
      );
      tasks = rows.map((r) => ({
        code: r.code,
        label: r.label,
        stage: r.stage,
        requiredQuantity: r.qty,
        applicability: r.applicable ? 'required' : 'not_required',
        notRequiredReason: r.applicable ? null : r.reason,
        groupCode: r.group_code,
      }));
    }
    const byCode = new Map(tasks.map((t) => [t.code, t]));
    const scanTotal = (category: string) => {
      const defs = state.definitions.filter((d) => d.definition.evidenceType === 'serial_scan' && d.definition.quantityCategory === category && d.applicable);
      const total = defs.reduce((n, d) => n + (byCode.get(d.definition.code)?.requiredQuantity ?? 0), 0);
      return total > 0 ? total : null;
    };
    const signers = new Set(
      state.definitions
        .filter((d) => d.applicable && d.definition.evidenceType === 'signature')
        .map((d) => d.definition.eligibleRoles[0])
        .filter(Boolean),
    );
    return { crewCount, panelScans: scanTotal('panel'), batteryScans: scanTotal('battery'), signatureRoles: signers.size, tasks };
  }

  /** C08 dispatch checks from the merged validation. */
  checks(state: PlanState, v: JobValidation): DispatchCheck[] {
    const blocking = (step: string) => v.issues.filter((i) => i.step === step && i.severity !== 'warning' && i.severity !== 'before_approval');
    const warnings = (step: string) => v.issues.filter((i) => i.step === step && i.severity === 'warning');
    const asIssues = (list: ValidationIssue[]) => list.map((i) => ({ code: i.code, field: i.field, step: i.step, message: i.message }));
    const out: DispatchCheck[] = [];
    const site = blocking('site');
    out.push(
      site.length
        ? { key: 'site', state: 'required', title: site.some((i) => i.code.includes('pin')) ? 'Site not confirmed' : 'Address incomplete', detail: site[0]!.message, targetStep: 'site', issues: asIssues(site) }
        : { key: 'site', state: 'ready', title: 'Site confirmed', detail: 'Pin and address', targetStep: 'site', issues: [] },
    );
    const eq = blocking('equipment');
    const eqw = warnings('equipment');
    const models = state.lines.length;
    out.push(
      eq.length
        ? { key: 'equipment', state: 'required', title: 'Equipment incomplete', detail: eq[0]!.message, targetStep: 'equipment', issues: asIssues(eq) }
        : eqw.length
          ? { key: 'equipment', state: 'review', title: 'Check the equipment', detail: eqw[0]!.message, targetStep: 'equipment', issues: asIssues(eqw) }
          : { key: 'equipment', state: 'ready', title: `${models} ${models === 1 ? 'model' : 'models'}`, detail: 'Quantities set', targetStep: 'equipment', issues: [] },
    );
    const team = blocking('team');
    const teamW = warnings('team');
    const people = new Set(state.team.map((t) => t.row.membershipId)).size;
    out.push(
      team.length
        ? {
            key: 'team',
            state: 'required',
            title: team.some((i) => i.code === 'team.credential_invalid') ? 'Credential problem' : 'Team incomplete',
            detail: team[0]!.message,
            targetStep: 'team',
            issues: asIssues(team),
          }
        : teamW.length
          ? { key: 'team', state: 'review', title: `${teamW.length} schedule ${teamW.length === 1 ? 'note' : 'notes'}`, detail: teamW[0]!.message, targetStep: 'team', issues: asIssues(teamW) }
          : { key: 'team', state: 'ready', title: `${people} ${people === 1 ? 'assignment' : 'assignments'}`, detail: 'No conflicts', targetStep: 'team', issues: [] },
    );
    const details = [...blocking('customer'), ...blocking('details')];
    if (details.length) {
      out.push({ key: 'details', state: 'required', title: 'Job details incomplete', detail: details[0]!.message, targetStep: details[0]!.step, issues: asIssues(details) });
    }
    const dups = v.duplicates.filter((d) => d.kind !== 'reference' && d.warningStatus === 'open');
    if (dups.length && state.job.status === 'draft') {
      out.push({ key: 'duplicates', state: 'review', title: 'Possible duplicate', detail: dups.map((d) => `${d.jobNumber} • ${d.message}`).join('; '), targetStep: null, issues: [] });
    }
    const paused = v.issues.filter((i) => i.code === 'review.no_plan' || i.code === 'review.restricted_mode');
    if (paused.length) out.push({ key: 'subscription', state: 'required', title: 'Assignment paused', detail: paused[0]!.message, targetStep: null, issues: asIssues(paused) });
    if (!state.version) out.push({ key: 'template', state: 'required', title: 'No published checklist', detail: state.templateMessage ?? '', targetStep: null, issues: [] });
    if (v.beforeApproval.length) {
      out.push({
        key: 'before_approval',
        state: 'later',
        title: `${v.beforeApproval.length} ${v.beforeApproval.length === 1 ? 'detail' : 'details'} needed before approval`,
        detail: v.beforeApproval.map((i) => i.message).slice(0, 3).join(' '),
        targetStep: 'details',
        issues: asIssues(v.beforeApproval),
      });
    }
    return out;
  }

  // ================================================================== endpoints
  async get(actor: Actor, jobId: string): Promise<AssignmentPlanResponse> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForRead(tx, actor, jobId);
      const state = await this.loadState(tx, job);
      return this.planView(tx, actor, state);
    });
  }

  async candidates(actor: Actor, jobId: string, query: TeamCandidatesQueryDto): Promise<TeamCandidateList> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForAssignment(tx, actor, jobId);
      const state = await this.loadState(tx, job);
      const q = query.q?.trim().toLowerCase() ?? '';
      const crew = (await loadCrew(tx, job.companyId)).filter(
        (c) => c.jobRoles.length && (!query.jobRole || c.jobRoles.includes(query.jobRole)) && (!q || c.name.toLowerCase().includes(q) || (c.email ?? '').toLowerCase().includes(q)),
      );
      const requirements = await credentialRequirements(tx);
      const window = state.arrival.start && state.arrival.end && state.arrival.end > state.arrival.start ? { start: state.arrival.start, end: state.arrival.end } : null;
      const bookings = window ? await loadBookings(tx, job.companyId, crew.map((c) => c.memberId), window.start, window.end, job.id) : new Map();
      const today = localIsoDate(new Date(), state.tz);
      const items: TeamCandidate[] = crew.map((c) => {
        const jobRole = query.jobRole && c.jobRoles.includes(query.jobRole) ? query.jobRole : c.jobRoles[0]!;
        const check = evaluateCredential({
          name: c.name,
          jobRole,
          jobType: job.jobType as JobType,
          siteState: state.siteState,
          installationDate: job.installationDate ?? null,
          today,
          membershipStatus: c.status,
          appAccess: c.appAccess,
          credentials: c.credentials,
          requirements,
        });
        const availability = evaluateAvailability({ availability: c.availability, date: job.installationDate ?? null, window, timeZone: state.tz, bookings: bookings.get(c.memberId) ?? [] });
        return {
          memberId: c.memberId,
          name: c.name,
          email: c.email,
          initials: c.name
            .split(/\s+/)
            .map((p) => p[0] ?? '')
            .join('')
            .slice(0, 2)
            .toUpperCase(),
          jobRoles: c.jobRoles,
          defaultJobRole: jobRole,
          credentialCheck: this.credentialView(check),
          availability: this.availabilityView(availability),
          availabilityText: this.availabilityText(availability, state.tz),
          onJob: state.team.some((t) => t.row.membershipId === c.memberId),
        };
      });
      return { items };
    });
  }

  availabilityText(a: AvailabilityResult, tz: string): string {
    if (a.status === 'leave') return a.note ?? 'On leave';
    if (a.status === 'unavailable') return a.note ? `Unavailable (${a.note})` : 'Unavailable';
    if (a.status === 'booked') {
      const c = a.conflicts[0]!;
      const hm = (d: Date) => formatHm(localMinutes(d, tz));
      return `Booked ${hm(c.startsAt)}–${hm(c.endsAt)} on ${c.jobNumber}`;
    }
    return 'Available';
  }

  async save(actor: Actor, jobId: string, dto: PutAssignmentPlanDto): Promise<AssignmentPlanSaveResult> {
    return this.db.tx(async (tx) => {
      const job = await this.jobs.loadForAssignment(tx, actor, jobId);
      if (job.status !== 'draft') {
        throw new BusinessRuleError('PLAN_LOCKED', 'This job is already assigned. Use “Reassign tasks” to change the crew.');
      }
      if (job.rowVersion !== dto.expectedVersion) throw ConflictError.stale('job');
      const before = await this.loadState(tx, job);

      // ---------------------------------------------------------- validate the crew
      const errors: FieldErrors = {};
      const add = (field: string, message: string) => (errors[field] ??= []).push(message);
      const crew = await loadCrew(tx, job.companyId, { ids: [...new Set(dto.team.map((t) => t.memberId))] });
      const crewById = new Map(crew.map((c) => [c.memberId, c]));
      const seen = new Set<string>();
      dto.team.forEach((t, i) => {
        const member = crewById.get(t.memberId);
        if (!member) return add(`team.${i}.memberId`, 'Choose a member of your team.');
        if (!member.jobRoles.includes(t.jobRole)) add(`team.${i}.jobRole`, `${member.name} can’t take the ${JOB_ROLE_LABELS[t.jobRole].toLowerCase()} role.`);
        const key = `${t.memberId}|${t.jobRole}`;
        if (seen.has(key)) add(`team.${i}.memberId`, `${member.name} is already on the job as ${JOB_ROLE_LABELS[t.jobRole].toLowerCase()}.`);
        seen.add(key);
        if (t.isPrimary && t.jobRole !== 'installer') add(`team.${i}.isPrimary`, 'Only an installer can be the lead.');
      });
      if (dto.team.filter((t) => t.isPrimary).length > 1) add('team', 'Choose one lead installer.');
      const start = dto.scheduledStartAt ? new Date(dto.scheduledStartAt) : null;
      const end = dto.scheduledEndAt ? new Date(dto.scheduledEndAt) : null;
      if ((start && !end) || (!start && end)) add(start ? 'scheduledEndAt' : 'scheduledStartAt', 'Set both the arrival time and the expected finish.');
      if (start && end && end <= start) add('scheduledEndAt', 'The expected finish must be after the arrival time.');
      const groupCodes = new Map(before.groups.map((g) => [g.row.code, g]));
      dto.groups.forEach((g, i) => {
        const group = groupCodes.get(g.code);
        if (!group) return add(`groups.${i}.code`, 'This task group isn’t part of the checklist.');
        if (g.assigneeMemberId) {
          const onTeam = dto.team.filter((t) => t.memberId === g.assigneeMemberId);
          if (!onTeam.length) return add(`groups.${i}.assigneeMemberId`, 'Add this person to the team first.');
          if (!onTeam.some((t) => group.eligible.includes(t.jobRole))) {
            add(`groups.${i}.assigneeMemberId`, ineligibleReason(onTeam[0]!.jobRole, group.eligible, group.row.label));
          }
        }
      });
      if (Object.keys(errors).length) throw new ValidationFailedError(errors);

      // ---------------------------------------------------------- write the crew (planned rows)
      const team = [...dto.team];
      if (team.some((t) => t.jobRole === 'installer') && !team.some((t) => t.isPrimary)) {
        const first = team.find((t) => t.jobRole === 'installer')!;
        first.isPrimary = true;
      }
      const existing = await tx.select().from(jobTeam).where(and(eq(jobTeam.jobId, job.id), ne(jobTeam.status, 'removed')));
      await tx.update(jobTeam).set({ isPrimary: false, updatedAt: new Date() }).where(and(eq(jobTeam.jobId, job.id), eq(jobTeam.isPrimary, true)));
      const keep = new Set(team.map((t) => `${t.memberId}|${t.jobRole}`));
      for (const row of existing) {
        if (!keep.has(`${row.membershipId}|${row.jobRole}`)) await tx.delete(jobTeam).where(eq(jobTeam.id, row.id));
      }
      const requirements = await credentialRequirements(tx);
      const today = localIsoDate(new Date(), before.tz);
      const now = new Date();
      for (const t of team) {
        const member = crewById.get(t.memberId)!;
        const check = evaluateCredential({
          name: member.name,
          jobRole: t.jobRole,
          jobType: job.jobType as JobType,
          siteState: before.siteState,
          installationDate: job.installationDate ?? null,
          today,
          membershipStatus: member.status,
          appAccess: member.appAccess,
          credentials: member.credentials,
          requirements,
        });
        const values = {
          isPrimary: t.isPrimary,
          credentialStatus: check.status,
          credentialCheck: check,
          credentialCheckedAt: now,
          credentialId: check.credentialId ?? null,
          updatedAt: now,
        };
        const row = existing.find((r) => r.membershipId === t.memberId && r.jobRole === t.jobRole);
        if (row) {
          await tx.update(jobTeam).set({ ...values, rowVersion: sql`${jobTeam.rowVersion} + 1` }).where(eq(jobTeam.id, row.id));
        } else {
          await tx.insert(jobTeam).values({ companyId: job.companyId, jobId: job.id, membershipId: t.memberId, userId: member.userId, jobRole: t.jobRole, status: 'planned', assignedBy: actor.userId, ...values });
        }
      }

      // ---------------------------------------------------------- arrival
      const arrivalStart = start ?? job.scheduledStartAt ?? before.arrival.start;
      const arrivalEnd = end ?? job.scheduledEndAt ?? before.arrival.end;
      const set: Partial<typeof jobs.$inferInsert> = {
        scheduledStartAt: arrivalStart && arrivalEnd && arrivalEnd > arrivalStart ? arrivalStart : null,
        scheduledEndAt: arrivalStart && arrivalEnd && arrivalEnd > arrivalStart ? arrivalEnd : null,
        wizardStep: 'team',
        updatedBy: actor.userId,
        updatedAt: now,
      };
      const updated = await tx
        .update(jobs)
        .set({
          ...set,
          visitedSteps: sql`case when 'team' = any(${jobs.visitedSteps}) then ${jobs.visitedSteps} else array_append(${jobs.visitedSteps}, 'team') end`,
          rowVersion: sql`${jobs.rowVersion} + 1`,
        })
        .where(and(eq(jobs.id, job.id), eq(jobs.rowVersion, job.rowVersion)))
        .returning();
      if (!updated.length) throw ConflictError.stale('job');

      // ---------------------------------------------------------- groups (after the crew so defaults see it)
      const mid = await this.loadState(tx, updated[0]!);
      if (mid.version) {
        await tx.delete(jobAssignmentGroups).where(and(eq(jobAssignmentGroups.jobId, job.id), ne(jobAssignmentGroups.templateVersionId, mid.version.id)));
        for (const g of mid.groups) {
          const input = dto.groups.find((x) => x.code === g.row.code);
          const assignee = input ? input.assigneeMemberId : g.assigneeMemberId;
          const dueAt = input?.dueAt ? new Date(input.dueAt) : input && input.dueAt === null ? null : g.dueAt;
          if (g.stored) {
            await tx
              .update(jobAssignmentGroups)
              .set({ assigneeMembershipId: assignee, dueAt, updatedBy: actor.userId, updatedAt: now, rowVersion: sql`${jobAssignmentGroups.rowVersion} + 1` })
              .where(eq(jobAssignmentGroups.id, g.stored.id));
          } else {
            await tx.insert(jobAssignmentGroups).values({
              companyId: job.companyId,
              jobId: job.id,
              templateVersionId: mid.version.id,
              groupCode: g.row.code,
              assigneeMembershipId: assignee,
              dueAt,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            });
          }
        }
      }
      const after = await this.loadState(tx, updated[0]!);
      for (const t of after.team) {
        await tx.update(jobTeam).set({ availabilityStatus: t.availability.status, availabilityCheckedAt: now }).where(eq(jobTeam.id, t.row.id));
      }
      await this.jobs.afterChange(tx, actor, updated[0]!);
      const [fresh] = await tx.select().from(jobs).where(eq(jobs.id, job.id));
      const finalState = await this.loadState(tx, fresh!);
      const plan = await this.planView(tx, actor, finalState);
      await this.audit.record(
        {
          action: 'job.assignment_plan_updated',
          entityType: 'job',
          entityId: job.id,
          jobId: job.id,
          module: 'assignments',
          referenceDisplay: job.jobNumber,
          summary: `Team and assignments updated for ${job.jobNumber}`,
          before: { team: before.team.map((t) => ({ memberId: t.row.membershipId, jobRole: t.row.jobRole, isPrimary: t.row.isPrimary })) },
          after: {
            team: plan.team.map((t) => ({ memberId: t.memberId, jobRole: t.jobRole, isPrimary: t.isPrimary, credential: t.credentialCheck.status })),
            groups: plan.groups.filter((g) => g.applicable).map((g) => ({ code: g.code, assigneeMemberId: g.assigneeMemberId, dueAt: g.dueAt })),
            scheduledStartAt: plan.arrival.scheduledStartAt,
            scheduledEndAt: plan.arrival.scheduledEndAt,
          },
        },
        tx,
      );
      return { plan, validation: plan.validation };
    });
  }
}

