import { Injectable, OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, inArray, lte, ne, sql, type SQL } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { offsetOf } from '../../common/http/pagination';
import { formatLongDate, localIsoDate } from '../../common/utils/dates';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { OutboxService, type OutboxEvent } from '../../core/outbox/outbox.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import {
  companies,
  masterApprovals,
  membershipRoles,
  memberships,
  platformMemberships,
  rolePermissions,
  roles,
  taskAssignmentGroups,
  taskDefinitions,
  taskDependencies,
  taskTemplates,
  templateVersions,
  users,
} from '../../database/schema';
import type { TemplateVersionStatus } from '../../database/schema/master';
import { diffSummary, diffVersions, previewLines, type DiffableDefinition } from './checklist-rules';
import {
  activateScheduledVersion,
  copyVersionContent,
  definitionSummary,
  jobTypeEnabled,
  loadBundle,
  loadVersion,
  normaliseSample,
  OPEN_STATUSES,
  platformTimezone,
  previewDefaultsSetting,
  problemViews,
  readinessFor,
  readinessRequirements,
  revalidateDraft,
  stageCount,
  startOfLocalDay,
  toRuleDefinition,
  userNames,
  UUID_RE,
  validateBundle,
  versionStats,
  versionSummary,
  type DefinitionRow,
  type DependencyRow,
  type TemplateRow,
  type VersionRow,
  editorsOf,
} from './checklist-support';
import { CHECK_LABELS, CORRECTION_POLICY_LABELS, EVIDENCE_LABELS, QUANTITY_RULE_LABELS, REQUIRED_BEFORE_LABELS, ROLE_LABELS, STAGE_LABELS, STATUS_LABELS } from './checklist-vocabulary';
import type {
  ArchiveVersionDto,
  CreateDraftVersionDto,
  PreviewSampleDto,
  PublishVersionDto,
  ReturnVersionDto,
  SubmitVersionDto,
  VersionListQueryDto,
  VersionStatusFilter,
} from './dto/checklist.dto';
import type {
  ApproverList,
  ChecklistPreview,
  ChecklistTemplateDetail,
  ChecklistTemplateList,
  ChecklistTemplateSummary,
  DiffEntryView,
  TemplateVersionDetail,
  TemplateVersionDiff,
  TemplateVersionPage,
} from './dto/checklist.response';

export const PUBLISH_PERMISSION = 'platform.templates.publish';
export const SCHEDULED_TOPIC = 'checklists.version_scheduled';

const STATUS_FILTERS: Record<Exclude<VersionStatusFilter, 'all'>, TemplateVersionStatus[]> = {
  published: ['published', 'scheduled'],
  drafts: ['draft', 'in_review'],
  archived: ['archived', 'superseded'],
};

const DIFF_FIELD_LABELS: Record<string, string> = {
  label: 'Task name',
  instructions: 'On-screen instruction',
  displayOrder: 'Display order',
  stage: 'Stage',
  jobTypes: 'Job type',
  applicability: 'Applicability',
  conditionKey: 'Condition',
  evidenceType: 'Evidence',
  eligibleRoles: 'Allowed role',
  requiresAccreditation: 'Requires an authorised person',
  quantityRule: 'Quantity rule',
  quantityCategory: 'Quantity based on',
  minCount: 'Minimum count',
  requiredBefore: 'Required before',
  locationPolicy: 'Location policy',
  correctionPolicy: 'Correction policy',
  timeSensitive: 'Time-sensitive',
  acceptsBarcode: 'Accepts barcode',
  checks: 'Checks',
  assignmentGroupCode: 'Assignment group',
  dependencies: 'Dependencies',
};

interface ScheduledPayload {
  templateVersionId: string;
  templateName: string;
  versionNo: number;
  effectiveDate: string;
}

/**
 * Checklist templates and their versions (S11, S13, UI-08, UI-08-A): drafts (copy-on-write), submit,
 * withdraw, return, publish (approver ≠ author, step-up, scheduled at 00:00 platform time), archive,
 * preview, diff and the list of eligible approvers. Published versions are immutable (database
 * triggers); jobs keep the version pinned at assignment (T01).
 */
