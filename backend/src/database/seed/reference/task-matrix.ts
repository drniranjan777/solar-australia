/**
 * The task matrix of docs/reference/Task_matrix.csv, embedded so the reference seed runs in deployments that
 * do not ship the docs folder. `task-matrix.spec.ts` fails when this copy and the CSV drift apart.
 */

export type MatrixApplicability = 'Yes' | 'No' | 'Conditional';

/** One CSV row, column for column. */
export interface TaskMatrixRow {
  code: string;
  stage: string;
  task: string;
  pv: MatrixApplicability;
  pvb: MatrixApplicability;
  eligibleAssignee: string;
  quantity: string;
  evidence: string;
  prerequisite: string;
  ifMissing: string;
  reviewScreens: string;
}

const r = (...c: string[]): TaskMatrixRow => ({
  code: c[0],
  stage: c[1],
  task: c[2],
  pv: c[3] as MatrixApplicability,
  pvb: c[4] as MatrixApplicability,
  eligibleAssignee: c[5],
  quantity: c[6],
  evidence: c[7],
  prerequisite: c[8],
  ifMissing: c[9],
  reviewScreens: c[10],
});

export const TASK_MATRIX: readonly TaskMatrixRow[] = [
  r('CHK-01', 'Arrival', 'Confirm location', 'Yes', 'Yes', 'Assigned field user', 'Each arrival', 'Site pin, device fix, accuracy, distance and local time', 'Active assignment and pin', 'Retry GPS or request site review', 'M06 M09'),
  r('ARR-01', 'Arrival', 'Installer at property', 'Yes', 'Yes', 'Installer', 'Each required installer', 'In-app selfie with property identifier', 'CHK-01', 'Retake at actual start only. Otherwise hold for review', 'M27 M45'),
  r('ARR-02', 'Arrival', 'Site overview', 'Yes', 'Yes', 'Installer or technician', 'One property view', 'In-app site photo', 'CHK-01', 'Check readability and site match', 'M07 M08 C39'),
  r('ARR-03', 'Baseline', 'Existing switchboard', 'Yes', 'Yes', 'Authorised installer or electrician', 'One per required board', 'Original photo', 'CHK-01', 'Check correct equipment before continuing', 'M05 M36'),
  r('ARR-04', 'Baseline', 'Meter box', 'Conditional', 'Conditional', 'Authorised installer or electrician', 'When separately required', 'Photo or authorised shared enclosure reference', 'CHK-01', 'Record reason for non-applicability', 'M36'),
  r('PV-01', 'Equipment', 'Panel rating label', 'Yes', 'Yes', 'Installer or technician', 'Each distinct model as configured', 'Readable rear label', 'Confirmed panel model', 'Check while accessible or flag original for review', 'M34 C12'),
  r('PV-04', 'Equipment', 'Panel serials', 'Yes', 'Yes', 'Technician or installer', 'One per installed panel', 'Barcode or QR and photo', 'Matching equipment line', 'Reject duplicate in model scope. Check source label', 'M34 M49 M55'),
  r('MID-01', 'Installation', 'Installer with rails', 'Yes', 'Yes', 'Installer', 'Each required installer at the actual stage', 'In-app selfie with rails in place', 'ARR-01 and actual racking stage', 'No later reconstruction. Escalate missing contemporaneous image', 'M28 M46 M30'),
  r('INV-01', 'Equipment', 'Inverter label and serial', 'Yes', 'Yes', 'Installer or technician', 'One per inverter', 'Label photo, model and serial', 'Matching equipment line', 'Match serial and label on original', 'M50 C11'),
  r('BAT-01', 'Storage', 'Battery model and configuration', 'No', 'Yes', 'Installer', 'Each system', 'Model label and configured operating details', 'Confirmed storage line', 'Review against product and actual configuration', 'C05 C11'),
  r('BAT-02', 'Storage', 'Module labels', 'No', 'Yes', 'Technician or installer', 'Each applicable unit', 'Original module label image', 'BAT-01', 'Restore synced original or request valid correction', 'S12 C14'),
  r('BAT-03', 'Storage', 'Battery serials', 'No', 'Yes', 'Technician or installer', 'One per module in sample configuration', 'Scan linked to label image', 'BAT-02', 'Six expected and five found leaves one alert. Retain attempt 01', 'M10 M11 M12 M14 M15 M16'),
  r('BAT-04', 'Storage', 'Hazard and safety labels', 'No', 'Yes', 'Authorised installer', 'Per applicable checklist', 'Legible label photos', 'Installed battery', 'Assess missing or unreadable evidence', 'C12 M05'),
  r('END-01', 'Completion', 'Installed components', 'Yes', 'Yes', 'Installer or technician', 'Array, each inverter and battery where applicable', 'Installed views', 'Actual completed equipment installation', 'Verify coverage and flag missing components', 'C13 C41 C42'),
  r('END-02', 'Completion', 'Completion selfie', 'Yes', 'Yes', 'Installer', 'Each required installer', 'Original photo at the actual permitted completion stage', 'Actual completion and applicable safety requirements', 'Do not energise for a photo or backdate a record', 'M29 M47 M30'),
  r('SYNC-01', 'Field handoff', 'Check field evidence', 'Yes', 'Yes', 'Assigned field lead', 'Every required capture', 'All assets acknowledged and counts reconciled', 'Applicable capture tasks', 'Retry queue. Preserve the original time and location', 'M13 M31 M51 M56'),
  r('REV-01', 'Correction', 'Resolve a returned item', 'Conditional', 'Conditional', 'Assigned field user and reviewer', 'One new attempt per returned task', 'Linked original, reason, new submission and review decision', 'Reviewer issue', 'Escalate a missing historic record. Reopen affected declarations', 'C15 C40 M15 M16 M35 C44 C45'),
  r('SIG-01', 'Signatures', 'Installer declaration', 'Yes', 'Yes', 'Installer', 'Per required signatory', 'Signature, consent, time and document version', 'Current declaration ready', 'Reissue after material revision', 'M17 M18'),
  r('SIG-02', 'Signatures', 'Designer declaration', 'Yes', 'Yes', 'Designer', 'Per required signatory', 'Reviewed design and signature', 'Confirmed design version', 'Request correction or reissue', 'M25 M44'),
  r('SIG-03', 'Signatures', 'Electrical declaration', 'Yes', 'Yes', 'Electrician', 'Per required signatory', 'Electrical review and signature', 'Applicable work checked', 'Request change or reissue', 'M36 M53'),
  r('SIG-04', 'Signatures', 'Customer declaration', 'Yes', 'Yes', 'Customer or approved representative', 'Per applicable owner requirement', 'Private device handover or single-use link', 'SIG-01 to SIG-03 unless documented approved exception', 'Revoke stale links. Handle decline or correction privately', 'C16 C43 M19 M20 M21 M37 M39 M54'),
  r('DOC-01', 'Documents', 'Review external COES', 'Conditional', 'Conditional', 'Electrician or authorised company user', 'Where required by approved checklist', 'Issued document, certificate reference and date', 'External issuance', 'Request valid file and retain previous versions', 'M52 C17 C34'),
  r('DOC-02', 'Documents', 'Review STC form and other attachments', 'Conditional', 'Conditional', 'Authorised company user', 'As configured', 'Current default versions and review status', 'Applicable documents received', 'Return incorrect file and preserve history', 'C17'),
  r('REV-02', 'Office review', 'Approve evidence pack', 'Yes', 'Yes', 'Authorised reviewer', 'One current job version', 'Reviewer identity, decision, time and audit trail', 'Evidence, signatures, documents, product validity and estimate verified', 'Return specific item and protect accepted work', 'C18 C44 C45'),
  r('EXP-01', 'Export', 'Generate versioned pack', 'Yes', 'Yes', 'Authorised company user', 'Per approved version', 'Report, audit event and payment reference if applicable', 'REV-02 and confirmed payment or entitlement', 'Retry against same event. Block duplicate charging', 'C19 C22 C47 C23 C48'),
];

/** CSV header of Task_matrix.csv, in column order. */
export const TASK_MATRIX_HEADER = [
  'Proposed task code',
  'Stage',
  'Task',
  'PV',
  'PV + battery',
  'Eligible assignee',
  'Quantity or trigger',
  'Evidence or result',
  'Prerequisite',
  'If missing or returned',
  'Review screens',
] as const;
