/**
 * Permission catalogue (BRD p4). Roles grant permission codes; every API route
 * declares the code it needs. Platform permissions ("platform.*") can never be
 * granted to a company role — enforced here, in the roles service and by a
 * database CHECK constraint.
 *
 * surface: where the action is performed — web portal, field app or both.
 * scopes:  "company" = any record in the tenant; "assigned" = only jobs/tasks the
 *          user is assigned to. A grant picks one of the allowed scopes.
 */
export type PermissionSurface = 'platform' | 'web' | 'app' | 'both';
export type PermissionScopeOption = 'company' | 'assigned';

export interface PermissionDef {
  code: string;
  module: string;
  label: string;
  description: string;
  surface: PermissionSurface;
  scopes: PermissionScopeOption[];
  /** High-risk actions shown with a warning in the role editor. */
  sensitive?: boolean;
}

const p = (
  code: string,
  module: string,
  label: string,
  description: string,
  surface: PermissionSurface,
  scopes: PermissionScopeOption[] = ['company'],
  sensitive = false,
): PermissionDef => ({ code, module, label, description, surface, scopes, sensitive });

export const COMPANY_PERMISSIONS: PermissionDef[] = [
  p('dashboard.read', 'Dashboard', 'View dashboard', 'See company job, review and crew summaries.', 'web'),
  p('jobs.read', 'Jobs', 'View jobs', 'Open job lists and job workspaces.', 'both', ['company', 'assigned']),
  p('jobs.create', 'Jobs', 'Create jobs', 'Start new STC jobs and save drafts.', 'web'),
  p('jobs.edit', 'Jobs', 'Edit jobs', 'Change job, site, equipment and installation details.', 'web'),
  p('jobs.assign', 'Jobs', 'Assign jobs', 'Choose the team, assign generated tasks and dispatch the job.', 'web'),
  p('jobs.cancel', 'Jobs', 'Cancel jobs', 'Cancel or archive jobs.', 'web', ['company'], true),
  p('jobs.template_migrate', 'Jobs', 'Migrate checklist versions', 'Propose or approve moving a job to a newer checklist version (a second holder or a job approver reviews it).', 'web', ['company'], true),
  p('schedule.read', 'Schedule', 'View crew schedule', 'See installer schedules and visits.', 'web'),
  p('customers.read', 'Customers', 'View customers', 'Search the customer directory.', 'web'),
  p('customers.manage', 'Customers', 'Manage customers', 'Add and edit customers and sites.', 'web'),
  p('customers.contact_details', 'Customers', 'View customer contact details', 'See customer phone numbers and email addresses on jobs and site contacts.', 'both', ['company', 'assigned']),
  p('catalogue.read', 'Equipment', 'View equipment catalogue', 'Search the published equipment catalogue.', 'both'),
  p('catalogue.request', 'Equipment', 'Request a missing model', 'Ask the platform team to add a model.', 'web'),
  p('evidence.capture', 'Evidence', 'Capture site evidence', 'Use the in-app camera, GPS and scanner for assigned tasks.', 'app', ['assigned']),
  p('evidence.correct', 'Evidence', 'Resubmit corrections', 'Respond to returned items with a new attempt.', 'app', ['assigned']),
  p('evidence.manual_serial', 'Evidence', 'Enter serials manually', 'Type a serial number when the label cannot be scanned (a reason is recorded).', 'app', ['assigned']),
  p('evidence.raise_issue', 'Evidence', 'Raise field requests', 'Ask for a site review, compliance hold, design check or declaration correction.', 'app', ['assigned']),
  p('evidence.review', 'Review', 'Review evidence', 'Accept submitted evidence items.', 'web'),
  p('evidence.return', 'Review', 'Return evidence', 'Request corrections and place holds.', 'web'),
  p('evidence.view_original', 'Review', 'View original evidence', 'Download original files and originals exports (each access is logged).', 'web', ['company', 'assigned']),
  p(
    'evidence.recover',
    'Review',
    'Authorise evidence recovery',
    'Issue a time-limited grant letting a named person upload genuine originals still held on a revoked or removed device (uploads go to restricted review).',
    'web',
    ['company'],
    true,
  ),
  p(
    'compliance.assess',
    'Review',
    'Assess compliance holds',
    'Accept authentic contemporaneous records or mark eligibility unresolved on a compliance hold, with a reason.',
    'web',
    ['company'],
    true,
  ),
  p('jobs.approve', 'Review', 'Approve jobs', 'Record the final approval of a job version.', 'web', ['company'], true),
  p('signatures.read', 'Signatures', 'View signatures', 'See declarations, signing status and signed records.', 'both', ['company', 'assigned']),
  p('signatures.request', 'Signatures', 'Request signatures', 'Send signing links and start customer handover.', 'both', ['company', 'assigned']),
  p('signatures.sign_installer', 'Signatures', 'Sign as installer', 'Sign the installer declaration (requires verified credentials).', 'app', ['assigned'], true),
  p('signatures.sign_designer', 'Signatures', 'Sign as designer', 'Sign the designer declaration (requires verified credentials).', 'both', ['assigned'], true),
  p('signatures.sign_electrician', 'Signatures', 'Sign as electrician', 'Sign the electrical declaration (requires verified credentials).', 'both', ['assigned'], true),
  p('signatures.approve_exception', 'Signatures', 'Approve signing-order exceptions', 'Let the customer sign before the professionals, with a documented reason.', 'web', ['company'], true),
  p('documents.read', 'Documents', 'View documents', 'Open job documents and certificates.', 'both', ['company', 'assigned']),
  p('documents.upload', 'Documents', 'Upload documents', 'Attach COES, STC forms and other files.', 'both', ['company', 'assigned']),
  p('documents.review', 'Documents', 'Review documents', 'Accept or return job documents and set defaults.', 'web'),
  p('estimates.read', 'Estimates', 'View STC estimates', 'See indicative certificate estimates.', 'web'),
  p('estimates.calculate', 'Estimates', 'Calculate estimates', 'Run the STC calculator and refresh job estimates.', 'web'),
  p('estimates.external_values', 'Estimates', 'Edit external estimate values', 'Record the reference rate per STC and the installation price.', 'web'),
  p('estimates.reconcile', 'Estimates', 'Reconcile estimates manually', 'Record a manually reconciled estimate with a reason for second review.', 'web', ['company'], true),
  p('reports.generate', 'Reports', 'Generate evidence packs', 'Approve and generate versioned evidence packs.', 'web', ['company'], true),
  p('reports.download', 'Reports', 'Download evidence packs', 'Download generated packs and exports.', 'web'),
  p('billing.read', 'Billing', 'View billing', 'See plan, credits and usage.', 'web'),
  p('billing.checkout', 'Billing', 'Pay for exports', 'Confirm quotes and pay service fees.', 'web', ['company'], true),
  p('billing.invoices', 'Billing', 'Download invoices', 'Download receipts and invoice copies.', 'web'),
  p('billing.credits', 'Billing', 'Buy STC credits', 'Purchase prepaid service units.', 'web', ['company'], true),
  p('team.read', 'Team', 'View team', 'See team members, credentials and availability.', 'web'),
  p('team.invite', 'Team', 'Invite team members', 'Invite people to the company and resend invitations.', 'web'),
  p('team.manage', 'Team', 'Manage team', 'Edit, suspend and remove team members and change their roles.', 'web', ['company'], true),
  p('team.verify_credentials', 'Team', 'Verify credentials', 'Mark licences and accreditations as verified or rejected.', 'web', ['company'], true),
  p('roles.read', 'Team', 'View roles', 'See company roles, their permissions and effective access (read-only).', 'web'),
  p('roles.manage', 'Team', 'Manage roles', 'Create and edit custom roles.', 'web', ['company'], true),
  p('operations.read', 'Reports', 'View operations reports', 'Track progress, completeness and rework.', 'web'),
  p('operations.export', 'Reports', 'Export operations reports', 'Download operations reports and installation lists as CSV.', 'web'),
  p('activity.read', 'Activity', 'View activity log', 'See company audit history.', 'web'),
  p('activity.export', 'Activity', 'Export activity log', 'Download the company activity log as CSV.', 'web'),
  p('privacy.read', 'Privacy', 'View privacy records', 'See personal-data requests, legal holds, the disclosure log and the retention schedule.', 'web'),
  p('privacy.manage', 'Privacy', 'Manage privacy requests', 'Record and submit personal-data requests, place legal holds and log disclosures.', 'web', ['company'], true),
  p(
    'privacy.approve',
    'Privacy',
    'Approve privacy requests',
    'Approve and carry out access exports, corrections, deletions and de-identification, and release legal holds (never on your own request).',
    'web',
    ['company'],
    true,
  ),
  p('settings.read', 'Settings', 'View company settings', 'See the company profile, contacts and alert preferences.', 'web'),
  p('settings.manage', 'Settings', 'Manage company settings', 'Edit company profile, contacts and alert preferences.', 'web', ['company'], true),
  p('support.approve', 'Settings', 'Approve support access', 'Grant or revoke temporary platform support access.', 'web', ['company'], true),
];

