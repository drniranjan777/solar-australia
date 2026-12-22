import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  type PgTableExtraConfigValue,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AuState } from '../../common/validation/au';
import { createdAt, EQUIPMENT_CATEGORIES, JOB_ROLES, JOB_TYPES, type JobType, pk, rowVersion, tstz, updatedAt, table } from './_common';
import { companies, companyPartners, type CredentialType, credentials, devices, memberships, users } from './identity';
import {
  EVIDENCE_TYPES,
  type ProductSnapshot,
  productVersions,
  products,
  stcRuleVersions,
  TASK_ROLE_TYPES,
  TASK_STAGES,
  taskAssignmentGroups,
  taskDefinitions,
  templateVersions,
} from './master';

/*
 * Tenant work records (BRD p7–p10, p14): customer -> site (versioned pin) -> job -> equipment
 * snapshot, team, assignment plan, visits, tasks and slots; job history; field check-ins, site
 * review requests, field submissions and offline package downloads.
 *
 * Every table is tenant-owned: company_id NOT NULL with an index led by company_id and the standard
 * tenant_isolation row-level security policy (database/migrations). Customer and site rows hold
 * personal information; platform screens never need them (BRD p14–p15). Statuses are exported const
 * arrays; who changed a status and when is stored on the row and in the append-only history tables.
 *
 * Actor columns named *By hold users.id (soft reference, as elsewhere in the schema); business
 * relations to people (assignees, reviewers, team) reference memberships.
 */

// ------------------------------------------------------------------ customers (C03, C32, UI-CA-03)
export const CUSTOMER_TYPES = ['individual', 'organisation'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

/** Channel the customer prefers for job updates and signing links. */
export const CUSTOMER_CONTACT_CHANNELS = ['email', 'sms', 'phone'] as const;
export type CustomerContactChannel = (typeof CUSTOMER_CONTACT_CHANNELS)[number];

/**
 * Why a contact channel is missing (BRD p7 "Explain any missing contact channel"; C03 "Not
 * available"): no_landline applies to phone only, no_mobile to mobile only; "other" needs a note.
 */
export const CUSTOMER_MISSING_CHANNEL_REASONS = ['no_landline', 'no_mobile', 'declined', 'other'] as const;
export type CustomerMissingChannelReasonCode = (typeof CUSTOMER_MISSING_CHANNEL_REASONS)[number];

export interface CustomerMissingChannelReason {
  code: CustomerMissingChannelReasonCode;
  /** Required for "other"; at most 200 characters (C03). */
  note?: string;
}

/** Value of customers.missingChannelReasons: one entry per channel left blank. */
export interface CustomerMissingChannelReasons {
  phone?: CustomerMissingChannelReason;
  mobile?: CustomerMissingChannelReason;
  email?: CustomerMissingChannelReason;
}

/**
 * Customer of an installation company (BRD p7 step 1: individual or organisation; one customer, many
 * sites). Drafts autosave partial details, so names are required at assignment (C03 "Assign" rules),
 * not by the database; the server stores only the selected type's fields. Matching on mobile or
 * email only suggests an existing customer (C03 "Existing customer found"); duplicates are allowed.
 * Archived customers are read-only.
 */
export const customers = table(
  'customers',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    type: text({ enum: CUSTOMER_TYPES }).notNull(),
    /** Individual only; 1–60 characters each. */
    firstName: text(),
    lastName: text(),
    /** Organisation only; 1–120 characters each. */
    organisationName: text(),
    /** 11 digits without spaces; check digit validated by the API (C03). */
    abn: text(),
    contactName: text(),
    /** "Amelia Park" or the organisation name; lists, search, sorting and the field app (M33). */
    displayName: text().generatedAlwaysAs(
      sql`case when type = 'organisation' then nullif(btrim(coalesce(organisation_name, '')), '') else nullif(btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '') end`,
    ),
    /** Stored lower-case and trimmed; at most 254 characters. */
    email: text(),
    /** Landline or 13/1300/1800 number, normalised by normaliseAuPhone (E.164 for landlines). */
    phone: text(),
    /** Australian mobile in E.164 (+614XXXXXXXX). */
    mobile: text(),
    /** Reason per blank channel (C03; replaces the former single missingChannelReason text). */
    missingChannelReasons: jsonb().$type<CustomerMissingChannelReasons>().notNull().default({}),
    preferredChannel: text({ enum: CUSTOMER_CONTACT_CHANNELS }),
    notes: text(),
    createdBy: uuid(),
    updatedBy: uuid(),
    archivedAt: tstz(),
    archivedBy: uuid(),
    /** Identity removed by an approved personal-data request (privacy_requests); final. */
    deidentifiedAt: tstz(),
    deidentifiedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('customers_company_idx').on(t.companyId, t.createdAt),
    // C32 sort and search by name; C03 existing-customer match on mobile or email (suggestion only, never unique).
    index('customers_company_name_idx').on(t.companyId, sql`lower(${t.displayName})`),
    index('customers_company_mobile_idx')
      .on(t.companyId, t.mobile)
      .where(sql`${t.mobile} is not null`),
    index('customers_company_phone_idx')
      .on(t.companyId, t.phone)
      .where(sql`${t.phone} is not null`),
    index('customers_company_email_idx')
      .on(t.companyId, t.email)
      .where(sql`${t.email} is not null`),
    // A draft customer needs at least one identifying value; names are enforced at assignment.
    check(
      'customers_name_ck',
      sql`num_nonnulls(${t.firstName}, ${t.lastName}, ${t.organisationName}, ${t.email}, ${t.phone}, ${t.mobile}) >= 1`,
    ),
    check(
      'customers_type_fields_ck',
      sql`(${t.type} = 'individual' and ${t.organisationName} is null and ${t.abn} is null and ${t.contactName} is null) or (${t.type} = 'organisation' and ${t.firstName} is null and ${t.lastName} is null)`,
    ),
    check(
      'customers_name_length_ck',
      sql`(${t.firstName} is null or char_length(btrim(${t.firstName})) between 1 and 60) and (${t.lastName} is null or char_length(btrim(${t.lastName})) between 1 and 60) and (${t.organisationName} is null or char_length(btrim(${t.organisationName})) between 1 and 120) and (${t.contactName} is null or char_length(btrim(${t.contactName})) between 1 and 120)`,
    ),
    // A de-identified customer is archived and carries no contact details, ABN or notes.
    check(
      'customers_deidentified_ck',
      sql`${t.deidentifiedAt} is null or (${t.archivedAt} is not null and num_nonnulls(${t.email}, ${t.phone}, ${t.mobile}, ${t.abn}, ${t.contactName}, ${t.notes}) = 0)`,
    ),
    check('customers_abn_ck', sql`${t.abn} is null or ${t.abn} ~ '^[0-9]{11}$'`),
    check(
      'customers_email_ck',
      sql`${t.email} is null or (${t.email} = lower(btrim(${t.email})) and char_length(${t.email}) <= 254 and ${t.email} like '%_@_%')`,
    ),
    check('customers_phone_ck', sql`${t.phone} is null or ${t.phone} ~ '^([+]61[23478][0-9]{8}|1[38]00[0-9]{6}|13[0-9]{4})$'`),
    check('customers_mobile_ck', sql`${t.mobile} is null or ${t.mobile} ~ '^[+]614[0-9]{8}$'`),
    // A channel that has a value carries no missing reason.
    check(
      'customers_missing_channel_ck',
      sql`jsonb_typeof(${t.missingChannelReasons}) = 'object' and (${t.phone} is null or ${t.missingChannelReasons} -> 'phone' is null) and (${t.mobile} is null or ${t.missingChannelReasons} -> 'mobile' is null) and (${t.email} is null or ${t.missingChannelReasons} -> 'email' is null)`,
    ),
    check('customers_notes_ck', sql`${t.notes} is null or char_length(${t.notes}) <= 2000`),
    check('customers_archived_ck', sql`${t.archivedAt} is null or ${t.archivedBy} is not null`),
  ],
);

// ------------------------------------------------------------------ sites and pins (C04, BRD p7, p9, p14)
/** Postal address when it differs from the site (C04 "Add a different postal address"). */
export interface PostalAddress {
  line1: string;
  line2?: string;
  suburb: string;
  state: AuState;
  postcode: string;
}

/** geocoded = placed from the address lookup; manual = dragged, clicked or typed (map outage); device = taken from a field GPS reading after a site review. */
export const SITE_PIN_SOURCES = ['geocoded', 'manual', 'device'] as const;
export type SitePinSource = (typeof SITE_PIN_SOURCES)[number];

/** C04 pin status pill: not confirmed • confirmed (v{n}) • address changed after confirmation. */
export const SITE_PIN_STATUSES = ['unconfirmed', 'confirmed', 'address_changed'] as const;
export type SitePinStatus = (typeof SITE_PIN_STATUSES)[number];

/**
 * Result of the last address lookup (C04): matched = the geocoder matched suburb + state + postcode;
 * unmatched = it could not ("We couldn't match this suburb, state and postcode", warning only);
 * unavailable = provider outage (BRD p14, manual entry and manual pin); not_checked = never looked up.
 */
export const SITE_GEOCODE_STATUSES = ['not_checked', 'matched', 'unmatched', 'unavailable'] as const;
export type SiteGeocodeStatus = (typeof SITE_GEOCODE_STATUSES)[number];

/**
 * Installation site with a confirmed, versioned map pin (BRD p7 step 2; p9 "each capture records the
 * site-pin version"; p14 "manually confirmed pin when lookup fails"). latitude/longitude hold the pin
 * shown on the map (an unconfirmed geocoded placement until confirmed); currentPinHistoryId is the
 * confirmed version every distance is measured against. Unit and street types come from the
 * address reference lists (platform settings address.unitTypes / address.streetTypes).
 */
