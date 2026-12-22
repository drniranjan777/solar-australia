import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService, diff } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { taskDefinitions, taskDependencies, taskLibraryItems, taskTemplates, templateVersions } from '../../database/schema';
import type { LocationPolicyConfig } from '../../database/schema/master';
import { definitionFieldProblems, findCycle } from './checklist-rules';
import {
  definitionSummary,
  loadBundle,
  normaliseSample,
  OPEN_STATUSES,
  previewDefaultsSetting,
  problemViews,
  quantityLabel,
  readinessFor,
  readSetting,
  revalidateDraft,
  UUID_RE,
  validateBundle,
  type DefinitionRow,
  type VersionBundle,
} from './checklist-support';
import { CHECK_LABELS, ROLE_LABELS, STAGE_LABELS, STATUS_LABELS } from './checklist-vocabulary';
import { REQUIRED_CREATE_FIELDS, type CreateTaskDefinitionDto, type TaskDefinitionQueryDto, type UpdateTaskDefinitionDto } from './dto/checklist.dto';
import type { TaskDefinitionDetail, TaskDefinitionList, TaskDefinitionPlacement, TaskDefinitionRow } from './dto/checklist.response';

type DefinitionInput = Partial<CreateTaskDefinitionDto>;

/** Columns a request may set directly (everything else is derived or managed by the service). */
const DIRECT_FIELDS = [
  'label',
  'instructions',
  'stage',
  'stageLabel',
  'jobTypes',
  'applicability',
  'conditionKey',
  'notRequiredReason',
  'evidenceType',
  'cameraDefault',
  'eligibleRoles',
  'requiresAccreditation',
  'quantityRule',
  'quantityCategory',
  'minCount',
  'slotLabel',
  'requiredBefore',
  'correctionPolicy',
  'timeSensitive',
  'allowSharedEnclosure',
  'acceptsBarcode',
  'checklistGroupCode',
  'checklistGroupLabel',
  'assignmentGroupCode',
  'handoffGroup',
  'evidenceSection',
  'viewerTitle',
  'galleryCaption',
  'previewIcon',
  'previewGroup',
] as const;

/**
 * Task definitions inside a draft checklist version (S12) and the library view across versions (S11).
 * Only drafts are editable (published_template_immutable trigger); every change re-validates the version
 * (cycles, impossible counts, job type and stage rules) and is audited with before/after values.
 */
