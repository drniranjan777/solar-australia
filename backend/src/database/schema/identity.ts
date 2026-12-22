import { sql } from 'drizzle-orm';
import { type AnyPgColumn, bigint, boolean, check, date, index, integer, jsonb, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { AuState } from '../../common/validation/au';
import { createdAt, type JobRole, type JobType, pk, rowVersion, tstz, updatedAt, table } from './_common';

/*
 * Identity, access, companies and sessions (BRD p4, p5, p14, p15; S01–S04,
 * S20–S23, UI-03, C24–C28, C37, C50, C51, M01, M02, M24, M32; docs/contracts/auth.md).
 *
 * Tenant-owned tables carry company_id NOT NULL with an index led by company_id
 * (row-level security in database/migrations). Platform-wide tables say so.
 */

// ------------------------------------------------------------------ tenants (S02–S04, S22, S23, C28)
export const COMPANY_STATUSES = ['invited', 'active', 'suspended', 'expired', 'archived'] as const;
export type CompanyStatus = (typeof COMPANY_STATUSES)[number];

/**
 * Suspension categories (S23 reasonCode). Only the category is ever shown to the
 * company; the internal note is kept in company_status_history.
 */
export const COMPANY_SUSPENSION_REASONS = [
  'subscription_review',
  'payment_overdue',
  'security_incident',
  'company_request',
  'compliance_review',
  'contract_ended',
  'other',
] as const;
export type CompanySuspensionReason = (typeof COMPANY_SUSPENSION_REASONS)[number];

/**
 * Reason categories recorded with every lifecycle change: the S23 suspension
 * categories, the S04 reason modal (renewal, plan change, correction, customer
 * request, security) and the two system transitions (primary admin activated,
 * subscription lapsed).
 */
export const COMPANY_STATUS_REASONS = [
  ...COMPANY_SUSPENSION_REASONS,
  'renewal',
  'plan_change',
  'correction',
  'customer_request',
  'security',
  'primary_admin_activated',
  'subscription_lapsed',
  /**
   * S22 "Create and invite" (BRD p15: creating a company requires a recorded change reason). The first
   * history row of a company (fromStatus null → invited) carries this code with the reason note typed on S22.
   */
  'new_company',
] as const;
export type CompanyStatusReason = (typeof COMPANY_STATUS_REASONS)[number];

/** Default channels for customer job updates (C28). */
export const CUSTOMER_UPDATE_CHANNELS = ['email_sms', 'email', 'sms', 'off'] as const;
export type CustomerUpdateChannels = (typeof CUSTOMER_UPDATE_CHANNELS)[number];

/**
 * Company-level preferences edited in C28 and read by several modules. Platform
 * defaults live in platform_settings; a key here overrides the default for one
 * company. Other modules may add keys (documented next to their use).
 */
export interface CompanySettings {
  alertPreferences?: Record<string, { email?: boolean; sms?: boolean; push?: boolean; inApp?: boolean }>;
  reminderCadenceHours?: number;
  defaultJobPrefix?: string;
  businessHours?: { start: string; end: string };
  /** Days before expiry a credential shows as Expiring (C24; platform default credentials.expiringSoonDays). */
  credentialExpiryWarningDays?: number;
  /** Show team members' phone numbers on the field app team sheet (M33, field.share_team_phone; default false). */
  fieldShareTeamPhone?: boolean;
  /** Reviewer pre-selected on new jobs (field-app-2 default_reviewer_user_id, held as the membership id). */
  defaultReviewerMembershipId?: string;
  /** Job type pre-selected in the job wizard (company-admin-1). */
  defaultJobType?: JobType;
  /** Default for jobs.coesRequired on new jobs (company-admin-1). */
  coesRequiredDefault?: boolean;
  /** A user cannot approve work they captured or resubmitted (company-admin-2 independent review; default true). */
  independentReviewRequired?: boolean;
  [key: string]: unknown;
}

/** A tenant (installation company). */
export const companies = table(
  'companies',
  {
    id: pk(),
    /** Human-facing code issued once and never reused, e.g. AU-042 (S22). */
    code: text().notNull(),
    legalName: text().notNull(),
    /** Unique, ignoring case, among non-archived companies (S04). */
    tradingName: text().notNull(),
    /** 11 digits without spaces; ATO checksum checked by the API; unique among non-archived companies (S22 ABN_IN_USE). */
    abn: text(),
    status: text({ enum: COMPANY_STATUSES }).notNull().default('invited'),
    /** When the stored status last changed ("status since", S03, S04). */
    statusChangedAt: tstz().notNull().defaultNow(),
    /** IANA time zone; the state sets the default (S22). */
    timezone: text().notNull().default('Australia/Melbourne'),
    /** State or territory (AU_STATES); also the office address state (C28). */
    state: text().$type<AuState>(),
    /** Office address (C28): "unit/number street", suburb, state, postcode. */
    addressLine: text(),
    suburb: text(),
    postcode: text(),
    contactName: text(),
    /** Office email (C28). */
    contactEmail: text(),
    /** Office phone in E.164 (C28). */
    contactPhone: text(),
    /** Name invoices are addressed to (C28). */
    billingName: text(),
    billingEmail: text(),
    website: text(),
    /** Default channels for customer job updates (C28). */
    customerUpdateChannels: text({ enum: CUSTOMER_UPDATE_CHANNELS }).notNull().default('email_sms'),
    /**
     * Subscription validity window shown on company screens; no job can be created before startsOn (S22).
     * Denormalised copy of the current company_subscriptions row (the owner of validity), kept in step in the
     * same transaction by the subscription service so list filters and restricted mode need no join.
     */
    startsOn: date(),
    endsOn: date(),
    /**
     * Current primary administrator (S04, S22). A replacement is invited with
     * auth_tokens.primaryAdmin and takes over only when that invitation is accepted.
     */
    primaryAdminUserId: uuid().references(() => users.id),
    /** Contact for authorised recovery of field work and support approvals (S22, S23, BRD p5). */
    recoveryContactUserId: uuid().references(() => users.id),
    /** When the primary administrator first activated the company (invited -> active). */
    activatedAt: tstz(),
    suspendedAt: tstz(),
    suspendedBy: uuid(),
    /** Suspension category shown to the company (S23). The internal note is only in company_status_history. */
    suspendedReason: text({ enum: COMPANY_SUSPENSION_REASONS }),
    /** Date the suspension is due for review (S23). */
    reviewOn: date(),
    archivedAt: tstz(),
    archivedBy: uuid(),
    settings: jsonb().$type<CompanySettings>().notNull().default({}),
    logoKey: text(),
    /** SHA-256 (lower-case hex) of the stored logo, for restore verification (T12). */
    logoSha256: text(),
    createdBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('companies_code_uq').on(t.code),
    uniqueIndex('companies_abn_uq')
      .on(t.abn)
      .where(sql`${t.abn} is not null and ${t.status} <> 'archived'`),
    uniqueIndex('companies_trading_name_uq')
      .on(sql`lower(${t.tradingName})`)
      .where(sql`${t.status} <> 'archived'`),
    index('companies_status_idx').on(t.status),
    /** Expiry job and the Expiring / renewal warning thresholds (S03). */
    index('companies_ends_on_idx').on(t.endsOn),
    check('companies_abn_ck', sql`${t.abn} is null or ${t.abn} ~ '^[0-9]{11}$'`),
    check('companies_period_ck', sql`${t.startsOn} is null or ${t.endsOn} is null or ${t.endsOn} >= ${t.startsOn}`),
    check('companies_suspended_ck', sql`${t.status} <> 'suspended' or (${t.suspendedAt} is not null and ${t.suspendedReason} is not null)`),
    check('companies_archived_ck', sql`${t.status} <> 'archived' or ${t.archivedAt} is not null`),
    check('companies_logo_hash_ck', sql`(${t.logoSha256} is null or ${t.logoSha256} ~ '^[0-9a-f]{64}$') and (${t.logoKey} is not null or ${t.logoSha256} is null)`),
  ],
);

/** Impact preview confirmed before a suspension (S23 suspension-impact). */
export interface CompanyAccessImpact {
  activeUsers: number;
  openJobs: number;
  unsyncedDevices: number;
}

/**
 * Lifecycle changes with a mandatory reason (BRD p5: require a reason for access
 * changes; S04 reason modal; S23 company_access_change). Append-only (trigger).
 * Read in platform scope only: internalNote must never reach the company (S23).
 */
export const companyStatusHistory = table(
  'company_status_history',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    fromStatus: text({ enum: COMPANY_STATUSES }),
    toStatus: text({ enum: COMPANY_STATUSES }).notNull(),
    reasonCode: text({ enum: COMPANY_STATUS_REASONS }),
    /** Reason text recorded with the change (S04 note, or the category label for system changes). */
    reason: text().notNull(),
    /** Platform-only note (S23, at most 500 characters); never sent or shown to the company. */
    internalNote: text(),
    /** Review date captured with a suspension (S23). */
    reviewOn: date(),
    /** Every session of the company was revoked with this change (S23 revokeSessions). */
    sessionsRevoked: boolean().notNull().default(false),
    /** Impact shown and confirmed before the change (S23). */
    impact: jsonb().$type<CompanyAccessImpact>(),
    effectiveAt: tstz().notNull().defaultNow(),
    actorType: text({ enum: ['user', 'system'] })
      .notNull()
      .default('user'),
    actorUserId: uuid(),
    /** Request id shared with the audit entry (BRD p5 correlation id). */
    correlationId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('company_status_history_company_idx').on(t.companyId, t.createdAt),
    check('company_status_history_note_ck', sql`${t.internalNote} is null or char_length(${t.internalNote}) <= 500`),
    check('company_status_history_actor_ck', sql`${t.actorType} = 'system' or ${t.actorUserId} is not null`),
  ],
);