export const sites = table(
  'sites',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    unitType: text(),
    /** At most 10 characters; required when a unit type is chosen (assignment rule). */
    unitNumber: text(),
    /** e.g. 18, 18A or 18-20 (C04). */
    streetNumber: text(),
    streetName: text(),
    streetType: text(),
    suburb: text(),
    /** AU_STATES code. */
    state: text().$type<AuState>(),
    postcode: text(),
    country: text().notNull().default('AU'),
    formattedAddress: text(),
    /** IANA time zone of the site (local capture times, due times; field-app-1 site.timezone). */
    timezone: text(),
    /** Geocoded address point (C04 "Re-centre"; pin distance warning against pinAddressWarningMetres). */
    addressLatitude: doublePrecision(),
    addressLongitude: doublePrecision(),
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    /** Number of the confirmed pin version; 0 until the first confirmation. */
    pinVersion: integer().notNull().default(0),
    /** Confirmed pin version of this site (sites_current_pin_fk). */
    currentPinHistoryId: uuid(),
    pinStatus: text({ enum: SITE_PIN_STATUSES }).notNull().default('unconfirmed'),
    pinSource: text({ enum: SITE_PIN_SOURCES }),
    pinConfirmedBy: uuid(),
    pinConfirmedAt: tstz(),
    /** When the address changed after the pin was confirmed (pin status "Address changed"). */
    addressChangedAt: tstz(),
    geocodeProvider: text(),
    geocodeReference: text(),
    geocodeStatus: text({ enum: SITE_GEOCODE_STATUSES }).notNull().default('not_checked'),
    geocodedAt: tstz(),
    postalSameAsSite: boolean().notNull().default(true),
    postalAddress: jsonb().$type<PostalAddress>(),
    /** Access note shared with the field team (field-app-1 site.access_note). */
    accessNotes: text(),
    createdBy: uuid(),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  // Explicit return type: the composite pin FK refers to site_pin_history, which refers back to sites.
  (t): PgTableExtraConfigValue[] => [
    index('sites_customer_idx').on(t.customerId),
    index('sites_company_postcode_idx').on(t.companyId, t.postcode),
    index('sites_company_suburb_idx').on(t.companyId, sql`lower(${t.suburb})`),
    // Target of jobs (customer_id, site_id): a job's site belongs to the job's customer.
    unique('sites_customer_id_uq').on(t.customerId, t.id),
    index('sites_company_customer_idx').on(t.companyId, t.customerId),
    // The confirmed pin version belongs to this site.
    foreignKey({
      name: 'sites_current_pin_fk',
      columns: [t.id, t.currentPinHistoryId],
      foreignColumns: [sitePinHistory.siteId, sitePinHistory.id],
    }),
    check('sites_geocoded_ck', sql`${t.geocodeStatus} in ('not_checked', 'unavailable') or ${t.geocodedAt} is not null`),
    check('sites_coordinates_ck', sql`(${t.latitude} is null) = (${t.longitude} is null)`),
    check('sites_address_point_ck', sql`(${t.addressLatitude} is null) = (${t.addressLongitude} is null)`),
    // C04 "Place the pin in Australia" (the API applies the spec bounds; Lord Howe Island lies at 159° E).
    check(
      'sites_pin_bounds_ck',
      sql`(${t.latitude} is null or (${t.latitude} between -44 and -9 and ${t.longitude} between 112 and 160)) and (${t.addressLatitude} is null or (${t.addressLatitude} between -44 and -9 and ${t.addressLongitude} between 112 and 160))`,
    ),
    check('sites_country_ck', sql`${t.country} = 'AU'`),
    check('sites_state_ck', sql`${t.state} is null or ${t.state} ~ '^(NSW|VIC|QLD|SA|WA|TAS|NT|ACT)$'`),
    check('sites_postcode_ck', sql`${t.postcode} is null or ${t.postcode} ~ '^(0[2-9][0-9]{2}|[1-9][0-9]{3})$'`),
    check(
      'sites_street_number_ck',
      sql`${t.streetNumber} is null or ${t.streetNumber} ~ '^[0-9]{1,5}[A-Za-z]?(-[0-9]{1,5}[A-Za-z]?)?$'`,
    ),
    check(
      'sites_address_lengths_ck',
      sql`(${t.unitNumber} is null or char_length(${t.unitNumber}) <= 10) and (${t.streetName} is null or char_length(${t.streetName}) <= 60) and (${t.suburb} is null or char_length(${t.suburb}) <= 60) and (${t.accessNotes} is null or char_length(${t.accessNotes}) <= 1000)`,
    ),
    check('sites_timezone_ck', sql`${t.timezone} is null or ${t.timezone} like 'Australia/%'`),
    check(
      'sites_pin_status_ck',
      sql`(${t.pinStatus} <> 'confirmed' or (${t.pinVersion} >= 1 and ${t.currentPinHistoryId} is not null and ${t.pinConfirmedAt} is not null and ${t.latitude} is not null)) and (${t.pinStatus} <> 'address_changed' or (${t.pinVersion} >= 1 and ${t.addressChangedAt} is not null))`,
    ),
    check('sites_pin_version_ck', sql`${t.pinVersion} >= 0 and (${t.pinVersion} = 0) = (${t.currentPinHistoryId} is null)`),
    check(
      'sites_postal_ck',
      sql`(${t.postalSameAsSite} and ${t.postalAddress} is null) or (not ${t.postalSameAsSite} and ${t.postalAddress} is not null)`,
    ),
  ],
);

