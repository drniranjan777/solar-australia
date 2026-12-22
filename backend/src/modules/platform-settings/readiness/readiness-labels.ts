import type { ReadinessApproverRole, ReadinessGate, ReadinessItemKind } from '../../../database/schema';

/** Register vocabulary (BRD p2, p18), served to the UI by GET /platform/readiness/options. */
export const READINESS_KIND_LABELS: Record<ReadinessItemKind, string> = {
  checklist_version: 'Checklist version',
  task_matrix: 'Task matrix',
  stc_rule_version: 'STC rule version',
  calculation_tests: 'Calculation tests',
  terms_of_use: 'Terms of use',
  evidence_pack: 'Sample evidence pack',
  billing_trigger: 'Billing trigger',
  pricing_table: 'Pricing table',
  tax_policy: 'Tax policy',
  invoice_issuer: 'Invoice issuer details',
  minimum_charge: 'Minimum charge',
  refund_policy: 'Refund policy',
  credit_policy: 'Credit policy',
  payment_gateway: 'Payment gateway',
  sandbox_reconciliation: 'Sandbox reconciliation',
  location_tolerances: 'Location tolerances',
  battery_evidence: 'Battery evidence requirements',
  exception_list: 'Allowed exceptions',
  work_classification: 'Work classification',
  product_data_licence: 'Product data licence',
  pilot_baseline: 'Pilot baseline',
  service_area: 'Service area',
  client_signoff: 'Client sign-off',
  other: 'Other decision',
};

export const READINESS_GATE_LABELS: Record<ReadinessGate, string> = {
  live_use: 'Live use',
  live_payments: 'Live payments',
  first_company_activation: 'First company activation',
  rule_publication: 'STC rule publication',
  template_publication: 'Checklist publication',
  terms_publication: 'Terms of use publication',
  tax_policy: 'Tax policy',
  billing_trigger_alternatives: 'Other billing triggers',
  service_area_blocking: 'Service area blocking',
  real_product_selection: 'Real product selection',
};

export const READINESS_APPROVER_ROLE_LABELS: Record<ReadinessApproverRole, string> = {
  business_owner: 'Business owner',
  business_lead: 'Business lead',
  compliance_adviser: 'Compliance adviser',
  compliance_lead: 'Compliance lead',
  finance: 'Finance',
  operations: 'Operations',
  scheme_specialist: 'Scheme specialist',
  privacy_it: 'Privacy and IT',
};

export const READINESS_STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  pending_approval: 'Awaiting approval',
  approved: 'Approved',
  returned: 'Review again',
  withdrawn: 'Withdrawn',
  revoked: 'Revoked',
};

export const READINESS_DECISION_LABELS: Record<string, string> = {
  approved: 'Approved',
  approved_with_changes: 'Approved with changes',
  review_again: 'Review again',
};

export const READINESS_SUBJECT_LABELS: Record<string, string> = {
  template_version: 'Checklist version',
  stc_rule_version: 'STC rule version',
  stc_rule_test_run: 'STC rule test run',
  terms_document: 'Terms of use version',
  declaration_template: 'Declaration wording',
  plan_version: 'Plan version',
  product_data_licence: 'Product data licence',
  pilot_measure_baseline: 'Pilot baseline',
  platform_setting: 'Platform setting',
  payment: 'Payment',
  report_export: 'Evidence pack',
  document: 'Document',
};
