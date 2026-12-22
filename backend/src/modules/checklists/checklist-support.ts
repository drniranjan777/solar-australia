/**
 * Shared reads and writes of the checklists module: version bundles, mapping rows to API views,
 * validation persistence, readiness references (BRD p8-29, p9-35), platform settings and the
 * activation of a scheduled version (used by the publish endpoint and the publication job).
 */
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { ChecklistValidationProblem, ChecklistPreviewSample, TemplateVersionStatus } from '../../database/schema/master';
import {
  auditLogs,
  jobTypes as jobTypeTable,
  jobs,
  platformSettings,
  releaseReadinessItems,
  taskAssignmentGroups,
  taskDefinitions,
  taskDependencies,
  taskLibraryItems,
  taskTemplates,
  templateVersions,
  users,
} from '../../database/schema';
import type { Tx } from '../../database/db.types';
import { DEFAULT_TIMEZONE, localIsoDate, timezoneOffsetMinutes } from '../../common/utils/dates';
import { settingDefault } from '../../database/seed/reference/platform-settings';
import type { JobType } from '../../database/schema/_common';
import { NotFoundError } from '../../common/errors/app-errors';
import type { RuleDefinition, RuleDependency } from './checklist-rules';
import { validateVersion } from './checklist-rules';
import {
  CAPTURE_STAGES,
  EVIDENCE_LABELS,
  JOB_TYPE_LABELS,
  QUANTITY_RULE_LABELS,
  ROLE_LABELS,
  STAGE_LABELS,
  STATUS_LABELS,
} from './checklist-vocabulary';
import type {
  ReadinessReferenceView,
  ReadinessRequirementView,
  TaskDefinitionSummary,
  TemplateVersionSummary,
  ValidationProblemView,
} from './dto/checklist.response';

export type TemplateRow = typeof taskTemplates.$inferSelect;
export type VersionRow = typeof templateVersions.$inferSelect;
export type DefinitionRow = typeof taskDefinitions.$inferSelect;
export type DependencyRow = typeof taskDependencies.$inferSelect;
export type GroupRow = typeof taskAssignmentGroups.$inferSelect;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Versions that are drafts in the UI-08 sense (editable or awaiting a decision). */
export const OPEN_STATUSES: readonly TemplateVersionStatus[] = ['draft', 'in_review'];

// ------------------------------------------------------------------ settings

export async function readSetting<T>(tx: Tx, key: Parameters<typeof settingDefault>[0]): Promise<T> {
  const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
  const value = row?.value as T | undefined;
  return value === undefined || value === null ? settingDefault<T>(key) : value;
}

export async function platformTimezone(tx: Tx): Promise<string> {
  const tz = await readSetting<string>(tx, 'platform.timezone');
  return typeof tz === 'string' && tz ? tz : DEFAULT_TIMEZONE;
}

export async function previewDefaultsSetting(tx: Tx): Promise<ChecklistPreviewSample> {
  const value = await readSetting<Partial<ChecklistPreviewSample>>(tx, 'templates.checklistPreviewDefaults');
  return normaliseSample(value);
}

export function normaliseSample(value: Partial<ChecklistPreviewSample> | null | undefined): ChecklistPreviewSample {
  const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : d);
  return { panels: n(value?.panels, 22), inverters: n(value?.inverters, 1), batteryModules: n(value?.batteryModules, 6), installers: n(value?.installers, 1) };
}

/** 00:00 on a calendar date in the platform time zone, as an instant (S13 "Effective from"). */
export function startOfLocalDay(isoDate: string, timeZone: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let instant = guess - timezoneOffsetMinutes(new Date(guess), timeZone) * 60_000;
  // Re-evaluate the offset at the candidate instant (daylight-saving changes happen at night).
  instant = guess - timezoneOffsetMinutes(new Date(instant), timeZone) * 60_000;
  return new Date(instant);
}

export function effectiveDate(instant: Date | null, timeZone: string): string | null {
  return instant ? localIsoDate(instant, timeZone) : null;
}

// ------------------------------------------------------------------ loading

export interface VersionBundle {
  template: TemplateRow;
  version: VersionRow;
  definitions: DefinitionRow[];
  dependencies: DependencyRow[];
  groups: GroupRow[];
}