// ------------------------------------------------------------------ jobs (C02–C09, C33, C38)
export const JOB_STATUSES = [
  'draft',
  'assigned',
  'in_progress',
  'field_submitted',
  'in_review',
  'correction',
  'approved',
  'exported',
  'on_hold',
  'cancelled',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/**
 * Allowed job status changes (BRD p10): Draft → Assigned when the admin confirms the validated job and
 * team; first accepted field activity → In progress; field submission → Checks (field_submitted, then
 * in_review); Review → Rework (correction) → back to review; Review → Approved → Exported; an
 * authorised material edit reopens checks (approved/exported → in_review); a hold resumes to the
 * status in statusBeforeHold. Spec aliases: checks = in_review, rework / correction_needed = correction.
 * The database enforces the same table (trigger jobs_status_transition_guard in 0001, SQLSTATE 23514
 * "job status change … is not allowed"); keep both in step.
 */
export const JOB_STATUS_TRANSITIONS: Readonly<Record<JobStatus, readonly JobStatus[]>> = {
  draft: ['assigned', 'cancelled'],
  assigned: ['in_progress', 'on_hold', 'cancelled'],
  in_progress: ['field_submitted', 'on_hold', 'cancelled'],
  field_submitted: ['in_review', 'correction', 'on_hold', 'cancelled'],
  in_review: ['correction', 'approved', 'on_hold', 'cancelled'],
  correction: ['field_submitted', 'in_review', 'on_hold', 'cancelled'],
  approved: ['exported', 'in_review'],
  exported: ['in_review'],
  on_hold: ['assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'cancelled'],
  cancelled: [],
};

export const WIZARD_STEPS = ['customer', 'site', 'equipment', 'details', 'team', 'review'] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

/** C04 connection type; kept separate from the job type (BRD p3 00:45). */
export const GRID_CONNECTION_TYPES = ['grid_connected', 'grid_with_storage', 'stand_alone'] as const;
export type GridConnectionType = (typeof GRID_CONNECTION_TYPES)[number];

/** C06 "How is this system being installed?" */
export const JOB_CLASSIFICATIONS = ['new', 'replacement', 'additional', 'extension'] as const;
export type JobClassification = (typeof JOB_CLASSIFICATIONS)[number];

export const JOB_BUILDING_STATUSES = ['existing', 'new_build', 'under_construction'] as const;
export type JobBuildingStatus = (typeof JOB_BUILDING_STATUSES)[number];

/** C06 "Property type". */
export const JOB_PROPERTY_USES = ['residential', 'school', 'commercial', 'other'] as const;
export type JobPropertyUse = (typeof JOB_PROPERTY_USES)[number];

/** C06 "Mounting": building or structure • ground mounted or free standing. */
export const JOB_MOUNTING_TYPES = ['building', 'ground'] as const;
export type JobMountingType = (typeof JOB_MOUNTING_TYPES)[number];

/**
 * C06 deeming period: "maximum" = the maximum eligible period of the published rule version for the
 * installation date (years resolved from the rule, never hard-coded); "specified" = a listed option.
 */
export const DEEMING_PERIOD_MODES = ['maximum', 'specified'] as const;
export type DeemingPeriodMode = (typeof DEEMING_PERIOD_MODES)[number];

/** Stored result of GET /jobs/{id}/validation (C02 "{n} required items", C08, C38). */
export const JOB_VALIDATION_STATUSES = ['not_checked', 'incomplete', 'ready'] as const;
export type JobValidationStatus = (typeof JOB_VALIDATION_STATUSES)[number];

/** Reason codes for cancelling a job; "other" needs cancelReason (C03 "Discard draft" sends draft_discarded). */
export const JOB_CANCEL_REASONS = ['draft_discarded', 'customer_cancelled', 'duplicate', 'other'] as const;
export type JobCancelReason = (typeof JOB_CANCEL_REASONS)[number];

/**
 * Indicative estimate state mirrored from the current stc_estimates row for lists, sorting and the
 * C02 selection (BRD p11: an unavailable estimate is never zero). none = never calculated;
 * invalidated = a material edit or input change made it out of date (C09 "Estimate out of date").
 */
export const JOB_ESTIMATE_STATUSES = ['none', 'current', 'unavailable', 'invalidated'] as const;
export type JobEstimateStatus = (typeof JOB_ESTIMATE_STATUSES)[number];

/** C33 "Audit issues" filter: no open issue • open issue • escalated (compliance hold). */
export const JOB_AUDIT_ISSUE_STATES = ['none', 'open', 'escalated'] as const;
export type JobAuditIssueState = (typeof JOB_AUDIT_ISSUE_STATES)[number];

/** C06 previous system (replacement, additional, extension). */
export interface PreviousSystem {
  description?: string;
  removedUnits?: Array<{ category: string; brand?: string; model?: string; quantity?: number }>;
  /** 1990 to the current year. */
  installedYear?: number;
  /** ≥ 0, two decimal places. */
  capacityKw?: number;
}

/**
 * An STC job (BRD p7, p10, p14). The job number is issued once from job_number_sequences and never
 * reused (BRD p7). materialVersion is the job revision ("v2"): it bumps on material edits, which
 * reopen checks and invalidate dependent signatures, estimates and packs (BRD p10). packageVersion
 * bumps on any change to the offline job package (field-app-1 §0.6; ETag with materialVersion).
 * Lifecycle columns record who made the latest change of each kind; job_state_history keeps all of them.
 */
export const jobs = table(
  'jobs',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    /** Issued once from the tenant sequence, e.g. SL-1048 */
    jobNumber: text().notNull(),
    /** Numeric part of jobNumber: numeric sorting and never-reused numbering (C02 sort jobNumber). */
    jobSequenceNo: integer().notNull(),
    /** Company's own reference, e.g. BL-2041; reuse is a warning (C03). */
    reference: text(),
    name: text(),
    jobType: text({ enum: JOB_TYPES }).notNull(),
    status: text({ enum: JOB_STATUSES }).notNull().default('draft'),
    /** When the status last changed ("status since"). */
    statusChangedAt: tstz().notNull().defaultNow(),
    /** Material version: bumps when signed or reported content changes (BRD p10). */
    materialVersion: integer().notNull().default(1),
    /** Offline package version (ETag input): bumps on any package change, material or not (BRD p8). */
    packageVersion: integer().notNull().default(1),
    packageUpdatedAt: tstz(),
    partnerId: uuid().references(() => companyPartners.id),
    retailerId: uuid().references(() => companyPartners.id),
    customerId: uuid().references(() => customers.id),
    siteId: uuid().references(() => sites.id),
    clientType: text({ enum: CUSTOMER_TYPES }),
    /** "Customer success manager" (C33 accountManagerIds). */
    accountManagerMembershipId: uuid().references(() => memberships.id),
    /** Reviewer pre-selected from company settings and notified on field submission (field-app-2 reviewer). */
    reviewerMembershipId: uuid().references(() => memberships.id),
    installationDate: date(),
    /** Arrival and expected finish on the installation date (C07 "Arrival"). */
    scheduledStartAt: tstz(),
    scheduledEndAt: tstz(),
    gridConnection: text({ enum: GRID_CONNECTION_TYPES }),
    /** Kept but not submitted for stand-alone systems (BRD p7 "Disable inapplicable grid identifiers"). */
    nmi: text(),
    meterNumber: text(),
    gridApplicationRef: text(),
    classification: text({ enum: JOB_CLASSIFICATIONS }),
    previousSystem: jsonb().$type<PreviousSystem>(),
    buildingStatus: text({ enum: JOB_BUILDING_STATUSES }),
    propertyUse: text({ enum: JOB_PROPERTY_USES }),
    /** 1, 2 or 3 (= three or more storeys). */
    storeys: integer(),
    mounting: text({ enum: JOB_MOUNTING_TYPES }),
    deemingPeriodMode: text({ enum: DEEMING_PERIOD_MODES }),
    /** Years of the chosen option from the applicable published rule version (C06 rule-options). */
    deemingPeriodYears: integer(),
    /** Published PV rule version the deeming options came from; re-resolved when the date or region changes (BRD p3, p11). */
    deemingRuleVersionId: uuid().references(() => stcRuleVersions.id),
    /**
     * PV system class (BRD-p11-06), one of validInputs.systemClasses of the applicable PV rule version
     * (GET /jobs/:id/rule-options). Free text by design: the eligible classes are versioned rule data, not an enum.
     */
    pvSystemClass: text(),
    previousFailedClaim: boolean(),
    previousFailedClaimNotes: text(),
    multipleSystemsAtAddress: boolean(),
    /** Conditional task inputs evaluated at assignment (ARR-04, DOC-01; Task_matrix). */
    meterBoxSeparate: boolean(),
    /** Switchboards on site: quantity basis of "One per required board" tasks (S12 per_required_board, ARR-03). */
    requiredBoardCount: integer().notNull().default(1),
    coesRequired: boolean().notNull().default(true),
    /** "Additional details", shared with the field team and included in the job package. */
    notes: text(),
    /** Locked when the job is assigned; later checklist versions never apply retroactively (T01). */
    templateVersionId: uuid().references(() => templateVersions.id),
    wizardStep: text({ enum: WIZARD_STEPS }).notNull().default('customer'),
    completedSteps: text({ enum: WIZARD_STEPS }).array().notNull().default(sql`array[]::text[]`),
    /** Steps opened at least once; a visited step with missing items shows red in the steps bar (§0.8). */
    visitedSteps: text({ enum: WIZARD_STEPS }).array().notNull().default(sql`array[]::text[]`),
    /** Latest stored validation result (C02 draft rows, C08, C38); recomputed on every save. */
    validationStatus: text({ enum: JOB_VALIDATION_STATUSES }).notNull().default('not_checked'),
    missingRequiredCount: integer().notNull().default(0),
    beforeApprovalCount: integer().notNull().default(0),
    validationCheckedAt: tstz(),
    /** Capacity summary computed from the equipment snapshot (BRD p7). */
    dcKw: numeric({ precision: 10, scale: 3 }),
    acKw: numeric({ precision: 10, scale: 3 }),
    batteryNominalKwh: numeric({ precision: 10, scale: 3 }),
    batteryUsableKwh: numeric({ precision: 10, scale: 3 }),
    panelCount: integer().notNull().default(0),
    inverterCount: integer().notNull().default(0),
    batteryModuleCount: integer().notNull().default(0),
    /** Current stc_estimates row (outputs domain). FK jobs_current_estimate_fk is added in the security migration to avoid a work <-> outputs import cycle. */
    currentEstimateId: uuid(),
    estimateStatus: text({ enum: JOB_ESTIMATE_STATUSES }).notNull().default('none'),
    /** Total, PV and battery STCs of the current estimate (C02 sort and selection, CSV columns); null unless current. */
    estimatedStcs: integer(),
    estimatedPvStcs: integer(),
    estimatedBatteryStcs: integer(),
    estimateUpdatedAt: tstz(),
    /**
     * Job read-model flags behind the C33 filters and the C01/C02 lists (company-admin-1 §0.7),
     * recomputed by the job service whenever equipment, tasks or review issues change.
     */
    productVerified: boolean().notNull().default(false),
    installationVerified: boolean().notNull().default(false),
    auditIssueState: text({ enum: JOB_AUDIT_ISSUE_STATES }).notNull().default('none'),
    readModelUpdatedAt: tstz(),
    /** Idempotency-Key of POST /jobs (first save) and POST /jobs/{id}/assignments (C03, C08). */
    createIdempotencyKey: text(),
    assignIdempotencyKey: text(),
    assignedAt: tstz(),
    assignedBy: uuid(),
    /** First accepted field activity: the job moves to in_progress (BRD p10). */
    firstFieldActivityAt: tstz(),
    firstFieldActivityBy: uuid(),
    fieldSubmittedAt: tstz(),
    fieldSubmittedBy: uuid(),
    latestFieldSubmissionId: uuid().references((): AnyPgColumn => fieldSubmissions.id),
    reviewStartedAt: tstz(),
    reviewStartedBy: uuid(),
    /** Latest Review → Rework (BRD p10). */
    correctionRequestedAt: tstz(),
    correctionRequestedBy: uuid(),
    approvedAt: tstz(),
    approvedBy: uuid(),
    /** Revision that was approved ("v2"); stays when a material edit reopens review. */
    approvedMaterialVersion: integer(),
    exportedAt: tstz(),
    exportedBy: uuid(),
    onHoldAt: tstz(),
    onHoldBy: uuid(),
    holdReason: text(),
    /** Status to resume when the hold is released. */
    statusBeforeHold: text({ enum: JOB_STATUSES }),
    /** Latest reopen by a material edit (approved/exported → in_review); history in job_material_changes. */
    reopenedAt: tstz(),
    reopenedBy: uuid(),
    reopenReason: text(),
    cancelledAt: tstz(),
    cancelledBy: uuid(),
    cancelReasonCode: text({ enum: JOB_CANCEL_REASONS }),
    cancelReason: text(),
    /**
     * External registry status (BRD p10 "track any external registry status separately from the
     * internal job status"): manual entry only, no registry integration. Values come from platform
     * setting jobs.externalStatusOptions (codes, not an enum: the list is configurable); every change
     * is recorded in job_external_status_events and audited. Never drives job.status.
     */
    externalStatus: text(),
    /** Registry reference (e.g. the external submission or PVD number), free text. */
    externalReference: text(),
    externalStatusUpdatedAt: tstz(),
    externalStatusUpdatedBy: uuid(),
    createdBy: uuid(),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('jobs_number_uq').on(t.companyId, t.jobNumber),
    // C02/C33 external status filter.
    index('jobs_company_external_status_idx')
      .on(t.companyId, t.externalStatus)
      .where(sql`${t.externalStatus} is not null`),
    uniqueIndex('jobs_sequence_uq').on(t.companyId, t.jobSequenceNo),
    index('jobs_company_status_idx').on(t.companyId, t.status),
    index('jobs_company_installation_idx').on(t.companyId, t.installationDate),
    // C01 KPI counts and C27 operations figures: status per installation-date range (BRD p5).
    index('jobs_company_status_installation_idx').on(t.companyId, t.status, t.installationDate),
    // Case-insensitive reference reuse warning (C03) and search.
    index('jobs_company_reference_idx').on(t.companyId, sql`lower(${t.reference})`),
    // C08 possible duplicate: same site on the same installation date.
    index('jobs_company_site_date_idx').on(t.companyId, t.siteId, t.installationDate),
    // C32 "Latest job" per customer.
    index('jobs_customer_idx').on(t.customerId, t.createdAt),
    index('jobs_company_reviewer_idx')
      .on(t.companyId, t.reviewerMembershipId, t.status)
      .where(sql`${t.reviewerMembershipId} is not null`),
    index('jobs_company_account_manager_idx')
      .on(t.companyId, t.accountManagerMembershipId)
      .where(sql`${t.accountManagerMembershipId} is not null`),
    // C02 "Est. STCs" sort and C33 filters.
    index('jobs_company_estimate_idx').on(t.companyId, t.estimatedStcs),
    index('jobs_company_created_idx').on(t.companyId, t.createdAt),
    index('jobs_company_partner_idx')
      .on(t.companyId, t.partnerId)
      .where(sql`${t.partnerId} is not null`),
    index('jobs_company_retailer_idx')
      .on(t.companyId, t.retailerId)
      .where(sql`${t.retailerId} is not null`),
    uniqueIndex('jobs_create_idempotency_uq')
      .on(t.companyId, t.createIdempotencyKey)
      .where(sql`${t.createIdempotencyKey} is not null`),
    uniqueIndex('jobs_assign_idempotency_uq')
      .on(t.companyId, t.assignIdempotencyKey)
      .where(sql`${t.assignIdempotencyKey} is not null`),
    foreignKey({
      name: 'jobs_customer_site_fk',
      columns: [t.customerId, t.siteId],
      foreignColumns: [sites.customerId, sites.id],
    }),
    check(
      'jobs_number_ck',
      sql`${t.jobSequenceNo} >= 1 and ${t.jobNumber} ~ '^[A-Z][A-Z0-9]{0,5}-[1-9][0-9]*$' and ${t.jobNumber} = split_part(${t.jobNumber}, '-', 1) || '-' || ${t.jobSequenceNo}::text`,
    ),
    check('jobs_storeys_ck', sql`${t.storeys} is null or ${t.storeys} between 1 and 3`),
    check('jobs_name_ck', sql`${t.name} is null or char_length(btrim(${t.name})) between 1 and 120`),
    check('jobs_reference_ck', sql`${t.reference} is null or (char_length(${t.reference}) between 1 and 40 and ${t.reference} ~ '^[A-Za-z0-9 _/-]+$')`),
    check('jobs_nmi_ck', sql`${t.nmi} is null or ${t.nmi} ~ '^[A-Z0-9]{10,11}$'`),
    check('jobs_meter_number_ck', sql`${t.meterNumber} is null or ${t.meterNumber} ~ '^[A-Za-z0-9-]{1,20}$'`),
    check('jobs_grid_application_ref_ck', sql`${t.gridApplicationRef} is null or char_length(${t.gridApplicationRef}) <= 40`),
    check(
      'jobs_text_lengths_ck',
      sql`(${t.notes} is null or char_length(${t.notes}) <= 2000) and (${t.previousFailedClaimNotes} is null or char_length(${t.previousFailedClaimNotes}) <= 1000) and (${t.holdReason} is null or char_length(${t.holdReason}) <= 500) and (${t.cancelReason} is null or char_length(${t.cancelReason}) <= 500) and (${t.reopenReason} is null or char_length(${t.reopenReason}) <= 500)`,
    ),
    check('jobs_schedule_ck', sql`${t.scheduledStartAt} is null or ${t.scheduledEndAt} is null or ${t.scheduledEndAt} > ${t.scheduledStartAt}`),
    check(
      'jobs_deeming_ck',
      sql`(${t.deemingPeriodMode} is distinct from 'specified' or ${t.deemingPeriodYears} is not null) and (${t.deemingPeriodYears} is null or ${t.deemingPeriodYears} > 0)`,
    ),
    check(
      'jobs_versions_ck',
      sql`${t.materialVersion} >= 1 and ${t.packageVersion} >= 1 and (${t.approvedMaterialVersion} is null or ${t.approvedMaterialVersion} between 1 and ${t.materialVersion})`,
    ),
    check(
      'jobs_counts_ck',
      sql`${t.panelCount} >= 0 and ${t.inverterCount} >= 0 and ${t.batteryModuleCount} >= 0 and ${t.missingRequiredCount} >= 0 and ${t.beforeApprovalCount} >= 0 and (${t.estimatedStcs} is null or ${t.estimatedStcs} >= 0)`,
    ),
    check('jobs_validation_ck', sql`${t.validationStatus} <> 'ready' or ${t.missingRequiredCount} = 0`),
    check('jobs_required_board_count_ck', sql`${t.requiredBoardCount} >= 1`),
    check(
      'jobs_estimate_ck',
      sql`(${t.estimateStatus} = 'current') = (${t.estimatedStcs} is not null) and (${t.estimatedPvStcs} is null or ${t.estimatedPvStcs} >= 0) and (${t.estimatedBatteryStcs} is null or ${t.estimatedBatteryStcs} >= 0) and (${t.estimatedPvStcs} is null or ${t.estimatedBatteryStcs} is null or ${t.estimatedStcs} = ${t.estimatedPvStcs} + ${t.estimatedBatteryStcs}) and (${t.estimateStatus} = 'none' or ${t.estimateUpdatedAt} is not null)`,
    ),
    // T03: after assignment the grid branch is set, the NMI is present unless stand-alone, and the grid type matches the job type (C04 grid conflict).
    check(
      'jobs_assigned_grid_ck',
      sql`${t.status} in ('draft', 'cancelled') or (${t.gridConnection} is not null and ${t.clientType} is not null and (${t.gridConnection} = 'stand_alone' or ${t.nmi} is not null) and not (${t.jobType} = 'PV' and ${t.gridConnection} = 'grid_with_storage') and not (${t.jobType} = 'PVB' and ${t.gridConnection} = 'grid_connected'))`,
    ),
    // Assignment needs the customer, site, installation date and pinned checklist (C08); they stay set afterwards.
    check(
      'jobs_assigned_fields_ck',
      sql`${t.status} in ('draft', 'cancelled') or (${t.customerId} is not null and ${t.siteId} is not null and ${t.installationDate} is not null and ${t.templateVersionId} is not null and ${t.assignedAt} is not null)`,
    ),
    check('jobs_field_submitted_ck', sql`${t.status} <> 'field_submitted' or ${t.fieldSubmittedAt} is not null`),
    check(
      'jobs_approved_ck',
      sql`${t.status} not in ('approved', 'exported') or (${t.approvedAt} is not null and ${t.approvedBy} is not null and ${t.approvedMaterialVersion} is not null)`,
    ),
    check('jobs_exported_ck', sql`${t.status} <> 'exported' or ${t.exportedAt} is not null`),
    check(
      'jobs_on_hold_ck',
      sql`(${t.status} <> 'on_hold' or (${t.onHoldAt} is not null and ${t.holdReason} is not null and ${t.statusBeforeHold} is not null)) and (${t.statusBeforeHold} is null or ${t.statusBeforeHold} in ('assigned', 'in_progress', 'field_submitted', 'in_review', 'correction'))`,
    ),
    check(
      'jobs_cancelled_ck',
      sql`(${t.status} <> 'cancelled' or (${t.cancelledAt} is not null and ${t.cancelReasonCode} is not null)) and (${t.cancelReasonCode} is distinct from 'other' or ${t.cancelReason} is not null)`,
    ),
    check('jobs_reopened_ck', sql`${t.reopenedAt} is null or ${t.reopenReason} is not null`),
    check(
      'jobs_external_status_ck',
      sql`(${t.externalStatus} is null or ${t.externalStatus} ~ '^[a-z][a-z0-9_]{0,39}$') and (${t.externalReference} is null or char_length(btrim(${t.externalReference})) between 1 and 60) and ((${t.externalStatus} is null and ${t.externalReference} is null) or (${t.externalStatusUpdatedAt} is not null and ${t.externalStatusUpdatedBy} is not null))`,
    ),
  ],
);

/**
 * Per-tenant job number sequence (BRD p7 "Issue a unique job number once"). Created with the company's
 * prefix (company setting defaultJobPrefix, else platform setting jobs.defaultNumberPrefix) and first
 * number (platform setting jobs.firstNumber); issued with UPDATE … RETURNING under the row lock.
 */
export const jobNumberSequences = table(
  'job_number_sequences',
  {
    companyId: uuid()
      .primaryKey()
      .references(() => companies.id),
    prefix: text().notNull(),
    nextValue: integer().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('job_number_sequences_prefix_ck', sql`${t.prefix} ~ '^[A-Z][A-Z0-9]{0,5}$'`),
    check('job_number_sequences_next_ck', sql`${t.nextValue} >= 1`),
  ],
);

/**
 * Site pin versions (BRD p7 "store coordinates and pin history"; p9 "site-pin version"). Append-only:
 * evidence and check-ins keep the version current at capture. A change after assignment needs a
 * reason (C04 modal, ≤ 500) and refreshes the job package.
 */
export const sitePinHistory = table(
  'site_pin_history',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    siteId: uuid()
      .notNull()
      .references(() => sites.id),
    versionNo: integer().notNull(),
    latitude: doublePrecision().notNull(),
    longitude: doublePrecision().notNull(),
    source: text({ enum: SITE_PIN_SOURCES }).notNull(),
    /** Metres from the geocoded address point (audit site.pin_confirmed; pinAddressWarningMetres). */
    distanceFromAddressM: numeric({ precision: 9, scale: 2 }),
    /** Job whose assigned team was affected (pin changed after assignment). */
    jobId: uuid().references((): AnyPgColumn => jobs.id),
    afterAssignment: boolean().notNull().default(false),
    /** Site review request the change resolves (pin moved or re-confirmed after M09). */
    siteReviewRequestId: uuid().references((): AnyPgColumn => siteReviewRequests.id),
    reason: text(),
    changedBy: uuid(),
    /** Membership of changedBy in this company (null for platform support). */
    changedByMembershipId: uuid().references(() => memberships.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('site_pin_history_version_uq').on(t.siteId, t.versionNo),
    index('site_pin_history_company_idx').on(t.companyId, t.createdAt),
    // Target of field_check_ins and site_review_requests (site_id, site_pin_history_id).
    unique('site_pin_history_site_id_uq').on(t.siteId, t.id),
    check('site_pin_history_version_ck', sql`${t.versionNo} >= 1`),
    check('site_pin_history_bounds_ck', sql`${t.latitude} between -44 and -9 and ${t.longitude} between 112 and 160`),
    check('site_pin_history_distance_ck', sql`${t.distanceFromAddressM} is null or ${t.distanceFromAddressM} >= 0`),
    check('site_pin_history_reason_ck', sql`${t.reason} is null or char_length(${t.reason}) <= 500`),
    check(
      'site_pin_history_after_assignment_ck',
      sql`not ${t.afterAssignment} or (${t.jobId} is not null and char_length(btrim(coalesce(${t.reason}, ''))) >= 1)`,
    ),
  ],
);

// ------------------------------------------------------------------ equipment lines (C05, C11)
/** valid • stale (a newer catalogue revision exists) • expired (not listed on the installation date). */
export const JOB_EQUIPMENT_SNAPSHOT_STATUSES = ['valid', 'stale', 'expired'] as const;
export type JobEquipmentSnapshotStatus = (typeof JOB_EQUIPMENT_SNAPSHOT_STATUSES)[number];

/** Listing state evaluated for the installation date (C05 selectability; §0.3 catalogue listing pill). */
export const JOB_EQUIPMENT_LISTING_STATES = ['active', 'expiring', 'pending_verification', 'not_yet_listed', 'expired', 'retired'] as const;
export type JobEquipmentListingState = (typeof JOB_EQUIPMENT_LISTING_STATES)[number];

/** Battery line settings (C05 "Describe the changed settings", ≤ 1,000 characters). */
export interface JobEquipmentBatterySettings {
  description?: string;
}

/**
 * Equipment line with a dated copy of the catalogue revision (BRD p6 "dated copy", revalidated at the
 * installation date; p7 several lines with positive whole quantities; separate energy units). A model
 * appears once per job. Lines are removed softly once the job is assigned (tasks, slots and serials
 * refer to them); removal and quantity changes after assignment are material changes.
 */
export const jobEquipment = table(
  'job_equipment',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    lineNo: integer().notNull(),
    category: text({ enum: EQUIPMENT_CATEGORIES }).notNull(),
    productId: uuid()
      .notNull()
      .references(() => products.id),
    productVersionId: uuid()
      .notNull()
      .references(() => productVersions.id),
    snapshot: jsonb().$type<ProductSnapshot>().notNull(),
    snapshotTakenAt: tstz().notNull().defaultNow(),
    snapshotStatus: text({ enum: JOB_EQUIPMENT_SNAPSHOT_STATUSES }).notNull().default('valid'),
    /** Latest "Use latest record" refresh (C05 modal); the previous revision is kept in job_material_changes / audit. */
    snapshotRefreshedAt: tstz(),
    snapshotRefreshedBy: uuid(),
    /** Listing state on listingCheckedOn (the installation date, or the check date while it is unset). */
    listingState: text({ enum: JOB_EQUIPMENT_LISTING_STATES }),
    listingCheckedOn: date(),
    listingCheckedAt: tstz(),
    /** Whole units, 1–9,999 (C05). */
    quantity: integer().notNull(),
    /** PVB battery questions, written to every battery line (C05). */
    batteryAggregatedControl: boolean(),
    batteryDefaultsChanged: boolean(),
    batterySettings: jsonb().$type<JobEquipmentBatterySettings>(),
    notes: text(),
    /** Job revision in which the line was added. */
    addedInMaterialVersion: integer().notNull().default(1),
    removedAt: tstz(),
    removedBy: uuid(),
    removalReason: text(),
    createdBy: uuid(),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('job_equipment_line_uq').on(t.jobId, t.lineNo),
    index('job_equipment_job_idx').on(t.jobId),
    index('job_equipment_company_product_idx').on(t.companyId, t.productId),
    // "If the model is already on the job, focus moves to the existing line" (C05).
    uniqueIndex('job_equipment_active_product_uq')
      .on(t.jobId, t.productId)
      .where(sql`${t.removedAt} is null`),
    // Target of job_tasks and job_task_slots (job_id, job_equipment_id): units belong to the same job.
    unique('job_equipment_job_id_uq').on(t.jobId, t.id),
    check('job_equipment_quantity_ck', sql`${t.quantity} between 1 and 9999`),
    check('job_equipment_line_no_ck', sql`${t.lineNo} >= 1 and ${t.addedInMaterialVersion} >= 1`),
    check(
      'job_equipment_snapshot_ck',
      sql`jsonb_typeof(${t.snapshot}) = 'object' and ${t.snapshot} ->> 'productId' = ${t.productId}::text and ${t.snapshot} ->> 'productVersionId' = ${t.productVersionId}::text and ${t.snapshot} ->> 'category' = ${t.category}`,
    ),
    check(
      'job_equipment_battery_ck',
      sql`${t.category} = 'battery' or (${t.batteryAggregatedControl} is null and ${t.batteryDefaultsChanged} is null and ${t.batterySettings} is null)`,
    ),
    check(
      'job_equipment_battery_settings_ck',
      sql`${t.batterySettings} is null or (jsonb_typeof(${t.batterySettings}) = 'object' and char_length(coalesce(${t.batterySettings} ->> 'description', '')) <= 1000)`,
    ),
    check('job_equipment_removed_ck', sql`${t.removedAt} is null or (${t.removedBy} is not null and ${t.removalReason} is not null)`),
    check('job_equipment_refreshed_ck', sql`${t.snapshotRefreshedAt} is null or ${t.snapshotRefreshedBy} is not null`),
    check('job_equipment_notes_ck', sql`${t.notes} is null or char_length(${t.notes}) <= 1000`),
  ],
);