@Injectable()
export class ChecklistsService implements OnModuleInit {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly outbox: OutboxService,
  ) {}

  onModuleInit(): void {
    this.outbox.register<ScheduledPayload & { requestId?: string }>(SCHEDULED_TOPIC, (event) => this.notifyCompanies(event));
  }

  // ---------------------------------------------------------------- reads

  async listTemplates(): Promise<ChecklistTemplateList> {
    return this.db.tx(async (tx) => {
      const templates = await tx.select().from(taskTemplates).orderBy(asc(taskTemplates.jobType), asc(taskTemplates.name));
      return { items: await this.templateSummaries(tx, templates) };
    });
  }

  async getTemplate(templateId: string): Promise<ChecklistTemplateDetail> {
    if (!UUID_RE.test(templateId)) throw new NotFoundError('Checklist template', 'This checklist template was not found.');
    return this.db.tx(async (tx) => {
      const [template] = await tx.select().from(taskTemplates).where(eq(taskTemplates.id, templateId)).limit(1);
      if (!template) throw new NotFoundError('Checklist template', 'This checklist template was not found.');
      const [summary] = await this.templateSummaries(tx, [template]);
      return summary;
    });
  }

  async listVersions(query: VersionListQueryDto): Promise<TemplateVersionPage> {
    const filter = query.status ?? 'all';
    return this.db.tx(async (tx) => {
      const scope: SQL[] = [];
      if (query.templateId) scope.push(eq(templateVersions.templateId, query.templateId));
      if (query.q?.trim()) scope.push(sql`${taskTemplates.name} ilike ${'%' + query.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`) + '%'}`);
      const where = filter === 'all' ? and(...scope) : and(...scope, inArray(templateVersions.status, STATUS_FILTERS[filter]));
      const { limit, offset } = offsetOf(query);
      const rows = await tx
        .select({ version: templateVersions, template: taskTemplates })
        .from(templateVersions)
        .innerJoin(taskTemplates, eq(taskTemplates.id, templateVersions.templateId))
        .where(where)
        .orderBy(asc(taskTemplates.name), desc(templateVersions.versionNo))
        .limit(limit)
        .offset(offset);
      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(templateVersions)
        .innerJoin(taskTemplates, eq(taskTemplates.id, templateVersions.templateId))
        .where(where);
      const countRows = await tx
        .select({ status: templateVersions.status, n: sql<number>`count(*)::int` })
        .from(templateVersions)
        .innerJoin(taskTemplates, eq(taskTemplates.id, templateVersions.templateId))
        .where(and(...scope))
        .groupBy(templateVersions.status);
      const count = (statuses: TemplateVersionStatus[]) => countRows.filter((r) => statuses.includes(r.status)).reduce((a, r) => a + Number(r.n), 0);
      const tz = await platformTimezone(tx);
      const stats = await versionStats(tx, rows.map((r) => r.version.id));
      const names = await userNames(tx, rows.flatMap((r) => [r.version.authorId, r.version.approverId]));
      return {
        items: rows.map((r) => versionSummary(r.template, r.version, stats.get(r.version.id)!, names, tz)),
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 25,
        total: Number(total),
        counts: {
          all: countRows.reduce((a, r) => a + Number(r.n), 0),
          published: count(STATUS_FILTERS.published),
          drafts: count(STATUS_FILTERS.drafts),
          archived: count(STATUS_FILTERS.archived),
        },
      };
    });
  }

  async getVersion(versionId: string): Promise<TemplateVersionDetail> {
    return this.db.tx((tx) => this.versionDetail(tx, versionId));
  }

  async approvers(actor: Actor, versionId?: string): Promise<ApproverList> {
    return this.db.tx(async (tx) => {
      let authorId: string | null = null;
      let editors = new Set<string>();
      if (versionId) {
        authorId = (await loadVersion(tx, versionId)).version.authorId;
        editors = await editorsOf(tx, versionId);
      }
      const rows = await tx
        .selectDistinct({ userId: users.id, firstName: users.firstName, lastName: users.lastName, email: users.email, roleName: roles.name })
        .from(platformMemberships)
        .innerJoin(users, eq(users.id, platformMemberships.userId))
        .innerJoin(roles, eq(roles.id, platformMemberships.roleId))
        .innerJoin(rolePermissions, and(eq(rolePermissions.roleId, roles.id), eq(rolePermissions.permission, PUBLISH_PERMISSION)))
        .where(and(eq(platformMemberships.status, 'active'), eq(users.status, 'active')))
        .orderBy(asc(users.firstName), asc(users.lastName));
      return {
        items: rows
          .filter((r) => r.userId !== actor.userId && r.userId !== authorId && !editors.has(r.userId))
          .map((r) => ({ userId: r.userId, name: `${r.firstName} ${r.lastName}`.trim(), email: r.email, roleName: r.roleName })),
      };
    });
  }

  async preview(versionId: string, body: PreviewSampleDto): Promise<ChecklistPreview> {
    return this.db.tx(async (tx) => {
      const bundle = await loadBundle(tx, versionId);
      const defaults = bundle.version.previewDefaults ? normaliseSample(bundle.version.previewDefaults) : await previewDefaultsSetting(tx);
      const battery = bundle.template.jobType === 'PVB';
      const sample = {
        panels: body.panels ?? defaults.panels,
        inverters: body.inverters ?? defaults.inverters,
        batteryModules: battery ? (body.batteryModules ?? defaults.batteryModules) : 0,
        installers: body.installers ?? defaults.installers,
      };
      const problems = validateBundle(bundle);
      const lines = previewLines(bundle.template.jobType, bundle.definitions.map(toRuleDefinition), sample);
      return {
        templateVersionId: bundle.version.id,
        versionNo: bundle.version.versionNo,
        status: bundle.version.status,
        templateName: bundle.template.name,
        jobType: bundle.template.jobType,
        sample,
        requirements: lines,
        validation: {
          status: problems.length ? 'failed' : 'passed',
          passed: problems.length === 0,
          problems: problemViews(problems, bundle.definitions),
          validatedAt: new Date().toISOString(),
        },
        itemCount: bundle.definitions.length,
        stageCount: stageCount(bundle.definitions),
      };
    });
  }

  async diff(versionId: string, against?: string): Promise<TemplateVersionDiff> {
    return this.db.tx(async (tx) => {
      const bundle = await loadBundle(tx, versionId);
      const otherId = against ?? (await this.compareBaseline(tx, bundle.template, bundle.version));
      if (!otherId) {
        const entries = diffVersions([], this.diffable(bundle.definitions, bundle.dependencies));
        return { versionId, versionNo: bundle.version.versionNo, againstVersionId: null, againstVersionNo: null, summary: diffSummary(entries), entries: entries.map(formatDiffEntry) };
      }
      const other = await loadBundle(tx, otherId);
      if (other.template.id !== bundle.template.id) throw ValidationFailedError.field('against', 'Compare with a version of the same checklist.');
      const entries = diffVersions(this.diffable(other.definitions, other.dependencies), this.diffable(bundle.definitions, bundle.dependencies));
      return {
        versionId,
        versionNo: bundle.version.versionNo,
        againstVersionId: other.version.id,
        againstVersionNo: other.version.versionNo,
        summary: diffSummary(entries),
        entries: entries.map(formatDiffEntry),
      };
    });
  }

  // ---------------------------------------------------------------- lifecycle

  /** New draft copied from a version of the template (copy-on-write; one open draft per template). */
  async createDraft(actor: Actor, templateId: string, body: CreateDraftVersionDto): Promise<TemplateVersionDetail> {
    if (!UUID_RE.test(templateId)) throw new NotFoundError('Checklist template', 'This checklist template was not found.');
    return this.db.tx(async (tx) => {
      await tx.execute(sql`select id from task_templates where id = ${templateId} for update`);
      const [template] = await tx.select().from(taskTemplates).where(eq(taskTemplates.id, templateId)).limit(1);
      if (!template) throw new NotFoundError('Checklist template', 'This checklist template was not found.');
      if (template.status !== 'active') throw new BusinessRuleError('TEMPLATE_ARCHIVED', `${template.name} is archived.`);
      const [open] = await tx
        .select({ id: templateVersions.id, versionNo: templateVersions.versionNo })
        .from(templateVersions)
        .where(and(eq(templateVersions.templateId, templateId), inArray(templateVersions.status, [...OPEN_STATUSES])))
        .limit(1);
      if (open) {
        throw new ConflictError('DRAFT_EXISTS', `${template.name} already has draft v${open.versionNo}.`, { versionId: open.id, versionNo: open.versionNo });
      }
      let baseId = body.fromVersionId ?? template.currentPublishedVersionId ?? null;
      if (!baseId) {
        const [latest] = await tx.select({ id: templateVersions.id }).from(templateVersions).where(eq(templateVersions.templateId, templateId)).orderBy(desc(templateVersions.versionNo)).limit(1);
        baseId = latest?.id ?? null;
      }
      const base = baseId ? await loadBundle(tx, baseId) : null;
      if (base && base.template.id !== templateId) throw ValidationFailedError.field('fromVersionId', 'Start from a version of the same checklist.');
      const [{ next }] = await tx
        .select({ next: sql<number>`coalesce(max(${templateVersions.versionNo}), 0)::int + 1` })
        .from(templateVersions)
        .where(eq(templateVersions.templateId, templateId));
      const versionId = randomUUID();
      await tx.insert(templateVersions).values({
        id: versionId,
        templateId,
        versionNo: Number(next),
        status: 'draft',
        basedOnVersionId: base?.version.id ?? null,
        changeNote: body.changeNote || null,
        authorId: actor.userId,
        previewDefaults: base?.version.previewDefaults ? normaliseSample(base.version.previewDefaults) : await previewDefaultsSetting(tx),
      });
      if (base) await copyVersionContent(tx, base, versionId);
      await revalidateDraft(tx, versionId);
      await this.audit.record(
        {
          action: 'templates.draft_created',
          entityType: 'template_version',
          entityId: versionId,
          companyId: null,
          summary: `Started ${template.name} draft v${next}${base ? ` from v${base.version.versionNo}` : ''}.`,
          after: { templateId, versionNo: Number(next), basedOnVersionId: base?.version.id ?? null, changeNote: body.changeNote ?? null },
        },
        tx,
      );
      return this.versionDetail(tx, versionId);
    });
  }

  /** Deletes an open draft that was never decided (S11 / UI-08-A "Discard draft"). */
  async discardDraft(versionId: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const bundle = await loadBundle(tx, versionId, { forUpdate: true });
      if (bundle.version.status !== 'draft') throw new ConflictError('NOT_DRAFT', `v${bundle.version.versionNo} is ${STATUS_LABELS[bundle.version.status].toLowerCase()} and can't be discarded.`);
      const [decided] = await tx.select({ id: masterApprovals.id }).from(masterApprovals).where(eq(masterApprovals.templateVersionId, versionId)).limit(1);
      if (decided) throw new ConflictError('DRAFT_HAS_HISTORY', `v${bundle.version.versionNo} has review history and is kept. Edit it and submit again.`);
      await tx.delete(taskDependencies).where(eq(taskDependencies.templateVersionId, versionId));
      await tx.delete(taskDefinitions).where(eq(taskDefinitions.templateVersionId, versionId));
      await tx.delete(taskAssignmentGroups).where(eq(taskAssignmentGroups.templateVersionId, versionId));
      await tx.delete(templateVersions).where(eq(templateVersions.id, versionId));
      await this.audit.record(
        {
          action: 'templates.draft_discarded',
          entityType: 'template_version',
          entityId: versionId,
          companyId: null,
          summary: `Discarded ${bundle.template.name} draft v${bundle.version.versionNo}.`,
          before: { versionNo: bundle.version.versionNo, itemCount: bundle.definitions.length },
        },
        tx,
      );
    });
  }

  /** draft → in_review with a change note and (optionally) a nominated approver; approvers are notified. */
  async submit(actor: Actor, versionId: string, body: SubmitVersionDto): Promise<TemplateVersionDetail> {
    return this.db.tx(async (tx) => {
      const bundle = await loadBundle(tx, versionId, { forUpdate: true });
      const { template, version } = bundle;
      if (version.status !== 'draft') throw new ConflictError('NOT_DRAFT', `v${version.versionNo} has already been submitted.`);
      const problems = await revalidateDraft(tx, versionId);
      if (problems.length) {
        throw new BusinessRuleError('TEMPLATE_INVALID', `Checklist has problems: ${problems.length} to fix before it can be submitted.`, { problems: problemViews(problems, bundle.definitions) });
      }
      let recipients: string[];
      if (body.approverId) {
        if (body.approverId === version.authorId || body.approverId === actor.userId) {
          throw ValidationFailedError.field('approverId', 'Choose an approver other than the author and yourself.');
        }
        const eligible = await this.approvers(actor, versionId);
        if (!eligible.items.some((a) => a.userId === body.approverId)) {
          throw ValidationFailedError.field('approverId', 'This person cannot approve this checklist: they lack the publish permission or changed tasks in this version.');
        }
        recipients = [body.approverId];
      } else {
        recipients = (await this.approvers(actor, versionId)).items.map((a) => a.userId);
      }
      const now = new Date();
      await tx
        .update(templateVersions)
        .set({
          status: 'in_review',
          changeNote: body.changeNote,
          approverId: body.approverId ?? null,
          submissionNo: version.submissionNo + 1,
          submittedBy: actor.userId,
          submittedAt: now,
          updatedAt: now,
          rowVersion: sql`${templateVersions.rowVersion} + 1`,
        })
        .where(eq(templateVersions.id, versionId));
      await this.audit.record(
        {
          action: 'templates.submitted',
          entityType: 'template_version',
          entityId: versionId,
          companyId: null,
          summary: `Submitted ${template.name} v${version.versionNo} for approval.`,
          after: { changeNote: body.changeNote, approverId: body.approverId ?? null, submissionNo: version.submissionNo + 1 },
        },
        tx,
      );
      await this.notifier.notify(
        {
          userIds: recipients,
          companyId: null,
          type: 'template.approval_requested',
          title: `${template.name} v${version.versionNo} needs approval`,
          body: `${actor.name} submitted the checklist: ${body.changeNote}`,
          severity: 'info',
          link: `/checklist-templates/${template.id}?version=${versionId}`,
          entityType: 'template_version',
          entityId: versionId,
          requiresAction: 'approval',
        },
        tx,
      );
      return this.versionDetail(tx, versionId);
    });
  }

  /** in_review → draft by the person who submitted it or the author (to change approver or content). */
  async withdraw(actor: Actor, versionId: string): Promise<TemplateVersionDetail> {
    return this.db.tx(async (tx) => {
      const { template, version } = await loadBundle(tx, versionId, { forUpdate: true });
      if (version.status !== 'in_review') throw new ConflictError('NOT_IN_REVIEW', `v${version.versionNo} isn't awaiting approval.`);
      if (actor.userId !== version.submittedBy && actor.userId !== version.authorId) {
        throw new ForbiddenError('Only the author or the person who submitted this version can withdraw it.', 'NOT_SUBMITTER');
      }
      await tx
        .update(templateVersions)
        .set({ status: 'draft', approverId: null, updatedAt: new Date(), rowVersion: sql`${templateVersions.rowVersion} + 1` })
        .where(eq(templateVersions.id, versionId));
      await this.audit.record(
        { action: 'templates.withdrawn', entityType: 'template_version', entityId: versionId, companyId: null, summary: `Withdrew ${template.name} v${version.versionNo} from approval.` },
        tx,
      );
      return this.versionDetail(tx, versionId);
    });
  }

  /** in_review → draft with a reason, by an approver other than the author (UI-08-A "Return to draft"). */
  async returnToDraft(actor: Actor, versionId: string, body: ReturnVersionDto): Promise<TemplateVersionDetail> {
    return this.db.tx(async (tx) => {
      const { template, version } = await loadBundle(tx, versionId, { forUpdate: true });
      if (version.status !== 'in_review') throw new ConflictError('NOT_IN_REVIEW', `v${version.versionNo} isn't awaiting approval.`);
      await this.assertIndependentApprover(tx, actor, version);
      await tx.insert(masterApprovals).values({ templateVersionId: versionId, submissionNo: version.submissionNo, reviewerId: actor.userId, decision: 'returned', comment: body.reason });
      await tx
        .update(templateVersions)
        .set({ status: 'draft', approverId: null, updatedAt: new Date(), rowVersion: sql`${templateVersions.rowVersion} + 1` })
        .where(eq(templateVersions.id, versionId));
      await this.audit.record(
        {
          action: 'templates.returned',
          entityType: 'template_version',
          entityId: versionId,
          companyId: null,
          summary: `Returned ${template.name} v${version.versionNo} to draft.`,
          reason: body.reason,
        },
        tx,
      );
      const recipients = [version.authorId, version.submittedBy].filter((x): x is string => !!x && x !== actor.userId);
      await this.notifier.notify(
        {
          userIds: recipients,
          companyId: null,
          type: 'template.returned',
          title: `${template.name} v${version.versionNo} returned to draft`,
          body: `${actor.name}: ${body.reason}`,
          severity: 'warning',
          link: `/checklist-templates/${template.id}?version=${versionId}`,
          entityType: 'template_version',
          entityId: versionId,
        },
        tx,
      );
      return this.versionDetail(tx, versionId);
    });
  }

  /**
   * Approves and schedules a version for all companies (S13 "Publish version {n}", UI-08-A "Approve and
   * publish"). The publisher is the recorded approver and is never the author (or the submitter). The
   * version takes effect at 00:00 platform time on effectiveFrom: immediately when that is today.
   */
  async publish(actor: Actor, versionId: string, body: PublishVersionDto): Promise<TemplateVersionDetail> {
    return this.db.tx(async (tx) => {
      const bundle = await loadBundle(tx, versionId, { forUpdate: true });
      const { template, version } = bundle;
      if (version.status !== 'draft' && version.status !== 'in_review') {
        throw new ConflictError('NOT_PUBLISHABLE', `v${version.versionNo} is ${STATUS_LABELS[version.status].toLowerCase()} and can't be published again.`);
      }
      await this.assertIndependentApprover(tx, actor, version);
      const tz = await platformTimezone(tx);
      const today = localIsoDate(new Date(), tz);
      if (body.effectiveFrom < today || !isRealDate(body.effectiveFrom)) throw ValidationFailedError.field('effectiveFrom', 'Choose today or a later date.');
      const changeNote = body.changeNote?.trim() || version.changeNote;
      if (!changeNote) throw ValidationFailedError.field('changeNote', 'Enter a change note.');

      const problems = validateBundle(bundle);
      if (problems.length) {
        throw new BusinessRuleError('TEMPLATE_INVALID', `Checklist can't be published: ${problems.length} problem${problems.length === 1 ? '' : 's'} to fix.`, {
          problems: problemViews(problems, bundle.definitions),
        });
      }
      const [scheduled] = await tx
        .select({ id: templateVersions.id, versionNo: templateVersions.versionNo, effectiveFrom: templateVersions.effectiveFrom })
        .from(templateVersions)
        .where(and(eq(templateVersions.templateId, template.id), eq(templateVersions.status, 'scheduled')))
        .limit(1);
      if (scheduled) {
        const date = scheduled.effectiveFrom ? formatLongDate(localIsoDate(scheduled.effectiveFrom, tz)) : 'a later date';
        throw new ConflictError('ALREADY_SCHEDULED', `v${scheduled.versionNo} is already scheduled from ${date}.`, { versionId: scheduled.id });
      }
      const readiness = await readinessRequirements(tx, template, await readinessFor(tx, template, versionId));
      const missing = readiness.filter((r) => !r.satisfied);
      if (missing.length) {
        throw new BusinessRuleError('READINESS_APPROVAL_REQUIRED', `Record the approval in the release readiness register first: ${missing.map((m) => m.label.toLowerCase()).join('; ')}.`, {
          requirements: missing,
        });
      }

      const now = new Date();
      const effectiveAt = startOfLocalDay(body.effectiveFrom, tz);
      let submissionNo = version.submissionNo;
      if (version.status === 'draft') {
        // Direct publication from S13: the draft is submitted and decided in one step by a second person.
        submissionNo += 1;
        await tx
          .update(templateVersions)
          .set({ status: 'in_review', changeNote, submissionNo, submittedBy: actor.userId, submittedAt: now, validationStatus: 'passed', validationErrors: [], validatedAt: now })
          .where(eq(templateVersions.id, versionId));
      }
      await tx.insert(masterApprovals).values({ templateVersionId: versionId, submissionNo, reviewerId: actor.userId, decision: 'approved', comment: null });
      await tx
        .update(templateVersions)
        .set({
          status: 'scheduled',
          changeNote,
          approverId: actor.userId,
          approvedAt: now,
          effectiveFrom: effectiveAt,
          updatedAt: now,
          rowVersion: sql`${templateVersions.rowVersion} + 1`,
        })
        .where(eq(templateVersions.id, versionId));
      const immediate = effectiveAt.getTime() <= now.getTime();
      if (immediate) await activateScheduledVersion(tx, versionId, now);

      await this.audit.record(
        {
          action: 'templates.published',
          entityType: 'template_version',
          entityId: versionId,
          companyId: null,
          summary: `${immediate ? 'Published' : 'Scheduled'} ${template.name} v${version.versionNo} for all companies from ${formatLongDate(body.effectiveFrom)}.`,
          after: { versionNo: version.versionNo, effectiveFrom: body.effectiveFrom, authorId: version.authorId, approverId: actor.userId, changeNote, status: immediate ? 'published' : 'scheduled' },
        },
        tx,
      );
      await this.outbox.enqueue(
        SCHEDULED_TOPIC,
        { templateVersionId: versionId, templateName: template.name, versionNo: version.versionNo, effectiveDate: body.effectiveFrom } satisfies ScheduledPayload,
        { companyId: null, dedupeKey: `checklist-scheduled:${versionId}` },
        tx,
      );
      const author = version.authorId && version.authorId !== actor.userId ? [version.authorId] : [];
      await this.notifier.notify(
        {
          userIds: author,
          companyId: null,
          type: 'template.published',
          title: `${template.name} v${version.versionNo} ${immediate ? 'published' : 'scheduled'}`,
          body: `Approved by ${actor.name}. New jobs use it from ${formatLongDate(body.effectiveFrom)}.`,
          severity: 'success',
          link: `/checklist-templates/${template.id}?version=${versionId}`,
          entityType: 'template_version',
          entityId: versionId,
        },
        tx,
      );
      return this.versionDetail(tx, versionId);
    });
  }

  /** scheduled or superseded → archived (never deleted; existing jobs keep referencing it). */
  async archive(actor: Actor, versionId: string, body: ArchiveVersionDto): Promise<TemplateVersionDetail> {
    return this.db.tx(async (tx) => {
      const { template, version } = await loadBundle(tx, versionId, { forUpdate: true });
      if (version.status === 'published') throw new ConflictError('CANNOT_ARCHIVE_CURRENT', `v${version.versionNo} is the published version. Publish a newer version first.`);
      if (version.status !== 'scheduled' && version.status !== 'superseded') {
        throw new ConflictError('NOT_ARCHIVABLE', `Only scheduled or superseded versions can be archived; v${version.versionNo} is ${STATUS_LABELS[version.status].toLowerCase()}.`);
      }
      const now = new Date();
      await tx
        .update(templateVersions)
        .set({ status: 'archived', archivedAt: now, archivedBy: actor.userId, archiveReason: body.reason, updatedAt: now, rowVersion: sql`${templateVersions.rowVersion} + 1` })
        .where(eq(templateVersions.id, versionId));
      await this.audit.record(
        {
          action: 'templates.archived',
          entityType: 'template_version',
          entityId: versionId,
          companyId: null,
          summary: `Archived ${template.name} v${version.versionNo}.`,
          reason: body.reason,
          before: { status: version.status },
          after: { status: 'archived' },
        },
        tx,
      );
      return this.versionDetail(tx, versionId);
    });
  }

  /** Publishes every scheduled version whose effective instant has passed (publication job, 00:00 platform time). */
  async activateDue(now = new Date()): Promise<{ activated: number }> {
    return this.db.systemTx(async (tx) => {
      const due = await tx
        .select({ id: templateVersions.id, versionNo: templateVersions.versionNo, templateId: templateVersions.templateId })
        .from(templateVersions)
        .where(and(eq(templateVersions.status, 'scheduled'), lte(templateVersions.effectiveFrom, now)))
        .orderBy(asc(templateVersions.effectiveFrom));
      let activated = 0;
      for (const v of due) {
        const result = await activateScheduledVersion(tx, v.id, now);
        if (!result) continue;
        activated += 1;
        await this.audit.record(
          {
            action: 'templates.version_activated',
            entityType: 'template_version',
            entityId: v.id,
            companyId: null,
            actorType: 'system',
            actorUserId: null,
            summary: `v${v.versionNo} took effect for new assignments.`,
            after: { previousVersionId: result.previousVersionId },
          },
          tx,
        );
      }
      return { activated };
    });
  }

  // ---------------------------------------------------------------- helpers

  /** Publisher/returner must hold the publish permission (guard), differ from the author, the submitter and every editor of the version, and be the nominee when one was chosen. */
  private async assertIndependentApprover(tx: Tx, actor: Actor, version: VersionRow): Promise<void> {
    if (version.authorId === actor.userId) {
      throw new ForbiddenError('You authored this draft. Another Super Admin must approve it.', 'SELF_APPROVAL_NOT_ALLOWED');
    }
    if (version.submittedBy === actor.userId) {
      throw new ForbiddenError('You submitted this version. Another Super Admin must approve it.', 'SELF_APPROVAL_NOT_ALLOWED');
    }
    if ((await editorsOf(tx, version.id)).has(actor.userId)) {
      throw new ForbiddenError('You changed tasks in this version. Another Super Admin must approve it.', 'SELF_APPROVAL_NOT_ALLOWED');
    }
    if (version.status === 'in_review' && version.approverId && version.approverId !== actor.userId) {
      throw new ForbiddenError('Another approver was nominated for this version.', 'NOT_NOMINATED_APPROVER');
    }
  }

  private async compareBaseline(tx: Tx, template: TemplateRow, version: VersionRow): Promise<string | null> {
    if (version.basedOnVersionId) return version.basedOnVersionId;
    if (template.currentPublishedVersionId && template.currentPublishedVersionId !== version.id) return template.currentPublishedVersionId;
    const [previous] = await tx
      .select({ id: templateVersions.id })
      .from(templateVersions)
      .where(and(eq(templateVersions.templateId, template.id), sql`${templateVersions.versionNo} < ${version.versionNo}`))
      .orderBy(desc(templateVersions.versionNo))
      .limit(1);
    return previous?.id ?? null;
  }

  private diffable(defs: readonly DefinitionRow[], deps: readonly DependencyRow[]): DiffableDefinition[] {
    const codeOf = new Map(defs.map((d) => [d.id, d.code]));
    return defs.map((d) => ({
      code: d.code,
      label: d.label,
      instructions: d.instructions,
      displayOrder: d.displayOrder,
      stage: d.stage,
      jobTypes: d.jobTypes,
      applicability: d.applicability,
      conditionKey: d.conditionKey,
      evidenceType: d.evidenceType,
      eligibleRoles: d.eligibleRoles,
      requiresAccreditation: d.requiresAccreditation,
      quantityRule: d.quantityRule,
      quantityCategory: d.quantityCategory,
      minCount: d.minCount,
      requiredBefore: d.requiredBefore,
      locationPolicy: d.locationPolicy,
      correctionPolicy: d.correctionPolicy,
      timeSensitive: d.timeSensitive,
      acceptsBarcode: d.acceptsBarcode,
      checks: d.checks.map((c) => `${c.code}${c.required ? '' : ' (optional)'}`),
      assignmentGroupCode: d.assignmentGroupCode,
      dependencies: deps.filter((x) => x.definitionId === d.id).map((x) => `${codeOf.get(x.dependsOnId) ?? x.dependsOnId}${x.required ? '' : ' (optional)'}`),
    }));
  }

  private async templateSummaries(tx: Tx, templates: TemplateRow[]): Promise<ChecklistTemplateSummary[]> {
    if (!templates.length) return [];
    const versions = await tx
      .select()
      .from(templateVersions)
      .where(
        inArray(
          templateVersions.templateId,
          templates.map((t) => t.id),
        ),
      )
      .orderBy(desc(templateVersions.versionNo));
    const tz = await platformTimezone(tx);
    const stats = await versionStats(tx, versions.map((v) => v.id));
    const names = await userNames(tx, versions.flatMap((v) => [v.authorId, v.approverId]));
    const enabled = await jobTypeEnabled(tx);
    return templates.map((t) => {
      const own = versions.filter((v) => v.templateId === t.id);
      return {
        id: t.id,
        code: t.code,
        name: t.name,
        description: t.description,
        jobType: t.jobType,
        jobTypeLabel: t.jobType === 'PVB' ? 'PV + battery' : 'PV',
        jobTypeEnabled: enabled.get(t.jobType) ?? false,
        status: t.status,
        currentPublishedVersionId: t.currentPublishedVersionId,
        openVersionId: own.find((v) => OPEN_STATUSES.includes(v.status))?.id ?? null,
        scheduledVersionId: own.find((v) => v.status === 'scheduled')?.id ?? null,
        versions: own.map((v) => versionSummary(t, v, stats.get(v.id)!, names, tz)),
      };
    });
  }

  async versionDetail(tx: Tx, versionId: string): Promise<TemplateVersionDetail> {
    const bundle = await loadBundle(tx, versionId);
    const { template, version } = bundle;
    const tz = await platformTimezone(tx);
    const stats = (await versionStats(tx, [versionId])).get(versionId)!;
    const decisions = await tx.select().from(masterApprovals).where(eq(masterApprovals.templateVersionId, versionId)).orderBy(asc(masterApprovals.decidedAt));
    const compareId = await this.compareBaseline(tx, template, version);
    const related = await tx
      .select({ id: templateVersions.id, versionNo: templateVersions.versionNo })
      .from(templateVersions)
      .where(inArray(templateVersions.id, [version.basedOnVersionId, compareId].filter((x): x is string => !!x).concat(versionId)));
    const noOf = new Map(related.map((r) => [r.id, r.versionNo]));
    const names = await userNames(tx, [version.authorId, version.approverId, version.submittedBy, ...decisions.map((d) => d.reviewerId)]);
    const problems = version.status === 'draft' ? validateBundle(bundle) : ((version.validationErrors ?? []) as typeof version.validationErrors);
    const readiness = await readinessFor(tx, template, versionId);
    const [scheduled] = await tx
      .select({ id: templateVersions.id, versionNo: templateVersions.versionNo, effectiveFrom: templateVersions.effectiveFrom })
      .from(templateVersions)
      .where(and(eq(templateVersions.templateId, template.id), eq(templateVersions.status, 'scheduled'), ne(templateVersions.id, versionId)))
      .limit(1);
    return {
      ...versionSummary(template, version, stats, names, tz),
      templateDescription: template.description,
      basedOnVersionId: version.basedOnVersionId,
      basedOnVersionNo: version.basedOnVersionId ? (noOf.get(version.basedOnVersionId) ?? null) : null,
      compareVersionId: compareId,
      compareVersionNo: compareId ? (noOf.get(compareId) ?? null) : null,
      submissionNo: version.submissionNo,
      submittedById: version.submittedBy,
      submittedByName: version.submittedBy ? (names.get(version.submittedBy) ?? null) : null,
      supersededAt: version.supersededAt ? version.supersededAt.toISOString() : null,
      archiveReason: version.archiveReason,
      previewDefaults: version.previewDefaults ? normaliseSample(version.previewDefaults) : await previewDefaultsSetting(tx),
      validation: {
        status: version.status === 'draft' ? (problems.length ? 'failed' : 'passed') : version.validationStatus,
        passed: problems.length === 0,
        problems: problemViews(problems, bundle.definitions),
        validatedAt: version.validatedAt ? version.validatedAt.toISOString() : null,
      },
      problemCount: problems.length,
      definitions: bundle.definitions.map((d) => definitionSummary(d, problems)),
      assignmentGroups: bundle.groups.map((g) => ({ code: g.code, label: g.label, shortLabel: g.shortLabel, kind: g.kind, jobTypes: g.jobTypes })),
      readiness,
      readinessRequirements: await readinessRequirements(tx, template, readiness),
      decisions: decisions.map((d) => ({
        decision: d.decision,
        submissionNo: d.submissionNo,
        reviewerId: d.reviewerId,
        reviewerName: names.get(d.reviewerId) ?? 'Unknown user',
        comment: d.comment,
        decidedAt: d.decidedAt.toISOString(),
      })),
      scheduledConflict: scheduled
        ? `v${scheduled.versionNo} is already scheduled from ${scheduled.effectiveFrom ? formatLongDate(localIsoDate(scheduled.effectiveFrom, tz)) : 'a later date'}.`
        : null,
      rowVersion: version.rowVersion,
    };
  }

  /** Outbox handler: tells every active company's administrators about the new checklist (S13). */
  private async notifyCompanies(event: OutboxEvent<ScheduledPayload>): Promise<void> {
    const { templateName, versionNo, effectiveDate, templateVersionId } = event.payload;
    await this.db.systemTx(async (tx) => {
      const admins = await tx
        .selectDistinct({ companyId: memberships.companyId, userId: memberships.userId })
        .from(memberships)
        .innerJoin(companies, eq(companies.id, memberships.companyId))
        .innerJoin(membershipRoles, eq(membershipRoles.membershipId, memberships.id))
        .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
        .where(and(eq(memberships.status, 'active'), eq(roles.code, 'company_admin'), inArray(companies.status, ['active', 'suspended'])));
      const byCompany = new Map<string, string[]>();
      for (const a of admins) (byCompany.get(a.companyId) ?? byCompany.set(a.companyId, []).get(a.companyId)!).push(a.userId);
      for (const [companyId, userIds] of byCompany) {
        await this.notifier.notify(
          {
            userIds,
            companyId,
            type: 'checklist.published',
            title: `New ${templateName} checklist from ${formatLongDate(effectiveDate)}`,
            body: `Version ${versionNo} applies to jobs assigned from that date. Existing jobs keep their checklist.`,
            severity: 'info',
            entityType: 'template_version',
            entityId: templateVersionId,
          },
          tx,
        );
      }
    });
  }
}