export async function loadVersion(tx: Tx, versionId: string): Promise<{ template: TemplateRow; version: VersionRow }> {
  if (!UUID_RE.test(versionId)) throw new NotFoundError('Checklist version', 'This checklist version was not found.');
  const [row] = await tx
    .select({ version: templateVersions, template: taskTemplates })
    .from(templateVersions)
    .innerJoin(taskTemplates, eq(taskTemplates.id, templateVersions.templateId))
    .where(eq(templateVersions.id, versionId))
    .limit(1);
  if (!row) throw new NotFoundError('Checklist version', 'This checklist version was not found.');
  return row;
}

/**
 * Everybody who changed the content of a version (task definitions added, updated or removed), read from the
 * audit trail written in the same transaction as each change. The two-person rule refuses publication or
 * return by any of them, not only by the author and the submitter.
 */
export async function editorsOf(tx: Tx, versionId: string): Promise<Set<string>> {
  const rows = await tx
    .selectDistinct({ userId: auditLogs.actorUserId })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.entityType, 'task_definition'),
        or(
          sql`${auditLogs.after}->>'templateVersionId' = ${versionId}`,
          sql`${auditLogs.before}->>'templateVersionId' = ${versionId}`,
          inArray(auditLogs.entityId, tx.select({ id: sql<string>`${taskDefinitions.id}::text` }).from(taskDefinitions).where(eq(taskDefinitions.templateVersionId, versionId))),
        ),
      ),
    );
  return new Set(rows.map((r) => r.userId).filter((x): x is string => !!x));
}

export async function loadBundle(tx: Tx, versionId: string, options: { forUpdate?: boolean } = {}): Promise<VersionBundle> {
  if (options.forUpdate && UUID_RE.test(versionId)) {
    await tx.execute(sql`select id from template_versions where id = ${versionId} for update`);
  }
  const { template, version } = await loadVersion(tx, versionId);
  const definitions = await tx.select().from(taskDefinitions).where(eq(taskDefinitions.templateVersionId, versionId)).orderBy(asc(taskDefinitions.displayOrder));
  const dependencies = await tx.select().from(taskDependencies).where(eq(taskDependencies.templateVersionId, versionId));
  const groups = await tx.select().from(taskAssignmentGroups).where(eq(taskAssignmentGroups.templateVersionId, versionId)).orderBy(asc(taskAssignmentGroups.displayOrder));
  return { template, version, definitions, dependencies, groups };
}

export function toRuleDefinition(d: DefinitionRow): RuleDefinition {
  return {
    id: d.id,
    code: d.code,
    label: d.label,
    displayOrder: d.displayOrder,
    stage: d.stage,
    jobTypes: d.jobTypes,
    applicability: d.applicability,
    conditionKey: d.conditionKey,
    notRequiredReason: d.notRequiredReason,
    evidenceType: d.evidenceType,
    eligibleRoles: d.eligibleRoles,
    quantityRule: d.quantityRule,
    quantityCategory: d.quantityCategory,
    minCount: d.minCount,
    acceptsBarcode: d.acceptsBarcode,
    assignmentGroupCode: d.assignmentGroupCode,
    previewIcon: d.previewIcon,
    previewGroup: d.previewGroup,
  };
}

export function toRuleDependency(d: DependencyRow): RuleDependency {
  return { definitionId: d.definitionId, dependsOnId: d.dependsOnId, required: d.required };
}

export function validateBundle(bundle: Pick<VersionBundle, 'template' | 'definitions' | 'dependencies' | 'groups'>): ChecklistValidationProblem[] {
  return validateVersion(
    bundle.template.jobType,
    bundle.definitions.map(toRuleDefinition),
    bundle.dependencies.map(toRuleDependency),
    new Set(bundle.groups.map((g) => g.code)),
  );
}

/** Recomputes and stores the validation of a draft (validation fields are frozen once submitted). */
export async function revalidateDraft(tx: Tx, versionId: string): Promise<ChecklistValidationProblem[]> {
  const bundle = await loadBundle(tx, versionId);
  const problems = validateBundle(bundle);
  if (bundle.version.status === 'draft') {
    await tx
      .update(templateVersions)
      .set({ validationStatus: problems.length ? 'failed' : 'passed', validationErrors: problems, validatedAt: new Date(), updatedAt: new Date() })
      .where(eq(templateVersions.id, versionId));
  }
  return problems;
}