export const COMPANY_PARTNER_KINDS = ['partner', 'retailer'] as const;
export type CompanyPartnerKind = (typeof COMPANY_PARTNER_KINDS)[number];

/**
 * Authorised partners and retailers a company can select on a job (C03). At most
 * one active default of each kind is pre-selected on new jobs (C28 default
 * retailer / default partner). Inactive entries stay on existing jobs but cannot
 * be newly selected (company-admin-1).
 */
export const companyPartners = table(
  'company_partners',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    kind: text({ enum: COMPANY_PARTNER_KINDS }).notNull(),
    name: text().notNull(),
    abn: text(),
    contactEmail: text(),
    contactPhone: text(),
    status: text({ enum: ['active', 'inactive'] })
      .notNull()
      .default('active'),
    isDefault: boolean().notNull().default(false),
    deactivatedAt: tstz(),
    deactivatedBy: uuid(),
    createdBy: uuid(),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('company_partners_name_uq').on(t.companyId, t.kind, sql`lower(${t.name})`),
    uniqueIndex('company_partners_default_uq')
      .on(t.companyId, t.kind)
      .where(sql`${t.isDefault}`),
    index('company_partners_company_idx').on(t.companyId, t.kind, t.status),
    check('company_partners_default_active_ck', sql`not ${t.isDefault} or ${t.status} = 'active'`),
    check('company_partners_inactive_ck', sql`${t.status} <> 'inactive' or ${t.deactivatedAt} is not null`),
    check('company_partners_abn_ck', sql`${t.abn} is null or ${t.abn} ~ '^[0-9]{11}$'`),
  ],
);

// ------------------------------------------------------------------ people
/**
 * invited: identity created, no password yet. disabled: deactivated platform-wide
 * (ACCOUNT_DEACTIVATED, BRD p5 compromised identity). locked: held until an
 * administrator unlocks it; temporary sign-in lockouts use lockedUntil instead.
 */