export const PLATFORM_PERMISSIONS: PermissionDef[] = [
  p('platform.dashboard.read', 'Overview', 'View platform overview', 'Usage, revenue and failures across companies.', 'platform'),
  p('platform.companies.read', 'Companies', 'View companies', 'See companies, plans and usage.', 'platform'),
  p('platform.companies.manage', 'Companies', 'Manage companies', 'Create, suspend, renew, reactivate and archive companies.', 'platform', ['company'], true),
  p('platform.users.manage', 'Access', 'Manage platform users', 'Invite administrators and change platform roles.', 'platform', ['company'], true),
  p('platform.plans.manage', 'Plans', 'Manage plans and prices', 'Edit plan versions and STC unit pricing.', 'platform', ['company'], true),
  p('platform.rules.read', 'STC rules', 'View STC rules', 'See rule versions, test cases, test runs and approvals.', 'platform'),
  p('platform.rules.manage', 'STC rules', 'Manage STC rules', 'Draft calculation rule versions and test cases.', 'platform', ['company'], true),
  p('platform.rules.publish', 'STC rules', 'Verify and publish STC rules', 'Second-person verification and publication.', 'platform', ['company'], true),
  p('platform.catalogue.read', 'Equipment', 'View equipment catalogue', 'Search models, model requests and import history.', 'platform'),
  p('platform.catalogue.manage', 'Equipment', 'Manage equipment catalogue', 'Create, import, revise and retire models.', 'platform', ['company'], true),
  p('platform.templates.read', 'Tasks', 'View task library', 'See checklist versions, previews and differences.', 'platform'),
  p('platform.templates.manage', 'Tasks', 'Manage task library', 'Draft task definitions and checklists.', 'platform', ['company'], true),
  p('platform.templates.publish', 'Tasks', 'Approve and publish checklists', 'Publish a checklist version for all companies.', 'platform', ['company'], true),
  p('platform.declarations.manage', 'Declarations', 'Manage declaration wording', 'Draft, edit, submit and retire declaration and consent wording.', 'platform', ['company'], true),
  p('platform.declarations.publish', 'Declarations', 'Approve and publish declarations', 'Second-person approval and publication of declaration wording.', 'platform', ['company'], true),
  p('platform.ledger.read', 'Billing', 'View STC usage ledger', 'Trace paid units, reservations and adjustments.', 'platform'),
  p('platform.ledger.adjust', 'Billing', 'Request credit adjustments', 'Create traceable credit corrections.', 'platform', ['company'], true),
  p('platform.ledger.approve', 'Billing', 'Approve credit adjustments', 'Second-person approval of adjustments.', 'platform', ['company'], true),
  p('platform.payments.read', 'Payments', 'View transactions', 'Review payments, refunds and provider events.', 'platform'),
  p('platform.payments.manage', 'Payments', 'Manage payment settings', 'Configure gateway mode and references.', 'platform', ['company'], true),
  p('platform.payments.refund', 'Payments', 'Refund payments', 'Issue refunds and reversals.', 'platform', ['company'], true),
  p('platform.payments.reconcile', 'Payments', 'Resolve reconciliation items', 'Match, refund or dismiss unmatched provider events and daily differences.', 'platform', ['company'], true),
  p('platform.communications.manage', 'Communications', 'Manage email and SMS', 'Sender identity, providers, templates and retries.', 'platform', ['company'], true),
  p('platform.integrations.manage', 'Integrations', 'Manage integrations', 'Maps, geocoding, storage and provider settings.', 'platform', ['company'], true),
  p('platform.audit.read', 'Audit', 'View activity log', 'Administrative changes and provider events.', 'platform'),
  p('platform.reports.read', 'Reports', 'View platform reports', 'Paid volume, receipts and adjustments.', 'platform'),
  p('platform.support.request', 'Support', 'Request support access', 'Ask a company for temporary evidence access.', 'platform'),
  p('platform.support.access', 'Support', 'Use support access', 'Open tenant records under an approved grant.', 'platform', ['company'], true),
  p('platform.settings.manage', 'Settings', 'Manage platform settings', 'Business defaults, localisation and administrator policy.', 'platform', ['company'], true),
  p(
    'platform.readiness.manage',
    'Governance',
    'Manage release readiness',
    'Record release readiness items, terms of use drafts and pilot baselines, and submit them for approval.',
    'platform',
    ['company'],
    true,
  ),
  p(
    'platform.readiness.approve',
    'Governance',
    'Record release approvals',
    'Record the business owner, compliance, Finance or Operations decision on readiness items and pilot baselines (never on your own request).',
    'platform',
    ['company'],
    true,
  ),
];