// ------------------------------------------------------------------ team and assignment plan (C07, C08, C10)
/** planned = draft assignment plan (nobody notified); active = notified at assignment; removed. */
export const JOB_TEAM_STATUSES = ['planned', 'active', 'removed'] as const;
export type JobTeamStatus = (typeof JOB_TEAM_STATUSES)[number];

/**
 * Credential check for this job's date, type and site state (C07 §0.3 pill map; T04). verified and
 * not_required pass; every other value blocks assignment and dispatch.
 */
export const JOB_TEAM_CREDENTIAL_STATUSES = [
  'verified',
  'not_required',
  'pending',
  'expired',
  'missing',
  'out_of_scope',
  'no_app_access',
  'not_activated',
  'suspended',
] as const;
export type JobTeamCredentialStatus = (typeof JOB_TEAM_CREDENTIAL_STATUSES)[number];

/**
 * Schedule check for the installation date (C07 availability; BRD p7 "validate … schedule"): leave and
 * unavailable (outside the working pattern in memberships.availability) block assignment; booked
 * (overlapping job_visits) is a warning.
 */
export const JOB_TEAM_AVAILABILITY_STATUSES = ['available', 'booked', 'leave', 'unavailable'] as const;
export type JobTeamAvailabilityStatus = (typeof JOB_TEAM_AVAILABILITY_STATUSES)[number];

/** Snapshot of the credential check taken when the member is notified (BRD p14 credential history linked to assignment). */
export interface JobTeamCredentialCheck {
  status: JobTeamCredentialStatus;
  credentialId?: string;
  credentialType?: CredentialType;
  credentialNumber?: string;
  expiresOn?: string | null;
  /** Inputs the requirement (platform setting jobRoleCredentialRequirements) was evaluated against. */
  evaluatedFor: { installationDate: string | null; jobType: JobType; siteState: AuState | null };
  issues: Array<{ code: string; message: string }>;
}

/**
 * People on a job and their job role (BRD p7 step 5; C07, C10). Plan rows (planned) are notified at
 * assignment. One lead installer per job (isPrimary; SYNC-01 field submission). The credential check
 * is re-evaluated on every plan change and at dispatch.
 */
