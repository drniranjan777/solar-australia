/**
 * Pure checklist rules (BRD p6 "Task definition", "Quantity rule", "Template publication"): quantity
 * calculation for a job or a preview sample, version validation (cycles, impossible counts, job type and
 * stage rules), the generated requirement lines of S13 and the task-level differences of UI-08-A.
 * No database access, so the rules are unit-tested and shared by the preview, publication and
 * TemplateService.materialise().
 */
import type { JobType } from '../../database/schema/_common';
import type {
  ChecklistPreviewSample,
  ChecklistValidationProblem,
  EvidenceType,
  LocationPolicyConfig,
  QuantityRule,
  TaskCheckDependency,
  TaskRoleType,
  TaskStage,
  TemplateVersionDiffEntry,
} from '../../database/schema/master';
import { defaultPreviewIcon, ROLE_LABELS, requirementNoun } from './checklist-vocabulary';

/** The fields of a task definition the rules need (a subset of task_definitions). */
export interface RuleDefinition {
  id: string;
  code: string;
  label: string;
  displayOrder: number;
  stage: TaskStage;
  jobTypes: JobType[];
  applicability: 'required' | 'conditional';
  conditionKey: string | null;
  notRequiredReason: string | null;
  evidenceType: EvidenceType;
  eligibleRoles: TaskRoleType[];
  quantityRule: QuantityRule;
  quantityCategory: string | null;
  minCount: number;
  acceptsBarcode: boolean;
  assignmentGroupCode: string | null;
  previewIcon: string | null;
  previewGroup: string | null;
}

export interface RuleDependency {
  definitionId: string;
  dependsOnId: string;
  required: boolean;
}

/**
 * Counts a job (or the S13 sample) contributes to quantity rules. Only panels, inverters, battery modules
 * and installers are entered in the preview; the others default from them.
 */
export interface JobQuantities {
  panels: number;
  inverters: number;
  batteryModules: number;
  installers: number;
  /** Battery systems; default 1 when there are battery modules. */
  batterySystems?: number;
  /** Distinct models per equipment category; default 1 when the category has units. */
  distinctModels?: Partial<Record<'panel' | 'inverter' | 'battery', number>>;
  /** Switchboards recorded on the job; default 1. */
  requiredBoards?: number;
}

export function samplePhrase(sample: ChecklistPreviewSample, includeBattery: boolean): ChecklistPreviewSample {
  return { ...sample, batteryModules: includeBattery ? sample.batteryModules : 0 };
}

function unitsOf(category: string | null, q: JobQuantities): number {
  if (category === 'panel') return q.panels;
  if (category === 'inverter') return q.inverters;
  if (category === 'battery') return batterySystems(q);
  return 0;
}

function serialUnitsOf(category: string | null, q: JobQuantities): number {
  if (category === 'panel') return q.panels;
  if (category === 'inverter') return q.inverters;
  if (category === 'battery') return q.batteryModules;
  return q.panels + q.inverters + q.batteryModules;
}

function batterySystems(q: JobQuantities): number {
  return q.batterySystems ?? (q.batteryModules > 0 ? 1 : 0);
}

function modelsOf(category: string | null, q: JobQuantities): number {
  if (!category) return 0;
  const explicit = q.distinctModels?.[category as 'panel' | 'inverter' | 'battery'];
  if (explicit !== undefined) return explicit;
  return unitsOf(category, q) > 0 || (category === 'battery' && q.batteryModules > 0) ? 1 : 0;
}

/** Raw count of a quantity rule for the given job counts (before the definition's minimum). */
export function ruleCount(rule: QuantityRule, category: string | null, q: JobQuantities): number {
  switch (rule) {
    case 'fixed':
      return 1;
    case 'per_unit':
      return unitsOf(category, q);
    case 'per_model':
      return modelsOf(category, q);
    case 'per_installer':
      return q.installers;
    case 'per_inverter':
      return q.inverters;
    case 'per_system':
      return batterySystems(q);
    case 'per_signatory':
      return 1;
    case 'per_module':
      return q.batteryModules;
    case 'per_serial_unit':
      return serialUnitsOf(category, q);
    case 'per_required_board':
      return q.requiredBoards ?? 1;
    case 'per_component':
      // The array, each inverter and each battery system (END-01).
      return (q.panels > 0 ? 1 : 0) + q.inverters + batterySystems(q);
  }
}

/**
 * Required quantity of a definition: "fixed" uses minCount as the count; other rules use the job counts
 * with minCount as a floor, and 0 when the job has nothing the rule counts (never shown as complete, BRD
 * p6 "0/0 never looks successful": the line is then "Not required").
 */
