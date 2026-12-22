/**
 * Display vocabulary of the task library (S11–S13, UI-08, UI-08-A): labels for the schema enums, the
 * nouns used in generated requirement pills and the preview icon keys. These are wording, not business
 * data: every requirement, quantity and rule comes from the checklist tables.
 */
import type { JobType } from '../../database/schema/_common';
import type {
  CorrectionPolicy,
  EvidenceType,
  QuantityRule,
  TaskCheckCode,
  TaskRequiredBefore,
  TaskRoleType,
  TaskStage,
  TemplateValidationCode,
  TemplateVersionStatus,
} from '../../database/schema/master';

export const STAGE_LABELS: Readonly<Record<TaskStage, string>> = {
  arrival: 'Arrival',
  baseline: 'Baseline',
  equipment: 'Equipment',
  installation: 'Installation',
  storage: 'Storage',
  completion: 'Completion',
  field_handoff: 'Field handoff',
  correction: 'Correction',
  signatures: 'Signatures',
  documents: 'Documents',
  office_review: 'Office review',
  export: 'Export',
};

/** Capture stages counted in the S11 "Stages" column (field evidence taken on site). */
export const CAPTURE_STAGES: ReadonlySet<TaskStage> = new Set(['arrival', 'baseline', 'equipment', 'installation', 'storage', 'completion']);

export const JOB_TYPE_LABELS: Readonly<Record<JobType, string>> = { PV: 'PV', PVB: 'PV + battery' };

export const ROLE_LABELS: Readonly<Record<TaskRoleType, string>> = {
  assigned_field_user: 'Any assigned field user',
  installer: 'Installer',
  technician: 'Technician',
  designer: 'Designer',
  electrician: 'Electrician',
  field_lead: 'Field lead',
  reviewer: 'Reviewer',
  company_user: 'Authorised company user',
  customer: 'Customer',
};

export const EVIDENCE_LABELS: Readonly<Record<EvidenceType, string>> = {
  photo: 'Photo',
  selfie: 'Selfie with property identifier',
  serial_scan: 'Barcode or QR + photo',
  label_photo: 'Label photo',
  location: 'Location check',
  document: 'Document upload',
  signature: 'Signature and consent',
  review: 'Review decision',
  checklist: 'Field checklist',
};

export const QUANTITY_RULE_LABELS: Readonly<Record<QuantityRule, string>> = {
  fixed: 'Fixed count',
  per_unit: 'One per unit of equipment',
  per_model: 'One per distinct model',
  per_installer: 'One per installer',
  per_inverter: 'One per inverter',
  per_system: 'One per battery system',
  per_signatory: 'One per required signatory',
  per_module: 'One per module',
  per_serial_unit: 'One per serial unit',
  per_required_board: 'One per required board',
  per_component: 'One per installed component',
};

export const REQUIRED_BEFORE_LABELS: Readonly<Record<TaskRequiredBefore, string>> = {
  field_submission: 'Field submission',
  office_approval: 'Office approval',
  final_export: 'Final export',
};

export const CORRECTION_POLICY_LABELS: Readonly<Record<CorrectionPolicy, string>> = {
  retake_any_time: 'Retake at any time',
  retake_current_stage: 'Retake only while the stage is underway',
  serial_correction: 'Keep original image and require reason',
  escalate_historic: 'No retake — escalate to compliance review',
  reissue: 'Reissue after a material revision',
  replace_document: 'Replace document and keep previous versions',
  review_only: 'Office review decision only',
};

export const CHECK_LABELS: Readonly<Record<TaskCheckCode, string>> = {
  serial_exact_match: 'Exact serial match',
  serial_unique_in_model: 'Unique within model scope',
  label_readable: 'Readable label',
};

export const STATUS_LABELS: Readonly<Record<TemplateVersionStatus, string>> = {
  draft: 'Draft',
  in_review: 'In review',
  scheduled: 'Scheduled',
  published: 'Published',
  superseded: 'Superseded',
  archived: 'Archived',
};

export const VALIDATION_CODE_LABELS: Readonly<Record<TemplateValidationCode, string>> = {
  dependency_cycle: 'Dependency cycle',
  dependency_missing: 'Missing dependency',
  dependency_job_type: 'Dependency not available for this job type',
  impossible_count: 'Impossible count',
  role_missing: 'Role missing',
  job_type_mismatch: 'Job type mismatch',
  stage_job_type: 'Stage not available for this job type',
  assignment_group_missing: 'Assignment group missing',
};

/** Singular / plural noun of a generated requirement pill ("22 scans", "1 photo", "4 signers"). */
export function requirementNoun(evidenceType: EvidenceType, acceptsBarcode: boolean, quantity: number): string {
  const one = quantity === 1;
  if (evidenceType === 'serial_scan' || acceptsBarcode) return one ? 'scan' : 'scans';
  switch (evidenceType) {
    case 'photo':
    case 'selfie':
    case 'label_photo':
      return one ? 'photo' : 'photos';
    case 'signature':
      return one ? 'signer' : 'signers';
    case 'document':
      return one ? 'document' : 'documents';
    case 'location':
      return one ? 'location check' : 'location checks';
    case 'review':
      return one ? 'decision' : 'decisions';
    case 'checklist':
      return one ? 'check' : 'checks';
    default:
      return one ? 'item' : 'items';
  }
}

/** Lucide icon key of a preview line when the definition sets none (S13 marks). */
export function defaultPreviewIcon(evidenceType: EvidenceType, quantityCategory: string | null): string {
  if (quantityCategory === 'inverter') return 'zap';
  if (quantityCategory === 'battery') return 'battery';
  switch (evidenceType) {
    case 'serial_scan':
      return 'scan';
    case 'selfie':
      return 'user-check';
    case 'signature':
      return 'signature';
    case 'document':
      return 'file-text';
    case 'location':
      return 'map-pin';
    case 'review':
      return 'clipboard-check';
    case 'checklist':
      return 'list-checks';
    default:
      return 'camera';
  }
}

/** Evidence types captured on site with a GPS fix (S12 shows "Site radius" and "GPS accuracy limit" for these). */
export const LOCATION_BEARING_EVIDENCE: ReadonlySet<EvidenceType> = new Set(['photo', 'selfie', 'serial_scan', 'label_photo', 'location']);