@Injectable()
export class TaskDefinitionsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** S11 "Task definitions": the latest definition of each task code (open draft first, else published). */
  async list(query: TaskDefinitionQueryDto): Promise<TaskDefinitionList> {
    return this.db.tx(async (tx) => {
      const rows = await tx
        .select({ def: taskDefinitions, version: templateVersions, template: taskTemplates })
        .from(taskDefinitions)
        .innerJoin(templateVersions, eq(templateVersions.id, taskDefinitions.templateVersionId))
        .innerJoin(taskTemplates, eq(taskTemplates.id, templateVersions.templateId))
        .where(
          query.templateVersionId
            ? eq(taskDefinitions.templateVersionId, query.templateVersionId)
            : and(eq(taskTemplates.status, 'active'), inArray(templateVersions.status, ['draft', 'in_review', 'published'])),
        )
        .orderBy(asc(taskDefinitions.displayOrder), asc(taskDefinitions.code));
      const byCode = new Map<string, typeof rows>();
      for (const r of rows) (byCode.get(r.def.code) ?? byCode.set(r.def.code, []).get(r.def.code)!).push(r);
      const placement = (r: (typeof rows)[number]): TaskDefinitionPlacement => ({
        templateId: r.template.id,
        templateName: r.template.name,
        versionId: r.version.id,
        versionNo: r.version.versionNo,
        versionStatus: r.version.status,
        definitionId: r.def.id,
      });
      const items: TaskDefinitionRow[] = [];
      for (const list of byCode.values()) {
        const drafts = list.filter((r) => OPEN_STATUSES.includes(r.version.status));
        const published = list.filter((r) => r.version.status === 'published');
        // Prefer the open draft (S11: "draft if one exists, else published"); then the newest version.
        const lead = [...drafts, ...published, ...list].sort((a, b) => rank(a.version.status) - rank(b.version.status))[0];
        if (query.stage && lead.def.stage !== query.stage) continue;
        const roleLabels = lead.def.eligibleRoles.map((r) => ROLE_LABELS[r]);
        items.push({
          definitionId: lead.def.id,
          templateVersionId: lead.version.id,
          code: lead.def.code,
          label: lead.def.label,
          stage: lead.def.stage,
          stageLabel: STAGE_LABELS[lead.def.stage],
          primaryRoleLabel: roleLabels[0] ?? '',
          roleLabels,
          quantityLabel: quantityLabel(lead.def),
          displayOrder: lead.def.displayOrder,
          latestStatus: lead.version.status,
          drafts: drafts.map(placement),
          published: published.map(placement),
        });
      }
      // Display order of the lead definition, then code (stable across templates).
      items.sort((a, b) => a.displayOrder - b.displayOrder || a.code.localeCompare(b.code));
      return { items, total: items.length };
    });
  }

  async get(versionId: string, definitionId: string): Promise<TaskDefinitionDetail> {
    return this.db.tx((tx) => this.detail(tx, versionId, definitionId));
  }

  async create(versionId: string, body: CreateTaskDefinitionDto): Promise<TaskDefinitionDetail> {
    const missing: Record<string, string[]> = {};
    for (const field of REQUIRED_CREATE_FIELDS) {
      const value = body[field];
      if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) missing[field] = ['This field is required.'];
    }
    if (Object.keys(missing).length) throw new ValidationFailedError(missing, `Fix ${Object.keys(missing).length} fields before continuing.`);
    return this.db.tx(async (tx) => {
      const bundle = await loadBundle(tx, versionId, { forUpdate: true });
      this.assertDraft(bundle);
      const code = body.code!;
      if (bundle.definitions.some((d) => d.code === code)) throw ValidationFailedError.field('code', `${code} is already in this checklist.`);
      const libraryItemId = await this.libraryItemFor(tx, code);
      const id = randomUUID();
      const values = this.columns(body);
      const merged = { ...defaults(), ...values, code };
      this.assertFieldRules(bundle, merged, body.locationPolicy as LocationPolicyConfig | undefined);
      const order = clampOrder(body.displayOrder, bundle.definitions.length + 1);
      await tx.insert(taskDefinitions).values({
        ...merged,
        id,
        templateVersionId: versionId,
        libraryItemId,
        code,
        label: body.label!,
        instructions: body.instructions!,
        stage: body.stage!,
        jobTypes: body.jobTypes!,
        evidenceType: body.evidenceType!,
        eligibleRoles: body.eligibleRoles!,
        quantityRule: body.quantityRule!,
        requiredBefore: body.requiredBefore!,
        correctionPolicy: body.correctionPolicy!,
        locationPolicy: normaliseLocation(body.locationPolicy as LocationPolicyConfig | undefined),
        checks: body.checks ?? [],
        displayOrder: bundle.definitions.length + 1,
      });
      await this.resequence(tx, versionId, id, order);
      await this.replaceDependencies(tx, bundle, id, body.dependencies ?? []);
      await revalidateDraft(tx, versionId);
      await this.audit.record(
        {
          action: 'task_definition.created',
          entityType: 'task_definition',
          entityId: id,
          companyId: null,
          summary: `Added ${code} "${body.label}" to ${bundle.template.name} v${bundle.version.versionNo}.`,
          after: { ...body, templateVersionId: versionId },
        },
        tx,
      );
      return this.detail(tx, versionId, id);
    });
  }

  async update(versionId: string, definitionId: string, body: UpdateTaskDefinitionDto): Promise<TaskDefinitionDetail> {
    return this.db.tx(async (tx) => {
      const bundle = await loadBundle(tx, versionId, { forUpdate: true });
      const current = this.findDefinition(bundle, definitionId);
      this.assertDraft(bundle);
      if (current.rowVersion !== body.rowVersion) throw ConflictError.stale('task');

      const set: Record<string, unknown> = this.columns(body);
      if (body.locationPolicy !== undefined) set.locationPolicy = normaliseLocation(body.locationPolicy as LocationPolicyConfig);
      if (body.checks !== undefined) set.checks = body.checks;
      if (body.code !== undefined && body.code !== current.code) {
        const [item] = await tx.select().from(taskLibraryItems).where(eq(taskLibraryItems.id, current.libraryItemId)).limit(1);
        if (item?.firstPublishedAt) throw ValidationFailedError.field('code', "Codes can't change after publication.");
        if (bundle.definitions.some((d) => d.code === body.code && d.id !== definitionId)) throw ValidationFailedError.field('code', `${body.code} is already in this checklist.`);
        set.code = body.code;
        set.libraryItemId = await this.libraryItemFor(tx, body.code);
      }
      const merged = { ...current, ...set } as DefinitionRow;
      this.assertFieldRules(bundle, merged, merged.locationPolicy);

      const before = snapshot(current);
      await tx
        .update(taskDefinitions)
        .set({ ...set, updatedAt: new Date(), rowVersion: sql`${taskDefinitions.rowVersion} + 1` })
        .where(and(eq(taskDefinitions.id, definitionId), eq(taskDefinitions.rowVersion, body.rowVersion)));
      if (body.displayOrder !== undefined && body.displayOrder !== current.displayOrder) {
        await this.resequence(tx, versionId, definitionId, clampOrder(body.displayOrder, bundle.definitions.length));
      }
      if (body.dependencies !== undefined) await this.replaceDependencies(tx, bundle, definitionId, body.dependencies);
      await revalidateDraft(tx, versionId);
      const after = await tx.select().from(taskDefinitions).where(eq(taskDefinitions.id, definitionId)).limit(1);
      const beforeDeps = bundle.dependencies.filter((d) => d.definitionId === definitionId).map((d) => ({ dependsOnId: d.dependsOnId, required: d.required }));
      // templateVersionId is always recorded: the two-person rule (editorsOf) refuses approval by anyone who changed the draft.
      const changed = diff({ ...before, dependencies: beforeDeps }, { ...snapshot(after[0]), dependencies: body.dependencies ?? beforeDeps });
      await this.audit.record(
        {
          action: 'task_definition.updated',
          entityType: 'task_definition',
          entityId: definitionId,
          companyId: null,
          summary: `Updated ${merged.code} in ${bundle.template.name} v${bundle.version.versionNo}.`,
          before: { ...changed.before, templateVersionId: versionId },
          after: { ...changed.after, templateVersionId: versionId },
        },
        tx,
      );
      return this.detail(tx, versionId, definitionId);
    });
  }

  async remove(versionId: string, definitionId: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const bundle = await loadBundle(tx, versionId, { forUpdate: true });
      const current = this.findDefinition(bundle, definitionId);
      this.assertDraft(bundle);
      const dependants = bundle.dependencies.filter((d) => d.dependsOnId === definitionId).map((d) => bundle.definitions.find((x) => x.id === d.definitionId)?.code);
      if (dependants.length) {
        throw new ConflictError('TASK_HAS_DEPENDANTS', `${current.code} is a prerequisite of ${dependants.join(', ')}. Remove those dependencies first.`);
      }
      await tx.delete(taskDependencies).where(eq(taskDependencies.definitionId, definitionId));
      await tx.delete(taskDefinitions).where(eq(taskDefinitions.id, definitionId));
      await this.resequence(tx, versionId, null, 0);
      await revalidateDraft(tx, versionId);
      await this.audit.record(
        {
          action: 'task_definition.removed',
          entityType: 'task_definition',
          entityId: definitionId,
          companyId: null,
          summary: `Removed ${current.code} from ${bundle.template.name} v${bundle.version.versionNo}.`,
          before: { ...snapshot(current), templateVersionId: versionId },
        },
        tx,
      );
    });
  }

  // ---------------------------------------------------------------- helpers

  private findDefinition(bundle: VersionBundle, definitionId: string): DefinitionRow {
    const def = UUID_RE.test(definitionId) ? bundle.definitions.find((d) => d.id === definitionId) : undefined;
    if (!def) throw new NotFoundError('Task definition', 'This task was not found in this checklist version.');
    return def;
  }

  private assertDraft(bundle: VersionBundle): void {
    if (bundle.version.status !== 'draft') {
      throw new ConflictError('VERSION_LOCKED', `${STATUS_LABELS[bundle.version.status]} v${bundle.version.versionNo} is locked. Start a new draft to change this task.`, {
        status: bundle.version.status,
      });
    }
  }

  private columns(body: DefinitionInput): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of DIRECT_FIELDS) {
      const value = (body as Record<string, unknown>)[key];
      if (value !== undefined) out[key] = value === '' ? null : value;
    }
    return out;
  }

  private assertFieldRules(bundle: VersionBundle, def: Partial<DefinitionRow>, location: LocationPolicyConfig | undefined): void {
    const problems = definitionFieldProblems(
      {
        code: def.code ?? 'XX-00',
        jobTypes: def.jobTypes ?? [],
        stage: def.stage ?? 'arrival',
        evidenceType: def.evidenceType ?? 'photo',
        eligibleRoles: def.eligibleRoles ?? [],
        quantityRule: def.quantityRule ?? 'fixed',
        quantityCategory: def.quantityCategory ?? null,
        minCount: def.minCount ?? 1,
        applicability: def.applicability ?? 'required',
        locationPolicy: location,
      },
      bundle.template.jobType,
    );
    if (def.applicability === 'conditional') {
      if (!def.conditionKey) (problems.conditionKey ??= []).push('Name the condition that makes this task required.');
      if (!def.notRequiredReason) (problems.notRequiredReason ??= []).push('Enter the reason shown when the task is not required.');
    }
    if (def.assignmentGroupCode && !bundle.groups.some((g) => g.code === def.assignmentGroupCode)) {
      (problems.assignmentGroupCode ??= []).push('Choose an assignment group of this checklist version.');
    }
    if (Object.keys(problems).length) {
      const n = Object.keys(problems).length;
      throw new ValidationFailedError(problems, `Fix ${n} field${n === 1 ? '' : 's'} before continuing.`);
    }
  }

  /** Finds or creates the library item of a code (codes are unique across the library and keep their meaning). */
  private async libraryItemFor(tx: Tx, code: string): Promise<string> {
    const [existing] = await tx.select().from(taskLibraryItems).where(eq(taskLibraryItems.code, code)).limit(1);
    if (existing) {
      if (existing.retiredAt) throw ValidationFailedError.field('code', `${code} was retired from the library. Use a new code.`);
      return existing.id;
    }
    const id = randomUUID();
    await tx.insert(taskLibraryItems).values({ id, code, createdBy: null });
    return id;
  }

  /**
   * Moves one definition to `order` (1-based) and renumbers the rest 1..n; with movedId null only
   * closes gaps. display_order is unique per version but deferred, so the batch commits consistently.
   */
  private async resequence(tx: Tx, versionId: string, movedId: string | null, order: number): Promise<void> {
    const rows = await tx
      .select({ id: taskDefinitions.id, displayOrder: taskDefinitions.displayOrder })
      .from(taskDefinitions)
      .where(eq(taskDefinitions.templateVersionId, versionId))
      .orderBy(asc(taskDefinitions.displayOrder), asc(taskDefinitions.createdAt));
    const others = rows.filter((r) => r.id !== movedId);
    const sequence = movedId ? [...others.slice(0, order - 1), { id: movedId, displayOrder: 0 }, ...others.slice(order - 1)] : others;
    for (let i = 0; i < sequence.length; i++) {
      const current = rows.find((r) => r.id === sequence[i].id)!;
      if (current.displayOrder !== i + 1) await tx.update(taskDefinitions).set({ displayOrder: i + 1 }).where(eq(taskDefinitions.id, sequence[i].id));
    }
  }

  private async replaceDependencies(tx: Tx, bundle: VersionBundle, definitionId: string, deps: ReadonlyArray<{ dependsOnId: string; required: boolean }>): Promise<void> {
    const fieldErrors: string[] = [];
    const seen = new Set<string>();
    for (const dep of deps) {
      if (dep.dependsOnId === definitionId) fieldErrors.push("A task can't depend on itself.");
      else if (!bundle.definitions.some((d) => d.id === dep.dependsOnId)) fieldErrors.push('Choose a task from the same checklist version.');
      else if (seen.has(dep.dependsOnId)) fieldErrors.push('Each prerequisite can be listed once.');
      seen.add(dep.dependsOnId);
    }
    if (fieldErrors.length) throw new ValidationFailedError({ dependencies: [...new Set(fieldErrors)] }, fieldErrors[0]);
    const others = bundle.dependencies.filter((d) => d.definitionId !== definitionId);
    const proposed = [...others, ...deps.map((d) => ({ definitionId, dependsOnId: d.dependsOnId, required: d.required }))];
    const defs = await tx.select({ id: taskDefinitions.id, code: taskDefinitions.code }).from(taskDefinitions).where(eq(taskDefinitions.templateVersionId, bundle.version.id));
    const cycle = findCycle(defs, proposed);
    if (cycle) throw new ValidationFailedError({ dependencies: [`Dependency cycle: ${cycle.join(' → ')}`] }, `Dependency cycle: ${cycle.join(' → ')}`);
    await tx.delete(taskDependencies).where(eq(taskDependencies.definitionId, definitionId));
    if (deps.length) {
      await tx.insert(taskDependencies).values(deps.map((d) => ({ definitionId, dependsOnId: d.dependsOnId, templateVersionId: bundle.version.id, required: d.required })));
    }
  }

  private async detail(tx: Tx, versionId: string, definitionId: string): Promise<TaskDefinitionDetail> {
    const bundle = await loadBundle(tx, versionId);
    const d = this.findDefinition(bundle, definitionId);
    const [item] = await tx.select().from(taskLibraryItems).where(eq(taskLibraryItems.id, d.libraryItemId)).limit(1);
    const problems = bundle.version.status === 'draft' ? validateBundle(bundle) : bundle.version.validationErrors ?? [];
    const own = problems.filter((p) => p.definitionId === d.id);
    const loc = d.locationPolicy ?? { required: false };
    const readiness = await readinessFor(tx, bundle.template, versionId);
    return {
      id: d.id,
      version: {
        id: bundle.version.id,
        versionNo: bundle.version.versionNo,
        status: bundle.version.status,
        statusLabel: STATUS_LABELS[bundle.version.status],
        templateId: bundle.template.id,
        templateName: bundle.template.name,
        jobType: bundle.template.jobType,
        editable: bundle.version.status === 'draft',
        previewDefaults: bundle.version.previewDefaults ? normaliseSample(bundle.version.previewDefaults) : await previewDefaultsSetting(tx),
      },
      libraryItemId: d.libraryItemId,
      codeLocked: !!item?.firstPublishedAt,
      code: d.code,
      label: d.label,
      instructions: d.instructions,
      displayOrder: d.displayOrder,
      stage: d.stage,
      stageLabel: d.stageLabel,
      jobTypes: d.jobTypes,
      applicability: d.applicability,
      conditionKey: d.conditionKey,
      notRequiredReason: d.notRequiredReason,
      evidenceType: d.evidenceType,
      cameraDefault: d.cameraDefault,
      eligibleRoles: d.eligibleRoles,
      requiresAccreditation: d.requiresAccreditation,
      quantityRule: d.quantityRule,
      quantityCategory: d.quantityCategory,
      minCount: d.minCount,
      quantityLabel: definitionSummary(d, []).quantityLabel,
      slotLabel: d.slotLabel,
      requiredBefore: d.requiredBefore,
      locationPolicy: {
        required: loc.required,
        strict: loc.strict ?? null,
        radiusMetres: loc.radiusMetres ?? null,
        maxAccuracyMetres: loc.maxAccuracyMetres ?? null,
        maxFixAgeSeconds: loc.maxFixAgeSeconds ?? null,
      },
      locationDefaults: {
        radiusMetres: await readSetting<number>(tx, 'field.siteRadiusM'),
        maxAccuracyMetres: await readSetting<number>(tx, 'field.accuracyLimitM'),
        maxFixAgeSeconds: await readSetting<number>(tx, 'field.maxFixAgeSeconds'),
      },
      correctionPolicy: d.correctionPolicy,
      timeSensitive: d.timeSensitive,
      allowSharedEnclosure: d.allowSharedEnclosure,
      acceptsBarcode: d.acceptsBarcode,
      checks: (d.checks ?? []).map((c) => ({ code: c.code, label: CHECK_LABELS[c.code], required: c.required })),
      dependencies: bundle.dependencies
        .filter((x) => x.definitionId === d.id)
        .map((x) => {
          const target = bundle.definitions.find((t) => t.id === x.dependsOnId)!;
          return { dependsOnId: x.dependsOnId, code: target.code, label: target.label, evidenceType: target.evidenceType, required: x.required };
        })
        .sort((a, b) => a.code.localeCompare(b.code)),
      checklistGroupCode: d.checklistGroupCode,
      checklistGroupLabel: d.checklistGroupLabel,
      assignmentGroupCode: d.assignmentGroupCode,
      handoffGroup: d.handoffGroup,
      evidenceSection: d.evidenceSection,
      viewerTitle: d.viewerTitle,
      galleryCaption: d.galleryCaption,
      previewIcon: d.previewIcon,
      previewGroup: d.previewGroup,
      reviewScreens: d.reviewScreens,
      problems: problemViews(own, bundle.definitions),
      readiness: readiness.filter((r) => r.kind === 'location_tolerances' || r.kind === 'battery_evidence' || r.kind === 'checklist_version'),
      updatedAt: d.updatedAt.toISOString(),
      rowVersion: d.rowVersion,
    };
  }
}