export const USER_STATUSES = ['invited', 'active', 'disabled', 'locked'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/**
 * A person's login identity, shared across tenants: one person may hold
 * memberships in several companies and a platform membership. Sign-in accepts
 * the email or the Australian mobile (auth contract), so both are unique.
 * Second factors live in mfa_enrolments, recovery codes in mfa_recovery_codes.
 */
export const users = table(
  'users',
  {
    id: pk(),
    /**
     * Stored lower-case. Optional for app-only members invited by mobile (BRD p4
     * "invite by verified email or mobile"; C25: email required for web access,
     * at least one of email or mobile always).
     */
    email: text(),
    emailVerifiedAt: tstz(),
    /** E.164 (+614XXXXXXXX); a sign-in identifier, unique among non-null values. */
    mobile: text(),
    /** Set when an SMS code sent to the mobile is confirmed (BRD p4: invite by verified email or mobile). */
    mobileVerifiedAt: tstz(),
    firstName: text().notNull(),
    lastName: text().notNull(),
    /** argon2id/scrypt hash; null until the invitation is accepted. A reusable password is never sent (BRD p4). */
    passwordHash: text(),
    passwordChangedAt: tstz(),
    status: text({ enum: USER_STATUSES }).notNull().default('invited'),
    /** First activation of the identity (invitation accepted). */
    activatedAt: tstz(),
    disabledAt: tstz(),
    disabledBy: uuid(),
    disabledReason: text(),
    /** Verified address for recovery links (C37); replaced only after the verification link is used. */
    recoveryEmail: text(),
    recoveryEmailVerifiedAt: tstz(),
    /** Consecutive failed sign-ins, reset on success; security.lockoutAttempts failures set lockedUntil (S01, auth contract). */
    failedLoginCount: integer().notNull().default(0),
    lastFailedLoginAt: tstz(),
    lockedUntil: tstz(),
    lastLoginAt: tstz(),
    avatarKey: text(),
    /** SHA-256 (lower-case hex) of the stored avatar, for restore verification (T12). */
    avatarSha256: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('users_email_lower_uq').on(sql`lower(${t.email})`),
    uniqueIndex('users_mobile_uq')
      .on(t.mobile)
      .where(sql`${t.mobile} is not null`),
    check('users_sign_in_identifier_ck', sql`${t.email} is not null or ${t.mobile} is not null`),
    check('users_email_normalised_ck', sql`${t.email} is null or ${t.email} = lower(btrim(${t.email}))`),
    check('users_mobile_e164_ck', sql`${t.mobile} is null or ${t.mobile} ~ '^[+][1-9][0-9]{7,14}$'`),
    check('users_failed_login_ck', sql`${t.failedLoginCount} >= 0`),
    check('users_disabled_ck', sql`${t.status} <> 'disabled' or ${t.disabledAt} is not null`),
    check('users_avatar_hash_ck', sql`(${t.avatarSha256} is null or ${t.avatarSha256} ~ '^[0-9a-f]{64}$') and (${t.avatarKey} is not null or ${t.avatarSha256} is null)`),
  ],
);

export const MEMBERSHIP_STATUSES = ['invited', 'active', 'suspended', 'removed'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/**
 * Weekly working pattern and leave used by the crew schedule and assignment
 * checks (C24, C31). Times are HH:mm in the company time zone; leave dates are
 * ISO dates (inclusive).
 */
export interface MembershipAvailability {
  weekly?: Partial<Record<Weekday, Array<{ start: string; end: string }>>>;
  leave?: Array<{ from: string; to: string; note?: string }>;
  notes?: string;
}

/**
 * A user's membership of a tenant. Roles are granted per membership. Seats count
 * active and invited memberships (C24). Suspending or removing a member revokes
 * their sessions immediately (C25, BRD p4); the last active Company Admin cannot
 * be suspended or removed (service rule under a company row lock).
 */
export const memberships = table(
  'memberships',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    status: text({ enum: MEMBERSHIP_STATUSES }).notNull().default('invited'),
    jobTitle: text(),
    /** Login access (C25 loginAccess web | mobile | web_mobile): at least one is true. */
    webAccess: boolean().notNull().default(true),
    appAccess: boolean().notNull().default(false),
    /** Weekly availability and leave, used by the crew schedule (C24, C31). */
    availability: jsonb().$type<MembershipAvailability>(),
    phone: text(),
    invitedBy: uuid(),
    invitedAt: tstz(),
    activatedAt: tstz(),
    suspendedAt: tstz(),
    suspendedBy: uuid(),
    suspendedReason: text(),
    /**
     * Who suspended the member: the company (C25) or the platform for security
     * reasons (UI-03). Only the platform lifts a platform suspension.
     */
    suspensionSource: text({ enum: ['company', 'platform'] }),
    removedAt: tstz(),
    removedBy: uuid(),
    removedReason: text(),
    lastActiveAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('memberships_company_user_uq').on(t.companyId, t.userId),
    index('memberships_user_idx').on(t.userId),
    index('memberships_company_status_idx').on(t.companyId, t.status),
    check('memberships_login_access_ck', sql`${t.webAccess} or ${t.appAccess}`),
    check('memberships_suspended_ck', sql`${t.status} <> 'suspended' or (${t.suspendedAt} is not null and ${t.suspensionSource} is not null)`),
    check('memberships_removed_ck', sql`${t.status} <> 'removed' or ${t.removedAt} is not null`),
  ],
);

export const ROLE_SCOPES = ['company', 'platform'] as const;
export const ROLE_KINDS = ['system', 'custom'] as const;

/**
 * Roles. scope=platform roles belong to platform administrators; scope=company
 * system roles have company_id NULL and are visible to every tenant; custom
 * roles belong to one tenant. A custom role can be deleted (archived) only while
 * no membership holds it (C26). The C26 "access scope" is not stored on the
 * role: it is the scope of the role's grants (role_permissions.scope).
 */
export const roles = table(
  'roles',
  {
    id: pk(),
    companyId: uuid().references(() => companies.id),
    scope: text({ enum: ROLE_SCOPES }).notNull(),
    kind: text({ enum: ROLE_KINDS }).notNull(),
    code: text(),
    name: text().notNull(),
    description: text(),
    /** Icon key from the portal's role icon set (C26). */
    icon: text(),
    webAccess: boolean().notNull().default(true),
    appAccess: boolean().notNull().default(false),
    createdBy: uuid(),
    updatedBy: uuid(),
    archivedAt: tstz(),
    archivedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('roles_system_code_uq')
      .on(t.scope, t.code)
      .where(sql`${t.kind} = 'system'`),
    uniqueIndex('roles_custom_name_uq')
      .on(t.companyId, sql`lower(${t.name})`)
      .where(sql`${t.kind} = 'custom' and ${t.archivedAt} is null`),
    index('roles_company_idx').on(t.companyId, t.kind),
    check('roles_custom_has_company', sql`${t.kind} = 'system' or ${t.companyId} is not null`),
    check('roles_platform_no_company', sql`${t.scope} = 'company' or ${t.companyId} is null`),
  ],
);

/** company = all company jobs; assigned = only jobs the member is assigned to (C26 "Assigned jobs only"). */
export const PERMISSION_SCOPES = ['company', 'assigned'] as const;
export type GrantScope = (typeof PERMISSION_SCOPES)[number];

/**
 * Permission grants, deny by default (BRD p4). webAccess / appAccess record on
 * which channel the grant applies (C26, C50 grant channel web | mobile); a grant
 * only takes effect on a channel its catalogue surface allows. Platform codes
 * are rejected for company roles by a trigger.
 */
export const rolePermissions = table(
  'role_permissions',
  {
    roleId: uuid()
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permission: text().notNull(),
    scope: text({ enum: PERMISSION_SCOPES }).notNull().default('company'),
    webAccess: boolean().notNull().default(true),
    appAccess: boolean().notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permission] }), check('role_permissions_channel_ck', sql`${t.webAccess} or ${t.appAccess}`)],
);

/** Roles held by a membership (a member may hold several roles, BRD p4). */
export const membershipRoles = table(
  'membership_roles',
  {
    /** Tenant key; always equals the membership's company (trigger-checked). Used for RLS and role member counts (C26). */
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id, { onDelete: 'cascade' }),
    roleId: uuid()
      .notNull()
      .references(() => roles.id),
    assignedBy: uuid(),
    assignedAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.membershipId, t.roleId] }),
    index('membership_roles_role_idx').on(t.roleId),
    index('membership_roles_company_idx').on(t.companyId, t.roleId),
  ],
);

export const PLATFORM_MEMBERSHIP_STATUSES = ['invited', 'active', 'suspended', 'removed'] as const;
export type PlatformMembershipStatus = (typeof PLATFORM_MEMBERSHIP_STATUSES)[number];

/**
 * Platform administrators (Super Admin users, UI-03). Platform-wide table. The
 * role must be a platform-scope role (trigger). At least one active platform
 * admin must remain and nobody suspends or demotes themselves (service rules).
 */
export const platformMemberships = table(
  'platform_memberships',
  {
    id: pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    roleId: uuid()
      .notNull()
      .references(() => roles.id),
    status: text({ enum: PLATFORM_MEMBERSHIP_STATUSES }).notNull().default('invited'),
    /** Title shown on S21 and UI-03, e.g. "Administrator". */
    title: text(),
    mfaRequired: boolean().notNull().default(true),
    invitedBy: uuid(),
    invitedAt: tstz(),
    activatedAt: tstz(),
    suspendedAt: tstz(),
    suspendedBy: uuid(),
    suspendedReason: text(),
    removedAt: tstz(),
    removedBy: uuid(),
    removedReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('platform_memberships_user_uq').on(t.userId),
    index('platform_memberships_status_idx').on(t.status),
    check('platform_memberships_suspended_ck', sql`${t.status} <> 'suspended' or (${t.suspendedAt} is not null and ${t.suspendedReason} is not null)`),
    check('platform_memberships_removed_ck', sql`${t.status} <> 'removed' or ${t.removedAt} is not null`),
  ],
);

// ------------------------------------------------------------------ credentials (BRD p4, p7, p15; C07, C24, C25, M24)
/** cec_installer = installer accreditation, cec_designer = designer accreditation (specs' installer_/designer_accreditation). */
export const CREDENTIAL_TYPES = ['cec_installer', 'cec_designer', 'electrical_licence', 'working_at_heights', 'white_card', 'other'] as const;
export type CredentialType = (typeof CREDENTIAL_TYPES)[number];

