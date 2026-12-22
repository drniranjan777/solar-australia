import { sql, type SQL } from 'drizzle-orm';
import { AUDIT_MODULES, AUDIT_RESULTS, AUDIT_SOURCES, type AuditModule, type AuditResult, type AuditSource } from '../../database/schema';
import { DEFAULT_TIMEZONE, timezoneOffsetMinutes } from '../../common/utils/dates';

/*
 * The core AuditService records action, entity and summary; module, result, source and reference are
 * optional columns that most writers leave empty. The activity logs (S18, C30) still need to group,
 * filter and label every row, so the read side derives them from the dotted action key when the
 * column is null. The same rules exist twice: as SQL (filters and sorting run in the database) and as
 * TypeScript (unit tests, CSV labels). Every value is a constant, so the generated SQL has no input.
 */

/** First segment of the action ("ledger.adjustment_requested" → "ledger") → S18/C30 module. */
export const ACTION_PREFIX_MODULES: Readonly<Record<string, AuditModule>> = {
  auth: 'security',
  security: 'security',
  session: 'security',
  platform_user: 'users',
  platform_users: 'users',
  company_admin: 'users',
  user: 'users',
  company: 'companies',
  companies: 'companies',
  subscription: 'companies',
  plan: 'plans',
  plans: 'plans',
  plan_version: 'plans',
  feature_flag: 'plans',
  stc_rule: 'stc_rules',
  stc_rules: 'stc_rules',
  rule: 'stc_rules',
  rule_version: 'stc_rules',
  product: 'equipment',
  products: 'equipment',
  catalogue: 'equipment',
  manufacturer: 'equipment',
  model_request: 'equipment',
  task_definition: 'tasks',
  task: 'tasks',
  tasks: 'tasks',
  checklist: 'checklist_templates',
  checklist_template: 'checklist_templates',
  template: 'checklist_templates',
  template_version: 'checklist_templates',
  declaration: 'checklist_templates',
  ledger: 'ledger',
  credit: 'ledger',
  credits: 'ledger',
  credit_adjustment: 'ledger',
  payment: 'payments',
  payments: 'payments',
  refund: 'payments',
  transaction: 'payments',
  reconciliation: 'payments',
  webhook: 'payments',
  communications: 'communications',
  message: 'communications',
  message_template: 'communications',
  notification_rule: 'communications',
  notification: 'notifications',
  notifications: 'notifications',
  support: 'support',
  support_access: 'support',
  support_grant: 'support',
  support_request: 'support',
  integration: 'integrations',
  integrations: 'integrations',
  settings: 'settings',
  setting: 'settings',
  platform_settings: 'settings',
  job_type: 'settings',
  report: 'reports',
  reports: 'reports',
  audit: 'reports',
  activity: 'reports',
  job: 'jobs',
  jobs: 'jobs',
  customer: 'jobs',
  site: 'jobs',
  evidence: 'field_capture',
  capture: 'field_capture',
  attempt: 'field_capture',
  upload: 'field_capture',
  serial: 'field_capture',
  field: 'field_capture',
  check_in: 'field_capture',
  issue: 'corrections',
  correction: 'corrections',
  resubmission: 'corrections',
  review: 'reviews',
  reviews: 'reviews',
  signature: 'signatures',
  signatures: 'signatures',
  signing: 'signatures',
  document: 'documents',
  documents: 'documents',
  estimate: 'estimates',
  estimates: 'estimates',
  billing: 'billing',
  invoice: 'billing',
  fee_quote: 'billing',
  export: 'exports',
  exports: 'exports',
  pack: 'exports',
  assignment: 'assignments',
  assignments: 'assignments',
  reassignment: 'assignments',
  team: 'team',
  member: 'team',
  membership: 'team',
  role: 'team',
  roles: 'team',
  credential: 'team',
  invitation: 'team',
  readiness: 'governance',
  terms: 'governance',
  baseline: 'governance',
  pilot_baseline: 'governance',
  product_data_licence: 'governance',
  governance: 'governance',
  privacy: 'governance',
  legal_hold: 'governance',
  lawful_access: 'governance',
  retention: 'governance',
  antivirus: 'documents',
  quarantine: 'documents',
  checklist_migration: 'jobs',
};

/**
 * Last segment of the action → S18 outcome, first match wins. A verb matches when it equals a word or
 * ends with "_<word>" ("mfa_reset", "invitation_resent", "sign_in_failed").
 */