// ------------------------------------------------------------------ mapping

export function stageCount(defs: ReadonlyArray<Pick<DefinitionRow, 'stage'>>): number {
  return new Set(defs.map((d) => d.stage).filter((s) => CAPTURE_STAGES.has(s))).size;
}

export function quantityLabel(d: Pick<DefinitionRow, 'quantityRule' | 'quantityCategory' | 'minCount' | 'applicability'>): string {
  const category = d.quantityCategory;
  let label: string;
  switch (d.quantityRule) {
    case 'fixed':
      label = `${d.minCount} per job`;
      break;
    case 'per_unit':
      label = category === 'battery' ? '1 per battery system' : `1 per ${category ?? 'unit'}`;
      break;
    case 'per_model':
      label = `1 per distinct ${category ?? 'equipment'} model`;
      break;
    case 'per_installer':
      label = '1 per installer';
      break;
    case 'per_inverter':
      label = '1 per inverter';
      break;
    case 'per_system':
      label = '1 per battery system';
      break;
    case 'per_signatory':
      label = '1 per signatory';
      break;
    case 'per_module':
      label = '1 per module';
      break;
    case 'per_serial_unit':
      label = `1 per ${category ?? 'equipment'} serial`;
      break;
    case 'per_required_board':
      label = '1 per required board';
      break;
    case 'per_component':
      label = '1 per installed component';
      break;
    default:
      label = QUANTITY_RULE_LABELS[d.quantityRule as keyof typeof QUANTITY_RULE_LABELS] ?? d.quantityRule;
  }
  return d.applicability === 'conditional' ? `${label} when required` : label;
}

export function problemViews(problems: readonly ChecklistValidationProblem[], defs: ReadonlyArray<Pick<DefinitionRow, 'id' | 'code'>>): ValidationProblemView[] {
  const codeOf = new Map(defs.map((d) => [d.id, d.code]));
  return problems.map((p) => ({ definitionId: p.definitionId, taskCode: p.definitionId ? (codeOf.get(p.definitionId) ?? null) : null, code: p.code, message: p.message }));
}

export function definitionSummary(d: DefinitionRow, problems: readonly ChecklistValidationProblem[]): TaskDefinitionSummary {
  const roleLabels = d.eligibleRoles.map((r) => ROLE_LABELS[r]);
  return {
    id: d.id,
    code: d.code,
    label: d.label,
    stage: d.stage,
    stageLabel: STAGE_LABELS[d.stage],
    displayOrder: d.displayOrder,
    jobTypes: d.jobTypes,
    evidenceType: d.evidenceType,
    evidenceLabel: EVIDENCE_LABELS[d.evidenceType],
    eligibleRoles: d.eligibleRoles,
    primaryRoleLabel: roleLabels[0] ?? '',
    roleLabels,
    quantityRule: d.quantityRule,
    quantityLabel: quantityLabel(d),
    applicability: d.applicability,
    previewGroup: d.previewGroup,
    problemCount: problems.filter((p) => p.definitionId === d.id).length,
  };
}

export async function userNames(tx: Tx, ids: ReadonlyArray<string | null | undefined>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map();
  const rows = await tx.select({ id: users.id, firstName: users.firstName, lastName: users.lastName }).from(users).where(inArray(users.id, unique));
  return new Map(rows.map((r) => [r.id, `${r.firstName} ${r.lastName}`.trim()]));
}

export interface VersionStats {
  itemCount: number;
  stageCount: number;
  jobCount: number;
}

