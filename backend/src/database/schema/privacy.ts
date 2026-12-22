/*
 * Personal-data requests, legal holds and disclosures (BRD p14: "Procedures for lawful access,
 * personal-data export and deletion"; retention periods per record class). Everything here concerns a
 * company's customers, so every table is tenant private: the company and system workers only.
 *
 * No period, ground or legal wording is built in: response times and retention periods are platform
 * settings that stay empty until entered (privacy.responseDays, retention.*).
 */
import { sql } from 'drizzle-orm';
import { type AnyPgColumn, bigint, check, date, index, integer, jsonb, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, pk, rowVersion, table, tstz, updatedAt } from './_common';
import { companies } from './identity';
import { customers, jobs } from './work';

const SHA256_HEX = sql.raw(`'^[0-9a-f]{64}$'`);

/** access = export of what is held; correction; deletion; deidentification (identity removed, records kept). */
export const PRIVACY_REQUEST_KINDS = ['access', 'correction', 'deletion', 'deidentification'] as const;
export type PrivacyRequestKind = (typeof PRIVACY_REQUEST_KINDS)[number];

/** retention = proposed by the retention check when a configured period has passed. */
export const PRIVACY_REQUEST_SOURCES = ['customer', 'representative', 'retention'] as const;
export type PrivacyRequestSource = (typeof PRIVACY_REQUEST_SOURCES)[number];

export const PRIVACY_REQUEST_STATUSES = ['received', 'awaiting_approval', 'approved', 'completed', 'rejected', 'withdrawn'] as const;
export type PrivacyRequestStatus = (typeof PRIVACY_REQUEST_STATUSES)[number];

export const PRIVACY_REQUEST_CHANNELS = ['email', 'phone', 'post', 'in_person', 'system'] as const;
export type PrivacyRequestChannel = (typeof PRIVACY_REQUEST_CHANNELS)[number];

/** Requested correction: only the customer fields named here change when it is carried out. */
export type PrivacyCorrection = Partial<
  Record<'firstName' | 'lastName' | 'organisationName' | 'abn' | 'contactName' | 'email' | 'phone' | 'mobile', string | null>
>;

/** What was changed and what was kept, per record class (counts only, never the values). */
export interface PrivacyOutcomeLine {
  recordClass: string;
  action: 'exported' | 'corrected' | 'deleted' | 'deidentified' | 'retained';
  count: number;
  /** Why records were kept (e.g. "Signed declarations cannot be altered"). */
  reason?: string;
}

/**
 * One personal-data request (PRV-###). A second person approves it (approvedBy <> recordedBy) with
 * step-up before anything is exported, changed or removed; an active legal hold on the customer or one
 * of their jobs blocks deletion and de-identification.
 */
