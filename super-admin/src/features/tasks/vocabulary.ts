/**
 * Display labels and option lists for the task library (S11–S13). Values are the backend enums
 * (backend/src/database/schema/master.ts); labels match backend/src/modules/checklists/checklist-vocabulary.ts.
 */
import {
  Battery,
  Camera,
  CircleCheck,
  ClipboardCheck,
  FileText,
  Images,
  MapPin,
  ScanLine,
  Signature,
  UserCheck,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { PermissionCode } from '@solara/api-client';

export const TEMPLATE_READ: PermissionCode[] = ['platform.templates.read', 'platform.templates.manage', 'platform.templates.publish'];
export const TEMPLATE_MANAGE: PermissionCode = 'platform.templates.manage';
export const TEMPLATE_PUBLISH: PermissionCode = 'platform.templates.publish';

export interface Option {
  value: string;
  label: string;
}

const options = (labels: Record<string, string>): Option[] => Object.entries(labels).map(([value, label]) => ({ value, label }));

export const STAGE_LABELS: Record<string, string> = {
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
export const STAGE_OPTIONS = options(STAGE_LABELS);

export const JOB_TYPE_OPTIONS: Array<Option & { jobTypes: string[] }> = [
  { value: 'PV', label: 'PV', jobTypes: ['PV'] },
  { value: 'PVB', label: 'PV + battery', jobTypes: ['PVB'] },
  { value: 'PV,PVB', label: 'PV and PV + battery', jobTypes: ['PV', 'PVB'] },
];
export const jobTypeLabel = (jobType: string) => (jobType === 'PVB' ? 'PV + battery' : 'PV');

export const ROLE_LABELS: Record<string, string> = {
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
export const ROLE_OPTIONS = options(ROLE_LABELS);

export const EVIDENCE_LABELS: Record<string, string> = {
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
export const EVIDENCE_OPTIONS = options(EVIDENCE_LABELS);
/** Evidence captured on site with a GPS fix (site radius and accuracy apply). */
export const LOCATION_EVIDENCE = new Set(['photo', 'selfie', 'serial_scan', 'label_photo', 'location']);

export const QUANTITY_RULE_LABELS: Record<string, string> = {
  fixed: 'Fixed minimum',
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
export const QUANTITY_RULE_OPTIONS = options(QUANTITY_RULE_LABELS);
/** Rules counted per item of an equipment category. */
export const CATEGORY_RULES = new Set(['per_unit', 'per_model', 'per_serial_unit', 'per_module', 'per_system']);

export const CATEGORY_LABELS: Record<string, string> = { panel: 'Panels', inverter: 'Inverters', battery: 'Battery' };
export const CATEGORY_OPTIONS = options(CATEGORY_LABELS);

export const REQUIRED_BEFORE_OPTIONS = options({ field_submission: 'Field submission', office_approval: 'Office approval', final_export: 'Final export' });

export const CORRECTION_POLICY_LABELS: Record<string, string> = {
  retake_any_time: 'Retake at any time',
  retake_current_stage: 'Retake only while the stage is underway',
  serial_correction: 'Keep original image and require reason',
  escalate_historic: 'No retake — escalate to compliance review',
  reissue: 'Reissue after a material revision',
  replace_document: 'Replace document and keep previous versions',
  review_only: 'Office review decision only',
};
export const CORRECTION_POLICY_OPTIONS = options(CORRECTION_POLICY_LABELS);

export const CHECK_LABELS: Record<string, string> = {
  serial_exact_match: 'Exact serial match',
  serial_unique_in_model: 'Unique within model scope',
  label_readable: 'Readable label',
};
export const CHECK_OPTIONS = options(CHECK_LABELS);

export const APPLICABILITY_OPTIONS = options({ required: 'Always required', conditional: 'When separately required' });

/** Preview icons named by the backend (definition.previewIcon or its default). */
export const PREVIEW_ICONS: Record<string, LucideIcon> = {
  camera: Camera,
  scan: ScanLine,
  zap: Zap,
  battery: Battery,
  images: Images,
  'user-check': UserCheck,
  signature: Signature,
  'file-text': FileText,
  'map-pin': MapPin,
  'clipboard-check': ClipboardCheck,
  'circle-check': CircleCheck,
};
export const previewIcon = (name: string | null | undefined): LucideIcon => (name && PREVIEW_ICONS[name]) || ClipboardCheck;

/** Singular/plural unit for the S12 example panel ("Example • 6 modules"). */
export function exampleUnit(rule: string, category: string | null, evidence: string, n: number): string {
  const one = n === 1;
  switch (rule) {
    case 'per_module':
      return one ? 'module' : 'modules';
    case 'per_system':
      return one ? 'battery system' : 'battery systems';
    case 'per_inverter':
      return one ? 'inverter' : 'inverters';
    case 'per_installer':
      return one ? 'installer' : 'installers';
    case 'per_signatory':
      return one ? 'signer' : 'signers';
    case 'per_required_board':
      return one ? 'board' : 'boards';
    case 'per_model':
      return one ? 'model' : 'models';
    case 'per_unit':
    case 'per_serial_unit':
      if (category === 'panel') return one ? 'panel' : 'panels';
      if (category === 'inverter') return one ? 'inverter' : 'inverters';
      if (category === 'battery') return one ? 'module' : 'modules';
      return one ? 'unit' : 'units';
    default:
      if (evidence === 'serial_scan') return one ? 'scan' : 'scans';
      if (evidence === 'signature') return one ? 'signer' : 'signers';
      if (evidence === 'document') return one ? 'document' : 'documents';
      return one ? 'photo' : 'photos';
  }
}

/** Sample count a rule uses for the S12 example (the version's preview sample). */
export function exampleCount(
  rule: string,
  category: string | null,
  minCount: number,
  sample: { panels: number; inverters: number; batteryModules: number; installers: number },
): number {
  switch (rule) {
    case 'fixed':
      return Math.max(minCount, 1);
    case 'per_module':
      return Math.max(sample.batteryModules, 1);
    case 'per_system':
      return 1;
    case 'per_inverter':
      return Math.max(sample.inverters, 1);
    case 'per_installer':
      return Math.max(sample.installers, minCount, 1);
    case 'per_unit':
    case 'per_serial_unit':
      if (category === 'panel') return sample.panels;
      if (category === 'inverter') return sample.inverters;
      if (category === 'battery') return Math.max(sample.batteryModules, 1);
      return Math.max(minCount, 1);
    default:
      return Math.max(minCount, 1);
  }
}