/** Work a credential covers (C25; shown as "PV", "Battery", "PV and battery"). */
export const CREDENTIAL_SCOPES = ['pv', 'battery', 'pv_battery'] as const;
export type CredentialScope = (typeof CREDENTIAL_SCOPES)[number];

export const CREDENTIAL_STATUSES = ['pending', 'verified', 'expired', 'rejected', 'revoked'] as const;
export type CredentialStatus = (typeof CREDENTIAL_STATUSES)[number];

/**
 * Value of the platform setting `jobRoleCredentialRequirements` (company-admin-1):
 * the credential each job role needs before assignment and signing (T04).
 */
export interface JobRoleCredentialRequirement {
  /** Any one of these types satisfies the role; empty = no credential needed. */
  types: CredentialType[];
  /** Accepted credential scopes per job type; omitted = scope not checked. */
  scopesByJobType?: Partial<Record<JobType, CredentialScope[]>>;
  /** The credential's state must match the site's state (electrical licences). */
  stateMustMatchSite?: boolean;
}
export type JobRoleCredentialRequirements = Partial<Record<JobRole, JobRoleCredentialRequirement>>;

/**
 * Licences and accreditations with expiry and evidence (BRD p4, p7). Renewal
 * adds a new row and links the old one through supersededById, keeping the
 * credential history (BRD p15). Verification requires team.verify_credentials
 * and an evidence document whose scan is clean (C25, service rule).
 */
export const credentials = table(
  'credentials',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    type: text({ enum: CREDENTIAL_TYPES }).notNull(),
    label: text(),
    number: text().notNull(),
    issuer: text(),
    /** Issuing state or territory (electrical licences are state-based). */
    state: text().$type<AuState>(),
    /** Licence class, e.g. "Unrestricted electrical licence" (BRD p4 licence type). */
    licenceClass: text(),
    scope: text({ enum: CREDENTIAL_SCOPES }),
    validFrom: date(),
    expiresOn: date(),
    status: text({ enum: CREDENTIAL_STATUSES }).notNull().default('pending'),
    /** Private storage key of the evidence document. */
    evidenceKey: text(),
    evidenceFileName: text(),
    evidenceContentType: text(),
    evidenceByteSize: bigint({ mode: 'number' }),
    evidenceSha256: text(),
    evidenceUploadedBy: uuid(),
    evidenceUploadedAt: tstz(),
    evidenceScanStatus: text({
      enum: ['pending', 'clean', 'infected', 'failed'],
    }),
    evidenceScanCheckedAt: tstz(),
    verifiedBy: uuid(),
    verifiedAt: tstz(),
    rejectedBy: uuid(),
    rejectedAt: tstz(),
    rejectedReason: text(),
    revokedBy: uuid(),
    revokedAt: tstz(),
    revokedReason: text(),
    /** The renewal that replaces this credential (credential history). */
    supersededById: uuid().references((): AnyPgColumn => credentials.id),
    supersededAt: tstz(),
    /** Last credential_expiry reminder sent, so each warning goes out once. */
    expiryReminderSentAt: tstz(),
    notes: text(),
    createdBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('credentials_user_idx').on(t.userId),
    index('credentials_membership_idx').on(t.membershipId),
    index('credentials_company_expiry_idx').on(t.companyId, t.expiresOn),
    index('credentials_company_status_idx').on(t.companyId, t.status),
    uniqueIndex('credentials_current_number_uq')
      .on(t.membershipId, t.type, sql`lower(${t.number})`)
      .where(sql`${t.supersededById} is null and ${t.status} <> 'revoked'`),
    check('credentials_period_ck', sql`${t.validFrom} is null or ${t.expiresOn} is null or ${t.expiresOn} >= ${t.validFrom}`),
    check('credentials_verified_ck', sql`${t.status} <> 'verified' or (${t.verifiedAt} is not null and ${t.verifiedBy} is not null)`),
    check('credentials_rejected_ck', sql`${t.status} <> 'rejected' or ${t.rejectedAt} is not null`),
    check('credentials_revoked_ck', sql`${t.status} <> 'revoked' or ${t.revokedAt} is not null`),
    check('credentials_superseded_ck', sql`${t.supersededById} is null or ${t.supersededById} <> ${t.id}`),
  ],
);