export const RESULT_RULES: ReadonlyArray<readonly [AuditResult, readonly string[]]> = [
  ['failed', ['failed', 'detected', 'bounced', 'errored']],
  ['denied', ['denied', 'blocked', 'refused']],
  ['rejected', ['rejected', 'declined', 'returned']],
  ['expired', ['expired', 'lapsed']],
  ['revoked', ['revoked', 'withdrawn', 'cancelled', 'suspended', 'disabled', 'deactivated', 'locked']],
  ['closed', ['closed', 'ended', 'archived', 'retired', 'removed', 'out', 'resolved', 'completed']],
  ['published', ['published']],
  ['approved', ['approved', 'verified', 'accepted', 'activated', 'granted', 'signed', 'unlocked']],
  ['sent', ['sent', 'resent', 'issued', 'invited', 'queued', 'notified', 'delivered']],
  ['pending', ['requested', 'submitted', 'scheduled', 'awaiting']],
  ['draft', ['drafted', 'draft']],
  ['saved', ['created', 'updated', 'changed', 'saved', 'edited', 'reset', 'enrolled', 'registered', 'recorded', 'adjusted', 'added', 'renamed', 'assigned', 'reassigned', 'reordered']],
];

/** Modules of the S18 "All modules" filter (platform administration). */
export const PLATFORM_MODULE_FILTERS: readonly AuditModule[] = [
  'companies',
  'users',
  'plans',
  'stc_rules',
  'equipment',
  'tasks',
  'checklist_templates',
  'ledger',
  'payments',
  'communications',
  'notifications',
  'support',
  'integrations',
  'settings',
  'security',
  'reports',
  'governance',
];

/**
 * Tenant rows a platform reader may see in S18 (BRD p4: tenant job and evidence history stays in the
 * company's own log, C30). Rows without a tenant and support actions are always platform business.
 */
export const PLATFORM_CONCERN_MODULES: readonly AuditModule[] = ['security', 'support', 'companies', 'users', 'billing', 'ledger', 'payments', 'governance'];

/** C30 "Event type" groups → modules. "access" groups sign-in, team and support access. */
export const COMPANY_EVENT_TYPES = {
  field_capture: ['field_capture'],
  corrections: ['corrections'],
  reviews: ['reviews'],
  signatures: ['signatures'],
  documents: ['documents'],
  estimates: ['estimates'],
  billing: ['billing', 'ledger', 'payments'],
  exports: ['exports', 'reports'],
  assignments: ['assignments'],
  jobs: ['jobs'],
  access: ['security', 'team', 'support', 'users'],
  privacy: ['governance'],
} as const satisfies Record<string, readonly AuditModule[]>;
export type CompanyEventType = keyof typeof COMPANY_EVENT_TYPES;
export const COMPANY_EVENT_TYPE_KEYS = Object.keys(COMPANY_EVENT_TYPES) as CompanyEventType[];

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** Module of an action key, or null when it does not map to one. */
export function deriveModule(action: string, stored?: string | null): AuditModule | null {
  if (stored && (AUDIT_MODULES as readonly string[]).includes(stored)) return stored as AuditModule;
  if (/\.exported$/.test(action)) return 'reports';
  return ACTION_PREFIX_MODULES[action.split('.')[0] ?? ''] ?? null;
}

/** Outcome of an action key (default "processed"). */
export function deriveResult(action: string, stored?: string | null): AuditResult {
  if (stored && (AUDIT_RESULTS as readonly string[]).includes(stored)) return stored as AuditResult;
  const verb = action.replace(/^.*\./, '');
  for (const [result, words] of RESULT_RULES) {
    if (words.some((w) => verb === w || verb.endsWith(`_${w}`))) return result;
  }
  return 'processed';
}

/** Where an entry came from when the writer did not say. */
export function deriveSource(actorType: string, stored?: string | null): AuditSource | null {
  if (stored && (AUDIT_SOURCES as readonly string[]).includes(stored)) return stored as AuditSource;
  if (actorType === 'provider') return 'provider_webhook';
  if (actorType === 'system') return 'worker';
  if (actorType === 'signer') return 'signing_page';
  return null;
}

/** SQL text of the derived module of audit_logs alias `a` (constants only). */
export function moduleSqlText(alias = 'a'): string {
  const cases = Object.entries(ACTION_PREFIX_MODULES)
    .map(([prefix, module]) => `when ${quote(prefix)} then ${quote(module)}`)
    .join(' ');
  return `coalesce(${alias}.module, case when ${alias}.action like '%.exported' then 'reports' else case split_part(${alias}.action, '.', 1) ${cases} else null end end)`;
}

/** SQL text of the derived result of audit_logs alias `a`. */
export function resultSqlText(alias = 'a'): string {
  const verb = `regexp_replace(${alias}.action, '^.*[.]', '')`;
  const cases = RESULT_RULES.map(([result, words]) => `when ${verb} ~ ${quote(`(^|_)(${words.join('|')})$`)} then ${quote(result)}`).join(' ');
  return `coalesce(${alias}.result, case ${cases} else 'processed' end)`;
}