export const privacyRequests = table(
  'privacy_requests',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    /** PRV-### per company. */
    reference: text().notNull(),
    kind: text({ enum: PRIVACY_REQUEST_KINDS }).notNull(),
    source: text({ enum: PRIVACY_REQUEST_SOURCES }).notNull().default('customer'),
    customerId: uuid()
      .notNull()
      .references(() => customers.id),
    status: text({ enum: PRIVACY_REQUEST_STATUSES }).notNull().default('received'),
    receivedAt: tstz().notNull(),
    receivedChannel: text({ enum: PRIVACY_REQUEST_CHANNELS }).notNull(),
    /** From privacy.responseDays when it is configured; null = no due date. */
    dueAt: tstz(),
    details: text(),
    correction: jsonb().$type<PrivacyCorrection>(),
    /** How the requester's identity was checked (a description; no document numbers). */
    identityCheck: text(),
    identityVerifiedAt: tstz(),
    identityVerifiedBy: uuid(),
    /** Null when the retention check proposed the request. */
    recordedBy: uuid(),
    submittedAt: tstz(),
    submittedBy: uuid(),
    approvedBy: uuid(),
    approvedAt: tstz(),
    decidedBy: uuid(),
    decidedAt: tstz(),
    decisionNote: text(),
    completedAt: tstz(),
    completedBy: uuid(),
    outcome: jsonb().$type<PrivacyOutcomeLine[]>(),
    /** Access export file: private, downloaded with step-up, deleted after exports.ttlHours. */
    packageStorageKey: text(),
    packageSha256: text(),
    packageByteSize: bigint({ mode: 'number' }),
    packageExpiresAt: tstz(),
    packageDownloadCount: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('privacy_requests_reference_uq').on(t.companyId, t.reference),
    index('privacy_requests_company_idx').on(t.companyId, t.status, t.receivedAt),
    index('privacy_requests_customer_idx').on(t.customerId, t.receivedAt),
    index('privacy_requests_package_idx')
      .on(t.packageExpiresAt)
      .where(sql`${t.packageStorageKey} is not null`),
    // One open request of a kind per customer (also stops the retention check proposing twice).
    uniqueIndex('privacy_requests_open_uq')
      .on(t.customerId, t.kind)
      .where(sql`${t.status} in ('received', 'awaiting_approval', 'approved')`),
    check('privacy_requests_source_ck', sql`(${t.source} = 'retention') = (${t.recordedBy} is null)`),
    check('privacy_requests_correction_ck', sql`(${t.kind} = 'correction') = (${t.correction} is not null) and (${t.correction} is null or jsonb_typeof(${t.correction}) = 'object')`),
    check(
      'privacy_requests_identity_ck',
      sql`(${t.identityVerifiedAt} is null) = (${t.identityVerifiedBy} is null) and (${t.identityVerifiedAt} is null or char_length(btrim(${t.identityCheck})) between 3 and 500)`,
    ),
    check(
      'privacy_requests_submitted_ck',
      sql`${t.status} in ('received', 'withdrawn') or ${t.source} = 'retention' or (${t.submittedAt} is not null and ${t.submittedBy} is not null and ${t.identityVerifiedAt} is not null)`,
    ),
    check(
      'privacy_requests_approved_ck',
      sql`(${t.approvedAt} is null) = (${t.approvedBy} is null) and (${t.status} not in ('approved', 'completed') or ${t.approvedBy} is not null) and (${t.approvedBy} is null or (${t.approvedBy} is distinct from ${t.recordedBy} and ${t.approvedBy} is distinct from ${t.submittedBy}))`,
    ),
    check(
      'privacy_requests_rejected_ck',
      sql`${t.status} not in ('rejected', 'withdrawn') or (${t.decidedBy} is not null and ${t.decidedAt} is not null and char_length(btrim(${t.decisionNote})) >= 3)`,
    ),
    check('privacy_requests_completed_ck', sql`(${t.status} = 'completed') = (${t.completedAt} is not null) and (${t.status} <> 'completed' or ${t.outcome} is not null)`),
    check(
      'privacy_requests_package_ck',
      sql`(${t.packageStorageKey} is null or (${t.kind} = 'access' and ${t.packageSha256} is not null and ${t.packageExpiresAt} is not null)) and (${t.packageSha256} is null or ${t.packageSha256} ~ ${SHA256_HEX}) and (${t.packageByteSize} is null or ${t.packageByteSize} > 0) and ${t.packageDownloadCount} >= 0`,
    ),
    check('privacy_requests_text_ck', sql`(${t.details} is null or char_length(${t.details}) <= 2000) and (${t.decisionNote} is null or char_length(${t.decisionNote}) <= 1000)`),
  ],
);

export const PRIVACY_EVENT_TYPES = [
  'recorded',
  'identity_verified',
  'submitted',
  'approved',
  'rejected',
  'withdrawn',
  'completed',
  'package_created',
  'package_downloaded',
  'package_expired',
  'blocked_by_hold',
] as const;
export type PrivacyEventType = (typeof PRIVACY_EVENT_TYPES)[number];