export function requiredQuantity(def: Pick<RuleDefinition, 'quantityRule' | 'quantityCategory' | 'minCount'>, q: JobQuantities): number {
  if (def.quantityRule === 'fixed') return def.minCount;
  const count = ruleCount(def.quantityRule, def.quantityCategory, q);
  return count === 0 ? 0 : Math.max(count, def.minCount);
}

/** Whether a definition applies to a job: its job types include the job type and its condition holds. */
export function applicability(
  def: Pick<RuleDefinition, 'jobTypes' | 'applicability' | 'conditionKey' | 'notRequiredReason'>,
  jobType: JobType,
  conditions: Readonly<Record<string, boolean>> | null,
): { applicable: boolean; reason: string | null } {
  if (!def.jobTypes.includes(jobType)) return { applicable: false, reason: 'Not part of this job type.' };
  if (def.applicability === 'conditional') {
    // Preview (conditions null): conditional rows are shown as applicable so authors see their count.
    if (conditions === null) return { applicable: true, reason: null };
    if (!def.conditionKey || conditions[def.conditionKey] !== true) return { applicable: false, reason: def.notRequiredReason ?? 'Not required for this job.' };
  }
  return { applicable: true, reason: null };
}

// ------------------------------------------------------------------ validation

const CODE_RE = /^[A-Z]{2,4}-\d{2}$/;

/** Field-level problems of one definition, keyed by request field (S12 inline errors). */
export function definitionFieldProblems(
  def: Pick<RuleDefinition, 'code' | 'jobTypes' | 'stage' | 'evidenceType' | 'eligibleRoles' | 'quantityRule' | 'quantityCategory' | 'minCount' | 'applicability'> & {
    locationPolicy?: LocationPolicyConfig;
  },
  templateJobType: JobType,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (field: string, message: string) => (out[field] ??= []).push(message);
  if (!CODE_RE.test(def.code)) add('code', 'Use two to four capital letters, a hyphen and two digits, for example BAT-03.');
  if (!def.jobTypes.includes(templateJobType)) add('jobTypes', `This template is for ${templateJobType === 'PVB' ? 'PV + battery' : 'PV'} jobs.`);
  const battery = def.jobTypes.every((t) => t === 'PVB');
  if (def.stage === 'storage' && !battery) add('stage', 'Storage tasks apply to PV + battery jobs only.');
  if (!def.eligibleRoles.length) add('eligibleRoles', 'Choose at least one allowed role.');
  for (const message of impossibleCountMessages(def, battery)) add(message.field, message.message);
  const loc = def.locationPolicy;
  if (loc?.radiusMetres !== undefined && loc.maxAccuracyMetres !== undefined && loc.maxAccuracyMetres > loc.radiusMetres) {
    add('locationPolicy.maxAccuracyMetres', "Accuracy limit can't exceed the site radius.");
  }
  return out;
}

function impossibleCountMessages(
  def: Pick<RuleDefinition, 'evidenceType' | 'eligibleRoles' | 'quantityRule' | 'quantityCategory' | 'minCount' | 'applicability'>,
  batteryOnly: boolean,
): Array<{ field: string; message: string }> {
  const out: Array<{ field: string; message: string }> = [];
  const rule = def.quantityRule;
  if ((rule === 'per_module' || rule === 'per_system') && !batteryOnly) out.push({ field: 'quantityRule', message: 'Per module and per battery system counts need PV + battery jobs only.' });
  if ((rule === 'per_unit' || rule === 'per_model') && !def.quantityCategory) out.push({ field: 'quantityCategory', message: 'Choose the equipment this count is based on.' });
  if (def.quantityCategory === 'battery' && !batteryOnly && rule !== 'fixed') out.push({ field: 'quantityCategory', message: 'Battery counts need PV + battery jobs only.' });
  if (rule === 'per_installer' && !def.eligibleRoles.includes('installer')) out.push({ field: 'quantityRule', message: 'One per installer needs Installer among the allowed roles.' });
  if (rule === 'per_required_board' && def.evidenceType !== 'photo' && def.evidenceType !== 'document') {
    out.push({ field: 'quantityRule', message: 'One per required board needs Photo or Document upload evidence.' });
  }
  if (rule === 'fixed' && (def.minCount < 0 || def.minCount > 50)) out.push({ field: 'minCount', message: 'A fixed count must be between 1 and 50.' });
  if (rule === 'fixed' && def.minCount === 0 && def.applicability !== 'conditional') out.push({ field: 'minCount', message: 'A fixed count of 0 is allowed only for conditional tasks.' });
  if (rule !== 'fixed' && (def.minCount < 0 || def.minCount > 50)) out.push({ field: 'minCount', message: 'The minimum count must be between 0 and 50.' });
  return out;
}

