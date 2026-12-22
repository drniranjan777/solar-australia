/**
 * Global task library and the two pilot checklists (BRD p6; S11–S13; T01), built from the task matrix.
 *
 * - task_library_items: one row per matrix code (25).
 * - task_templates: "PV installation" (PV) and "Solar and storage" (PVB).
 * - template_versions: version 1 of each, published. Definitions, assignment groups and dependencies are
 *   written while the version is a draft (they are immutable afterwards), then the version moves
 *   draft → in_review → scheduled → published, the only path template_versions_lifecycle_guard allows.
 *
 * The matrix columns map onto the master schema as described in TASK_DEFINITION_MAP. Where the matrix is
 * descriptive ("Authorised installer or electrician"), the definition records the eligible roles plus
 * `requiresAccreditation` (super-admin-1 open question 21); credential types per job role come from the
 * platform setting `team.jobRoleCredentialRequirements`, never from the checklist.
 *
 * Idempotent: library items are inserted when missing; a template that already has any version is left
 * alone (published checklists are immutable; later changes are new versions authored in S12).
 */
import { and, eq } from 'drizzle-orm';
import type { EquipmentCategory, JobRole, JobType } from '../../schema/_common';
import {
  type CameraDefault,
  type CorrectionPolicy,
  type EvidenceType,
  type LocationPolicyConfig,
  type QuantityRule,
  taskAssignmentGroups,
  type TaskCheckDependency,
  taskDefinitions,
  taskDependencies,
  type TaskEvidenceSection,
  type TaskHandoffGroup,
  taskLibraryItems,
  type TaskRequiredBefore,
  type TaskRoleType,
  type TaskStage,
  taskTemplates,
  templateVersions,
} from '../../schema/master';
import type { Tx } from '../../db.types';
import { TASK_MATRIX, type TaskMatrixRow } from './task-matrix';

/** Matrix "Stage" column → TASK_STAGES. */
export const STAGE_MAP: Readonly<Record<string, TaskStage>> = {
  Arrival: 'arrival',
  Baseline: 'baseline',
  Equipment: 'equipment',
  Installation: 'installation',
  Storage: 'storage',
  Completion: 'completion',
  'Field handoff': 'field_handoff',
  Correction: 'correction',
  Signatures: 'signatures',
  Documents: 'documents',
  'Office review': 'office_review',
  Export: 'export',
};

/** Schema attributes of each matrix code that the CSV states only in prose. */
interface DefinitionMapping {
  evidenceType: EvidenceType;
  eligibleRoles: TaskRoleType[];
  requiresAccreditation?: boolean;
  quantityRule: QuantityRule;
  quantityCategory?: EquipmentCategory;
  minCount?: number;
  requiredBefore: TaskRequiredBefore;
  correctionPolicy: CorrectionPolicy;
  cameraDefault?: CameraDefault;
  timeSensitive?: boolean;
  allowSharedEnclosure?: boolean;
  acceptsBarcode?: boolean;
  checks?: TaskCheckDependency[];
  location?: LocationPolicyConfig;
  handoffGroup?: TaskHandoffGroup;
  evidenceSection?: TaskEvidenceSection;
  /** Required when the matrix says "Conditional". */
  condition?: { key: string; notRequiredReason: string };
  assignmentGroup?: string;
  checklistGroup?: { code: string; label: string };
  viewerTitle?: string;
  galleryCaption?: string;
  previewGroup?: string;
  /** Extra instruction shown to the assignee (S11). */
  instruction?: string;
}

const CAPTURE: LocationPolicyConfig = { required: true };
const OFFICE: LocationPolicyConfig = { required: false };