export const ALL_PERMISSIONS: PermissionDef[] = [...COMPANY_PERMISSIONS, ...PLATFORM_PERMISSIONS];
export const PERMISSION_INDEX = new Map(ALL_PERMISSIONS.map((d) => [d.code, d]));

export function isPlatformPermission(code: string): boolean {
  return code.startsWith('platform.');
}

/**
 * Restricted mode for suspended or expired companies (BRD p5): "blocks new
 * assignments and exports" while field capture continues so pending uploads
 * and field work can still be recovered. Inviting new members is also blocked (S23).
 */
export const RESTRICTED_COMPANY_STATUSES = new Set(['suspended', 'expired']);
/**
 * Blocked while the company is restricted (CONVENTIONS §2.2). Invitations are deliberately not listed: C24 says
 * "In a restricted company, invitations are still allowed"; a suspended company is refused in TeamService instead.
 */
export const RESTRICTED_MODE_BLOCKED = new Set(['jobs.assign', 'billing.checkout', 'billing.credits', 'reports.generate']);

export function isKnownPermission(code: string): boolean {
  return PERMISSION_INDEX.has(code);
}

/** System roles seeded for every tenant (company_id NULL, kind = system). Companies add custom roles. */
export interface SystemRoleDef {
  code: string;
  name: string;
  description: string;
  webAccess: boolean;
  appAccess: boolean;
  grants: Array<[string, PermissionScopeOption]>;
}