/** First dependency cycle found, as codes ("BAT-03 → BAT-02 → BAT-03"), or null. */
export function findCycle(defs: ReadonlyArray<Pick<RuleDefinition, 'id' | 'code'>>, deps: ReadonlyArray<Pick<RuleDependency, 'definitionId' | 'dependsOnId'>>): string[] | null {
  const codeOf = new Map(defs.map((d) => [d.id, d.code]));
  const edges = new Map<string, string[]>();
  for (const d of deps) (edges.get(d.definitionId) ?? edges.set(d.definitionId, []).get(d.definitionId)!).push(d.dependsOnId);
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const visit = (id: string): string[] | null => {
    state.set(id, 'visiting');
    stack.push(id);
    for (const next of edges.get(id) ?? []) {
      const s = state.get(next);
      if (s === 'visiting') {
        const start = stack.indexOf(next);
        return [...stack.slice(start), next].map((x) => codeOf.get(x) ?? x);
      }
      if (!s) {
        const found = visit(next);
        if (found) return found;
      }
    }
    stack.pop();
    state.set(id, 'done');
    return null;
  };
  for (const d of defs) {
    if (!state.has(d.id)) {
      const found = visit(d.id);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Problems that block publication (S13 "Checklist can't be published"; TEMPLATE_VALIDATION_CODES).
 * An empty list means the version is valid.
 */
export function validateVersion(
  templateJobType: JobType,
  defs: readonly RuleDefinition[],
  deps: readonly RuleDependency[],
  groupCodes: ReadonlySet<string>,
): ChecklistValidationProblem[] {
  const problems: ChecklistValidationProblem[] = [];
  const byId = new Map(defs.map((d) => [d.id, d]));
  if (!defs.length) problems.push({ definitionId: null, code: 'role_missing', message: 'Add at least one task before publishing.' });
  for (const def of defs) {
    const fields = definitionFieldProblems(def, templateJobType);
    for (const [field, messages] of Object.entries(fields)) {
      if (field === 'code') continue;
      const code =
        field === 'jobTypes' ? 'job_type_mismatch' : field === 'stage' ? 'stage_job_type' : field === 'eligibleRoles' ? 'role_missing' : 'impossible_count';
      for (const message of messages) problems.push({ definitionId: def.id, code, message: `${def.code}: ${message}` });
    }
    if (def.assignmentGroupCode && !groupCodes.has(def.assignmentGroupCode)) {
      problems.push({ definitionId: def.id, code: 'assignment_group_missing', message: `${def.code} uses assignment group "${def.assignmentGroupCode}", which isn't in this version.` });
    }
  }
  for (const dep of deps) {
    const from = byId.get(dep.definitionId);
    const to = byId.get(dep.dependsOnId);
    if (!from) continue;
    if (!to) {
      problems.push({ definitionId: dep.definitionId, code: 'dependency_missing', message: `${from.code} depends on a task that isn't in this version.` });
      continue;
    }
    if (dep.required && !from.jobTypes.every((t) => to.jobTypes.includes(t))) {
      problems.push({ definitionId: from.id, code: 'dependency_job_type', message: `${from.code} depends on ${to.code}, which doesn't apply to every job type of ${from.code}.` });
    }
  }
  const cycle = findCycle(defs, deps);
  if (cycle) {
    const first = defs.find((d) => d.code === cycle[0]);
    problems.push({ definitionId: first?.id ?? null, code: 'dependency_cycle', message: `Dependency cycle: ${cycle.join(' → ')}` });
  }
  return problems;
}

// ------------------------------------------------------------------ preview (S13)

export interface PreviewLine {
  definitionIds: string[];
  codes: string[];
  label: string;
  roleLabel: string;
  quantity: number;
  noun: string;
  icon: string;
  applicable: boolean;
  reason: string | null;
}

function roleLabelOf(defs: readonly RuleDefinition[]): string {
  const roles = defs.flatMap((d) => d.eligibleRoles);
  if (defs.every((d) => d.evidenceType === 'signature') && roles.includes('customer') && roles.some((r) => r !== 'customer')) return 'Professionals, then customer';
  const first = [...new Set(defs.map((d) => d.eligibleRoles[0]).filter(Boolean))];
  return first.map((r) => ROLE_LABELS[r]).join(' / ');
}

/**
 * Generated requirements of a version for a sample job (S13). Definitions sharing previewGroup merge into
 * one line (quantities summed, first definition's position); inapplicable lines say "Not required" with
 * the reason.
 */
export function previewLines(jobType: JobType, defs: readonly RuleDefinition[], sample: JobQuantities): PreviewLine[] {
  const ordered = [...defs].sort((a, b) => a.displayOrder - b.displayOrder);
  const groups = new Map<string, RuleDefinition[]>();
  for (const def of ordered) {
    const key = def.previewGroup ? `group:${def.previewGroup}` : `def:${def.id}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(def);
  }
  const lines: PreviewLine[] = [];
  for (const [key, members] of groups) {
    const applicableMembers = members.filter((d) => applicability(d, jobType, null).applicable);
    const quantities = applicableMembers.map((d) => requiredQuantity(d, sample));
    const quantity = quantities.reduce((a, b) => a + b, 0);
    const lead = members[0];
    const nouns = new Set(applicableMembers.filter((_, i) => quantities[i] > 0).map((d) => requirementNoun(d.evidenceType, d.acceptsBarcode, 2)));
    const pluralNoun = nouns.size === 1 ? [...nouns][0] : 'items';
    const noun = quantity === 1 ? singular(pluralNoun) : pluralNoun;
    const applicable = quantity > 0;
    const reason = applicable ? null : (members.map((d) => applicability(d, jobType, null).reason).find(Boolean) ?? 'Nothing on this sample job needs it.');
    lines.push({
      definitionIds: members.map((d) => d.id),
      codes: members.map((d) => d.code),
      label: key.startsWith('group:') ? lead.previewGroup! : lead.label,
      roleLabel: roleLabelOf(members),
      quantity,
      noun,
      icon: lead.previewIcon ?? defaultPreviewIcon(lead.evidenceType, lead.quantityCategory),
      applicable,
      reason,
    });
  }
  return lines;
}

function singular(noun: string): string {
  const map: Record<string, string> = { photos: 'photo', scans: 'scan', signers: 'signer', documents: 'document', 'location checks': 'location check', decisions: 'decision', checks: 'check', items: 'item' };
  return map[noun] ?? noun;
}

// ------------------------------------------------------------------ diff (UI-08-A, S13 publish summary)

/** Definition attributes compared between versions (everything a company or field user would notice). */
export const DIFF_FIELDS = [
  'label',
  'instructions',
  'displayOrder',
  'stage',
  'jobTypes',
  'applicability',
  'conditionKey',
  'evidenceType',
  'eligibleRoles',
  'requiresAccreditation',
  'quantityRule',
  'quantityCategory',
  'minCount',
  'requiredBefore',
  'locationPolicy',
  'correctionPolicy',
  'timeSensitive',
  'acceptsBarcode',
  'checks',
  'assignmentGroupCode',
  'dependencies',
] as const;

export type DiffableDefinition = { code: string } & Partial<Record<(typeof DIFF_FIELDS)[number], unknown>>;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return JSON.stringify([...value].map(canonical).sort());
  if (value && typeof value === 'object') {
    return JSON.stringify(Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))));
  }
  return JSON.stringify(value ?? null);
}

/** Task-level differences from `previous` to `next`, ordered by task code. */
export function diffVersions(previous: readonly DiffableDefinition[], next: readonly DiffableDefinition[]): TemplateVersionDiffEntry[] {
  const before = new Map(previous.map((d) => [d.code, d]));
  const after = new Map(next.map((d) => [d.code, d]));
  const codes = [...new Set([...before.keys(), ...after.keys()])].sort();
  const out: TemplateVersionDiffEntry[] = [];
  for (const code of codes) {
    const a = before.get(code);
    const b = after.get(code);
    if (!a && b) out.push({ taskCode: code, change: 'added', field: null, previous: null, next: b.label ?? null });
    else if (a && !b) out.push({ taskCode: code, change: 'removed', field: null, previous: a.label ?? null, next: null });
    else if (a && b) {
      for (const field of DIFF_FIELDS) {
        if (canonical(a[field]) !== canonical(b[field])) out.push({ taskCode: code, change: 'changed', field, previous: a[field] ?? null, next: b[field] ?? null });
      }
    }
  }
  return out;
}

/** "{a} added, {c} changed, {r} removed" counts (changed = tasks with at least one changed field). */
export function diffSummary(entries: readonly TemplateVersionDiffEntry[]): { added: number; changed: number; removed: number } {
  const changed = new Set(entries.filter((e) => e.change === 'changed').map((e) => e.taskCode));
  return { added: entries.filter((e) => e.change === 'added').length, changed: changed.size, removed: entries.filter((e) => e.change === 'removed').length };
}

export type { TaskCheckDependency };