export const TASK_DEFINITION_MAP: Readonly<Record<string, DefinitionMapping>> = {
  'CHK-01': { evidenceType: 'location', eligibleRoles: ['assigned_field_user'], quantityRule: 'fixed', requiredBefore: 'field_submission', correctionPolicy: 'retake_any_time', location: CAPTURE, handoffGroup: 'other', evidenceSection: 'attendance', previewGroup: 'Arrival • location check' },
  'ARR-01': { evidenceType: 'selfie', eligibleRoles: ['installer'], quantityRule: 'per_installer', requiredBefore: 'field_submission', correctionPolicy: 'retake_current_stage', cameraDefault: 'front', timeSensitive: true, location: CAPTURE, handoffGroup: 'installation_stages', evidenceSection: 'attendance', assignmentGroup: 'stage_photos', checklistGroup: { code: 'start', label: 'Start • letterbox' }, viewerTitle: 'Start • property', galleryCaption: 'Installer at property', previewGroup: 'Arrival • property and installer' },
  'ARR-02': { evidenceType: 'photo', eligibleRoles: ['installer', 'technician'], quantityRule: 'fixed', requiredBefore: 'field_submission', correctionPolicy: 'retake_any_time', cameraDefault: 'rear', location: CAPTURE, handoffGroup: 'other', evidenceSection: 'none', assignmentGroup: 'stage_photos', checklistGroup: { code: 'front', label: 'Front of property' }, viewerTitle: 'Site overview', galleryCaption: 'Property overview', previewGroup: 'Arrival • property and installer' },
  'ARR-03': { evidenceType: 'photo', eligibleRoles: ['installer', 'electrician'], requiresAccreditation: true, quantityRule: 'per_required_board', requiredBefore: 'field_submission', correctionPolicy: 'retake_any_time', cameraDefault: 'rear', location: CAPTURE, handoffGroup: 'other', assignmentGroup: 'electrical', checklistGroup: { code: 'switchboard', label: 'Switchboard' }, previewGroup: 'Baseline • switchboard and meter' },
  'ARR-04': { evidenceType: 'photo', eligibleRoles: ['installer', 'electrician'], requiresAccreditation: true, quantityRule: 'fixed', requiredBefore: 'field_submission', correctionPolicy: 'retake_any_time', cameraDefault: 'rear', allowSharedEnclosure: true, location: CAPTURE, handoffGroup: 'other', condition: { key: 'meter_box_separate', notRequiredReason: 'The meter shares the switchboard enclosure.' }, assignmentGroup: 'electrical', previewGroup: 'Baseline • switchboard and meter' },
  'PV-01': { evidenceType: 'label_photo', eligibleRoles: ['installer', 'technician'], quantityRule: 'per_model', quantityCategory: 'panel', requiredBefore: 'field_submission', correctionPolicy: 'retake_current_stage', cameraDefault: 'rear', checks: [{ code: 'label_readable', required: true }], location: CAPTURE, handoffGroup: 'other', evidenceSection: 'equipment', assignmentGroup: 'panel_inverter', checklistGroup: { code: 'panel_label', label: 'Back panel label' }, previewGroup: 'Equipment • panels' },
  'PV-04': { evidenceType: 'serial_scan', eligibleRoles: ['technician', 'installer'], quantityRule: 'per_unit', quantityCategory: 'panel', requiredBefore: 'field_submission', correctionPolicy: 'serial_correction', cameraDefault: 'rear', acceptsBarcode: true, checks: [{ code: 'serial_unique_in_model', required: true }], location: CAPTURE, handoffGroup: 'panel_serials', evidenceSection: 'equipment', assignmentGroup: 'panel_inverter', checklistGroup: { code: 'pv_serials', label: 'PV serials' }, previewGroup: 'Equipment • panels' },
  'MID-01': { evidenceType: 'selfie', eligibleRoles: ['installer'], quantityRule: 'per_installer', requiredBefore: 'field_submission', correctionPolicy: 'escalate_historic', cameraDefault: 'front', timeSensitive: true, location: CAPTURE, handoffGroup: 'installation_stages', evidenceSection: 'attendance', assignmentGroup: 'stage_photos', checklistGroup: { code: 'mid_stage', label: 'Mid-stage • rails' }, viewerTitle: 'Mid-stage • rails', galleryCaption: 'Installer with rails', previewGroup: 'Installation • mid-stage' },
  'INV-01': { evidenceType: 'label_photo', eligibleRoles: ['installer', 'technician'], quantityRule: 'per_inverter', quantityCategory: 'inverter', requiredBefore: 'field_submission', correctionPolicy: 'serial_correction', cameraDefault: 'rear', acceptsBarcode: true, checks: [{ code: 'serial_exact_match', required: true }, { code: 'label_readable', required: true }], location: CAPTURE, handoffGroup: 'inverter_serials', evidenceSection: 'equipment', assignmentGroup: 'panel_inverter', checklistGroup: { code: 'inverter', label: 'Inverter label and serial' }, previewGroup: 'Equipment • inverter' },
  'BAT-01': { evidenceType: 'label_photo', eligibleRoles: ['installer'], quantityRule: 'per_system', quantityCategory: 'battery', requiredBefore: 'field_submission', correctionPolicy: 'review_only', cameraDefault: 'rear', checks: [{ code: 'label_readable', required: true }], location: CAPTURE, handoffGroup: 'battery_modules', evidenceSection: 'equipment', assignmentGroup: 'battery_serials', previewGroup: 'Storage • battery' },
  'BAT-02': { evidenceType: 'label_photo', eligibleRoles: ['technician', 'installer'], quantityRule: 'per_module', quantityCategory: 'battery', requiredBefore: 'field_submission', correctionPolicy: 'escalate_historic', cameraDefault: 'rear', checks: [{ code: 'label_readable', required: true }], location: CAPTURE, handoffGroup: 'battery_modules', evidenceSection: 'equipment', assignmentGroup: 'battery_serials', previewGroup: 'Storage • battery' },
  'BAT-03': {
    evidenceType: 'serial_scan',
    eligibleRoles: ['technician', 'installer'],
    quantityRule: 'per_module',
    quantityCategory: 'battery',
    requiredBefore: 'field_submission',
    correctionPolicy: 'serial_correction',
    cameraDefault: 'rear',
    acceptsBarcode: true,
    checks: [{ code: 'serial_exact_match', required: true }],
    location: { required: true, radiusMetres: 50, maxAccuracyMetres: 20 },
    handoffGroup: 'battery_modules',
    evidenceSection: 'equipment',
    assignmentGroup: 'battery_serials',
    checklistGroup: { code: 'battery_serials', label: 'Battery serials' },
    previewGroup: 'Storage • battery',
    instruction: 'Scan every module label while the serial is visible.',
  },
  'BAT-04': { evidenceType: 'photo', eligibleRoles: ['installer'], requiresAccreditation: true, quantityRule: 'fixed', requiredBefore: 'field_submission', correctionPolicy: 'review_only', cameraDefault: 'rear', location: CAPTURE, handoffGroup: 'other', evidenceSection: 'equipment', assignmentGroup: 'battery_serials', checklistGroup: { code: 'battery_hazard', label: 'Battery hazard labels' }, previewGroup: 'Storage • battery' },
  'END-01': { evidenceType: 'photo', eligibleRoles: ['installer', 'technician'], quantityRule: 'per_component', requiredBefore: 'field_submission', correctionPolicy: 'retake_current_stage', cameraDefault: 'rear', location: CAPTURE, handoffGroup: 'other', evidenceSection: 'equipment', assignmentGroup: 'stage_photos', checklistGroup: { code: 'completion', label: 'Completion evidence' }, previewGroup: 'Completion • system' },
  'END-02': { evidenceType: 'selfie', eligibleRoles: ['installer'], quantityRule: 'per_installer', requiredBefore: 'field_submission', correctionPolicy: 'escalate_historic', cameraDefault: 'front', timeSensitive: true, location: CAPTURE, handoffGroup: 'installation_stages', evidenceSection: 'attendance', assignmentGroup: 'stage_photos', checklistGroup: { code: 'completion', label: 'Completion evidence' }, viewerTitle: 'Completion • system', galleryCaption: 'Completion selfie', previewGroup: 'Completion • system' },
  'SYNC-01': { evidenceType: 'checklist', eligibleRoles: ['field_lead'], quantityRule: 'fixed', requiredBefore: 'field_submission', correctionPolicy: 'retake_any_time', location: OFFICE, previewGroup: 'Field handoff' },
  'REV-01': { evidenceType: 'review', eligibleRoles: ['assigned_field_user', 'reviewer'], quantityRule: 'fixed', minCount: 0, requiredBefore: 'office_approval', correctionPolicy: 'escalate_historic', location: OFFICE, condition: { key: 'returned_item', notRequiredReason: 'No item has been returned for correction.' }, previewGroup: 'Corrections' },
  'SIG-01': { evidenceType: 'signature', eligibleRoles: ['installer'], quantityRule: 'per_signatory', requiredBefore: 'office_approval', correctionPolicy: 'reissue', location: OFFICE, assignmentGroup: 'installer_declaration', previewGroup: 'Signatures' },
  'SIG-02': { evidenceType: 'signature', eligibleRoles: ['designer'], quantityRule: 'per_signatory', requiredBefore: 'office_approval', correctionPolicy: 'reissue', location: OFFICE, assignmentGroup: 'design_signoff', previewGroup: 'Signatures' },
  'SIG-03': { evidenceType: 'signature', eligibleRoles: ['electrician'], quantityRule: 'per_signatory', requiredBefore: 'office_approval', correctionPolicy: 'reissue', location: OFFICE, assignmentGroup: 'electrical_declaration', previewGroup: 'Signatures' },
  'SIG-04': { evidenceType: 'signature', eligibleRoles: ['customer'], quantityRule: 'per_signatory', requiredBefore: 'office_approval', correctionPolicy: 'reissue', location: OFFICE, previewGroup: 'Signatures' },
  'DOC-01': { evidenceType: 'document', eligibleRoles: ['electrician', 'company_user'], requiresAccreditation: true, quantityRule: 'fixed', requiredBefore: 'office_approval', correctionPolicy: 'replace_document', location: OFFICE, condition: { key: 'coes_required', notRequiredReason: 'A certificate of electrical safety is not required for this job.' }, previewGroup: 'Documents' },
  'DOC-02': { evidenceType: 'document', eligibleRoles: ['company_user'], quantityRule: 'fixed', requiredBefore: 'office_approval', correctionPolicy: 'replace_document', location: OFFICE, condition: { key: 'documents_configured', notRequiredReason: 'No STC form or other attachments are configured for this job.' }, previewGroup: 'Documents' },
  'REV-02': { evidenceType: 'review', eligibleRoles: ['reviewer'], requiresAccreditation: true, quantityRule: 'fixed', requiredBefore: 'final_export', correctionPolicy: 'review_only', location: OFFICE, previewGroup: 'Office review' },
  'EXP-01': { evidenceType: 'document', eligibleRoles: ['company_user'], quantityRule: 'fixed', requiredBefore: 'final_export', correctionPolicy: 'review_only', location: OFFICE, previewGroup: 'Export' },
};