function rank(status: string): number {
  return status === 'draft' || status === 'in_review' ? 0 : status === 'published' ? 1 : 2;
}

function clampOrder(order: number | undefined, max: number): number {
  if (!order || order < 1) return max;
  return Math.min(order, max);
}

function defaults() {
  return {
    applicability: 'required' as const,
    requiresAccreditation: false,
    minCount: 1,
    timeSensitive: false,
    allowSharedEnclosure: false,
    acceptsBarcode: false,
    handoffGroup: 'none' as const,
    evidenceSection: 'none' as const,
  };
}

/** Keeps only the keys that were set (absent values fall back to the platform settings at capture). */
function normaliseLocation(policy: LocationPolicyConfig | undefined): LocationPolicyConfig {
  if (!policy) return { required: false };
  const out: LocationPolicyConfig = { required: !!policy.required };
  if (policy.strict !== undefined) out.strict = policy.strict;
  if (policy.radiusMetres !== undefined && policy.radiusMetres !== null) out.radiusMetres = policy.radiusMetres;
  if (policy.maxAccuracyMetres !== undefined && policy.maxAccuracyMetres !== null) out.maxAccuracyMetres = policy.maxAccuracyMetres;
  if (policy.maxFixAgeSeconds !== undefined && policy.maxFixAgeSeconds !== null) out.maxFixAgeSeconds = policy.maxFixAgeSeconds;
  return out;
}

function snapshot(d: DefinitionRow): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { createdAt: _c, updatedAt: _u, rowVersion: _r, templateVersionId: _v, libraryItemId: _l, ...rest } = d;
  return rest;
}