const all = (scope: PermissionScopeOption = 'company') =>
  COMPANY_PERMISSIONS.filter((d) => d.scopes.includes(scope)).map((d) => [d.code, scope] as [string, PermissionScopeOption]);

export const COMPANY_SYSTEM_ROLES: SystemRoleDef[] = [
  {
    code: 'company_admin',
    name: 'Company Admin',
    description: 'Full company access: jobs, team, roles, review, billing and settings.',
    webAccess: true,
    appAccess: true,
    grants: [
      ...all('company'),
      ['evidence.capture', 'assigned'],
      ['evidence.correct', 'assigned'],
      ['evidence.manual_serial', 'assigned'],
      ['evidence.raise_issue', 'assigned'],
      ['signatures.sign_installer', 'assigned'],
      ['signatures.sign_designer', 'assigned'],
      ['signatures.sign_electrician', 'assigned'],
    ],
  },
  {
    code: 'operations_coordinator',
    name: 'Operations coordinator',
    description: 'Creates jobs, manages customers and the schedule, and assigns crews.',
    webAccess: true,
    appAccess: false,
    grants: [
      ['dashboard.read', 'company'], ['jobs.read', 'company'], ['jobs.create', 'company'], ['jobs.edit', 'company'], ['jobs.assign', 'company'],
      ['schedule.read', 'company'], ['customers.read', 'company'], ['customers.manage', 'company'], ['customers.contact_details', 'company'], ['catalogue.read', 'company'],
      ['catalogue.request', 'company'], ['signatures.read', 'company'], ['signatures.request', 'company'], ['documents.read', 'company'], ['documents.upload', 'company'],
      ['estimates.read', 'company'], ['estimates.calculate', 'company'], ['team.read', 'company'], ['operations.read', 'company'], ['operations.export', 'company'],
    ],
  },
  {
    code: 'reviewer',
    name: 'Reviewer',
    description: 'Reviews evidence and documents, returns items and approves job versions.',
    webAccess: true,
    appAccess: false,
    grants: [
      ['dashboard.read', 'company'], ['jobs.read', 'company'], ['schedule.read', 'company'], ['customers.read', 'company'], ['catalogue.read', 'company'],
      ['evidence.review', 'company'], ['evidence.return', 'company'], ['evidence.view_original', 'company'], ['jobs.approve', 'company'],
      ['signatures.read', 'company'], ['signatures.request', 'company'],
      ['documents.read', 'company'], ['documents.review', 'company'], ['estimates.read', 'company'], ['reports.generate', 'company'], ['reports.download', 'company'],
      ['operations.read', 'company'], ['activity.read', 'company'],
    ],
  },
  {
    code: 'finance',
    name: 'Finance',
    description: 'Pays service fees, buys credits and downloads invoices. No pricing rights.',
    webAccess: true,
    appAccess: false,
    grants: [
      ['dashboard.read', 'company'], ['jobs.read', 'company'], ['estimates.read', 'company'], ['reports.download', 'company'],
      ['billing.read', 'company'], ['billing.checkout', 'company'], ['billing.invoices', 'company'], ['billing.credits', 'company'],
    ],
  },
  {
    code: 'installer',
    name: 'Installer',
    description: 'Records required stages, serials and declarations for assigned work.',
    webAccess: false,
    appAccess: true,
    grants: [
      ['jobs.read', 'assigned'], ['customers.contact_details', 'assigned'], ['catalogue.read', 'company'], ['evidence.capture', 'assigned'],
      ['evidence.correct', 'assigned'], ['evidence.manual_serial', 'assigned'], ['evidence.raise_issue', 'assigned'], ['signatures.read', 'assigned'],
      ['signatures.request', 'assigned'], ['signatures.sign_installer', 'assigned'], ['documents.read', 'assigned'], ['documents.upload', 'assigned'],
    ],
  },
  {
    code: 'technician',
    name: 'Technician',
    description: 'Adds permitted site photos and serial scans for assigned jobs.',
    webAccess: false,
    appAccess: true,
    grants: [
      ['jobs.read', 'assigned'], ['catalogue.read', 'company'], ['evidence.capture', 'assigned'], ['evidence.correct', 'assigned'], ['evidence.raise_issue', 'assigned'],
    ],
  },
  {
    code: 'designer',
    name: 'Designer',
    description: 'Reviews the system design and signs the designer declaration.',
    webAccess: true,
    appAccess: true,
    grants: [['jobs.read', 'assigned'], ['documents.read', 'assigned'], ['signatures.read', 'assigned'], ['signatures.sign_designer', 'assigned']],
  },
  {
    code: 'electrician',
    name: 'Electrician',
    description: 'Checks electrical work, uploads the COES and signs the electrical declaration.',
    webAccess: true,
    appAccess: true,
    grants: [
      ['jobs.read', 'assigned'], ['customers.contact_details', 'assigned'], ['evidence.capture', 'assigned'], ['evidence.correct', 'assigned'],
      ['evidence.raise_issue', 'assigned'], ['documents.read', 'assigned'], ['documents.upload', 'assigned'], ['signatures.read', 'assigned'],
      ['signatures.sign_electrician', 'assigned'],
    ],
  },
];