/** C07 assignment groups: what the dispatcher assigns to one person, with default due times. */
export interface AssignmentGroupSeed {
  code: string;
  label: string;
  shortLabel: string;
  kind: 'field' | 'declaration';
  fixedJobRole: JobRole | null;
  defaultDueTime: string | null;
  /** Only in these checklists. */
  jobTypes: JobType[];
}

export const ASSIGNMENT_GROUP_SEEDS: readonly AssignmentGroupSeed[] = [
  { code: 'stage_photos', label: 'Start, mid and end selfies', shortLabel: 'Stage photos', kind: 'field', fixedJobRole: 'installer', defaultDueTime: '15:00', jobTypes: ['PV', 'PVB'] },
  { code: 'panel_inverter', label: 'Panel and inverter labels', shortLabel: 'PV and inverter scans', kind: 'field', fixedJobRole: null, defaultDueTime: '14:00', jobTypes: ['PV', 'PVB'] },
  { code: 'battery_serials', label: 'Battery module serials', shortLabel: 'Battery serials', kind: 'field', fixedJobRole: null, defaultDueTime: '15:00', jobTypes: ['PVB'] },
  { code: 'electrical', label: 'Switchboard and meter', shortLabel: 'Electrical checks', kind: 'field', fixedJobRole: 'electrician', defaultDueTime: '16:00', jobTypes: ['PV', 'PVB'] },
  { code: 'installer_declaration', label: 'Installer declaration', shortLabel: 'Installer sign-off', kind: 'declaration', fixedJobRole: 'installer', defaultDueTime: '16:00', jobTypes: ['PV', 'PVB'] },
  { code: 'design_signoff', label: 'Design sign-off', shortLabel: 'Design sign-off', kind: 'declaration', fixedJobRole: 'designer', defaultDueTime: '16:00', jobTypes: ['PV', 'PVB'] },
  { code: 'electrical_declaration', label: 'Electrical declaration', shortLabel: 'Electrical sign-off', kind: 'declaration', fixedJobRole: 'electrician', defaultDueTime: '16:00', jobTypes: ['PV', 'PVB'] },
];