/** SQL text of the derived source of audit_logs alias `a`. */
export function sourceSqlText(alias = 'a'): string {
  return `coalesce(${alias}.source, case ${alias}.actor_type when 'provider' then 'provider_webhook' when 'system' then 'worker' when 'signer' then 'signing_page' else null end)`;
}

/** S18 visibility of a row for platform readers (see PLATFORM_CONCERN_MODULES). */
export function platformVisibleSqlText(alias = 'a'): string {
  const modules = PLATFORM_CONCERN_MODULES.map(quote).join(', ');
  return `(${alias}.company_id is null or ${alias}.actor_type = 'support' or (${alias}.job_id is null and ${moduleSqlText(alias)} in (${modules})))`;
}

export const moduleSql = (alias = 'a'): SQL => sql.raw(moduleSqlText(alias));
export const resultSql = (alias = 'a'): SQL => sql.raw(resultSqlText(alias));
export const sourceSql = (alias = 'a'): SQL => sql.raw(sourceSqlText(alias));
export const platformVisibleSql = (alias = 'a'): SQL => sql.raw(platformVisibleSqlText(alias));

/** Labels for the S18-A "Actor type" row. */
export const ACTOR_KIND_LABELS: Record<string, string> = {
  platform_user: 'Platform user',
  company_user: 'Company user',
  support: 'Solara support (approved access)',
  system: 'System service',
  provider: 'Payment provider',
  signer: 'Customer signer',
};

/** Labels for the S18-A "Source" row. */
export const SOURCE_LABELS: Record<AuditSource, string> = {
  super_admin_web: 'Super Admin web',
  company_admin_web: 'Company Admin web',
  field_app: 'Field app',
  signing_page: 'Signing page',
  api: 'API',
  worker: 'Background worker',
  provider_webhook: 'Provider webhook',
};

/** Labels for the S18 module filter and CSV. */
export const MODULE_LABELS: Record<AuditModule, string> = {
  companies: 'Companies',
  users: 'Users & access',
  plans: 'Plans & pricing',
  stc_rules: 'STC rules',
  equipment: 'Equipment',
  tasks: 'Task library',
  checklist_templates: 'Checklist templates',
  ledger: 'Usage ledger',
  payments: 'Payments',
  communications: 'Email & SMS',
  notifications: 'Notifications',
  support: 'Support access',
  integrations: 'Integrations',
  settings: 'Settings',
  security: 'Sign-in & security',
  reports: 'Reports & exports',
  jobs: 'Jobs',
  field_capture: 'Field capture',
  corrections: 'Corrections',
  reviews: 'Reviews and approvals',
  signatures: 'Signatures',
  documents: 'Documents',
  estimates: 'Estimates',
  billing: 'Billing',
  exports: 'Exports',
  assignments: 'Assignments',
  team: 'Team',
  governance: 'Governance',
};

/**
 * Label for an action without a recorded summary: "company.suspended" → "Company suspended",
 * "ledger.adjustment_requested" → "Adjustment requested".
 */
export function humaniseAction(action: string): string {
  const parts = action.split('.');
  const verb = (parts.length > 1 ? parts.slice(1).join(' ') : (parts[0] ?? '')).replace(/_/g, ' ').trim();
  const subject = parts.length > 1 ? (parts[0] ?? '').replace(/_/g, ' ') : '';
  const text = parts.length > 1 && !verb.includes(' ') ? `${subject} ${verb}` : verb;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * UTC instant of local midnight at the start of a calendar date (YYYY-MM-DD) in a time zone. Two
 * passes settle the offset across daylight-saving changes.
 */
export function localMidnightUtc(isoDate: string, timeZone = DEFAULT_TIMEZONE): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  const naive = Date.UTC(y, m - 1, d);
  let guess = new Date(naive - timezoneOffsetMinutes(new Date(naive), timeZone) * 60_000);
  guess = new Date(naive - timezoneOffsetMinutes(guess, timeZone) * 60_000);
  return guess;
}

/** [start, end) instants of a date range in a time zone; either end may be open. */
export function periodBounds(from: string | undefined, to: string | undefined, timeZone: string): { start: Date | null; end: Date | null } {
  const start = from ? localMidnightUtc(from, timeZone) : null;
  let end: Date | null = null;
  if (to) {
    const next = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)) + 1));
    end = localMidnightUtc(next.toISOString().slice(0, 10), timeZone);
  }
  return { start, end };
}