/** Append-only history of a personal-data request (who did what, when and why). */
export const privacyRequestEvents = table(
  'privacy_request_events',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    requestId: uuid()
      .notNull()
      .references(() => privacyRequests.id),
    type: text({ enum: PRIVACY_EVENT_TYPES }).notNull(),
    /** Null for the system (retention check, file expiry). */
    actorUserId: uuid(),
    note: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('privacy_request_events_request_idx').on(t.requestId, t.createdAt),
    check('privacy_request_events_note_ck', sql`${t.note} is null or char_length(${t.note}) <= 1000`),
  ],
);

/** A hold keeps the records of a customer or a job from deletion and de-identification until released. */
export const legalHolds = table(
  'legal_holds',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    /** HLD-### per company. */
    reference: text().notNull(),
    customerId: uuid().references(() => customers.id),
    jobId: uuid().references(() => jobs.id),
    reason: text().notNull(),
    /** Matter or case reference given by the requester. */
    externalReference: text(),
    placedBy: uuid().notNull(),
    placedAt: createdAt(),
    releasedBy: uuid(),
    releasedAt: tstz(),
    releaseReason: text(),
    rowVersion: rowVersion(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('legal_holds_reference_uq').on(t.companyId, t.reference),
    index('legal_holds_company_idx').on(t.companyId, t.placedAt),
    index('legal_holds_customer_active_idx')
      .on(t.customerId)
      .where(sql`${t.releasedAt} is null`),
    index('legal_holds_job_active_idx')
      .on(t.jobId)
      .where(sql`${t.releasedAt} is null`),
    check('legal_holds_subject_ck', sql`num_nonnulls(${t.customerId}, ${t.jobId}) = 1`),
    check('legal_holds_reason_ck', sql`char_length(btrim(${t.reason})) between 3 and 1000 and (${t.externalReference} is null or char_length(${t.externalReference}) <= 120)`),
    check(
      'legal_holds_release_ck',
      sql`(${t.releasedAt} is null) = (${t.releasedBy} is null) and (${t.releasedAt} is null or char_length(btrim(${t.releaseReason})) between 3 and 1000)`,
    ),
  ],
);

export const LAWFUL_DISCLOSURE_CATEGORIES = ['contact_details', 'site_address', 'location_data', 'photos', 'serials', 'signatures', 'documents', 'other'] as const;
export type LawfulDisclosureCategory = (typeof LAWFUL_DISCLOSURE_CATEGORIES)[number];

/**
 * Lawful-access log: personal information disclosed to an authority or another third party, on the
 * authority they gave. Append-only; a mistake is corrected by a further entry (correctsEntryId).
 */
export const lawfulAccessLog = table(
  'lawful_access_log',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    /** LAW-### per company. */
    reference: text().notNull(),
    customerId: uuid().references(() => customers.id),
    jobId: uuid().references(() => jobs.id),
    recipientOrganisation: text().notNull(),
    /** Authority as stated by the requester (e.g. warrant or notice number); recorded, not assessed. */
    statedAuthority: text().notNull(),
    categories: text({ enum: LAWFUL_DISCLOSURE_CATEGORIES }).array().notNull(),
    purpose: text().notNull(),
    disclosedOn: date().notNull(),
    recordedBy: uuid().notNull(),
    /** Second person who authorised the disclosure. */
    authorisedBy: uuid().notNull(),
    correctsEntryId: uuid().references((): AnyPgColumn => lawfulAccessLog.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('lawful_access_log_reference_uq').on(t.companyId, t.reference),
    index('lawful_access_log_company_idx').on(t.companyId, t.disclosedOn),
    check('lawful_access_log_subject_ck', sql`num_nonnulls(${t.customerId}, ${t.jobId}) >= 1`),
    check('lawful_access_log_people_ck', sql`${t.authorisedBy} <> ${t.recordedBy}`),
    check('lawful_access_log_categories_ck', sql`cardinality(${t.categories}) >= 1`),
    check(
      'lawful_access_log_text_ck',
      sql`char_length(btrim(${t.recipientOrganisation})) between 2 and 200 and char_length(btrim(${t.statedAuthority})) between 2 and 300 and char_length(btrim(${t.purpose})) between 3 and 1000`,
    ),
  ],
);