// ------------------------------------------------------------------ devices & sessions (S01, C37, M01, M02, auth contract)
/** Field devices are ios or android; web is kept for compatibility and not issued. */
export const DEVICE_PLATFORMS = ['ios', 'android', 'web'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

export const DEVICE_PERMISSION_STATES = ['granted', 'denied', 'undetermined', 'limited'] as const;
export type DevicePermissionState = (typeof DEVICE_PERMISSION_STATES)[number];

/** OS permission states reported by the app (M02, PUT /auth/device). */
export interface DevicePermissions {
  camera?: DevicePermissionState;
  location?: DevicePermissionState;
  preciseLocation?: DevicePermissionState;
  notifications?: DevicePermissionState;
}

export const DEVICE_REVOKE_REASONS = [
  'admin_revoked',
  'member_removed',
  'member_suspended',
  'user_disabled',
  'company_archived',
  'lost_or_stolen',
  'security',
] as const;
export type DeviceRevokeReason = (typeof DEVICE_REVOKE_REASONS)[number];

/**
 * Registered field app installations, one per membership and installation
 * (device-aware revocation, push tokens, permission states). Revocation signs the
 * device out, wipes job packages and keeps the encrypted queue locked until
 * recovery of the field work is authorised (M01, BRD p5).
 */
export const devices = table(
  'devices',
  {
    id: pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    /** Installation id generated by the app on first launch (M01). */
    installationId: text().notNull(),
    platform: text({ enum: DEVICE_PLATFORMS }).notNull(),
    model: text(),
    osVersion: text(),
    appVersion: text(),
    pushToken: text(),
    pushTokenUpdatedAt: tstz(),
    permissions: jsonb().$type<DevicePermissions>(),
    permissionsUpdatedAt: tstz(),
    /** Items in the device's offline queue at the last report (S23 impact: unsynced devices; BRD p5 protect pending uploads). */
    pendingUploadCount: integer().notNull().default(0),
    pendingUploadsReportedAt: tstz(),
    registeredAt: createdAt(),
    lastSeenAt: tstz(),
    revokedAt: tstz(),
    revokedBy: uuid(),
    revokedReason: text({ enum: DEVICE_REVOKE_REASONS }),
    /** Authorised recovery of the locked queue on a revoked device (M01, BRD p5). */
    recoveryAuthorisedAt: tstz(),
    recoveryAuthorisedBy: uuid(),
    updatedAt: updatedAt(),
  },
  (t) => [
    /** One live registration per membership and installation; revoked rows stay as history. */
    uniqueIndex('devices_installation_uq')
      .on(t.membershipId, t.installationId)
      .where(sql`${t.revokedAt} is null`),
    index('devices_user_idx').on(t.userId),
    index('devices_company_idx').on(t.companyId, t.lastSeenAt),
    index('devices_push_token_idx')
      .on(t.pushToken)
      .where(sql`${t.pushToken} is not null and ${t.revokedAt} is null`),
    check('devices_pending_uploads_ck', sql`${t.pendingUploadCount} >= 0`),
    check('devices_revoked_ck', sql`(${t.revokedAt} is null) = (${t.revokedReason} is null)`),
    check('devices_recovery_ck', sql`${t.recoveryAuthorisedAt} is null or ${t.revokedAt} is not null`),
  ],
);

export const SESSION_SURFACES = ['platform', 'company', 'field'] as const;
export type SessionSurface = (typeof SESSION_SURFACES)[number];

/** Client the session runs in (auth contract GET /auth/sessions `client`). */
export const SESSION_CLIENTS = ['web', 'ios', 'android'] as const;
export type SessionClient = (typeof SESSION_CLIENTS)[number];

/** Web portal a sign-in step or handoff code targets (auth contract `clientApp`). */
/** website: the public site; it never holds a session, so a sign-in there always answers `handoff`. */
export const CLIENT_APPS = ['super-admin', 'company-admin', 'website'] as const;
export type ClientApp = (typeof CLIENT_APPS)[number];

export const SESSION_REVOKE_REASONS = [
  /** The user signed out. */
  'sign_out',
  /** Revoked from the user's own session list (one session or "revoke others"). */
  'user_revoked',
  /** Revoked by a company or platform administrator (UI-03, C25). */
  'admin_revoked',
  'password_reset',
  'password_changed',
  'mfa_reset',
  'member_removed',
  'member_suspended',
  'user_disabled',
  'company_suspended',
  'company_archived',
  /** Replaced by the session created by POST /auth/switch-company. */
  'company_switched',
  'device_revoked',
  /** A rotated refresh token was presented again: the whole family is revoked. */
  'refresh_reuse',
  'security',
] as const;
export type SessionRevokeReason = (typeof SESSION_REVOKE_REASONS)[number];

/**
 * One signed-in session on one surface (auth contract). Company and field
 * sessions belong to one membership; field sessions to one registered device.
 * The refresh token rotates in place on every refresh; the previous hash is kept
 * so a replay revokes every session of the family. Status is derived: revoked
 * (revokedAt), expired (expiresAt or idleExpiresAt passed) or active.
 */
export const sessions = table(
  'sessions',
  {
    id: pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    surface: text({ enum: SESSION_SURFACES }).notNull(),
    client: text({ enum: SESSION_CLIENTS }).notNull().default('web'),
    companyId: uuid().references(() => companies.id),
    membershipId: uuid().references(() => memberships.id),
    deviceId: uuid().references(() => devices.id),
    refreshTokenHash: text().notNull(),
    /** Hash replaced by the last rotation; presenting it again is replay (refresh_reuse). */
    previousRefreshTokenHash: text(),
    lastRefreshedAt: tstz(),
    /** Rotation family: sessions derived from one sign-in (company switch, handoff) share it. */
    familyId: uuid().notNull(),
    /** Field app: rolling MOBILE_REFRESH_TTL_DAYS session when true, security.fieldSessionHours otherwise (M01). */
    rememberMe: boolean().notNull().default(false),
    mfaVerifiedAt: tstz(),
    /** Last step-up OTP; sensitive actions need it within security.stepUpMinutes (auth contract stepUpUntil). */
    stepUpAt: tstz(),
    ip: text(),
    userAgent: text(),
    /** e.g. "Chrome on Windows" or "iPhone 15" (C37). */
    deviceLabel: text(),
    /** City-level location derived from the IP at sign-in, e.g. "Melbourne, VIC" (C37); never precise. */
    approxLocation: text(),
    createdAt: createdAt(),
    lastSeenAt: tstz().notNull().defaultNow(),
    /** Web sessions: last activity + security.sessionIdleMinutes (S01, SESSION_EXPIRED). Null for field sessions. */
    idleExpiresAt: tstz(),
    /** Absolute expiry (S01). Field remember-me sessions roll it forward on each refresh. */
    expiresAt: tstz().notNull(),
    revokedAt: tstz(),
    revokedBy: uuid(),
    revokedReason: text({ enum: SESSION_REVOKE_REASONS }),
  },
  (t) => [
    uniqueIndex('sessions_refresh_hash_uq').on(t.refreshTokenHash),
    index('sessions_previous_refresh_hash_idx')
      .on(t.previousRefreshTokenHash)
      .where(sql`${t.previousRefreshTokenHash} is not null`),
    index('sessions_user_idx').on(t.userId, t.lastSeenAt),
    index('sessions_membership_idx').on(t.membershipId),
    index('sessions_family_idx').on(t.familyId),
    index('sessions_company_active_idx')
      .on(t.companyId)
      .where(sql`${t.revokedAt} is null`),
    index('sessions_device_idx')
      .on(t.deviceId)
      .where(sql`${t.deviceId} is not null`),
    check(
      'sessions_tenant_ck',
      sql`(${t.surface} = 'platform' and ${t.companyId} is null and ${t.membershipId} is null) or (${t.surface} <> 'platform' and ${t.companyId} is not null and ${t.membershipId} is not null)`,
    ),
    check('sessions_client_ck', sql`(${t.surface} = 'field') = (${t.client} in ('ios', 'android'))`),
    check('sessions_field_device_ck', sql`${t.surface} <> 'field' or ${t.deviceId} is not null`),
    check('sessions_revoked_ck', sql`(${t.revokedAt} is null) = (${t.revokedReason} is null)`),
  ],
);

/**
 * Every refresh token a session has rotated away from (auth contract: reuse of any rotated token
 * revokes the whole family). Platform-only, read and written in system scope by the auth module;
 * rows of ended sessions are purged by the auth housekeeping job.
 */
export const sessionRefreshRotations = table(
  'session_refresh_rotations',
  {
    /** sha256 of the rotated (no longer valid) refresh token. */
    tokenHash: text().primaryKey(),
    sessionId: uuid()
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    familyId: uuid().notNull(),
    rotatedAt: tstz().notNull().defaultNow(),
  },
  (t) => [index('session_refresh_rotations_session_idx').on(t.sessionId), index('session_refresh_rotations_rotated_idx').on(t.rotatedAt)],
);

// ------------------------------------------------------------------ auth tokens (auth contract, S01, C25, C37, M32)
export const AUTH_TOKEN_PURPOSES = [
  /** Company member invitation, incl. a new primary admin (C25, S04, S22, M32): link token + 6-digit code. */
  'invitation',
  /** Platform administrator invitation (UI-03): link token + 6-digit code. */
  'platform_invitation',
  /** password/forgot link or code, and the C37 recovery link (same token type). */
  'password_reset',
  /** Emailed single-use sign-in link (website "Email me a sign-in link"). */
  'sign_in_link',
  /** Second sign-in step (challengeToken), or an SMS step-up code bound to sessionId. */
  'mfa_challenge',
  /** select_company step (selectionToken, single use, 5 minutes). */
  'company_selection',
  /** Cross-portal handoff code bound to the new session (S01, 60 seconds). */
  'handoff',
  /** Enrolment link sent after an administrator resets a lost authenticator (enrolmentToken). */
  'mfa_enrolment',
  /** Verifies a new recovery email before it replaces the old one (C37). */
  'recovery_email_verification',
  'email_change',
] as const;
export type AuthTokenPurpose = (typeof AUTH_TOKEN_PURPOSES)[number];

/** Where a link or code was sent (C25, M32). */
export const AUTH_TOKEN_CHANNELS = ['email', 'sms', 'email_sms'] as const;
export type AuthTokenChannel = (typeof AUTH_TOKEN_CHANNELS)[number];

export const AUTH_TOKEN_REVOKE_REASONS = [
  /** Replaced by a resend or a newer request. */
  'superseded',
  /** Withdrawn by an administrator (DELETE /team/invitations/:id) or the user. */
  'cancelled',
  'member_removed',
  'access_suspended',
  'password_changed',
  'security',
] as const;
export type AuthTokenRevokeReason = (typeof AUTH_TOKEN_REVOKE_REASONS)[number];

/**
 * Invitation status shown to people (C24, M32, auth contract). Derived, not
 * stored: accepted (usedAt), revoked (revokedAt), locked (lockedAt), expired
 * (expiresAt passed), bounced (the invitation's message delivery failed),
 * otherwise pending.
 */
export const INVITATION_STATUSES = ['pending', 'accepted', 'expired', 'revoked', 'bounced', 'locked'] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

/** Context a token carries between steps. Never holds secrets. */
export interface AuthTokenMetadata {
  /** mfa_challenge, company_selection: the sign-in being completed. */
  rememberMe?: boolean;
  device?: {
    installationId: string;
    platform: 'ios' | 'android';
    model?: string;
    osVersion?: string;
    appVersion?: string;
    pushToken?: string;
  };
  /** company_selection: memberships offered to the user. */
  membershipIds?: string[];
  /** company_selection: the second factor was verified before this step (ISO instant). */
  mfaVerifiedAt?: string;
  /** invitation, platform_invitation: optional personal message from the inviter (UI-03, at most 300 characters). */
  message?: string;
}

/**
 * Single-use tokens and codes; only hashes are stored. Platform-wide rows have
 * company_id NULL (visible in platform scope only); company invitations carry
 * the company. A new token of a purpose that allows one open token per user or
 * membership must revoke the open one first ('superseded'), in one transaction.
 */
export const authTokens = table(
  'auth_tokens',
  {
    id: pk(),
    purpose: text({ enum: AUTH_TOKEN_PURPOSES }).notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    companyId: uuid().references(() => companies.id),
    membershipId: uuid().references(() => memberships.id),
    /** Surface the token completes (sign-in steps, handoff). */
    surface: text({ enum: SESSION_SURFACES }),
    /** Portal a sign-in step or handoff code targets. */
    clientApp: text({ enum: CLIENT_APPS }),
    /** handoff: the session the code is bound to (S01); mfa_challenge: the session a step-up code is for. */
    sessionId: uuid().references(() => sessions.id, { onDelete: 'cascade' }),
    /** sha256 of the link token; null for code-only tokens (password reset by code, SMS challenges). */
    tokenHash: text(),
    /** Hash of the 6-digit code (invitations, password reset codes, SMS challenges). */
    codeHash: text(),
    channel: text({ enum: AUTH_TOKEN_CHANNELS }),
    /** recovery_email_verification, email_change: the address being verified. */
    targetEmail: text(),
    /** invitation: accepting makes the invitee the company's primary administrator (S04, S22). */
    primaryAdmin: boolean().notNull().default(false),
    expiresAt: tstz().notNull(),
    usedAt: tstz(),
    /** invitation: field device registered on activation (M32). */
    acceptedDeviceId: uuid().references(() => devices.id, {
      onDelete: 'set null',
    }),
    /** Wrong codes entered; the token locks at the configured limit (M32 INVITATION_LOCKED, contract). */
    attempts: integer().notNull().default(0),
    lockedAt: tstz(),
    revokedAt: tstz(),
    revokedBy: uuid(),
    revokedReason: text({ enum: AUTH_TOKEN_REVOKE_REASONS }),
    metadata: jsonb().$type<AuthTokenMetadata>(),
    createdBy: uuid(),
    createdAt: createdAt(),
  },
  (t) => [
    index('auth_tokens_session_idx').on(t.sessionId)
      .where(sql`${t.sessionId} is not null`),
    uniqueIndex('auth_tokens_hash_uq').on(t.tokenHash),
    index('auth_tokens_user_idx').on(t.userId, t.purpose),
    index('auth_tokens_company_idx').on(t.companyId, t.purpose, t.createdAt),
    /** Resend limit per day and invitation history (C25). */
    index('auth_tokens_membership_idx').on(t.membershipId, t.createdAt),
    index('auth_tokens_open_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.usedAt} is null and ${t.revokedAt} is null`),
    /** One open invitation per membership; a resend revokes the previous token and code (C25, contract). */
    uniqueIndex('auth_tokens_open_invitation_uq')
      .on(t.membershipId)
      .where(sql`${t.purpose} = 'invitation' and ${t.usedAt} is null and ${t.revokedAt} is null`),
    uniqueIndex('auth_tokens_open_per_user_uq')
      .on(t.userId, t.purpose)
      .where(
        sql`${t.purpose} in ('platform_invitation', 'password_reset', 'mfa_enrolment', 'recovery_email_verification', 'email_change') and ${t.usedAt} is null and ${t.revokedAt} is null`,
      ),
    check('auth_tokens_secret_ck', sql`${t.tokenHash} is not null or ${t.codeHash} is not null`),
    check(
      'auth_tokens_invitation_ck',
      sql`${t.purpose} not in ('invitation', 'platform_invitation') or (${t.tokenHash} is not null and ${t.codeHash} is not null)`,
    ),
    check('auth_tokens_company_invitation_ck', sql`${t.purpose} <> 'invitation' or (${t.companyId} is not null and ${t.membershipId} is not null)`),
    check('auth_tokens_platform_invitation_ck', sql`${t.purpose} <> 'platform_invitation' or ${t.companyId} is null`),
    check('auth_tokens_handoff_ck', sql`${t.purpose} <> 'handoff' or (${t.clientApp} is not null and ${t.sessionId} is not null)`),
    check('auth_tokens_primary_admin_ck', sql`not ${t.primaryAdmin} or ${t.purpose} = 'invitation'`),
    check('auth_tokens_attempts_ck', sql`${t.attempts} >= 0`),
    check('auth_tokens_revoked_ck', sql`(${t.revokedAt} is null) = (${t.revokedReason} is null)`),
  ],
);

// ------------------------------------------------------------------ MFA (auth contract, C37, S21)
/** passkey supports the S21 "required_phishing_resistant" policy; the contract issues totp and sms. */
export const MFA_METHODS = ['totp', 'sms', 'passkey'] as const;
export type MfaMethod = (typeof MFA_METHODS)[number];

export const MFA_ENROLMENT_STATUSES = ['pending', 'active', 'retired'] as const;
export type MfaEnrolmentStatus = (typeof MFA_ENROLMENT_STATUSES)[number];

export const MFA_RETIRE_REASONS = [
  /** A newer factor was verified (auth contract: replaces any previous factor). */
  'replaced',
  /** An administrator reset a lost authenticator. */
  'admin_reset',
  /** Turned off by the user where policy allows (field-only users). */
  'disabled',
  /** A pending enrolment was not verified in time or was abandoned. */
  'expired',
] as const;
export type MfaRetireReason = (typeof MFA_RETIRE_REASONS)[number];

/**
 * Second factors. Platform-wide (user-scoped). A user has at most one active and
 * one pending factor; a new factor becomes active only after verification and
 * retires the previous one. Pending enrolments expire after
 * security.mfaEnrolmentMinutes; security.mfaEnrolmentAttempts wrong codes lock
 * the enrolment until lockedUntil (C37).
 */
export const mfaEnrolments = table(
  'mfa_enrolments',
  {
    id: pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    method: text({ enum: MFA_METHODS }).notNull(),
    status: text({ enum: MFA_ENROLMENT_STATUSES }).notNull().default('pending'),
    /** Invitation or enrolment link that authorised an unauthenticated enrolment (POST /auth/invitations/:token/mfa, enrolmentToken). */
    authTokenId: uuid().references(() => authTokens.id),
    /** totp: AES-256-GCM encrypted shared secret (ENCRYPTION_KEY). */
    secretEnc: text(),
    /** sms: E.164 number codes are sent to. */
    phone: text(),
    /** sms: hash of the verification code sent while pending. */
    codeHash: text(),
    /** passkey: WebAuthn registration challenge while pending, then the credential. */
    webauthnChallenge: text(),
    webauthnCredentialId: text(),
    webauthnPublicKey: text(),
    webauthnSignCount: bigint({ mode: 'number' }),
    webauthnTransports: text().array(),
    /** e.g. "Authenticator app" or the passkey's device name. */
    label: text(),
    /** Pending enrolments expire (security.mfaEnrolmentMinutes). */
    expiresAt: tstz(),
    failedAttempts: integer().notNull().default(0),
    lockedUntil: tstz(),
    verifiedAt: tstz(),
    lastUsedAt: tstz(),
    /** totp: last accepted 30-second time step; codes at or before it are refused (replay protection). */
    lastUsedStep: integer(),
    retiredAt: tstz(),
    retiredBy: uuid(),
    retiredReason: text({ enum: MFA_RETIRE_REASONS }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('mfa_enrolments_user_idx').on(t.userId, t.createdAt),
    uniqueIndex('mfa_enrolments_one_active_uq')
      .on(t.userId)
      .where(sql`${t.status} = 'active'`),
    uniqueIndex('mfa_enrolments_one_pending_uq')
      .on(t.userId)
      .where(sql`${t.status} = 'pending'`),
    uniqueIndex('mfa_enrolments_webauthn_uq')
      .on(t.webauthnCredentialId)
      .where(sql`${t.webauthnCredentialId} is not null`),
    check(
      'mfa_enrolments_factor_ck',
      sql`(${t.method} = 'totp' and ${t.secretEnc} is not null) or (${t.method} = 'sms' and ${t.phone} is not null) or (${t.method} = 'passkey' and (${t.status} = 'pending' or (${t.webauthnCredentialId} is not null and ${t.webauthnPublicKey} is not null)))`,
    ),
    check('mfa_enrolments_pending_ck', sql`${t.status} <> 'pending' or ${t.expiresAt} is not null`),
    check('mfa_enrolments_active_ck', sql`${t.status} <> 'active' or ${t.verifiedAt} is not null`),
    check('mfa_enrolments_retired_ck', sql`${t.status} <> 'retired' or (${t.retiredAt} is not null and ${t.retiredReason} is not null)`),
    check('mfa_enrolments_attempts_ck', sql`${t.failedAttempts} >= 0`),
  ],
);

/**
 * Single-use recovery codes (10 x xxxx-xxxx, auth contract), stored hashed and
 * tied to the factor they were issued with. Regenerating codes or retiring the
 * factor revokes the unused ones. Platform-wide (user-scoped).
 */
export const mfaRecoveryCodes = table(
  'mfa_recovery_codes',
  {
    id: pk(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    enrolmentId: uuid()
      .notNull()
      .references(() => mfaEnrolments.id),
    codeHash: text().notNull(),
    usedAt: tstz(),
    revokedAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('mfa_recovery_codes_code_uq').on(t.enrolmentId, t.codeHash),
    index('mfa_recovery_codes_user_open_idx')
      .on(t.userId)
      .where(sql`${t.usedAt} is null and ${t.revokedAt} is null`),
  ],
);

// ------------------------------------------------------------------ throttles & lockouts (S01, M01, M32, auth contract)
export const AUTH_THROTTLE_SCOPES = [
  /** Field sign-in failures per login + installation (M01 lockout per login and device). */
  'sign_in_device',
  /** Credential endpoint requests per IP (auth contract: 10 a minute). */
  'sign_in_ip',
  /** Invitation summary and accept attempts per IP + device (M32: 10 an hour). */
  'invitation_ip',
  /** Forgot-password requests per login. */
  'password_reset',
  /** Wrong step-up codes per user. */
  'step_up',
  /** Sign-in failures per login on every surface and device, known or unknown account (enumeration-safe lockout). */
  'sign_in_login',
  /** Invitation summary and accept attempts per field installation id (M32, alongside invitation_ip). */
  'invitation_device',
  /** SMS one-time codes sent per user (step-up and sign-in challenges). */
  'sms_send',
  /** Wrong current passwords or codes on authenticated checks (password change, MFA disable, invitation accept). */
  'password_check',
  /** Emailed sign-in links per address. */
  'sign_in_link',
  /** Public website forms (sign-up, demo, contact, ABN lookup) per IP. */
  'website_form',
] as const;
export type AuthThrottleScope = (typeof AUTH_THROTTLE_SCOPES)[number];

/**
 * Database-backed counters shared by every API instance. Platform-wide (system
 * scope only). Account lockout stays on users (failedLoginCount, lockedUntil);
 * this table covers keys that are not one account. The key is an HMAC of the
 * scope and identifiers, never the raw login or IP.
 */
export const authThrottles = table(
  'auth_throttles',
  {
    key: text().primaryKey(),
    scope: text({ enum: AUTH_THROTTLE_SCOPES }).notNull(),
    /** Known account behind the key, so an administrator can clear a device lockout. */
    userId: uuid().references(() => users.id),
    installationId: text(),
    count: integer().notNull().default(0),
    windowStartedAt: tstz().notNull().defaultNow(),
    lastAttemptAt: tstz().notNull().defaultNow(),
    lockedUntil: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('auth_throttles_user_idx')
      .on(t.userId)
      .where(sql`${t.userId} is not null`),
    index('auth_throttles_last_attempt_idx').on(t.lastAttemptAt),
    check('auth_throttles_count_ck', sql`${t.count} >= 0`),
  ],
);

// ------------------------------------------------------------------ consent (M02, BRD p14)
export const CONSENT_TYPES = ['location_notice', 'electronic_signature'] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

export const CONSENT_OUTCOMES = ['accepted', 'declined'] as const;
export type ConsentOutcome = (typeof CONSENT_OUTCOMES)[number];

/** Context captured with a consent decision (M02). */
export interface ConsentDetails {
  permissions?: DevicePermissions;
  appVersion?: string;
  locale?: string;
}

/**
 * Consent decisions (M02 location notice; BRD p14: record consent, purpose and
 * access to location data). Append-only (trigger): a new decision is a new row;
 * the latest row per user and type is the current decision.
 */
export const consentRecords = table(
  'consent_records',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    deviceId: uuid().references(() => devices.id),
    type: text({ enum: CONSENT_TYPES }).notNull(),
    /** Version of the notice the user saw (platform setting privacy.locationNoticeVersion). */
    version: text().notNull(),
    outcome: text({ enum: CONSENT_OUTCOMES }).notNull(),
    details: jsonb().$type<ConsentDetails>(),
    /** Device time of the decision (captured offline). */
    clientRecordedAt: tstz(),
    /** Client idempotency key for offline replay. */
    clientRequestId: text(),
    recordedAt: createdAt(),
  },
  (t) => [
    index('consent_records_company_idx').on(t.companyId, t.recordedAt),
    index('consent_records_user_idx').on(t.userId, t.type, t.recordedAt),
    uniqueIndex('consent_records_client_request_uq')
      .on(t.userId, t.clientRequestId)
      .where(sql`${t.clientRequestId} is not null`),
  ],
);

// ------------------------------------------------------------------ support access (BRD p4, p5; S20, S20-A, C51, T04)
/** S20 scope (C51 job_read_only = job_record). */
export const SUPPORT_SCOPE_TYPES = ['upload_event', 'delivery_log', 'invoice_check', 'job_record', 'user_access'] as const;
export type SupportScopeType = (typeof SUPPORT_SCOPE_TYPES)[number];

export const SUPPORT_GRANT_STATUSES = [
  /** Awaiting the company's decision. */
  'pending',
  /** Granted and running (C51 "granted"). */
  'active',
  'declined',
  /** Withdrawn by the requester while pending (S20-A). */
  'withdrawn',
  /** No decision before requestExpiresAt (S20 "Not answered"). */
  'lapsed',
  /** Ended early by the company (C51 "Revoke access now"). */
  'revoked',
  /** Ended early by platform support (S20-A "End access now"). */
  'ended',
  /** Reached expiresAt. */
  'expired',
] as const;
export type SupportGrantStatus = (typeof SUPPORT_GRANT_STATUSES)[number];

/**
 * Temporary, company-approved support access (BRD p4: no routine access to
 * customer evidence; BRD p5: request, scope, tenant approval, expiry, early
 * revocation). The timer starts at grant: expiresAt = startsAt + durationMinutes.
 * Pending requests lapse at requestExpiresAt. One pending or active request per
 * company, scope and job (409 DUPLICATE_SUPPORT_REQUEST). Download is never allowed.
 */
export const supportGrants = table(
  'support_grants',
  {
    id: pk(),
    /** Support ticket reference, e.g. SUP-081 (S20 ticketRef; C51 number). */
    reference: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    requestedBy: uuid()
      .notNull()
      .references(() => users.id),
    scopeType: text({ enum: SUPPORT_SCOPE_TYPES }).notNull(),
    /**
     * Job the request is limited to (required for upload_event and job_record).
     * The foreign key to jobs is added in SQL because work.ts imports this file.
     */
    jobId: uuid(),
    /** Asset or upload id quoted in the ticket (upload_event; blank = the job's latest failed upload). */
    uploadRef: text(),
    /** Reason shown to the company approver (S20 reason, 10–500 characters; BRD p15 purpose). */
    purpose: text().notNull(),
    durationMinutes: integer().notNull(),
    /** Always false (S20 DB CHECK; C51 "Evidence download: Denied"). */
    downloadAllowed: boolean().notNull().default(false),
    status: text({ enum: SUPPORT_GRANT_STATUSES }).notNull().default('pending'),
    /** Pending requests lapse here (createdAt + support.requestLapseHours). */
    requestExpiresAt: tstz().notNull(),
    withdrawnBy: uuid(),
    withdrawnAt: tstz(),
    /** Company decision (grant or decline) by a member holding support.approve. */
    decidedBy: uuid(),
    decidedAt: tstz(),
    /** Decline reason (optional, at most 500 characters, C51). */
    decisionNote: text(),
    /** Grant window (C51 grantedFrom / grantedUntil). */
    startsAt: tstz(),
    expiresAt: tstz(),
    revokedBy: uuid(),
    revokedAt: tstz(),
    revokedReason: text(),
    endedBy: uuid(),
    endedAt: tstz(),
    endReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('support_grants_reference_uq').on(t.reference),
    index('support_grants_company_idx').on(t.companyId, t.status),
    index('support_grants_requester_idx').on(t.requestedBy, t.createdAt),
    uniqueIndex('support_grants_open_uq')
      .on(t.companyId, t.scopeType, sql`coalesce(${t.jobId}, '00000000-0000-0000-0000-000000000000'::uuid)`)
      .where(sql`${t.status} in ('pending', 'active')`),
    index('support_grants_lapse_idx')
      .on(t.requestExpiresAt)
      .where(sql`${t.status} = 'pending'`),
    index('support_grants_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'active'`),
    check('support_grants_reference_ck', sql`${t.reference} ~ '^[A-Z]{2,5}-[0-9]{1,8}$'`),
    check('support_grants_purpose_ck', sql`char_length(${t.purpose}) between 10 and 500`),
    check('support_grants_duration_ck', sql`${t.durationMinutes} between 1 and 1440`),
    check('support_grants_no_download_ck', sql`not ${t.downloadAllowed}`),
    check('support_grants_decision_note_ck', sql`${t.decisionNote} is null or char_length(${t.decisionNote}) <= 500`),
    check('support_grants_job_scope_ck', sql`${t.scopeType} not in ('upload_event', 'job_record') or ${t.jobId} is not null`),
    check('support_grants_upload_ref_ck', sql`${t.uploadRef} is null or ${t.scopeType} = 'upload_event'`),
    check('support_grants_window_ck', sql`${t.startsAt} is null or ${t.expiresAt} is null or ${t.expiresAt} > ${t.startsAt}`),
    check(
      'support_grants_status_ck',
      sql`(${t.status} = 'pending' and ${t.decidedAt} is null and ${t.startsAt} is null)
        or (${t.status} = 'active' and ${t.decidedAt} is not null and ${t.startsAt} is not null and ${t.expiresAt} is not null)
        or (${t.status} = 'declined' and ${t.decidedAt} is not null and ${t.startsAt} is null)
        or (${t.status} = 'withdrawn' and ${t.withdrawnAt} is not null and ${t.startsAt} is null)
        or (${t.status} = 'lapsed' and ${t.decidedAt} is null and ${t.startsAt} is null)
        or (${t.status} = 'revoked' and ${t.revokedAt} is not null and ${t.startsAt} is not null)
        or (${t.status} = 'ended' and ${t.endedAt} is not null and ${t.startsAt} is not null)
        or (${t.status} = 'expired' and ${t.startsAt} is not null and ${t.expiresAt} is not null)`,
    ),
  ],
);

export const SUPPORT_ACCESS_ACTIONS = ['resource_viewed', 'list_viewed', 'download_attempt'] as const;
export type SupportAccessAction = (typeof SUPPORT_ACCESS_ACTIONS)[number];

/**
 * Every read made under a support grant, allowed or denied (S20-A access log,
 * C51 activity, BRD p5 "every file access"). Append-only (trigger). Visible to
 * the company it concerns.
 */
export const supportAccessEvents = table(
  'support_access_events',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    supportGrantId: uuid()
      .notNull()
      .references(() => supportGrants.id),
    actorUserId: uuid()
      .notNull()
      .references(() => users.id),
    action: text({ enum: SUPPORT_ACCESS_ACTIONS }).notNull(),
    /** e.g. job, evidence_asset, upload_session, message_delivery, invoice, payment, membership. */
    objectType: text().notNull(),
    /** Id or reference of the object; null for list views. */
    objectId: text(),
    result: text({ enum: ['allowed', 'denied'] }).notNull(),
    /** Why access was refused, e.g. GRANT_NOT_ACTIVE, OUT_OF_SCOPE, DOWNLOAD_NOT_ALLOWED. */
    denialCode: text(),
    correlationId: text(),
    ip: text(),
    userAgent: text(),
    occurredAt: createdAt(),
  },
  (t) => [
    index('support_access_events_company_idx').on(t.companyId, t.occurredAt),
    index('support_access_events_grant_idx').on(t.supportGrantId, t.occurredAt),
    check('support_access_events_denial_ck', sql`(${t.result} = 'denied') = (${t.denialCode} is not null)`),
  ],
);