export const jobTeam = table(
  'job_team',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    jobRole: text({ enum: JOB_ROLES }).notNull(),
    /** Lead installer ("Lead" pill; field lead in the app). */
    isPrimary: boolean().notNull().default(false),
    status: text({ enum: JOB_TEAM_STATUSES }).notNull().default('planned'),
    /** Latest credential evaluation (C07/C10 pill). */
    credentialStatus: text({ enum: JOB_TEAM_CREDENTIAL_STATUSES }),
    credentialCheckedAt: tstz(),
    /** Credential that satisfied the requirement at dispatch. */
    credentialId: uuid().references(() => credentials.id),
    /** Dispatch-time snapshot; immutable once notifiedAt is set. */
    credentialCheck: jsonb().$type<JobTeamCredentialCheck>(),
    /** Latest schedule check against the installation date and the job's arrival window (C07). */
    availabilityStatus: text({ enum: JOB_TEAM_AVAILABILITY_STATUSES }),
    availabilityCheckedAt: tstz(),
    assignedBy: uuid(),
    assignedAt: createdAt(),
    notifiedAt: tstz(),
    removedAt: tstz(),
    removedBy: uuid(),
    removalReason: text(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('job_team_user_idx').on(t.userId),
    uniqueIndex('job_team_active_uq').on(t.jobId, t.membershipId, t.jobRole).where(sql`${t.removedAt} is null`),
    uniqueIndex('job_team_lead_uq').on(t.jobId).where(sql`${t.isPrimary} and ${t.removedAt} is null`),
    index('job_team_membership_idx').on(t.membershipId),
    // Field app job lists and C31 crew rows.
    index('job_team_company_member_idx').on(t.companyId, t.membershipId, t.status),
    check('job_team_removed_ck', sql`(${t.status} = 'removed') = (${t.removedAt} is not null)`),
    check('job_team_removal_reason_ck', sql`${t.status} <> 'removed' or ${t.notifiedAt} is null or ${t.removalReason} is not null`),
    check('job_team_active_ck', sql`${t.status} <> 'active' or ${t.notifiedAt} is not null`),
    check('job_team_removal_reason_length_ck', sql`${t.removalReason} is null or char_length(${t.removalReason}) <= 500`),
    check('job_team_availability_ck', sql`${t.availabilityStatus} is null or ${t.availabilityCheckedAt} is not null`),
    check('job_team_dispatch_check_ck', sql`${t.notifiedAt} is null or (${t.credentialCheck} is not null and ${t.credentialStatus} is not null)`),
    // T04 "Credential failure prevents dispatch": only a passing check can be notified.
    check('job_team_dispatch_credential_ck', sql`${t.notifiedAt} is null or ${t.credentialStatus} in ('verified', 'not_required')`),
    check('job_team_lead_ck', sql`not ${t.isPrimary} or (${t.jobRole} in ('installer', 'field_lead') and ${t.status} <> 'removed')`),
  ],
);

/**
 * Assignee and due time per checklist assignment group (C07 "Assign standard tasks"; BRD p6 companies
 * choose assignees and due times only). Draft rows form the assignment plan against the template
 * version previewed (409 TEMPLATE_CHANGED when another version is published before assignment);
 * assignment applies them to the materialised job_tasks. Declaration groups go to the holder of the
 * group's fixed job role.
 */
export const jobAssignmentGroups = table(
  'job_assignment_groups',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    templateVersionId: uuid()
      .notNull()
      .references(() => templateVersions.id),
    groupCode: text().notNull(),
    /** Null = "Choose a team member" (blocks assignment when the group applies). */
    assigneeMembershipId: uuid().references(() => memberships.id),
    /** Default: installation date at the group's defaultDueTime in site time, else businessHours.end. */
    dueAt: tstz(),
    /** When assignment (C08 step 4) applied this row to the materialised job_tasks; later moves are job_reassignments. */
    appliedAt: tstz(),
    createdBy: uuid(),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('job_assignment_groups_job_code_uq').on(t.jobId, t.groupCode),
    index('job_assignment_groups_company_assignee_idx').on(t.companyId, t.assigneeMembershipId),
    foreignKey({
      name: 'job_assignment_groups_group_fk',
      columns: [t.templateVersionId, t.groupCode],
      foreignColumns: [taskAssignmentGroups.templateVersionId, taskAssignmentGroups.code],
    }),
  ],
);

// ------------------------------------------------------------------ visits and schedule (C31, M42, M43)
export const JOB_VISIT_TYPES = ['installation', 'inspection', 'site_check', 'return_visit'] as const;
export type JobVisitType = (typeof JOB_VISIT_TYPES)[number];

/** scheduled is shown as "Booked" in the field app (field-app-2 job_visit.status booked). */
export const JOB_VISIT_STATUSES = ['scheduled', 'in_progress', 'completed', 'cancelled'] as const;
export type JobVisitStatus = (typeof JOB_VISIT_STATUSES)[number];

/**
 * Scheduled site visits (C31 crew schedule; M42/M43 upcoming and completed visits). The installation
 * visit is created at assignment from jobs.scheduledStartAt/EndAt (C08 step 5); later visits (return
 * visit, inspection) are added as required. Overlaps are warnings, never constraints (C07).
 */
export const jobVisits = table(
  'job_visits',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    /** 1 for the installation visit, then 2, 3 … per job. */
    visitNo: integer().notNull().default(1),
    visitType: text({ enum: JOB_VISIT_TYPES }).notNull().default('installation'),
    /** Field label, e.g. "PV inspection", "Site check" (≤ 60). */
    label: text(),
    startsAt: tstz().notNull(),
    endsAt: tstz().notNull(),
    status: text({ enum: JOB_VISIT_STATUSES }).notNull().default('scheduled'),
    /** First accepted check-in and the end of field work for the visit. */
    checkInAt: tstz(),
    checkOutAt: tstz(),
    notes: text(),
    /** completed = field work of the visit finished (field submission for the installation visit, or marked by the office). */
    completedAt: tstz(),
    completedBy: uuid(),
    cancelledAt: tstz(),
    cancelledBy: uuid(),
    cancelReason: text(),
    createdBy: uuid(),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('job_visits_company_start_idx').on(t.companyId, t.startsAt),
    index('job_visits_company_job_idx').on(t.companyId, t.jobId),
    uniqueIndex('job_visits_job_no_uq').on(t.jobId, t.visitNo),
    // Target of field_check_ins (job_id, visit_id).
    unique('job_visits_job_id_uq').on(t.jobId, t.id),
    check('job_visits_period_ck', sql`${t.endsAt} > ${t.startsAt}`),
    check('job_visits_no_ck', sql`${t.visitNo} >= 1`),
    check('job_visits_label_ck', sql`${t.label} is null or char_length(${t.label}) <= 60`),
    check('job_visits_cancelled_ck', sql`${t.status} <> 'cancelled' or (${t.cancelledAt} is not null and ${t.cancelReason} is not null)`),
    check('job_visits_check_times_ck', sql`${t.checkOutAt} is null or (${t.checkInAt} is not null and ${t.checkOutAt} >= ${t.checkInAt})`),
    check('job_visits_completed_ck', sql`${t.status} <> 'completed' or ${t.completedAt} is not null`),
    check(
      'job_visits_text_ck',
      sql`(${t.notes} is null or char_length(${t.notes}) <= 1000) and (${t.cancelReason} is null or char_length(${t.cancelReason}) <= 500)`,
    ),
    // One live installation visit per job (created at assignment, C08 step 5); others are return visits or inspections.
    uniqueIndex('job_visits_installation_uq')
      .on(t.jobId)
      .where(sql`${t.visitType} = 'installation' and ${t.status} <> 'cancelled'`),
  ],
);

/**
 * People booked on a visit (C31 rows, M42 upcoming visits). The installation visit books every active
 * job_team member when the job is assigned; a return visit or inspection may book only some of them.
 * The schedule reads bookings only, never live positions (BRD p14).
 */
export const jobVisitMembers = table(
  'job_visit_members',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    /** Visit of the same job (job_visit_members_visit_fk). */
    visitId: uuid().notNull(),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    jobTeamId: uuid().references(() => jobTeam.id),
    createdBy: uuid(),
    createdAt: createdAt(),
    removedAt: tstz(),
    removedBy: uuid(),
  },
  (t) => [
    index('job_visit_members_job_idx').on(t.jobId),
    uniqueIndex('job_visit_members_active_uq').on(t.visitId, t.membershipId).where(sql`${t.removedAt} is null`),
    // C31 day/week grid and M42: a member's bookings.
    index('job_visit_members_company_member_idx').on(t.companyId, t.membershipId),
    index('job_visit_members_visit_idx').on(t.visitId),
    foreignKey({
      name: 'job_visit_members_visit_fk',
      columns: [t.jobId, t.visitId],
      foreignColumns: [jobVisits.jobId, jobVisits.id],
    }).onDelete('cascade'),
    check('job_visit_members_removed_ck', sql`${t.removedAt} is null or ${t.removedBy} is not null`),
  ],
);

// ------------------------------------------------------------------ tasks and slots (BRD p6, p8–p9; C07, C14, M05)
/**
 * Field and office state of a task instance. Spec aliases: blocked = "locked" (dependency or stage
 * order unmet, lockedReason), submitted = "complete / pending review", on_hold = "held" (compliance hold).
 */
export const JOB_TASK_STATUSES = ['not_started', 'in_progress', 'submitted', 'accepted', 'returned', 'on_hold', 'not_required', 'blocked'] as const;
export type JobTaskStatus = (typeof JOB_TASK_STATUSES)[number];

/** Conditional definitions resolve to required or not_required at assignment (BRD p6 "Not required" with a reason). */
export const JOB_TASK_APPLICABILITIES = ['required', 'not_required'] as const;
export type JobTaskApplicability = (typeof JOB_TASK_APPLICABILITIES)[number];

/**
 * Why a current-stage-only task closed (field-app-1 §0.10): the first accepted capture of a later
 * stage, field submission (M51), or an office "stage passed" mark. After closure retakes are blocked
 * and the task routes to compliance review (BRD p9).
 */
export const JOB_TASK_STAGE_CLOSE_REASONS = ['later_stage_accepted', 'field_submitted', 'office_marked'] as const;
export type JobTaskStageCloseReason = (typeof JOB_TASK_STAGE_CLOSE_REASONS)[number];

/**
 * A task materialised once from the pinned template version when the job is assigned (BRD p6, p15
 * "materialise standard tasks once"; C08 step 3). One instance per job + definition + subject member +
 * equipment line, so a replayed assignment returns the existing tasks. Label, code, stage, order and
 * evidence type are copied for lists; every other definition attribute is read from the pinned,
 * immutable task_definitions row.
 */