export interface ChecklistTemplateSeed {
  code: string;
  name: string;
  description: string;
  jobType: JobType;
}

export const CHECKLIST_TEMPLATE_SEEDS: readonly ChecklistTemplateSeed[] = [
  { code: 'pv-installation', name: 'PV installation', description: 'Solar PV installation checklist (panels and inverter).', jobType: 'PV' },
  { code: 'solar-and-storage', name: 'Solar and storage', description: 'Solar PV with linked battery storage.', jobType: 'PVB' },
];

export const CHECKLIST_CHANGE_NOTE = 'Initial checklist built from the BRD task matrix.';
/** Publication instant of the seeded version 1 (start of the pilot year, AEDT). */
export const CHECKLIST_EFFECTIVE_FROM = new Date('2026-01-01T00:00:00+11:00');

/** Whether a matrix row applies to a job type, and whether it is conditional there. */
export function matrixApplicability(row: TaskMatrixRow, jobType: JobType): 'required' | 'conditional' | null {
  const v = jobType === 'PV' ? row.pv : row.pvb;
  if (v === 'Yes') return 'required';
  if (v === 'Conditional') return 'conditional';
  return null;
}

/** Codes listed in a matrix "Prerequisite" cell (e.g. "SIG-01 to SIG-03", "ARR-01 and actual racking stage"). */
export function prerequisiteCodes(cell: string): string[] {
  const range = /^([A-Z]{2,4})-(\d{2}) to \1-(\d{2})/.exec(cell);
  if (range) {
    const out: string[] = [];
    for (let n = Number(range[2]); n <= Number(range[3]); n++) out.push(`${range[1]}-${String(n).padStart(2, '0')}`);
    return out;
  }
  return Array.from(cell.matchAll(/\b[A-Z]{2,4}-\d{2}\b/g), (m) => m[0]);
}