/** Item, stage and job counts per version (aggregates only; no tenant data leaves). */
export async function versionStats(tx: Tx, versionIds: readonly string[]): Promise<Map<string, VersionStats>> {
  const out = new Map<string, VersionStats>(versionIds.map((id) => [id, { itemCount: 0, stageCount: 0, jobCount: 0 }]));
  if (!versionIds.length) return out;
  const defs = await tx
    .select({ versionId: taskDefinitions.templateVersionId, stage: taskDefinitions.stage })
    .from(taskDefinitions)
    .where(inArray(taskDefinitions.templateVersionId, [...versionIds]));
  const byVersion = new Map<string, Array<{ stage: DefinitionRow['stage'] }>>();
  for (const d of defs) (byVersion.get(d.versionId) ?? byVersion.set(d.versionId, []).get(d.versionId)!).push(d);
  for (const [id, list] of byVersion) {
    const s = out.get(id)!;
    s.itemCount = list.length;
    s.stageCount = stageCount(list);
  }
  const jobCounts = await tx
    .select({ versionId: jobs.templateVersionId, n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(inArray(jobs.templateVersionId, [...versionIds]))
    .groupBy(jobs.templateVersionId);
  for (const j of jobCounts) if (j.versionId && out.has(j.versionId)) out.get(j.versionId)!.jobCount = Number(j.n);
  return out;
}

export function versionSummary(
  template: TemplateRow,
  v: VersionRow,
  stats: VersionStats,
  names: Map<string, string>,
  timeZone: string,
): TemplateVersionSummary {
  const problems = (v.validationErrors ?? []) as ChecklistValidationProblem[];
  return {
    id: v.id,
    templateId: template.id,
    templateName: template.name,
    templateCode: template.code,
    jobType: template.jobType,
    jobTypeLabel: JOB_TYPE_LABELS[template.jobType],
    versionNo: v.versionNo,
    status: v.status,
    statusLabel: STATUS_LABELS[v.status],
    itemCount: stats.itemCount,
    stageCount: stats.stageCount,
    effectiveFrom: effectiveDate(v.effectiveFrom, timeZone),
    effectiveAt: v.effectiveFrom ? v.effectiveFrom.toISOString() : null,
    changeNote: v.changeNote,
    authorId: v.authorId,
    authorName: v.authorId ? (names.get(v.authorId) ?? null) : null,
    approverId: v.approverId,
    approverName: v.approverId ? (names.get(v.approverId) ?? null) : null,
    submittedAt: v.submittedAt ? v.submittedAt.toISOString() : null,
    approvedAt: v.approvedAt ? v.approvedAt.toISOString() : null,
    publishedAt: v.publishedAt ? v.publishedAt.toISOString() : null,
    archivedAt: v.archivedAt ? v.archivedAt.toISOString() : null,
    updatedAt: v.updatedAt.toISOString(),
    validationStatus: v.validationStatus,
    problemCount: problems.length,
    isCurrent: template.currentPublishedVersionId === v.id,
    jobCount: stats.jobCount,
  };
}

export async function jobTypeEnabled(tx: Tx): Promise<Map<string, boolean>> {
  const rows = await tx.select({ code: jobTypeTable.code, enabled: jobTypeTable.enabled }).from(jobTypeTable);
  return new Map(rows.map((r) => [r.code, r.enabled]));
}

// ------------------------------------------------------------------ readiness (BRD p8-29, p9-35)

/** Readiness kinds a checklist version can be linked to (S12/S13 references). */
export const CHECKLIST_READINESS_KINDS = ['checklist_version', 'task_matrix', 'battery_evidence', 'location_tolerances', 'work_classification'] as const;

export async function readinessFor(tx: Tx, template: TemplateRow, versionId: string): Promise<ReadinessReferenceView[]> {
  const rows = await tx
    .select()
    .from(releaseReadinessItems)
    .where(
      or(
        and(eq(releaseReadinessItems.subjectType, 'template_version'), eq(releaseReadinessItems.subjectId, versionId)),
        and(eq(releaseReadinessItems.subjectType, 'task_template'), eq(releaseReadinessItems.subjectId, template.id)),
      ),
    )
    .orderBy(asc(releaseReadinessItems.createdAt));
  return rows.map((r) => ({
    id: r.id,
    reference: r.reference,
    kind: r.kind,
    title: r.title,
    status: r.status,
    gate: r.gate,
    documentReference: r.documentReference,
    requiredApproverRole: r.requiredApproverRole,
    approvedAt: r.approvedAt ? r.approvedAt.toISOString() : null,
  }));
}

/**
 * Approvals the register must hold before a version is published:
 * - PV + battery checklists: the business owner's confirmation of the battery evidence requirements
 *   (BRD p8-29), an approved "battery_evidence" item linked to the version or template;
 * - every checklist, when the platform enforces the "template_publication" gate (readiness.enforcedGates):
 *   an approved item naming that gate, linked to the version or template.
 */
export async function readinessRequirements(tx: Tx, template: TemplateRow, items: readonly ReadinessReferenceView[]): Promise<ReadinessRequirementView[]> {
  const out: ReadinessRequirementView[] = [];
  const approved = items.filter((i) => i.status === 'approved');
  if (template.jobType === 'PVB') {
    const hit = approved.find((i) => i.kind === 'battery_evidence');
    out.push({ requirement: 'battery_evidence', label: 'Battery evidence requirements confirmed by the business owner', satisfied: !!hit, reference: hit?.reference ?? null });
  }
  const gates = await readSetting<string[]>(tx, 'readiness.enforcedGates');
  if (Array.isArray(gates) && gates.includes('template_publication')) {
    const hit = approved.find((i) => i.gate === 'template_publication');
    out.push({ requirement: 'template_publication', label: 'Checklist publication approved in the release readiness register', satisfied: !!hit, reference: hit?.reference ?? null });
  }
  return out;
}

// ------------------------------------------------------------------ activation

/**
 * Makes a scheduled version the published one (00:00 platform time on its effective date): the
 * previous published version becomes superseded, the template points at the new version and task codes
 * published for the first time are fixed (task_library_item_code_immutable).
 */
export async function activateScheduledVersion(tx: Tx, versionId: string, now = new Date()): Promise<{ previousVersionId: string | null } | null> {
  const [v] = await tx.select().from(templateVersions).where(eq(templateVersions.id, versionId)).limit(1);
  if (!v || v.status !== 'scheduled') return null;
  const [previous] = await tx
    .select({ id: templateVersions.id })
    .from(templateVersions)
    .where(and(eq(templateVersions.templateId, v.templateId), eq(templateVersions.status, 'published')))
    .limit(1);
  if (previous) await tx.update(templateVersions).set({ status: 'superseded', supersededAt: now, updatedAt: now }).where(eq(templateVersions.id, previous.id));
  await tx.update(templateVersions).set({ status: 'published', publishedAt: now, updatedAt: now }).where(eq(templateVersions.id, v.id));
  await tx.update(taskTemplates).set({ currentPublishedVersionId: v.id, updatedAt: now }).where(eq(taskTemplates.id, v.templateId));
  const libraryIds = (await tx.select({ id: taskDefinitions.libraryItemId }).from(taskDefinitions).where(eq(taskDefinitions.templateVersionId, v.id))).map((r) => r.id);
  if (libraryIds.length) {
    await tx
      .update(taskLibraryItems)
      .set({ firstPublishedAt: now, firstPublishedVersionId: v.id })
      .where(and(inArray(taskLibraryItems.id, libraryIds), isNull(taskLibraryItems.firstPublishedAt)));
  }
  return { previousVersionId: previous?.id ?? null };
}

export function jobTypeLabel(jobType: JobType): string {
  return JOB_TYPE_LABELS[jobType];
}

/** Copies groups, definitions and dependencies of a base version into a new draft (new ids). */
export async function copyVersionContent(tx: Tx, base: VersionBundle, versionId: string): Promise<void> {
  if (base.groups.length) {
    await tx.insert(taskAssignmentGroups).values(
      base.groups.map((g) => ({
        templateVersionId: versionId,
        code: g.code,
        label: g.label,
        shortLabel: g.shortLabel,
        kind: g.kind,
        displayOrder: g.displayOrder,
        jobTypes: g.jobTypes,
        fixedJobRole: g.fixedJobRole,
        defaultDueTime: g.defaultDueTime,
      })),
    );
  }
  const idMap = new Map<string, string>();
  if (base.definitions.length) {
    await tx.insert(taskDefinitions).values(
      base.definitions.map((d) => {
        const id = randomUUID();
        idMap.set(d.id, id);
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { id: _old, templateVersionId: _v, createdAt: _c, updatedAt: _u, rowVersion: _r, ...rest } = d;
        return { ...rest, id, templateVersionId: versionId };
      }),
    );
  }
  if (base.dependencies.length) {
    await tx.insert(taskDependencies).values(
      base.dependencies.map((d) => ({ definitionId: idMap.get(d.definitionId)!, dependsOnId: idMap.get(d.dependsOnId)!, templateVersionId: versionId, required: d.required })),
    );
  }
}