export const jobTasks = table(
  'job_tasks',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    taskDefinitionId: uuid()
      .notNull()
      .references(() => taskDefinitions.id),
    templateVersionId: uuid()
      .notNull()
      .references(() => templateVersions.id),
    code: text().notNull(),
    label: text().notNull(),
    stage: text({ enum: TASK_STAGES }).notNull(),
    displayOrder: integer().notNull(),
    evidenceType: text({ enum: EVIDENCE_TYPES }).notNull(),
    /** Assignment group copied from the definition (C07 groups, C10 assignment summary, reassignment by group). */
    assignmentGroupCode: text(),
    /** Job revision in which the instance was created (a material edit can add per-unit or per-model tasks). */
    addedInMaterialVersion: integer().notNull().default(1),
    /** For per-installer tasks: the installer this instance belongs to. */
    subjectMembershipId: uuid().references(() => memberships.id),
    /** For per-unit tasks: the equipment line the quantity comes from. */
    jobEquipmentId: uuid(),
    requiredQuantity: integer().notNull(),
    acceptedQuantity: integer().notNull().default(0),
    /** Distinct units received by the server ("received" in C14). */
    submittedQuantity: integer().notNull().default(0),
    applicability: text({ enum: JOB_TASK_APPLICABILITIES }).notNull().default('required'),
    notRequiredReason: text(),
    assigneeMembershipId: uuid().references(() => memberships.id),
    /** Role type the task is assigned to (task_definitions.eligibleRoles), e.g. installer, reviewer. */
    assigneeRole: text({ enum: TASK_ROLE_TYPES }),
    assignedAt: tstz(),
    assignedBy: uuid(),
    dueAt: tstz(),
    status: text({ enum: JOB_TASK_STATUSES }).notNull().default('not_started'),
    /** Reason shown on a blocked (locked) row, e.g. "Complete site check-in first". */
    lockedReason: text(),
    /**
     * Current task_attempts row (evidence domain). Composite deferrable FK job_tasks_current_attempt_fk
     * (current_attempt_id, id) -> task_attempts (id, job_task_id) is added in the security migration, so the
     * attempt always belongs to this task (avoids a work <-> evidence import cycle).
     */
    currentAttemptId: uuid(),
    startedAt: tstz(),
    submittedAt: tstz(),
    returnedAt: tstz(),
    acceptedBy: uuid(),
    acceptedAt: tstz(),
    stageClosedAt: tstz(),
    stageClosedReason: text({ enum: JOB_TASK_STAGE_CLOSE_REASONS }),
    stageClosedBy: uuid(),
    lastActivityAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('job_tasks_template_version_idx').on(t.templateVersionId),
    index('job_tasks_job_idx').on(t.jobId, t.displayOrder),
    index('job_tasks_assignee_idx').on(t.assigneeMembershipId, t.status),
    index('job_tasks_company_assignee_idx').on(t.companyId, t.assigneeMembershipId, t.status),
    index('job_tasks_job_group_idx')
      .on(t.jobId, t.assignmentGroupCode)
      .where(sql`${t.assignmentGroupCode} is not null`),
    // Due-soon reminders and C31 schedule entries.
    index('job_tasks_company_due_idx')
      .on(t.companyId, t.dueAt)
      .where(sql`${t.status} not in ('accepted', 'not_required')`),
    // Idempotent materialisation (C08 step 3). NULLS NOT DISTINCT: one job-level instance per definition.
    unique('job_tasks_instance_uq').on(t.jobId, t.taskDefinitionId, t.subjectMembershipId, t.jobEquipmentId).nullsNotDistinct(),
    // Target of job_task_slots (job_id, job_task_id).
    unique('job_tasks_job_id_uq').on(t.jobId, t.id),
    // The definition belongs to the task's template version.
    foreignKey({
      name: 'job_tasks_definition_version_fk',
      columns: [t.templateVersionId, t.taskDefinitionId],
      foreignColumns: [taskDefinitions.templateVersionId, taskDefinitions.id],
    }),
    foreignKey({
      name: 'job_tasks_group_fk',
      columns: [t.templateVersionId, t.assignmentGroupCode],
      foreignColumns: [taskAssignmentGroups.templateVersionId, taskAssignmentGroups.code],
    }),
    // The equipment line belongs to the same job; lines with tasks are removed softly, never deleted.
    foreignKey({
      name: 'job_tasks_job_equipment_fk',
      columns: [t.jobId, t.jobEquipmentId],
      foreignColumns: [jobEquipment.jobId, jobEquipment.id],
    }),
    check(
      'job_tasks_quantity_ck',
      sql`${t.requiredQuantity} >= 0 and ${t.acceptedQuantity} >= 0 and ${t.submittedQuantity} >= 0`,
    ),
    check('job_tasks_not_required_reason_ck', sql`${t.applicability} = 'required' or ${t.notRequiredReason} is not null`),
    check('job_tasks_status_applicability_ck', sql`(${t.status} = 'not_required') = (${t.applicability} = 'not_required')`),
    check('job_tasks_accepted_ck', sql`${t.status} <> 'accepted' or ${t.acceptedAt} is not null`),
    check('job_tasks_blocked_ck', sql`${t.status} <> 'blocked' or ${t.lockedReason} is not null`),
    check('job_tasks_stage_closed_ck', sql`(${t.stageClosedAt} is null) = (${t.stageClosedReason} is null)`),
    check('job_tasks_added_version_ck', sql`${t.addedInMaterialVersion} >= 1`),
    check('job_tasks_submitted_ck', sql`${t.status} <> 'submitted' or ${t.submittedAt} is not null`),
  ],
);

/**
 * Slot plan of a task: one row per required capture, per panel, inverter, battery module, component
 * or installer (BRD p6 quantity rules; p8 "Show counts such as 5/6"; M10 "Module 01 … 06";
 * field-app-1 task_slot). Written with the task at assignment from the pinned definition's quantity
 * rule and slot label; a material edit adds slots or marks them not required, so slot numbers never
 * move between revisions. jobEquipmentId, unitNo (1…quantity) and moduleNo (module within a battery
 * unit) record the equipment unit and the battery module-or-system relationship (BRD p8).
 * Capture and review state is not stored here: evidence assets, capture events and serial records
 * reference the slot by (job_task_id, slot_no), and the slot's state is its latest non-superseded
 * record plus active review issues (evidence domain).
 */
export const jobTaskSlots = table(
  'job_task_slots',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    /** Foreign key with jobId (job_task_slots_task_fk): the task belongs to the same job. */
    jobTaskId: uuid().notNull(),
    slotNo: integer().notNull(),
    /** Resolved slot label, e.g. "Module 06" from the pattern "Module {n}" (task_definitions.slotLabel). */
    label: text().notNull(),
    /** Equipment line of the unit (per-unit, per-module and per-component rules); same job (job_task_slots_job_equipment_fk). */
    jobEquipmentId: uuid(),
    unitNo: integer(),
    moduleNo: integer(),
    /** Installer the slot belongs to (per_installer rule, e.g. installer selfies). */
    subjectMembershipId: uuid().references(() => memberships.id),
    applicability: text({ enum: JOB_TASK_APPLICABILITIES }).notNull().default('required'),
    /** Why the slot no longer applies, e.g. the quantity was reduced by a material edit. */
    notRequiredReason: text(),
    /** Job revision in which the slot was added. */
    addedInMaterialVersion: integer().notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    // Target of evidence_assets, capture_events and serial_records (job_task_id, slot_no).
    unique('job_task_slots_no_uq').on(t.jobTaskId, t.slotNo),
    index('job_task_slots_company_job_idx').on(t.companyId, t.jobId),
    index('job_task_slots_job_equipment_idx')
      .on(t.jobEquipmentId, t.unitNo)
      .where(sql`${t.jobEquipmentId} is not null`),
    foreignKey({
      name: 'job_task_slots_task_fk',
      columns: [t.jobId, t.jobTaskId],
      foreignColumns: [jobTasks.jobId, jobTasks.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'job_task_slots_job_equipment_fk',
      columns: [t.jobId, t.jobEquipmentId],
      foreignColumns: [jobEquipment.jobId, jobEquipment.id],
    }),
    check(
      'job_task_slots_numbers_ck',
      sql`${t.slotNo} >= 1 and ${t.addedInMaterialVersion} >= 1 and (${t.unitNo} is null or ${t.unitNo} >= 1) and (${t.moduleNo} is null or (${t.moduleNo} >= 1 and ${t.unitNo} is not null))`,
    ),
    check('job_task_slots_label_ck', sql`char_length(btrim(${t.label})) between 1 and 120`),
    check('job_task_slots_not_required_ck', sql`${t.applicability} = 'required' or ${t.notRequiredReason} is not null`),
  ],
);

// ------------------------------------------------------------------ job history (BRD p5, p10; C30)
/** Who caused a recorded change (matches audit_logs.actorType; signer = customer, provider = payment service). */
export const JOB_EVENT_ACTOR_TYPES = ['user', 'system', 'support', 'signer', 'provider'] as const;
export type JobEventActorType = (typeof JOB_EVENT_ACTOR_TYPES)[number];

/** Append-only status history: who changed each state and when (BRD p10). */
export const jobStateHistory = table(
  'job_state_history',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    fromStatus: text({ enum: JOB_STATUSES }),
    toStatus: text({ enum: JOB_STATUSES }).notNull(),
    materialVersion: integer().notNull(),
    /** Coded reason where one exists (cancel reason, hold, reopen), plus free text. */
    reasonCode: text(),
    reason: text(),
    actorType: text({ enum: JOB_EVENT_ACTOR_TYPES }).notNull().default('user'),
    actorUserId: uuid(),
    actorMembershipId: uuid(),
    correlationId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('job_state_history_job_idx').on(t.jobId, t.createdAt),
    index('job_state_history_company_idx').on(t.companyId, t.createdAt),
    check('job_state_history_change_ck', sql`${t.fromStatus} is distinct from ${t.toStatus}`),
    check('job_state_history_version_ck', sql`${t.materialVersion} >= 1`),
    check('job_state_history_reason_ck', sql`${t.reason} is null or char_length(${t.reason}) <= 1000`),
    check('job_state_history_actor_ck', sql`${t.actorType} <> 'user' or ${t.actorUserId} is not null`),
  ],
);

/** One changed field of a material edit (C09 "Edit this job?"; C30 field diffs). */
export interface JobMaterialChangeEntry {
  /** Dotted path, e.g. "installationDate", "equipment.line2.quantity", "site.pin". */
  field: string;
  step?: WizardStep;
  before: unknown;
  after: unknown;
}

/** Records invalidated by the new revision (BRD p9 "Reopen dependent signatures and reports"; p10 superseded exports). */
export interface JobMaterialChangeInvalidations {
  estimateIds?: string[];
  signatureRequestIds?: string[];
  /** job_declarations rows superseded by this change (their superseded_by_material_change_id points back here). */
  jobDeclarationIds?: string[];
  reportExportIds?: string[];
  jobTaskIds?: string[];
}

/** What produced a material change: an office edit (C09 "Edit this job?") or an applied checklist migration. */
export const JOB_MATERIAL_CHANGE_SOURCES = ['job_edit', 'template_migration'] as const;
export type JobMaterialChangeSource = (typeof JOB_MATERIAL_CHANGE_SOURCES)[number];

/**
 * Material edits: each bumps the job revision by one and invalidates dependent signatures, estimates
 * and reports (BRD p10). The reason comes from the C09 "Edit this job?" modal. Editing an approved or
 * exported job reopens review (reopenedFromStatus) and supersedes earlier packs. Append-only.
 */
export const jobMaterialChanges = table(
  'job_material_changes',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    fromVersion: integer().notNull(),
    toVersion: integer().notNull(),
    source: text({ enum: JOB_MATERIAL_CHANGE_SOURCES }).notNull().default('job_edit'),
    fields: text().array().notNull(),
    summary: text().notNull(),
    reason: text().notNull(),
    changes: jsonb().$type<JobMaterialChangeEntry[]>().notNull().default([]),
    invalidated: jsonb().$type<JobMaterialChangeInvalidations>().notNull().default({}),
    /** approved or exported when the edit reopened review; null otherwise. */
    reopenedFromStatus: text({ enum: JOB_STATUSES }),
    changedBy: uuid(),
    changedByMembershipId: uuid(),
    correlationId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('job_material_changes_job_idx').on(t.jobId),
    index('job_material_changes_company_idx').on(t.companyId, t.createdAt),
    uniqueIndex('job_material_changes_version_uq').on(t.jobId, t.toVersion),
    check('job_material_changes_version_ck', sql`${t.fromVersion} >= 1 and ${t.toVersion} = ${t.fromVersion} + 1`),
    check('job_material_changes_reason_ck', sql`char_length(btrim(${t.reason})) between 1 and 1000`),
    check('job_material_changes_fields_ck', sql`cardinality(${t.fields}) >= 1 and jsonb_typeof(${t.changes}) = 'array' and jsonb_typeof(${t.invalidated}) = 'object'`),
    check('job_material_changes_reopened_ck', sql`${t.reopenedFromStatus} is null or ${t.reopenedFromStatus} in ('approved', 'exported')`),
  ],
);

/**
 * Reassignment after assignment (C07 edit mode → POST /jobs/{id}/reassignments; BRD p7 "Log
 * reassignment and notify the former and new owners"). One row per request with its reason; the
 * moves are in job_reassignment_items. Only open task instances move; accepted evidence keeps its
 * attribution. Append-only.
 */
export const jobReassignments = table(
  'job_reassignments',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    reason: text().notNull(),
    materialVersion: integer().notNull(),
    idempotencyKey: text(),
    changedBy: uuid().notNull(),
    changedByMembershipId: uuid(),
    correlationId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('job_reassignments_job_idx').on(t.jobId, t.createdAt),
    index('job_reassignments_company_idx').on(t.companyId, t.createdAt),
    uniqueIndex('job_reassignments_idempotency_uq')
      .on(t.companyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check('job_reassignments_reason_ck', sql`char_length(btrim(${t.reason})) between 1 and 500`),
  ],
);

/** One move of an assignment group, task or team role within a reassignment (C07 "Battery module serials: Leo Chen → Maya Ross"). */
export const jobReassignmentItems = table(
  'job_reassignment_items',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    reassignmentId: uuid()
      .notNull()
      .references(() => jobReassignments.id, { onDelete: 'cascade' }),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    /** Assignment group moved (C07 group select), or null for a single task. */
    groupCode: text(),
    jobTaskId: uuid().references(() => jobTasks.id, { onDelete: 'cascade' }),
    fromMembershipId: uuid().references(() => memberships.id),
    toMembershipId: uuid().references(() => memberships.id),
    /** Open task instances that moved. */
    movedTaskCount: integer().notNull().default(0),
    previousDueAt: tstz(),
    newDueAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [
    index('job_reassignment_items_reassignment_idx').on(t.reassignmentId),
    index('job_reassignment_items_company_idx').on(t.companyId, t.jobId),
    check('job_reassignment_items_target_ck', sql`${t.groupCode} is not null or ${t.jobTaskId} is not null`),
    check(
      'job_reassignment_items_change_ck',
      sql`(${t.fromMembershipId} is distinct from ${t.toMembershipId} or ${t.previousDueAt} is distinct from ${t.newDueAt}) and ${t.movedTaskCount} >= 0`,
    ),
  ],
);