const platformAll = PLATFORM_PERMISSIONS.map((d) => d.code);

export const PLATFORM_SYSTEM_ROLES: Array<{ code: string; name: string; description: string; grants: string[] }> = [
  { code: 'platform_owner', name: 'Platform owner', description: 'Full platform administration including administrator access.', grants: platformAll },
  {
    code: 'platform_admin',
    name: 'Platform administrator',
    description: 'Manages companies, plans, catalogue, tasks and settings.',
    // Second-person approvals (adjustments, STC rules, declaration wording) and administrator access stay with other roles.
    grants: platformAll.filter(
      (c) =>
        !['platform.users.manage', 'platform.ledger.approve', 'platform.rules.publish', 'platform.declarations.publish', 'platform.readiness.approve'].includes(c),
    ),
  },
  {
    code: 'platform_finance',
    name: 'Finance',
    description: 'Ledger, payments, refunds and platform reports.',
    grants: [
      'platform.dashboard.read', 'platform.companies.read', 'platform.ledger.read', 'platform.ledger.adjust', 'platform.ledger.approve',
      'platform.payments.read', 'platform.payments.refund', 'platform.payments.reconcile', 'platform.reports.read', 'platform.audit.read',
      'platform.readiness.manage', 'platform.readiness.approve',
    ],
  },
  {
    code: 'platform_compliance',
    name: 'Compliance',
    description: 'Verifies STC rules, approves checklists and declaration wording, and maintains the catalogue.',
    grants: [
      'platform.dashboard.read', 'platform.companies.read', 'platform.rules.read', 'platform.rules.manage', 'platform.rules.publish', 'platform.catalogue.read',
      'platform.catalogue.manage', 'platform.templates.read', 'platform.templates.manage', 'platform.templates.publish', 'platform.declarations.manage',
      'platform.declarations.publish', 'platform.audit.read', 'platform.readiness.manage', 'platform.readiness.approve',
    ],
  },
  {
    code: 'platform_support',
    name: 'Support',
    description: 'Requests temporary tenant access for approved support cases.',
    grants: ['platform.dashboard.read', 'platform.companies.read', 'platform.support.request', 'platform.support.access', 'platform.audit.read'],
  },
  {
    code: 'platform_viewer',
    name: 'Read only',
    description: 'Read-only access to platform overview and reports.',
    grants: [
      'platform.dashboard.read', 'platform.companies.read', 'platform.ledger.read', 'platform.payments.read', 'platform.reports.read', 'platform.audit.read',
      'platform.catalogue.read', 'platform.templates.read', 'platform.rules.read',
    ],
  },
];