/** The definitions of one checklist, in matrix order. */
export function checklistRows(jobType: JobType): TaskMatrixRow[] {
  return TASK_MATRIX.filter((row) => matrixApplicability(row, jobType) !== null);
}

export async function seedTaskLibrary(tx: Tx): Promise<void> {
  for (const row of TASK_MATRIX) {
    if (!TASK_DEFINITION_MAP[row.code]) throw new Error(`Task matrix code ${row.code} has no schema mapping`);
  }
  await tx
    .insert(taskLibraryItems)
    .values(TASK_MATRIX.map((row) => ({ code: row.code })))
    .onConflictDoNothing({ target: taskLibraryItems.code });
  const libraryRows = await tx.select({ id: taskLibraryItems.id, code: taskLibraryItems.code, firstPublishedAt: taskLibraryItems.firstPublishedAt }).from(taskLibraryItems);
  const library = new Map(libraryRows.map((l) => [l.code, l]));

  for (const tpl of CHECKLIST_TEMPLATE_SEEDS) {
    let [template] = await tx.select({ id: taskTemplates.id }).from(taskTemplates).where(eq(taskTemplates.code, tpl.code)).limit(1);
    if (!template) {
      // One active template per job type (task_templates_job_type_uq): another active template means the
      // platform already manages this job type's checklist, so the seed leaves it alone.
      const [active] = await tx
        .select({ id: taskTemplates.id })
        .from(taskTemplates)
        .where(and(eq(taskTemplates.jobType, tpl.jobType), eq(taskTemplates.status, 'active')))
        .limit(1);
      if (active) continue;
      [template] = await tx.insert(taskTemplates).values({ code: tpl.code, name: tpl.name, description: tpl.description, jobType: tpl.jobType }).returning({ id: taskTemplates.id });
    }
    const [anyVersion] = await tx.select({ id: templateVersions.id }).from(templateVersions).where(eq(templateVersions.templateId, template.id)).limit(1);
    if (anyVersion) continue;

    const [version] = await tx
      .insert(templateVersions)
      .values({ templateId: template.id, versionNo: 1, status: 'draft', changeNote: CHECKLIST_CHANGE_NOTE, validationStatus: 'passed', validatedAt: new Date(), previewDefaults: { panels: 22, inverters: 1, batteryModules: tpl.jobType === 'PVB' ? 6 : 0, installers: 1 } })
      .returning({ id: templateVersions.id });

    const groups = ASSIGNMENT_GROUP_SEEDS.filter((g) => g.jobTypes.includes(tpl.jobType));
    await tx.insert(taskAssignmentGroups).values(
      groups.map((g, i) => ({
        templateVersionId: version.id,
        code: g.code,
        label: g.label,
        shortLabel: g.shortLabel,
        kind: g.kind,
        displayOrder: i + 1,
        jobTypes: [tpl.jobType],
        fixedJobRole: g.fixedJobRole,
        defaultDueTime: g.defaultDueTime,
      })),
    );
    const groupCodes = new Set(groups.map((g) => g.code));

    const rows = checklistRows(tpl.jobType);
    const inserted = await tx
      .insert(taskDefinitions)
      .values(
        rows.map((row, i) => {
          const m = TASK_DEFINITION_MAP[row.code];
          const applicability = matrixApplicability(row, tpl.jobType)!;
          const instructions = [m.instruction, `Evidence: ${row.evidence}.`, `If missing or returned: ${row.ifMissing}.`].filter(Boolean).join(' ');
          return {
            templateVersionId: version.id,
            libraryItemId: library.get(row.code)!.id,
            code: row.code,
            label: row.task,
            instructions,
            displayOrder: i + 1,
            stage: STAGE_MAP[row.stage],
            stageLabel: row.stage,
            jobTypes: [tpl.jobType],
            applicability,
            conditionKey: applicability === 'conditional' ? m.condition!.key : null,
            notRequiredReason: applicability === 'conditional' ? m.condition!.notRequiredReason : null,
            evidenceType: m.evidenceType,
            cameraDefault: m.cameraDefault ?? null,
            eligibleRoles: m.eligibleRoles,
            requiresAccreditation: m.requiresAccreditation ?? false,
            quantityRule: m.quantityRule,
            quantityCategory: m.quantityCategory ?? null,
            minCount: m.minCount ?? 1,
            requiredBefore: m.requiredBefore,
            locationPolicy: m.location ?? OFFICE,
            correctionPolicy: m.correctionPolicy,
            timeSensitive: m.timeSensitive ?? false,
            allowSharedEnclosure: m.allowSharedEnclosure ?? false,
            acceptsBarcode: m.acceptsBarcode ?? false,
            checks: m.checks ?? [],
            checklistGroupCode: m.checklistGroup?.code ?? null,
            checklistGroupLabel: m.checklistGroup?.label ?? null,
            assignmentGroupCode: m.assignmentGroup && groupCodes.has(m.assignmentGroup) ? m.assignmentGroup : null,
            handoffGroup: m.handoffGroup ?? 'none',
            evidenceSection: m.evidenceSection ?? 'none',
            viewerTitle: m.viewerTitle ?? null,
            galleryCaption: m.galleryCaption ?? null,
            previewGroup: m.previewGroup ?? null,
            reviewScreens: row.reviewScreens,
          };
        }),
      )
      .returning({ id: taskDefinitions.id, code: taskDefinitions.code });
    const idByCode = new Map(inserted.map((d) => [d.code, d.id]));

    const deps: Array<{ definitionId: string; dependsOnId: string; templateVersionId: string }> = [];
    for (const row of rows) {
      for (const code of prerequisiteCodes(row.prerequisite)) {
        const dependsOnId = idByCode.get(code);
        if (dependsOnId && code !== row.code) deps.push({ definitionId: idByCode.get(row.code)!, dependsOnId, templateVersionId: version.id });
      }
    }
    if (deps.length) await tx.insert(taskDependencies).values(deps);

    // Lifecycle: draft → in_review → scheduled → published (the guard rejects any shortcut).
    const now = new Date();
    await tx.update(templateVersions).set({ status: 'in_review', submissionNo: 1, submittedAt: now }).where(eq(templateVersions.id, version.id));
    await tx.update(templateVersions).set({ status: 'scheduled', approvedAt: now, effectiveFrom: CHECKLIST_EFFECTIVE_FROM }).where(eq(templateVersions.id, version.id));
    await tx.update(templateVersions).set({ status: 'published', publishedAt: now }).where(eq(templateVersions.id, version.id));
    await tx.update(taskTemplates).set({ currentPublishedVersionId: version.id }).where(eq(taskTemplates.id, template.id));

    for (const row of rows) {
      const item = library.get(row.code)!;
      if (item.firstPublishedAt) continue;
      await tx.update(taskLibraryItems).set({ firstPublishedAt: now, firstPublishedVersionId: version.id }).where(eq(taskLibraryItems.id, item.id));
      item.firstPublishedAt = now;
    }
  }
}