// ------------------------------------------------------------------ checklist version migration (BRD p6)
/** proposed → approved → applied, or rejected / withdrawn. */
export const JOB_TEMPLATE_MIGRATION_STATUSES = ['proposed', 'approved', 'rejected', 'withdrawn', 'applied'] as const;
export type JobTemplateMigrationStatus = (typeof JOB_TEMPLATE_MIGRATION_STATUSES)[number];

/** One task-level difference between the pinned and the target checklist version. */
export interface JobTemplateMigrationDifference {
  /** Task definition code, e.g. "BAT-03". */
  taskCode: string;
  change: 'added' | 'removed' | 'changed';
  /** Changed definition attributes, e.g. ["requiredQuantity", "locationPolicy"]. */
  fields?: string[];
  /** Existing job_tasks instances affected (kept with their evidence; removed tasks become not_required). */
  jobTaskIds?: string[];
  summary: string;
}

/**
 * A reviewed move of one assigned job from its pinned checklist version to a later published one
 * (BRD p6 "Existing jobs retain their version unless a reviewed migration records the difference";
 * T01). The difference is recorded before approval; the reviewer must differ from the requester;
 * applying it repins jobs.templateVersionId, adds or marks tasks not required, bumps the job revision
 * (job_material_changes) and refreshes the offline package.
 */
export const jobTemplateMigrations = table(
  'job_template_migrations',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    fromTemplateVersionId: uuid()
      .notNull()
      .references(() => templateVersions.id),
    toTemplateVersionId: uuid()
      .notNull()
      .references(() => templateVersions.id),
    /** Job revision the difference was computed against; a later material edit makes the proposal stale. */
    fromMaterialVersion: integer().notNull(),
    differences: jsonb().$type<JobTemplateMigrationDifference[]>().notNull().default([]),
    status: text({ enum: JOB_TEMPLATE_MIGRATION_STATUSES }).notNull().default('proposed'),
    reason: text().notNull(),
    requestedBy: uuid().notNull(),
    requestedAt: createdAt(),
    reviewedBy: uuid(),
    reviewedAt: tstz(),
    reviewNote: text(),
    appliedAt: tstz(),
    appliedBy: uuid(),
    /** job_material_changes row written when the migration was applied. */
    materialChangeId: uuid().references(() => jobMaterialChanges.id),
    idempotencyKey: text(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('job_template_migrations_company_idx').on(t.companyId, t.status, t.requestedAt),
    index('job_template_migrations_job_idx').on(t.jobId, t.requestedAt),
    // One open proposal per job.
    uniqueIndex('job_template_migrations_open_uq')
      .on(t.jobId)
      .where(sql`${t.status} in ('proposed', 'approved')`),
    uniqueIndex('job_template_migrations_idempotency_uq')
      .on(t.companyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check('job_template_migrations_versions_ck', sql`${t.fromTemplateVersionId} <> ${t.toTemplateVersionId} and ${t.fromMaterialVersion} >= 1`),
    check('job_template_migrations_reason_ck', sql`char_length(btrim(${t.reason})) between 1 and 1000`),
    check('job_template_migrations_differences_ck', sql`jsonb_typeof(${t.differences}) = 'array'`),
    check(
      'job_template_migrations_review_ck',
      sql`(${t.status} in ('proposed', 'withdrawn') or (${t.reviewedBy} is not null and ${t.reviewedAt} is not null and ${t.reviewedBy} <> ${t.requestedBy})) and (${t.status} <> 'rejected' or ${t.reviewNote} is not null)`,
    ),
    check(
      'job_template_migrations_applied_ck',
      sql`(${t.status} = 'applied') = (${t.appliedAt} is not null) and (${t.status} <> 'applied' or (${t.appliedBy} is not null and ${t.materialChangeId} is not null))`,
    ),
    check('job_template_migrations_note_ck', sql`${t.reviewNote} is null or char_length(${t.reviewNote}) <= 1000`),
  ],
);

// ------------------------------------------------------------------ duplicate warnings (C03, C08)
/**
 * reference = another non-cancelled job uses the same reference (case-insensitive); site_date = same
 * site on the same installation date (within jobs.duplicateDateWindowDays); similar_equipment = same
 * site or same customer with the same models and quantities within
 * jobs.duplicateEquipmentTolerancePercent, inside the date window (BRD p7 "similar equipment
 * combinations", C08).
 */
export const JOB_DUPLICATE_KINDS = ['reference', 'site_date', 'similar_equipment'] as const;
export type JobDuplicateKind = (typeof JOB_DUPLICATE_KINDS)[number];

export const JOB_DUPLICATE_WARNING_STATUSES = ['open', 'acknowledged', 'cleared'] as const;
export type JobDuplicateWarningStatus = (typeof JOB_DUPLICATE_WARNING_STATUSES)[number];

export interface JobDuplicateMatchDetails {
  /** Days between the two installation dates (0 = same date). */
  dateDifferenceDays?: number;
  /** similar_equipment: whether the match is on the site or on the customer. */
  matchedOn?: 'site' | 'customer';
  /** similar_equipment: product ids present on both jobs. */
  sharedProductIds?: string[];
  /** similar_equipment: largest quantity difference between matching lines, in percent. */
  maxQuantityDifferencePercent?: number;
}

/**
 * Possible duplicate jobs (BRD p7 "warn about duplicate references"; C08 "I've checked this isn't a
 * duplicate", required before assignment). Recomputed on save: a pair that no longer matches is
 * cleared; acknowledgements are sent with POST /jobs/{id}/assignments (acknowledgedDuplicateJobIds).
 */
export const jobDuplicateWarnings = table(
  'job_duplicate_warnings',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    duplicateJobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    kind: text({ enum: JOB_DUPLICATE_KINDS }).notNull(),
    status: text({ enum: JOB_DUPLICATE_WARNING_STATUSES }).notNull().default('open'),
    /** Why the pair matched, shown on C08 (date difference in days, shared models, quantity difference). */
    matchDetails: jsonb().$type<JobDuplicateMatchDetails>().notNull().default({}),
    detectedAt: createdAt(),
    acknowledgedAt: tstz(),
    acknowledgedBy: uuid(),
    clearedAt: tstz(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('job_duplicate_warnings_duplicate_job_idx').on(t.duplicateJobId),
    uniqueIndex('job_duplicate_warnings_pair_uq').on(t.jobId, t.duplicateJobId, t.kind),
    index('job_duplicate_warnings_company_idx').on(t.companyId, t.jobId, t.status),
    check('job_duplicate_warnings_pair_ck', sql`${t.jobId} <> ${t.duplicateJobId}`),
    check('job_duplicate_warnings_acknowledged_ck', sql`${t.status} <> 'acknowledged' or (${t.acknowledgedAt} is not null and ${t.acknowledgedBy} is not null)`),
    check('job_duplicate_warnings_cleared_ck', sql`${t.status} <> 'cleared' or ${t.clearedAt} is not null`),
    check('job_duplicate_warnings_details_ck', sql`jsonb_typeof(${t.matchDetails}) = 'object'`),
  ],
);

// ------------------------------------------------------------------ external registry status (C09, C02, C33)
/**
 * Every change of a job's external registry status (BRD p10; manual entry only). Append-only: the
 * jobs row carries the current value and this table the history (from, to, reference, who, when, note).
 */
export const jobExternalStatusEvents = table(
  'job_external_status_events',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    fromStatus: text(),
    /** Null clears the external status. */
    toStatus: text(),
    externalReference: text(),
    note: text(),
    changedBy: uuid().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('job_external_status_events_job_idx').on(t.jobId, t.createdAt),
    index('job_external_status_events_company_idx').on(t.companyId, t.createdAt),
    check(
      'job_external_status_events_codes_ck',
      sql`(${t.fromStatus} is null or ${t.fromStatus} ~ '^[a-z][a-z0-9_]{0,39}$') and (${t.toStatus} is null or ${t.toStatus} ~ '^[a-z][a-z0-9_]{0,39}$') and (${t.fromStatus} is distinct from ${t.toStatus} or ${t.externalReference} is not null)`,
    ),
    check('job_external_status_events_reference_ck', sql`${t.externalReference} is null or char_length(btrim(${t.externalReference})) between 1 and 60`),
    check('job_external_status_events_note_ck', sql`${t.note} is null or char_length(${t.note}) <= 500`),
  ],
);

// ------------------------------------------------------------------ field work (M06, M09, M30, M42, M51, M56; BRD p8–p9)
/** Device connectivity when the record was made (field-app-1 connectivity). */
export const FIELD_CONNECTIVITY_STATES = ['online', 'offline'] as const;
export type FieldConnectivityState = (typeof FIELD_CONNECTIVITY_STATES)[number];

/**
 * Server evaluation of a check-in (field-app-1 check_in.status). Reason precedence (§0.9):
 * permission → precise off → no fix → mock location → stale fix → low accuracy → out of radius → ok.
 * review_requested = accepted on the basis of a site review request the installer raised (M06, Q3).
 */
export const FIELD_CHECK_IN_STATUSES = ['in_range', 'out_of_range', 'low_accuracy', 'stale_fix', 'no_fix', 'mock_location', 'review_requested'] as const;
export type FieldCheckInStatus = (typeof FIELD_CHECK_IN_STATUSES)[number];

/** Every failing value, beyond the primary status (poor accuracy is distinct from out of radius; clock drift and anomalies flagged; BRD p9). */
export const FIELD_CHECK_IN_FLAGS = [
  'out_of_radius',
  'low_accuracy',
  'stale_fix',
  'no_fix',
  'mock_location',
  'clock_drift',
  'distance_mismatch',
  'site_review_pending',
  /** Captured offline against an older job revision or pin version than the server's (BRD p9 "Conflict"). */
  'job_version_changed',
  /** Received after the user's assignment to the job ended; kept for restricted review (BRD p9). */
  'assignment_removed',
] as const;
export type FieldCheckInFlag = (typeof FIELD_CHECK_IN_FLAGS)[number];

/**
 * Site check-in for task CHK-01, one per arrival (M06; BRD p9 GPS at capture, distance verification,
 * server receipt). The device and the server each compute the WGS-84 geodesic distance to the
 * confirmed pin version; unrounded values are kept. The job pin is never substituted for a missing
 * fix. The location policy used is snapshotted. Idempotent on clientCheckInId (offline queue).
 * Append-only.
 */