function isRealDate(iso: string): boolean {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function formatValue(field: string | null, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const join = (list: unknown, labels: Record<string, string>) => (Array.isArray(list) ? list.map((x) => labels[String(x)] ?? String(x)).join(', ') : String(list));
  switch (field) {
    case 'stage':
      return STAGE_LABELS[value as keyof typeof STAGE_LABELS] ?? String(value);
    case 'evidenceType':
      return EVIDENCE_LABELS[value as keyof typeof EVIDENCE_LABELS] ?? String(value);
    case 'eligibleRoles':
      return join(value, ROLE_LABELS);
    case 'jobTypes':
      return join(value, { PV: 'PV', PVB: 'PV + battery' });
    case 'quantityRule':
      return QUANTITY_RULE_LABELS[value as keyof typeof QUANTITY_RULE_LABELS] ?? String(value);
    case 'requiredBefore':
      return REQUIRED_BEFORE_LABELS[value as keyof typeof REQUIRED_BEFORE_LABELS] ?? String(value);
    case 'correctionPolicy':
      return CORRECTION_POLICY_LABELS[value as keyof typeof CORRECTION_POLICY_LABELS] ?? String(value);
    case 'checks':
      return Array.isArray(value) ? value.map((c) => { const [code, ...rest] = String(c).split(' '); return [CHECK_LABELS[code as keyof typeof CHECK_LABELS] ?? code, ...rest].join(' '); }).join(', ') || 'None' : String(value);
    case 'dependencies':
      return Array.isArray(value) ? value.join(', ') || 'None' : String(value);
    case 'locationPolicy': {
      const p = value as { required?: boolean; radiusMetres?: number; maxAccuracyMetres?: number; strict?: boolean };
      if (!p.required) return 'Not checked';
      const parts = ['Checked'];
      if (p.radiusMetres) parts.push(`${p.radiusMetres} m radius`);
      if (p.maxAccuracyMetres) parts.push(`${p.maxAccuracyMetres} m accuracy`);
      if (p.strict) parts.push('strict');
      return parts.join(', ');
    }
    case null:
      return String(value);
    default:
      if (typeof value === 'boolean') return value ? 'Yes' : 'No';
      if (typeof value === 'object') return JSON.stringify(value);
      return String(value);
  }
}

function formatDiffEntry(e: { taskCode: string; change: 'added' | 'removed' | 'changed'; field: string | null; previous: unknown; next: unknown }): DiffEntryView {
  return {
    taskCode: e.taskCode,
    change: e.change,
    field: e.field,
    fieldLabel: e.field ? (DIFF_FIELD_LABELS[e.field] ?? e.field) : null,
    previous: formatValue(e.field, e.previous),
    next: formatValue(e.field, e.next),
  };
}