export const fieldCheckIns = table(
  'field_check_ins',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    siteId: uuid()
      .notNull()
      .references(() => sites.id),
    /** Visit of the same job (field_check_ins_visit_fk). */
    visitId: uuid(),
    /** CHK-01 task instance of the same job satisfied by this check-in (field_check_ins_task_fk). */
    jobTaskId: uuid(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    deviceId: uuid()
      .notNull()
      .references(() => devices.id),
    clientCheckInId: uuid().notNull(),
    /** Fix from the high-accuracy stream; null when there was none. */
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    accuracyM: numeric({ precision: 8, scale: 2 }),
    fixTimeUtc: tstz(),
    fixAgeS: integer(),
    provider: text(),
    isMock: boolean().notNull().default(false),
    /** Device time as sent (ISO 8601 with offset), its UTC instant and offset. */
    deviceTime: text().notNull(),
    deviceTimeUtc: tstz().notNull(),
    deviceTzOffsetMin: integer().notNull(),
    /** Confirmed pin version the distance was measured against (the device's package version). */
    sitePinHistoryId: uuid().notNull(),
    sitePinVersionNo: integer().notNull(),
    distanceMDevice: numeric({ precision: 9, scale: 2 }),
    distanceMServer: numeric({ precision: 9, scale: 2 }),
    /** Policy in force (task location policy, else platform defaults defaultSiteRadiusM / defaultGpsAccuracyLimitM / defaultMaxFixAgeSeconds). */
    radiusM: integer().notNull(),
    accuracyLimitM: integer().notNull(),
    maxFixAgeS: integer().notNull(),
    withinRadius: boolean(),
    accuracyOk: boolean(),
    status: text({ enum: FIELD_CHECK_IN_STATUSES }).notNull(),
    /** Accepted arrival (in range, or relying on a site review request): satisfies CHK-01 and counts as first field activity (BRD p10). */
    accepted: boolean()
      .notNull()
      .generatedAlwaysAs(sql`status in ('in_range', 'review_requested')`),
    flags: text({ enum: FIELD_CHECK_IN_FLAGS })
      .array()
      .notNull()
      .default(sql`array[]::text[]`),
    /** Server receipt minus the device UTC time, in seconds (clock drift; field.clockDriftToleranceSeconds). */
    clockDriftS: integer(),
    connectivity: text({ enum: FIELD_CONNECTIVITY_STATES }).notNull(),
    /** Job revision the device held (conflict detection). */
    jobMaterialVersion: integer().notNull(),
    /** Site review this check-in relies on (status review_requested), when the request reached the server first. */
    siteReviewRequestId: uuid().references((): AnyPgColumn => siteReviewRequests.id),
    serverReceivedAt: createdAt(),
  },
  (t) => [
    index('field_check_ins_user_idx').on(t.userId),
    uniqueIndex('field_check_ins_client_uq').on(t.companyId, t.clientCheckInId),
    index('field_check_ins_company_idx').on(t.companyId, t.serverReceivedAt),
    index('field_check_ins_job_idx').on(t.jobId, t.serverReceivedAt),
    index('field_check_ins_company_member_idx').on(t.companyId, t.membershipId, t.serverReceivedAt),
    foreignKey({
      name: 'field_check_ins_site_pin_fk',
      columns: [t.siteId, t.sitePinHistoryId],
      foreignColumns: [sitePinHistory.siteId, sitePinHistory.id],
    }),
    foreignKey({
      name: 'field_check_ins_task_fk',
      columns: [t.jobId, t.jobTaskId],
      foreignColumns: [jobTasks.jobId, jobTasks.id],
    }),
    foreignKey({
      name: 'field_check_ins_visit_fk',
      columns: [t.jobId, t.visitId],
      foreignColumns: [jobVisits.jobId, jobVisits.id],
    }),
    check('field_check_ins_fix_pair_ck', sql`(${t.latitude} is null) = (${t.longitude} is null)`),
    check('field_check_ins_fix_ck', sql`${t.latitude} is not null or ${t.status} in ('no_fix', 'review_requested')`),
    check(
      'field_check_ins_values_ck',
      sql`(${t.accuracyM} is null or ${t.accuracyM} >= 0) and (${t.fixAgeS} is null or ${t.fixAgeS} >= 0) and (${t.distanceMDevice} is null or ${t.distanceMDevice} >= 0) and (${t.distanceMServer} is null or ${t.distanceMServer} >= 0) and ${t.radiusM} > 0 and ${t.accuracyLimitM} > 0 and ${t.maxFixAgeS} > 0 and ${t.sitePinVersionNo} >= 1 and ${t.jobMaterialVersion} >= 1`,
    ),
    check('field_check_ins_in_range_ck', sql`${t.status} <> 'in_range' or (${t.withinRadius} and ${t.accuracyOk} and ${t.distanceMServer} is not null)`),
    check('field_check_ins_tz_offset_ck', sql`${t.deviceTzOffsetMin} between -840 and 840`),
    check('field_check_ins_provider_ck', sql`${t.provider} is null or char_length(${t.provider}) <= 40`),
  ],
);

/** M30 site_review mode reasons: "Site pin is in the wrong place" • "GPS is unreliable at this site" • "Other". */
export const SITE_REVIEW_REASONS = ['pin_incorrect', 'gps_unreliable', 'other'] as const;
export type SiteReviewReason = (typeof SITE_REVIEW_REASONS)[number];

/**
 * Field request to review the confirmed site pin (M09 "Request site review" → M30 site_review mode;
 * CHK-01 "Retry GPS or request site review"). Holds what the installer reported and the location
 * reading at the time; the office workflow (reference REQ-…, status, resolution) is the review issue
 * of kind site_review that references this row (review_issues.siteReviewRequestId, one issue per
 * request). A pin change that resolves it points back through site_pin_history.siteReviewRequestId.
 * Captures are flagged site_review_pending until resolved. Idempotent on clientRequestId. Append-only.
 */
export const siteReviewRequests = table(
  'site_review_requests',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    siteId: uuid()
      .notNull()
      .references(() => sites.id),
    /** Pin version the request is about (the device's package version). */
    sitePinHistoryId: uuid().notNull(),
    sitePinVersionNo: integer().notNull(),
    clientRequestId: uuid().notNull(),
    reason: text({ enum: SITE_REVIEW_REASONS }).notNull(),
    /** 10–500 characters, trimmed (M30). */
    note: text().notNull(),
    raisedBy: uuid()
      .notNull()
      .references(() => users.id),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    deviceId: uuid()
      .notNull()
      .references(() => devices.id),
    /** Location reading shown in M30 ("From site 112 m", "Reported accuracy ±38 m"). */
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    accuracyM: numeric({ precision: 8, scale: 2 }),
    fixTimeUtc: tstz(),
    fixAgeS: integer(),
    provider: text(),
    isMock: boolean().notNull().default(false),
    distanceMDevice: numeric({ precision: 9, scale: 2 }),
    distanceMServer: numeric({ precision: 9, scale: 2 }),
    /** Device time as sent (ISO 8601 with offset) and its UTC instant. */
    deviceTime: text(),
    deviceTimeUtc: tstz(),
    /** Client id of the arrival check-in this request belongs to; checkInId once that check-in is on the server. */
    checkInClientId: uuid(),
    checkInId: uuid().references(() => fieldCheckIns.id),
    connectivity: text({ enum: FIELD_CONNECTIVITY_STATES }),
    serverReceivedAt: createdAt(),
  },
  (t) => [
    uniqueIndex('site_review_requests_client_uq').on(t.companyId, t.clientRequestId),
    index('site_review_requests_company_idx').on(t.companyId, t.serverReceivedAt),
    index('site_review_requests_job_idx').on(t.jobId, t.serverReceivedAt),
    index('site_review_requests_check_in_client_idx')
      .on(t.companyId, t.checkInClientId)
      .where(sql`${t.checkInClientId} is not null`),
    foreignKey({
      name: 'site_review_requests_site_pin_fk',
      columns: [t.siteId, t.sitePinHistoryId],
      foreignColumns: [sitePinHistory.siteId, sitePinHistory.id],
    }),
    check('site_review_requests_note_ck', sql`char_length(btrim(${t.note})) between 10 and 500`),
    check('site_review_requests_fix_pair_ck', sql`(${t.latitude} is null) = (${t.longitude} is null)`),
    check(
      'site_review_requests_values_ck',
      sql`(${t.accuracyM} is null or ${t.accuracyM} >= 0) and (${t.fixAgeS} is null or ${t.fixAgeS} >= 0) and (${t.distanceMDevice} is null or ${t.distanceMDevice} >= 0) and (${t.distanceMServer} is null or ${t.distanceMServer} >= 0) and ${t.sitePinVersionNo} >= 1`,
    ),
    check('site_review_requests_provider_ck', sql`${t.provider} is null or char_length(${t.provider}) <= 40`),
  ],
);

/** submitted = the current hand-off for the job revision; superseded = replaced after a later revision or resubmission. */
export const FIELD_SUBMISSION_STATUSES = ['submitted', 'superseded'] as const;
export type FieldSubmissionStatus = (typeof FIELD_SUBMISSION_STATUSES)[number];

/** One M51 hand-off row (key = task_definitions.handoffGroup, or a definition code for "other" rows). */
export interface FieldHandoffSummaryRow {
  key: string;
  label?: string;
  captured: number;
  required: number;
  synced: number;
  held: number;
  holdReferences?: string[];
}

/** Completeness computed on the device at submission (M51 offline check). */
export interface FieldSubmissionDeviceSummary {
  rows: FieldHandoffSummaryRow[];
  queueCount: number;
}

/** Server re-validation of every required slot against acknowledged assets and serials (M51 step 3). */
export interface FieldSubmissionServerSummary {
  rows: FieldHandoffSummaryRow[];
  openCorrectionCount: number;
  holdCount: number;
}

/**
 * Hand-off of synchronised field work to office checks (BRD p8 "Before leaving the site", p10 "Field
 * work → Checks"; M51 → M56; SYNC-01). Submitted by the field lead; signatures and certificates may
 * still be outstanding. One active submission per job revision; a replay of clientSubmissionId returns
 * the original. Held items are listed but do not block submission.
 */
export const fieldSubmissions = table(
  'field_submissions',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    materialVersion: integer().notNull(),
    clientSubmissionId: uuid().notNull(),
    submittedBy: uuid()
      .notNull()
      .references(() => users.id),
    submittedByMembershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    deviceId: uuid()
      .notNull()
      .references(() => devices.id),
    deviceTime: tstz().notNull(),
    submittedAt: createdAt(),
    deviceSummary: jsonb().$type<FieldSubmissionDeviceSummary>().notNull(),
    serverSummary: jsonb().$type<FieldSubmissionServerSummary>().notNull(),
    /** Open compliance holds at submission (review issues; snapshot of ids). */
    heldIssueIds: uuid().array().notNull().default(sql`array[]::uuid[]`),
    /** Reviewer notified (queue item field_submitted). */
    reviewerMembershipId: uuid().references(() => memberships.id),
    status: text({ enum: FIELD_SUBMISSION_STATUSES }).notNull().default('submitted'),
    supersededAt: tstz(),
    supersededById: uuid().references((): AnyPgColumn => fieldSubmissions.id),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('field_submissions_client_uq').on(t.companyId, t.clientSubmissionId),
    uniqueIndex('field_submissions_active_uq').on(t.jobId, t.materialVersion).where(sql`${t.status} = 'submitted'`),
    index('field_submissions_company_idx').on(t.companyId, t.submittedAt),
    index('field_submissions_job_idx').on(t.jobId, t.submittedAt),
    check('field_submissions_version_ck', sql`${t.materialVersion} >= 1`),
    check('field_submissions_superseded_ck', sql`(${t.status} = 'superseded') = (${t.supersededAt} is not null)`),
    check(
      'field_submissions_summaries_ck',
      sql`jsonb_typeof(${t.deviceSummary}) = 'object' and jsonb_typeof(${t.serverSummary}) = 'object'`,
    ),
  ],
);

/** What made the app download a package (field-app-1 §0.6). */
export const JOB_PACKAGE_DOWNLOAD_TRIGGERS = ['assignment_push', 'job_opened', 'prepare_offline', 'app_start'] as const;
export type JobPackageDownloadTrigger = (typeof JOB_PACKAGE_DOWNLOAD_TRIGGERS)[number];

/**
 * Offline job package downloads per device (BRD p8 offline job package; GET /field/jobs/{id}/package
 * with ETag from jobs.materialVersion and jobs.packageVersion). Records full downloads only (not 304),
 * so the server knows which devices hold an outdated package and can push a refresh. Append-only.
 */
export const jobPackageDownloads = table(
  'job_package_downloads',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    deviceId: uuid()
      .notNull()
      .references(() => devices.id),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    materialVersion: integer().notNull(),
    packageVersion: integer().notNull(),
    trigger: text({ enum: JOB_PACKAGE_DOWNLOAD_TRIGGERS }).notNull(),
    downloadedAt: createdAt(),
  },
  (t) => [
    index('job_package_downloads_company_idx').on(t.companyId, t.downloadedAt),
    index('job_package_downloads_job_device_idx').on(t.jobId, t.deviceId, t.downloadedAt),
    check('job_package_downloads_versions_ck', sql`${t.materialVersion} >= 1 and ${t.packageVersion} >= 1`),
  ],
);
