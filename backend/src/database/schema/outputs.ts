import { sql } from 'drizzle-orm';
import { type AnyPgColumn, bigint, boolean, check, date, doublePrecision, index, integer, jsonb, numeric, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, type JobType, pk, rowVersion, SIGNER_ROLES, tstz, updatedAt, table } from './_common';
import { billingEvents, planVersions } from './commercial';
import { companies, devices, memberships, users } from './identity';
import { declarationTemplates, type STC_ROUNDING_MODES, stcRuleVersions } from './master';
import { customers, jobMaterialChanges, jobs, jobTasks } from './work';

/*
 * Outputs domain (BRD p10–p12; C16, C17, C19, C20, C34, C43, C48, UI-CA-07, UI-CA-08, UI-CA-10,
 * M17–M21, M25, M37–M41, M44, M52–M54; acceptance tests T08, T09, T11): job declarations,
 * signature requests, signing tokens and the customer signing session, immutable signatures,
 * job documents with versions, scan and review status, STC estimates with per-component results,
 * and versioned evidence packs.
 *
 * Spec entity names map onto these tables (never duplicated):
 *   declaration_document / job_declaration_version     → job_declarations
 *   signature_request                                    → signature_requests
 *   signing_token / signing_session                      → signing_tokens (session columns inline)
 *   signing_renewal_request                              → signing_renewal_requests
 *   signature                                            → signatures
 *   job_document                                         → job_documents (series_id groups versions)
 *   stc_estimate_snapshot / calculator_run               → stc_estimates (kind job | calculator)
 *   stc_estimate_component                               → stc_estimate_components
 *   evidence_pack / ReportVersion                        → report_exports
 *   ReportDownload                                       → platform file_access_log (resourceType report_export)
 *                                                          + report_exports.downloadCount
 *
 * Every table is tenant-owned (company_id NOT NULL, index led by company_id, tenant_isolation
 * policy), except signing_renewal_requests whose company is unknown for unknown tokens (see RLS note).
 */

/** Lower-case hex SHA-256, as a SQL literal (a plain string would become a bound parameter in DDL). */
const SHA256_HEX = sql.raw(`'^[0-9a-f]{64}$'`);

// ------------------------------------------------------------------ job declarations (BRD p10; C16, M17, M18, M44, M53, T08)

export const JOB_DECLARATION_STATUSES = ['current', 'superseded'] as const;
export type JobDeclarationStatus = (typeof JOB_DECLARATION_STATUSES)[number];

/** Frozen content a signer confirms; its canonical JSON is hashed into documentHash (BRD p10 "document hash"). */
export interface JobDeclarationSnapshot {
  jobNumber: string;
  jobName: string;
  jobType: JobType;
  installationDate: string;
  customerName: string;
  /** Short site address shown to the customer (M19). */
  addressShort: string;
  solarKwDc: string | null;
  storageUsableKwh: string | null;
  /** Equipment summary lines from the job equipment snapshot (M25 design summary). */
  equipment: Array<{ category: string; label: string; quantity: number }>;
  /** Template wording and consent text bound into the document. */
  wordingCode: string;
  wordingVersion: number;
  declarationText: string;
  consentText: string;
  consentVersion: number;
}

/**
 * One declaration document per job revision and signer role ("Declaration v2"; company-admin-2
 * declaration_document, field-app job_declaration_version). Issued from the role's published
 * declaration template for the job's material version; a material change supersedes it and the
 * next revision is issued (T08 "Re-signing creates a new version"). Rows are never deleted.
 */
export const jobDeclarations = table(
  'job_declarations',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    role: text({ enum: SIGNER_ROLES }).notNull(),
    /** "Declaration v{n}"; equals the job revision it was issued for (company-admin-2). */
    versionNo: integer().notNull(),
    /** jobs.materialVersion the content was frozen from. */
    jobVersion: integer().notNull(),
    /** Published wording version (Q13: platform-owned, per role). */
    declarationTemplateId: uuid()
      .notNull()
      .references(() => declarationTemplates.id),
    consentVersion: integer().notNull(),
    /** SHA-256 of the canonical snapshot JSON; signers submit it back (409 DOCUMENT_CHANGED on mismatch). */
    documentHash: text().notNull(),
    snapshot: jsonb().$type<JobDeclarationSnapshot>().notNull(),
    /** Rendered PDF of the declaration (C16 "View declaration", M19 "Read the full declaration"). */
    storageKey: text(),
    pdfSha256: text(),
    generatedAt: tstz(),
    status: text({ enum: JOB_DECLARATION_STATUSES }).notNull().default('current'),
    supersededAt: tstz(),
    supersededReason: text(),
    /** Material edit that superseded this revision (listed in job_material_changes.invalidated.jobDeclarationIds). */
    supersededByMaterialChangeId: uuid().references(() => jobMaterialChanges.id),
    createdBy: uuid(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('job_declarations_version_uq').on(t.jobId, t.role, t.versionNo),
    uniqueIndex('job_declarations_one_current_uq')
      .on(t.jobId, t.role)
      .where(sql`${t.status} = 'current'`),
    index('job_declarations_company_idx').on(t.companyId, t.createdAt),
    check('job_declarations_versions_ck', sql`${t.versionNo} >= 1 and ${t.jobVersion} >= 1 and ${t.consentVersion} >= 1`),
    check('job_declarations_hash_ck', sql`${t.documentHash} ~ ${SHA256_HEX} and (${t.pdfSha256} is null or ${t.pdfSha256} ~ ${SHA256_HEX})`),
    check('job_declarations_superseded_ck', sql`${t.status} <> 'superseded' or (${t.supersededAt} is not null and ${t.supersededReason} is not null)`),
    check('job_declarations_pdf_ck', sql`(${t.storageKey} is null) = (${t.generatedAt} is null) and (${t.storageKey} is null) = (${t.pdfSha256} is null)`),
  ],
);

// ------------------------------------------------------------------ signature requests (C16, C43, UI-CA-07, M17, M37)

/** How a signature is requested (C16 channel labels "In app", "In person", "Email", "SMS", "Email and SMS"). */
export const SIGNATURE_REQUEST_CHANNELS = ['in_app', 'in_person', 'email', 'sms', 'email_and_sms'] as const;
export type SignatureRequestChannel = (typeof SIGNATURE_REQUEST_CHANNELS)[number];

/**
 * pending: issued for the current declaration, not yet requested (C16 "Not requested"; the customer
 *   row reads "Locked" until the professionals sign — derived, not stored);
 * requested: professional asked in app (C16 "Awaiting {role}"; reminders keep this status);
 * sent: customer link sent (field "link_sent"); viewed: the customer opened or verified the link;
 * signed; declined: the customer asked for a change (C16 "Change requested", M39);
 * expired: the customer link lapsed unsigned (C16 "Link expired"; a new link can be sent);
 * invalidated: a material change made this declaration revision stale (C16 "Re-sign required", T08);
 * cancelled: withdrawn by the office; not_required: the role does not sign this job (with reason).
 */
export const SIGNATURE_REQUEST_STATUSES = [
  'pending',
  'requested',
  'sent',
  'viewed',
  'signed',
  'declined',
  'expired',
  'invalidated',
  'cancelled',
  'not_required',
] as const;
export type SignatureRequestStatus = (typeof SIGNATURE_REQUEST_STATUSES)[number];

/** Requests that still await a signature (partial unique indexes, sweeps). */
export const OPEN_SIGNATURE_REQUEST_STATUSES = ['pending', 'requested', 'sent', 'viewed', 'expired', 'declined'] as const;

/** M39 "Reason" options of a customer change request. */
export const SIGNING_DECLINE_REASONS = ['customer_details', 'address', 'equipment_details', 'installation_date', 'declaration_wording', 'other'] as const;
export type SigningDeclineReason = (typeof SIGNING_DECLINE_REASONS)[number];

/**
 * One signer's request for one declaration revision (BRD p10 cards for installer, designer,
 * electrician and customer; two installers give two installer rows). Professionals sign first,
 * then the customer, unless a documented, approved exception exists (orderException*). Status
 * changes keep their own actor and time; invalidation is a state of the request, the signature
 * itself stays immutable.
 */
export const signatureRequests = table(
  'signature_requests',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    /** Declaration revision this request signs. */
    jobDeclarationId: uuid()
      .notNull()
      .references(() => jobDeclarations.id),
    /** jobs.materialVersion of the declaration (denormalised for lists). */
    jobVersion: integer().notNull(),
    signerRole: text({ enum: SIGNER_ROLES }).notNull(),
    /** Professional signer (assigned team member); null for the customer. */
    signerUserId: uuid().references(() => users.id),
    signerMembershipId: uuid().references(() => memberships.id),
    /** Customer record of a customer request. */
    customerId: uuid().references(() => customers.id),
    /** Name shown on the card and the signing page; a customer recipient may be an approved representative (C43). */
    signerName: text().notNull(),
    /** C43 recipient differs from the customer record (approved representative); the change is audited. */
    signerIsRepresentative: boolean().notNull().default(false),
    /** Customer contact used for the link and the OTP (lower-case email; E.164 mobile). */
    signerEmail: text(),
    signerMobile: text(),
    /** Template wording version (denormalised from the declaration). */
    declarationTemplateId: uuid()
      .notNull()
      .references(() => declarationTemplates.id),
    /** "Declaration v{n}" (job_declarations.versionNo). */
    declarationVersion: integer().notNull(),
    /** Document hash of the declaration the signer is shown. */
    documentHash: text().notNull(),
    channel: text({ enum: SIGNATURE_REQUEST_CHANNELS }).notNull(),
    status: text({ enum: SIGNATURE_REQUEST_STATUSES }).notNull().default('pending'),
    /** Signing order: professionals before the customer. */
    sequence: integer().notNull(),
    dueAt: tstz(),
    createdBy: uuid(),
    createdAt: createdAt(),
    requestedBy: uuid(),
    requestedAt: tstz(),
    /** C16 "Send reminder" and rule signature_reminder (platform rule caps the count). */
    reminderCount: integer().notNull().default(0),
    lastReminderAt: tstz(),
    /** Latest customer link sent (customer requests). */
    sentAt: tstz(),
    viewedAt: tstz(),
    /** Expiry of the live customer link (C16 "Link expires"); null when none is live. */
    expiresAt: tstz(),
    expiredAt: tstz(),
    signedAt: tstz(),
    declinedAt: tstz(),
    declineReasonCode: text({ enum: SIGNING_DECLINE_REASONS }),
    /** Customer comment (M39, ≤ 1,000 characters; required for reason other). */
    declineReason: text(),
    invalidatedAt: tstz(),
    invalidatedBy: uuid(),
    invalidatedReason: text(),
    invalidatedByMaterialChangeId: uuid().references(() => jobMaterialChanges.id),
    /** Request issued for the next declaration revision. */
    supersededByRequestId: uuid().references((): AnyPgColumn => signatureRequests.id),
    cancelledAt: tstz(),
    cancelledBy: uuid(),
    cancelReason: text(),
    notRequiredReason: text(),
    /**
     * Documented, approved exception to the professional-first order (BRD p10-13): the approved
     * signature_order_exceptions row, with its approver, time and reason copied here for the signing
     * flow. Set only from an approved exception of this request; cleared when that exception is revoked.
     */
    orderExceptionId: uuid().references((): AnyPgColumn => signatureOrderExceptions.id),
    orderExceptionApprovedBy: uuid(),
    orderExceptionApprovedAt: tstz(),
    orderExceptionReason: text(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('signature_requests_job_idx').on(t.jobId, t.signerRole),
    index('signature_requests_company_status_idx').on(t.companyId, t.status, t.expiresAt),
    index('signature_requests_signer_idx')
      .on(t.companyId, t.signerUserId, t.status)
      .where(sql`${t.signerUserId} is not null`),
    index('signature_requests_declaration_idx').on(t.jobDeclarationId),
    // One live request per signer and declaration revision (two installers → two rows).
    uniqueIndex('signature_requests_signer_uq')
      .on(t.jobDeclarationId, sql`coalesce(${t.signerUserId}, ${t.customerId})`)
      .where(sql`${t.status} not in ('invalidated', 'cancelled', 'not_required')`),
    check(
      'signature_requests_signer_ck',
      sql`(${t.signerRole} = 'customer' and ${t.customerId} is not null and ${t.signerUserId} is null) or (${t.signerRole} <> 'customer' and ${t.customerId} is null and (${t.signerUserId} is not null or ${t.status} = 'not_required'))`,
    ),
    check(
      'signature_requests_channel_ck',
      sql`(${t.signerRole} = 'customer' and ${t.channel} <> 'in_app') or (${t.signerRole} <> 'customer' and ${t.channel} in ('in_app', 'in_person'))`,
    ),
    check('signature_requests_hash_ck', sql`${t.documentHash} ~ ${SHA256_HEX}`),
    check('signature_requests_numbers_ck', sql`${t.jobVersion} >= 1 and ${t.declarationVersion} >= 1 and ${t.sequence} >= 1 and ${t.reminderCount} >= 0`),
    check('signature_requests_requested_ck', sql`${t.status} not in ('requested', 'sent', 'viewed') or ${t.requestedAt} is not null`),
    check('signature_requests_sent_ck', sql`${t.status} not in ('sent', 'viewed') or (${t.sentAt} is not null and ${t.expiresAt} is not null)`),
    check('signature_requests_signed_ck', sql`${t.status} <> 'signed' or ${t.signedAt} is not null`),
    check(
      'signature_requests_declined_ck',
      sql`${t.status} <> 'declined' or (${t.declinedAt} is not null and ${t.declineReasonCode} is not null and (${t.declineReasonCode} <> 'other' or ${t.declineReason} is not null))`,
    ),
    check('signature_requests_expired_ck', sql`${t.status} <> 'expired' or ${t.expiredAt} is not null`),
    check('signature_requests_invalidated_ck', sql`${t.status} <> 'invalidated' or (${t.invalidatedAt} is not null and ${t.invalidatedReason} is not null)`),
    check('signature_requests_cancelled_ck', sql`${t.status} <> 'cancelled' or (${t.cancelledAt} is not null and ${t.cancelReason} is not null)`),
    check('signature_requests_not_required_ck', sql`${t.status} <> 'not_required' or ${t.notRequiredReason} is not null`),
    check(
      'signature_requests_exception_ck',
      sql`(${t.orderExceptionApprovedBy} is null) = (${t.orderExceptionApprovedAt} is null) and (${t.orderExceptionApprovedBy} is null or ${t.orderExceptionReason} is not null) and (${t.orderExceptionId} is null) = (${t.orderExceptionApprovedBy} is null)`,
    ),
    /** Only the customer may sign out of order. */
    check('signature_requests_exception_customer_ck', sql`${t.orderExceptionId} is null or ${t.signerRole} = 'customer'`),
  ],
);

// ------------------------------------------------------------------ signature-order exceptions (BRD p10-13, p18-14; C16, M17)

/**
 * pending: requested, awaiting a second user's decision; approved: the customer may sign before the
 * professionals; rejected (with a note); withdrawn by the requester; revoked: an approved exception
 * withdrawn (with a reason) or made void by a material change before the customer signed.
 */
export const ORDER_EXCEPTION_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn', 'revoked'] as const;
export type OrderExceptionStatus = (typeof ORDER_EXCEPTION_STATUSES)[number];

/** Exceptions that still count against a request (one at a time). */
export const OPEN_ORDER_EXCEPTION_STATUSES = ['pending', 'approved'] as const;

/**
 * Request and approval of a customer-first signing exception (BRD p10 "only under a permitted exception
 * that is documented and approved"; p18 "allowed exceptions are approved"). The reason code comes from
 * the approved list in setting signing.orderExceptionReasonCodes (not configured = exceptions cannot be
 * requested); the approver holds signatures.approve_exception and is never the requester (CHECK). The
 * request content never changes; decided rows are final except approved → revoked (trigger
 * signature_order_exceptions_guard). Never deleted. On approval the service copies the decision onto
 * signature_requests.order_exception_*.
 */
export const signatureOrderExceptions = table(
  'signature_order_exceptions',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    /** The customer's signature request the exception applies to (trigger checks the role). */
    signatureRequestId: uuid()
      .notNull()
      .references((): AnyPgColumn => signatureRequests.id),
    /** jobs.materialVersion when requested; a material change revokes an exception not yet used. */
    jobVersion: integer().notNull(),
    /** Code from setting signing.orderExceptionReasonCodes, validated by the service. */
    reasonCode: text().notNull(),
    /** Documented justification (10–1,000 characters). */
    note: text().notNull(),
    status: text({ enum: ORDER_EXCEPTION_STATUSES }).notNull().default('pending'),
    requestedBy: uuid().notNull(),
    requestedByMembershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    requestedAt: createdAt(),
    decidedBy: uuid(),
    decidedByMembershipId: uuid().references(() => memberships.id),
    decidedAt: tstz(),
    /** Approver comment (optional) or rejection reason (required). */
    decisionNote: text(),
    withdrawnAt: tstz(),
    revokedAt: tstz(),
    revokedBy: uuid(),
    revokedReason: text(),
    revokedByMaterialChangeId: uuid().references(() => jobMaterialChanges.id),
    idempotencyKey: text(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('signature_order_exceptions_job_idx').on(t.jobId, t.requestedAt),
    index('signature_order_exceptions_company_status_idx').on(t.companyId, t.status, t.requestedAt),
    uniqueIndex('signature_order_exceptions_open_uq')
      .on(t.signatureRequestId)
      .where(sql`${t.status} in ('pending', 'approved')`),
    uniqueIndex('signature_order_exceptions_idempotency_uq')
      .on(t.companyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check('signature_order_exceptions_reason_code_ck', sql`${t.reasonCode} ~ '^[a-z][a-z0-9_]{1,63}$'`),
    check(
      'signature_order_exceptions_text_ck',
      sql`char_length(btrim(${t.note})) between 10 and 1000 and (${t.decisionNote} is null or char_length(${t.decisionNote}) <= 1000) and (${t.revokedReason} is null or char_length(${t.revokedReason}) <= 1000)`,
    ),
    check('signature_order_exceptions_version_ck', sql`${t.jobVersion} >= 1`),
    check(
      'signature_order_exceptions_decided_ck',
      sql`(${t.status} in ('approved', 'rejected') or (${t.status} = 'revoked' and ${t.decidedAt} is not null)) = (${t.decidedAt} is not null) and (${t.decidedAt} is null) = (${t.decidedBy} is null)`,
    ),
    /** Second person (BRD p10-13): the approver never requested the exception. */
    check('signature_order_exceptions_independent_ck', sql`${t.decidedBy} is null or ${t.decidedBy} <> ${t.requestedBy}`),
    check('signature_order_exceptions_rejected_ck', sql`${t.status} <> 'rejected' or ${t.decisionNote} is not null`),
    check('signature_order_exceptions_withdrawn_ck', sql`(${t.status} = 'withdrawn') = (${t.withdrawnAt} is not null)`),
    check(
      'signature_order_exceptions_revoked_ck',
      sql`(${t.status} = 'revoked') = (${t.revokedAt} is not null) and (${t.revokedAt} is null or ${t.revokedReason} is not null)`,
    ),
  ],
);

// ------------------------------------------------------------------ signing tokens and sessions (C16, C43, M17, M19–M21, M37, M39, M41, M54, SIGN-VERIFY)

/** remote: emailed/SMS link; handover: in-person session on the installer's or admin's device; preview: C43 "Preview signing page" (never signs). */
export const SIGNING_TOKEN_MODES = ['remote', 'handover', 'preview'] as const;
export type SigningTokenMode = (typeof SIGNING_TOKEN_MODES)[number];

export const SIGNING_TOKEN_CHANNELS = ['email', 'sms', 'email_and_sms', 'in_person'] as const;
export type SigningTokenChannel = (typeof SIGNING_TOKEN_CHANNELS)[number];

/**
 * resend: replaced by a new link; used: consumed by a signature or a decline; request_closed: another
 * token of the request was used or the request was cancelled/invalidated; material_change: the job or
 * declaration changed; cancelled: the office cancelled the link; locked: OTP attempts exhausted;
 * delivery_failed: the provider could not send it (M37 503 keeps the previous token).
 */
export const SIGNING_TOKEN_REVOKE_REASONS = ['resend', 'used', 'request_closed', 'material_change', 'cancelled', 'locked', 'delivery_failed'] as const;
export type SigningTokenRevokeReason = (typeof SIGNING_TOKEN_REVOKE_REASONS)[number];

export const SIGNING_TOKEN_CONSUMPTIONS = ['signature', 'decline'] as const;
export const SIGNING_OTP_CHANNELS = ['email', 'sms'] as const;
export const SIGNING_TOKEN_SOURCES = ['company_admin', 'field_app'] as const;

/**
 * Single-use signing link and its restricted session (BRD p10, p13; T08). Only SHA-256 hashes of the
 * 256-bit token, the OTP and the session cookie are stored. A new token revokes the request's
 * earlier live tokens (one live token per request); use, cancellation or a material change revoke
 * it. Unusable tokens all render the same M54 page. Limits come from platform settings
 * (signing.linkTtlOptionsHours, signing.linkSendsPerHour, signing.otp*).
 */
export const signingTokens = table(
  'signing_tokens',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    signatureRequestId: uuid()
      .notNull()
      .references(() => signatureRequests.id),
    tokenHash: text().notNull(),
    mode: text({ enum: SIGNING_TOKEN_MODES }).notNull().default('remote'),
    channel: text({ enum: SIGNING_TOKEN_CHANNELS }).notNull(),
    /** Where the link went, masked (M37 toast, M21 "Copy sent to"); never the clear address. */
    sentToEmailMasked: text(),
    sentToMobileMasked: text(),
    /** C43 "Valid for" / M37 "Expires after" (capped by signing.linkTtlMaxHours); handover uses signing.handoverMinutes. */
    ttlHours: integer(),
    expiresAt: tstz().notNull(),
    /** C43 Idempotency-Key / M37 clientRequestId; a replay returns the same token. */
    idempotencyKey: text(),
    source: text({ enum: SIGNING_TOKEN_SOURCES }).notNull(),
    createdBy: uuid(),
    /** In-person handover: the installer witnessing the signature and the device used. */
    witnessUserId: uuid().references(() => users.id),
    handoverDeviceId: uuid().references(() => devices.id),
    sentAt: tstz(),
    firstViewedAt: tstz(),
    lastViewedAt: tstz(),
    viewCount: integer().notNull().default(0),
    /** "Verify it's you" (remote links): 6-digit code to the email or SMS on file. */
    verificationRequired: boolean().notNull().default(true),
    otpHash: text(),
    otpChannel: text({ enum: SIGNING_OTP_CHANNELS }),
    otpSentAt: tstz(),
    otpExpiresAt: tstz(),
    otpSendCount: integer().notNull().default(0),
    otpAttempts: integer().notNull().default(0),
    verifiedAt: tstz(),
    lockedAt: tstz(),
    /** Restricted signing session cookie (BRD p13), idle and absolute limits from settings. */
    sessionHash: text(),
    sessionStartedAt: tstz(),
    sessionLastSeenAt: tstz(),
    sessionExpiresAt: tstz(),
    /** POST /signing/{token}/close (M21, M41). */
    closedAt: tstz(),
    usedAt: tstz(),
    consumedFor: text({ enum: SIGNING_TOKEN_CONSUMPTIONS }),
    revokedAt: tstz(),
    revokedBy: uuid(),
    revokedReason: text({ enum: SIGNING_TOKEN_REVOKE_REASONS }),
    /** M54 "Request a new link" (signing.renewalRequestsPerDay per token). */
    renewalRequestCount: integer().notNull().default(0),
    lastRenewalRequestedAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('signing_tokens_hash_uq').on(t.tokenHash),
    uniqueIndex('signing_tokens_session_uq')
      .on(t.sessionHash)
      .where(sql`${t.sessionHash} is not null`),
    index('signing_tokens_request_idx').on(t.signatureRequestId, t.createdAt),
    index('signing_tokens_company_idx').on(t.companyId, t.createdAt),
    /** Expiry sweep (signature_link_expired notifications). */
    index('signing_tokens_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.usedAt} is null and ${t.revokedAt} is null`),
    // One live (unused, unrevoked) link or handover per request; previews are excluded.
    uniqueIndex('signing_tokens_one_live_uq')
      .on(t.signatureRequestId)
      .where(sql`${t.usedAt} is null and ${t.revokedAt} is null and ${t.mode} <> 'preview'`),
    uniqueIndex('signing_tokens_idempotency_uq')
      .on(t.companyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check(
      'signing_tokens_hash_ck',
      sql`${t.tokenHash} ~ ${SHA256_HEX} and (${t.otpHash} is null or ${t.otpHash} ~ ${SHA256_HEX}) and (${t.sessionHash} is null or ${t.sessionHash} ~ ${SHA256_HEX})`,
    ),
    check('signing_tokens_mode_ck', sql`(${t.mode} = 'handover') = (${t.channel} = 'in_person') and (${t.mode} <> 'handover' or ${t.witnessUserId} is not null)`),
    check('signing_tokens_remote_ttl_ck', sql`${t.mode} <> 'remote' or (${t.ttlHours} between 1 and 720 and ${t.sentAt} is not null)`),
    check('signing_tokens_counts_ck', sql`${t.viewCount} >= 0 and ${t.otpSendCount} >= 0 and ${t.otpAttempts} >= 0 and ${t.renewalRequestCount} >= 0`),
    check('signing_tokens_revoked_ck', sql`(${t.revokedAt} is null) = (${t.revokedReason} is null)`),
    check('signing_tokens_used_ck', sql`(${t.usedAt} is null) = (${t.consumedFor} is null) and (${t.usedAt} is null or ${t.mode} <> 'preview')`),
    check('signing_tokens_locked_ck', sql`${t.lockedAt} is null or ${t.revokedReason} = 'locked'`),
    check('signing_tokens_otp_ck', sql`(${t.otpHash} is null) = (${t.otpExpiresAt} is null) and (${t.otpHash} is null or ${t.otpChannel} is not null)`),
  ],
);

/** M54 renewal outcomes; the page always answers 202 the same way (F2-Q24). */
export const SIGNING_RENEWAL_OUTCOMES = ['notified', 'already_signed', 'rate_limited', 'unknown_token', 'job_inactive'] as const;
export type SigningRenewalOutcome = (typeof SIGNING_RENEWAL_OUTCOMES)[number];

/**
 * "Request a new link" from an unusable link (M54; BRD p13 new-request path without private data).
 * companyId is null when the token is unknown (no tenant can be derived); rows are written by the
 * public signing endpoint in system scope. Never resends automatically. Append-only.
 */
export const signingRenewalRequests = table(
  'signing_renewal_requests',
  {
    id: pk(),
    /** Null for unknown tokens only. */
    companyId: uuid().references(() => companies.id),
    /** SHA-256 of the presented token (per-token rate limit, also for unknown tokens). */
    tokenHash: text().notNull(),
    signingTokenId: uuid().references(() => signingTokens.id),
    signatureRequestId: uuid().references(() => signatureRequests.id),
    jobId: uuid().references(() => jobs.id),
    outcome: text({ enum: SIGNING_RENEWAL_OUTCOMES }).notNull(),
    /** Number of staff notified (lead installer and company admins). */
    notifiedCount: integer().notNull().default(0),
    /** Keyed hash of the client IP (per-IP limits without storing the address). */
    ipHash: text(),
    requestedAt: createdAt(),
  },
  (t) => [
    index('signing_renewal_requests_company_idx').on(t.companyId, t.requestedAt),
    index('signing_renewal_requests_token_idx').on(t.tokenHash, t.requestedAt),
    index('signing_renewal_requests_ip_idx')
      .on(t.ipHash, t.requestedAt)
      .where(sql`${t.ipHash} is not null`),
    check('signing_renewal_requests_hash_ck', sql`${t.tokenHash} ~ ${SHA256_HEX}`),
    check(
      'signing_renewal_requests_known_ck',
      sql`(${t.outcome} = 'unknown_token') = (${t.signingTokenId} is null) and (${t.signingTokenId} is null or (${t.companyId} is not null and ${t.signatureRequestId} is not null and ${t.jobId} is not null))`,
    ),
    check('signing_renewal_requests_notified_ck', sql`${t.notifiedCount} >= 0 and (${t.outcome} = 'notified' or ${t.notifiedCount} = 0)`),
  ],
);

// ------------------------------------------------------------------ signatures (immutable; M18, M20, M44, M53, T08)

/** How the signature was captured (field-app signature.channel); in_app = the signer's own authenticated app or portal session. */
export const SIGNATURE_CAPTURE_CHANNELS = ['in_app', 'in_person', 'email_link', 'sms_link'] as const;
export type SignatureCaptureChannel = (typeof SIGNATURE_CAPTURE_CHANNELS)[number];

export const SIGNATURE_STATUSES = ['valid', 'invalidated'] as const;
export type SignatureStatus = (typeof SIGNATURE_STATUSES)[number];

/** One pad stroke: logical px, milliseconds from the first point, pressure 0–1 when reported (M18). */
export type SignatureStroke = Array<{ x: number; y: number; t: number; pressure?: number }>;

/**
 * Immutable signature record (BRD p10: consent version, time and document hash). The database
 * trigger signatures_immutable blocks deletes and any change other than invalidation (status
 * valid → invalidated with its time and reason) and attaching the generated signed-record PDF.
 */
export const signatures = table(
  'signatures',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    signatureRequestId: uuid()
      .notNull()
      .references(() => signatureRequests.id),
    jobDeclarationId: uuid()
      .notNull()
      .references(() => jobDeclarations.id),
    signerRole: text({ enum: SIGNER_ROLES }).notNull(),
    signerName: text().notNull(),
    signerUserId: uuid().references(() => users.id),
    signerMembershipId: uuid().references(() => memberships.id),
    customerId: uuid().references(() => customers.id),
    /** Token used by a customer signature (link or handover). */
    signingTokenId: uuid().references(() => signingTokens.id),
    /** Installer present at an in-person handover. */
    witnessUserId: uuid().references(() => users.id),
    /** 2× transparent PNG of the drawing. */
    imageKey: text().notNull(),
    imageSha256: text().notNull(),
    strokes: jsonb().$type<SignatureStroke[]>().notNull(),
    /** The signer ticked the consent box (always true; recorded explicitly). */
    consentGiven: boolean().notNull().default(true),
    consentVersion: integer().notNull(),
    consentTextHash: text().notNull(),
    /**
     * Published privacy (collection) notice shown on the signing page (terms_documents kind privacy_notice,
     * audience customers; BRD p14-45). Required for customer signatures once such a notice is published;
     * null when none was in force. FK declared in 0001 (platform.ts imports outputs.ts).
     */
    privacyNoticeId: uuid(),
    documentHash: text().notNull(),
    jobVersion: integer().notNull(),
    channel: text({ enum: SIGNATURE_CAPTURE_CHANNELS }).notNull(),
    /** Server time of acceptance. */
    signedAt: tstz().notNull(),
    /** Device clock at confirm and its zone (M18 signedAtDevice, M20 signedAtClient + clientTimezone). */
    signedAtClient: tstz(),
    clientTimezone: text(),
    /** Client idempotency key (M18 clientSignatureId). */
    clientSignatureId: text(),
    ip: text(),
    userAgent: text(),
    deviceId: uuid().references(() => devices.id),
    /** Optional device fix at signing (professional signatures in the field app). */
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    accuracyM: doublePrecision(),
    /** Signed-record PDF generated afterwards (customer copy, pack); the only post-insert attachment allowed. */
    signedRecordKey: text(),
    signedRecordSha256: text(),
    signedRecordGeneratedAt: tstz(),
    status: text({ enum: SIGNATURE_STATUSES }).notNull().default('valid'),
    invalidatedAt: tstz(),
    invalidatedBy: uuid(),
    invalidatedReason: text(),
    invalidatedByMaterialChangeId: uuid().references(() => jobMaterialChanges.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('signatures_job_declaration_idx').on(t.jobDeclarationId)
      .where(sql`${t.jobDeclarationId} is not null`),
    index('signatures_job_idx').on(t.jobId),
    index('signatures_company_idx').on(t.companyId, t.signedAt),
    uniqueIndex('signatures_request_uq').on(t.signatureRequestId),
    uniqueIndex('signatures_client_id_uq')
      .on(t.companyId, t.clientSignatureId)
      .where(sql`${t.clientSignatureId} is not null`),
    check(
      'signatures_hash_ck',
      sql`${t.imageSha256} ~ ${SHA256_HEX} and ${t.consentTextHash} ~ ${SHA256_HEX} and ${t.documentHash} ~ ${SHA256_HEX} and (${t.signedRecordSha256} is null or ${t.signedRecordSha256} ~ ${SHA256_HEX})`,
    ),
    check('signatures_consent_ck', sql`${t.consentGiven} and ${t.consentVersion} >= 1 and ${t.jobVersion} >= 1`),
    check(
      'signatures_signer_ck',
      sql`(${t.signerRole} = 'customer' and ${t.customerId} is not null and ${t.signingTokenId} is not null and ${t.channel} <> 'in_app') or (${t.signerRole} <> 'customer' and ${t.signerUserId} is not null and ${t.channel} in ('in_app', 'in_person'))`,
    ),
    check('signatures_witness_ck', sql`${t.channel} <> 'in_person' or ${t.witnessUserId} is not null`),
    check('signatures_strokes_ck', sql`jsonb_typeof(${t.strokes}) = 'array' and jsonb_array_length(${t.strokes}) >= 1`),
    check('signatures_location_ck', sql`(${t.latitude} is null) = (${t.longitude} is null) and (${t.accuracyM} is null or ${t.accuracyM} >= 0)`),
    check('signatures_invalidated_ck', sql`${t.status} <> 'invalidated' or (${t.invalidatedAt} is not null and ${t.invalidatedReason} is not null)`),
    check('signatures_record_ck', sql`(${t.signedRecordKey} is null) = (${t.signedRecordSha256} is null) and (${t.signedRecordKey} is null) = (${t.signedRecordGeneratedAt} is null)`),
    check('signatures_privacy_notice_ck', sql`${t.privacyNoticeId} is null or ${t.signerRole} = 'customer'`),
  ],
);

// ------------------------------------------------------------------ documents (C17, C34, UI-CA-08, M25, M52)

/** C17 groups ("CES form", "STC form", "Other"); design = field-app system_design (M25 design document). */
export const DOCUMENT_TYPES = ['coes', 'stc_form', 'design', 'site_plan', 'compliance', 'other'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** pending: queued for the malware scan (C17 "Scanning"); clean: passed; infected: blocked; failed: scanner error (retry). */
export const DOCUMENT_SCAN_STATUSES = ['pending', 'clean', 'infected', 'failed'] as const;
export type DocumentScanStatus = (typeof DOCUMENT_SCAN_STATUSES)[number];

/** C34 review outcome; a version replaced as default shows "Superseded" (supersededAt). */
export const DOCUMENT_REVIEW_STATUSES = ['pending', 'accepted', 'returned'] as const;
export type DocumentReviewStatus = (typeof DOCUMENT_REVIEW_STATUSES)[number];

export const DOCUMENT_SOURCES = ['web', 'app'] as const;

/**
 * External documents with versions per series, one default per job and group, scan result and
 * review status (BRD p10: record type, issuer reference, upload date, uploader, scan result,
 * version, default and review status; issue no statutory certificate). Previous versions are kept;
 * a version locks when the job revision it supports is approved.
 */
export const jobDocuments = table(
  'job_documents',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    /** Versions of one document share a series (the first version's id). */
    seriesId: uuid().notNull(),
    docType: text({ enum: DOCUMENT_TYPES }).notNull(),
    title: text().notNull(),
    /** External certificate/issuer reference, e.g. COES number (C34 "Certificate reference"; required for CES form). */
    issuerReference: text(),
    /** Issue date on the certificate (not in the future; required for CES form). */
    issueDate: date(),
    versionNo: integer().notNull(),
    /** Previous version this one replaces in the series. */
    supersedesDocumentId: uuid().references((): AnyPgColumn => jobDocuments.id),
    isDefault: boolean().notNull().default(false),
    madeDefaultAt: tstz(),
    madeDefaultBy: uuid(),
    storageKey: text().notNull(),
    fileName: text().notNull(),
    contentType: text().notNull(),
    byteSize: bigint({ mode: 'number' }).notNull(),
    /** Client SHA-256, verified against the stored object (hashVerifiedAt). */
    sha256: text().notNull(),
    hashVerifiedAt: tstz(),
    source: text({ enum: DOCUMENT_SOURCES }).notNull(),
    /** Field app offline id (M52 clientDocumentId); a replay returns the same document. */
    clientDocumentId: text(),
    deviceId: uuid().references(() => devices.id),
    /** Checklist task the upload satisfies (DOC-01 / DOC-02). */
    jobTaskId: uuid().references(() => jobTasks.id),
    uploadedBy: uuid().notNull(),
    uploadedAt: createdAt(),
    /** C34 "Submitted by": a team member, or an external issuer by name. */
    submittedByUserId: uuid().references(() => users.id),
    submittedByExternalName: text(),
    scanStatus: text({ enum: DOCUMENT_SCAN_STATUSES }).notNull().default('pending'),
    scanCheckedAt: tstz(),
    /** Redacted scanner verdict (signature name or error). */
    scanDetail: text(),
    reviewStatus: text({ enum: DOCUMENT_REVIEW_STATUSES }).notNull().default('pending'),
    reviewedBy: uuid(),
    reviewedAt: tstz(),
    reviewNote: text(),
    /** C34 "Reason for return" (10–500 characters); the return also opens a review issue. */
    returnReason: text(),
    supersededAt: tstz(),
    supersededByDocumentId: uuid().references((): AnyPgColumn => jobDocuments.id),
    /** Locked with the approved job revision (C34 "Version v2 is approved and locked"). */
    lockedAt: tstz(),
    lockedForJobVersion: integer(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('job_documents_series_version_uq').on(t.seriesId, t.versionNo),
    uniqueIndex('job_documents_default_uq')
      .on(t.jobId, t.docType)
      .where(sql`${t.isDefault}`),
    // 409 DUPLICATE_FILE: the same file cannot be attached twice to a job.
    uniqueIndex('job_documents_file_uq').on(t.jobId, t.sha256),
    uniqueIndex('job_documents_client_id_uq')
      .on(t.companyId, t.clientDocumentId)
      .where(sql`${t.clientDocumentId} is not null`),
    index('job_documents_company_idx').on(t.companyId, t.uploadedAt),
    index('job_documents_company_review_idx').on(t.companyId, t.docType, t.reviewStatus),
    index('job_documents_job_idx').on(t.jobId, t.docType, t.uploadedAt),
    index('job_documents_scan_idx')
      .on(t.scanStatus, t.uploadedAt)
      .where(sql`${t.scanStatus} in ('pending', 'failed')`),
    check('job_documents_hash_ck', sql`${t.sha256} ~ ${SHA256_HEX}`),
    check('job_documents_size_ck', sql`${t.byteSize} > 0 and ${t.versionNo} >= 1`),
    check('job_documents_series_ck', sql`(${t.versionNo} = 1) = (${t.supersedesDocumentId} is null) and (${t.versionNo} > 1 or ${t.seriesId} = ${t.id})`),
    check('job_documents_coes_ck', sql`${t.docType} <> 'coes' or (${t.issuerReference} is not null and ${t.issueDate} is not null)`),
    check('job_documents_submitted_by_ck', sql`not (${t.submittedByUserId} is not null and ${t.submittedByExternalName} is not null)`),
    check('job_documents_default_ck', sql`not ${t.isDefault} or (${t.scanStatus} <> 'infected' and ${t.supersededAt} is null and ${t.madeDefaultAt} is not null)`),
    check(
      'job_documents_review_ck',
      sql`${t.reviewStatus} = 'pending' or (${t.scanStatus} = 'clean' and ${t.reviewedBy} is not null and ${t.reviewedAt} is not null)`,
    ),
    check('job_documents_returned_ck', sql`${t.reviewStatus} <> 'returned' or ${t.returnReason} is not null`),
    check('job_documents_scan_ck', sql`${t.scanStatus} = 'pending' or ${t.scanCheckedAt} is not null`),
    check('job_documents_locked_ck', sql`(${t.lockedAt} is null) = (${t.lockedForJobVersion} is null)`),
  ],
);

// ------------------------------------------------------------------ STC estimates (C20, UI-CA-10, BRD p11, T09)

/** job: snapshot for a job revision ("Snapshot v2"); calculator: standalone what-if (UI-CA-10 calculator_run), never billed. */
export const STC_ESTIMATE_KINDS = ['job', 'calculator'] as const;

/**
 * current: latest valid snapshot; invalidated: a material edit made it stale (C20 "Estimate out of
 * date"; still shown until recalculated); superseded: replaced by a newer snapshot; unavailable: no
 * verified rule covers a component (C20 "Estimate unavailable"; never 0; charging blocked);
 * pending_review: a manual reconciliation recorded with its reason and source, waiting for a second
 * reviewer before it becomes current (BRD p11-18; the previous snapshot stays current meanwhile);
 * rejected: a manual reconciliation the second reviewer refused (with a reason; final).
 */
export const STC_ESTIMATE_STATUSES = ['current', 'invalidated', 'superseded', 'unavailable', 'pending_review', 'rejected'] as const;
export type StcEstimateStatus = (typeof STC_ESTIMATE_STATUSES)[number];

/**
 * C20 "Basis": verified rule, demo example (illustrative rule) or manual reconciliation (reason + second
 * review); entered_quantities = UI-CA-10 "Verified quantities" mode (externally verified counts, calculator only).
 */
export const STC_ESTIMATE_BASES = ['verified_rule', 'example_only', 'manual_reconciliation', 'entered_quantities'] as const;
export type StcEstimateBasis = (typeof STC_ESTIMATE_BASES)[number];

/** UI-CA-10 modes: from system details via published rules, or externally verified quantities. */
export const STC_CALCULATOR_MODES = ['rules', 'quantities'] as const;

export const STC_COMPONENTS = ['pv', 'battery'] as const;
export type StcComponent = (typeof STC_COMPONENTS)[number];

export const STC_COMPONENT_STATUSES = ['ok', 'unavailable'] as const;

/** Inputs validated against the rule version's published input schema (S07 "valid inputs"); keys vary by rule. */
export interface StcEstimateInputs {
  installationDate?: string;
  postcode?: string;
  state?: string;
  jobType?: JobType;
  pvCapacityKwDc?: string;
  deemingPeriodYears?: number;
  batteryUsableKwh?: string;
  /** Verified-quantities mode. */
  pvQuantity?: number;
  batteryQuantity?: number;
  [key: string]: unknown;
}

/** Per-component old vs new (C20 "Compare"). */
export interface StcEstimateComparison {
  againstEstimateId: string;
  components: Array<{ component: StcComponent; previousQuantity: number | null; newQuantity: number | null; previousRuleLabel: string | null; newRuleLabel: string | null }>;
  previousTotal: number | null;
  newTotal: number | null;
  changedInputs: Array<{ key: string; previous: unknown; next: unknown }>;
}

/**
 * Indicative certificate quantity with full provenance (BRD p11: inputs, reference source, rule
 * version, result by component, rounding, user and timestamp). The optional external value
 * (reference rate, installation price) and the platform fee stay separate figures and never change
 * the quantity. Rule labels and parameter hashes are snapshotted per component so the estimate
 * stays readable after a rule is retired or removed (T09).
 */
export const stcEstimates = table(
  'stc_estimates',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid().references(() => jobs.id),
    jobVersion: integer(),
    kind: text({ enum: STC_ESTIMATE_KINDS }).notNull(),
    /** Calculator only. */
    calculatorMode: text({ enum: STC_CALCULATOR_MODES }),
    /** "Snapshot v{n}" per job (job estimates only). */
    snapshotNo: integer(),
    status: text({ enum: STC_ESTIMATE_STATUSES }).notNull(),
    basis: text({ enum: STC_ESTIMATE_BASES }).notNull(),
    pvRuleVersionId: uuid().references(() => stcRuleVersions.id, { onDelete: 'set null' }),
    batteryRuleVersionId: uuid().references(() => stcRuleVersions.id, { onDelete: 'set null' }),
    /** Snapshot labels ("PV • v6", "Battery • v4") kept after rule removal. */
    pvRuleLabel: text(),
    batteryRuleLabel: text(),
    inputs: jsonb().$type<StcEstimateInputs>().notNull(),
    pvStcs: integer(),
    batteryStcs: integer(),
    totalStcs: integer(),
    unavailableReason: text(),
    /** Optional external reference rate per STC in cents (C20 "Reference rate"); illustrative, never a commitment. */
    referenceRateCents: integer(),
    /** totalStcs × referenceRateCents. */
    externalValueCents: integer(),
    /** Source of the reference rate (≤ 120 characters; required with a rate). */
    referenceSource: text(),
    /** C20 "Installation price incl. GST" for the external proposal example. */
    installationPriceInclGstCents: integer(),
    externalValuesUpdatedBy: uuid(),
    externalValuesUpdatedAt: tstz(),
    /** Calculator fee snapshot from the company's plan (UI-CA-10); job fees are quoted by billing. */
    planVersionId: uuid().references((): AnyPgColumn => planVersions.id),
    pvRateCents: integer(),
    batteryRateCents: integer(),
    feeCents: integer(),
    previousEstimateId: uuid().references((): AnyPgColumn => stcEstimates.id),
    comparison: jsonb().$type<StcEstimateComparison>(),
    /** Recalculation reason (POST /jobs/{id}/estimates {reason}). */
    reason: text(),
    /**
     * Manual reconciliation (BRD p11-18): reason, source of the verified quantity, and an independent
     * second reviewer who approves (status pending_review → current) or rejects it (→ rejected, with
     * rejectionReason). Requested by calculatedBy; the reviewer is always someone else.
     */
    reconciliationReason: text(),
    /** Where the verified quantity comes from (e.g. registry record reference; ≤ 200 characters). */
    reconciliationSource: text(),
    secondReviewerId: uuid(),
    secondReviewedAt: tstz(),
    rejectionReason: text(),
    calculatedBy: uuid(),
    calculatedAt: createdAt(),
    invalidatedAt: tstz(),
    invalidatedReason: text(),
    invalidatedByMaterialChangeId: uuid().references(() => jobMaterialChanges.id),
    supersededAt: tstz(),
    supersededByEstimateId: uuid().references((): AnyPgColumn => stcEstimates.id),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('stc_estimates_job_idx').on(t.jobId, t.calculatedAt),
    index('stc_estimates_company_idx').on(t.companyId, t.calculatedAt),
    index('stc_estimates_company_kind_idx').on(t.companyId, t.kind, t.status),
    uniqueIndex('stc_estimates_snapshot_uq')
      .on(t.jobId, t.snapshotNo)
      .where(sql`${t.kind} = 'job'`),
    // One live snapshot per job; a manual reconciliation awaiting review or rejected does not replace it.
    uniqueIndex('stc_estimates_one_live_uq')
      .on(t.jobId)
      .where(sql`${t.kind} = 'job' and ${t.status} not in ('superseded', 'pending_review', 'rejected')`),
    // One manual reconciliation awaiting second review per job.
    uniqueIndex('stc_estimates_one_pending_uq')
      .on(t.jobId)
      .where(sql`${t.kind} = 'job' and ${t.status} = 'pending_review'`),
    check(
      'stc_estimates_kind_ck',
      sql`(${t.kind} = 'job' and ${t.jobId} is not null and ${t.jobVersion} >= 1 and ${t.snapshotNo} >= 1 and ${t.calculatorMode} is null) or (${t.kind} = 'calculator' and ${t.jobId} is null and ${t.jobVersion} is null and ${t.snapshotNo} is null and ${t.calculatorMode} is not null)`,
    ),
    check(
      'stc_estimates_unavailable_ck',
      sql`(${t.status} <> 'unavailable' or (${t.totalStcs} is null and ${t.unavailableReason} is not null)) and (${t.status} not in ('current', 'pending_review') or ${t.totalStcs} is not null)`,
    ),
    check(
      'stc_estimates_quantities_ck',
      sql`(${t.pvStcs} is null or ${t.pvStcs} >= 0) and (${t.batteryStcs} is null or ${t.batteryStcs} >= 0) and (${t.totalStcs} is null or ${t.totalStcs} = coalesce(${t.pvStcs}, 0) + coalesce(${t.batteryStcs}, 0))`,
    ),
    check(
      'stc_estimates_external_ck',
      sql`(${t.referenceRateCents} is null or (${t.referenceRateCents} >= 0 and ${t.referenceSource} is not null)) and (${t.installationPriceInclGstCents} is null or ${t.installationPriceInclGstCents} >= 0) and (${t.externalValueCents} is null or (${t.referenceRateCents} is not null and ${t.totalStcs} is not null and ${t.externalValueCents} = ${t.totalStcs}::bigint * ${t.referenceRateCents}))`,
    ),
    check(
      'stc_estimates_fee_ck',
      sql`(${t.pvRateCents} is null or ${t.pvRateCents} >= 0) and (${t.batteryRateCents} is null or ${t.batteryRateCents} >= 0) and (${t.feeCents} is null or ${t.feeCents} >= 0) and (${t.kind} = 'calculator' or (${t.planVersionId} is null and ${t.feeCents} is null))`,
    ),
    /** Reason and source always; a current manual reconciliation has been approved by a second reviewer. */
    check(
      'stc_estimates_reconciliation_ck',
      sql`${t.basis} <> 'manual_reconciliation' or (${t.kind} = 'job' and ${t.reconciliationReason} is not null and char_length(btrim(${t.reconciliationReason})) between 10 and 1000 and ${t.reconciliationSource} is not null and char_length(btrim(${t.reconciliationSource})) between 1 and 200 and (${t.status} <> 'current' or ${t.secondReviewedAt} is not null))`,
    ),
    /** Only manual reconciliations wait for or fail second review. */
    check(
      'stc_estimates_review_state_ck',
      sql`${t.status} not in ('pending_review', 'rejected') or ${t.basis} = 'manual_reconciliation'`,
    ),
    check('stc_estimates_pending_ck', sql`${t.status} <> 'pending_review' or (${t.secondReviewerId} is null and ${t.secondReviewedAt} is null)`),
    check('stc_estimates_rejected_ck', sql`${t.status} <> 'rejected' or (${t.secondReviewedAt} is not null and ${t.rejectionReason} is not null and char_length(${t.rejectionReason}) <= 1000)`),
    /** The second reviewer is a different person, recorded with the time of the decision. */
    check(
      'stc_estimates_second_reviewer_ck',
      sql`(${t.secondReviewerId} is null) = (${t.secondReviewedAt} is null) and (${t.secondReviewerId} is null or (${t.calculatedBy} is not null and ${t.secondReviewerId} <> ${t.calculatedBy}))`,
    ),
    check('stc_estimates_basis_ck', sql`(${t.basis} = 'entered_quantities') = (${t.calculatorMode} is not distinct from 'quantities')`),
    check('stc_estimates_invalidated_ck', sql`${t.status} <> 'invalidated' or (${t.invalidatedAt} is not null and ${t.invalidatedReason} is not null)`),
    check('stc_estimates_superseded_ck', sql`${t.status} <> 'superseded' or ${t.supersededAt} is not null`),
  ],
);

/** Rounding applied to a component (rule version rounding mode and precision). */
export interface StcRoundingDetail {
  mode: (typeof STC_ROUNDING_MODES)[number];
  /** Decimal places kept before rounding to whole certificates. */
  precision?: number;
  unrounded: string;
}

/**
 * Result per component (BRD p11 "result by component"; C20 table rows; stc_estimate_component).
 * Rule identity is snapshotted (set code, version number, label, effective date, parameters hash,
 * illustrative flag) so the row stays readable when the rule version is retired or removed. Written
 * once with its estimate; never updated.
 */
export const stcEstimateComponents = table(
  'stc_estimate_components',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    estimateId: uuid()
      .notNull()
      .references(() => stcEstimates.id),
    component: text({ enum: STC_COMPONENTS }).notNull(),
    status: text({ enum: STC_COMPONENT_STATUSES }).notNull(),
    quantity: integer(),
    /** Unrounded result before rounding to whole certificates. */
    unroundedQuantity: numeric({ precision: 14, scale: 4 }),
    rounding: jsonb().$type<StcRoundingDetail>(),
    ruleVersionId: uuid().references(() => stcRuleVersions.id, { onDelete: 'set null' }),
    ruleSetCode: text(),
    ruleVersionNo: integer(),
    /** "PV • v6" */
    ruleLabel: text(),
    ruleEffectiveFrom: date(),
    ruleParametersHash: text(),
    ruleIsIllustrative: boolean().notNull().default(false),
    /** Reference source of the rule ("CER entitlements") and citation, snapshotted. */
    referenceSourceName: text(),
    inputs: jsonb().$type<StcEstimateInputs>().notNull(),
    /** Intermediate values (zone, rating, band shares) for review. */
    trace: jsonb().$type<Record<string, unknown>>(),
    unavailableReason: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('stc_estimate_components_uq').on(t.estimateId, t.component),
    index('stc_estimate_components_company_idx').on(t.companyId, t.createdAt),
    index('stc_estimate_components_rule_idx')
      .on(t.ruleVersionId)
      .where(sql`${t.ruleVersionId} is not null`),
    check(
      'stc_estimate_components_status_ck',
      sql`(${t.status} = 'ok' and ${t.quantity} >= 0 and ${t.ruleLabel} is not null) or (${t.status} = 'unavailable' and ${t.quantity} is null and ${t.unavailableReason} is not null)`,
    ),
    check('stc_estimate_components_hash_ck', sql`${t.ruleParametersHash} is null or ${t.ruleParametersHash} ~ ${SHA256_HEX}`),
  ],
);

// ------------------------------------------------------------------ evidence packs (C19, C48, C30, T10, T11)

export const REPORT_EXPORT_KINDS = ['evidence_pack', 'draft_preview'] as const;

/** queued → generating → ready; failed retries on the same billing event; superseded after a material edit (still downloadable, T11). */
export const REPORT_EXPORT_STATUSES = ['queued', 'generating', 'ready', 'failed', 'superseded'] as const;
export type ReportExportStatus = (typeof REPORT_EXPORT_STATUSES)[number];

/** Cover of the pack sheet (C19, C48), frozen at generation. */
export interface ReportCover {
  jobNumber: string;
  jobName: string;
  siteAddress: string;
  leadInstallerName: string | null;
  systemLabel: string;
  dcKw: string | null;
  usableKwh: string | null;
  serialsAccepted: number;
  serialsRequired: number;
  signaturesDocsStatus: 'reviewed' | 'pending' | 'missing' | 'not_required';
  indicativeStcs: number | null;
  coverAssetId: string | null;
}

/** C48 "Report index" entries. */
export interface ReportSection {
  no: string;
  title: string;
  subtitle: string;
  /** Workspace tab the entry opens: overview, team, equipment, photos, documents, estimate. */
  target: string;
  pageFrom?: number;
}

/** C19 "Pack contents" items and their state at generation. */
export interface ReportContentItem {
  key: 'customer_site_team' | 'evidence_serials' | 'declarations' | 'documents' | 'estimate';
  title: string;
  subtitle: string;
  state: 'ready' | 'pending' | 'missing' | 'not_required';
}

/**
 * Versioned evidence packs (BRD p10 "Generate one versioned pack and log download"; p12 charge once).
 * A final pack belongs to the paid or covered billing event of its job revision; generation retries
 * reuse the row and the event and never charge again. Draft previews carry a DRAFT watermark. A
 * material edit supersedes earlier packs, which remain downloadable (T11). Downloads are logged in
 * file_access_log (resourceType report_export) and counted here.
 *
 * Immutability (trigger report_exports_guard, migration 0001): the identity of a pack (company, job,
 * job version, version number, kind, billing event, requester) never changes; once `ready` its file,
 * hashes, cover, sections, contents and provenance are frozen and it may only become `superseded`
 * (final); download counters only grow; final packs are never deleted (draft previews may be purged).
 */
export const reportExports = table(
  'report_exports',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    jobVersion: integer().notNull(),
    /** "Evidence pack • v{n}". */
    versionNo: integer().notNull(),
    kind: text({ enum: REPORT_EXPORT_KINDS }).notNull(),
    status: text({ enum: REPORT_EXPORT_STATUSES }).notNull().default('queued'),
    /** Diagonal "DRAFT" watermark (draft previews only). */
    isDraft: boolean().notNull().default(false),
    billingEventId: uuid().references((): AnyPgColumn => billingEvents.id),
    /** Estimate snapshot and rule versions printed in the pack (BRD p10 "separate STC estimates, rule version"). */
    estimateId: uuid().references(() => stcEstimates.id),
    ruleVersionIds: uuid().array().notNull().default(sql`array[]::uuid[]`),
    /** Approving reviewer and time of the job revision (BRD p10 "reviewer"). */
    approvedReviewerId: uuid(),
    approvedAt: tstz(),
    cover: jsonb().$type<ReportCover>(),
    sections: jsonb().$type<ReportSection[]>().notNull().default([]),
    contents: jsonb().$type<ReportContentItem[]>().notNull().default([]),
    /** PDF renderer/template version used, for reproducibility. */
    generatorVersion: text(),
    storageKey: text(),
    /** SHA-256 of the PDF bytes (content hash; the renderer is deterministic, see src/core/pdf). */
    sha256: text(),
    /**
     * SHA-256 of the canonical JSON of the frozen inputs (cover, sections, contents, job version,
     * estimate, rule versions, generator version). A retry with the same manifest must reproduce the
     * same `sha256`; a different manifest means a different pack.
     */
    manifestSha256: text(),
    byteSize: bigint({ mode: 'number' }),
    pageCount: integer(),
    requestedBy: uuid(),
    requestedAt: createdAt(),
    /** Idempotency-Key of POST /jobs/{id}/reports. */
    idempotencyKey: text(),
    attempts: integer().notNull().default(0),
    startedAt: tstz(),
    generatedAt: tstz(),
    failedAt: tstz(),
    errorCode: text(),
    /** Redacted failure message. */
    error: text(),
    supersededAt: tstz(),
    supersededReason: text(),
    supersededByReportId: uuid().references((): AnyPgColumn => reportExports.id),
    supersededByMaterialChangeId: uuid().references(() => jobMaterialChanges.id),
    downloadCount: integer().notNull().default(0),
    firstDownloadedAt: tstz(),
    lastDownloadedAt: tstz(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('report_exports_version_uq').on(t.jobId, t.kind, t.versionNo),
    // One live final pack per job revision and per billing event (retries reuse the row).
    uniqueIndex('report_exports_job_version_uq')
      .on(t.jobId, t.jobVersion)
      .where(sql`${t.kind} = 'evidence_pack' and ${t.status} <> 'superseded'`),
    uniqueIndex('report_exports_billing_event_uq')
      .on(t.billingEventId)
      .where(sql`${t.kind} = 'evidence_pack' and ${t.status} <> 'superseded'`),
    uniqueIndex('report_exports_idempotency_uq')
      .on(t.companyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index('report_exports_company_idx').on(t.companyId, t.requestedAt),
    index('report_exports_job_idx').on(t.jobId, t.kind, t.versionNo),
    index('report_exports_pending_idx')
      .on(t.status, t.requestedAt)
      .where(sql`${t.status} in ('queued', 'generating')`),
    check('report_exports_draft_ck', sql`${t.isDraft} = (${t.kind} = 'draft_preview')`),
    check('report_exports_pack_ck', sql`${t.kind} <> 'evidence_pack' or (${t.billingEventId} is not null and ${t.approvedReviewerId} is not null and ${t.approvedAt} is not null)`),
    check('report_exports_ready_ck', sql`${t.status} <> 'ready' or (${t.storageKey} is not null and ${t.sha256} is not null and ${t.generatedAt} is not null and ${t.cover} is not null)`),
    check('report_exports_failed_ck', sql`${t.status} <> 'failed' or (${t.failedAt} is not null and ${t.errorCode} is not null)`),
    check('report_exports_superseded_ck', sql`${t.status} <> 'superseded' or (${t.supersededAt} is not null and ${t.supersededReason} is not null)`),
    check('report_exports_hash_ck', sql`(${t.sha256} is null or ${t.sha256} ~ ${SHA256_HEX}) and (${t.manifestSha256} is null or ${t.manifestSha256} ~ ${SHA256_HEX})`),
    // A ready pack names the inputs it was rendered from (stable content hash, BRD p10 versioned pack).
    check('report_exports_manifest_ck', sql`${t.status} <> 'ready' or ${t.kind} <> 'evidence_pack' or ${t.manifestSha256} is not null`),
    check(
      'report_exports_numbers_ck',
      sql`${t.jobVersion} >= 1 and ${t.versionNo} >= 1 and ${t.attempts} >= 0 and ${t.downloadCount} >= 0 and (${t.byteSize} is null or ${t.byteSize} > 0) and (${t.pageCount} is null or ${t.pageCount} >= 1)`,
    ),
    check('report_exports_sections_ck', sql`jsonb_typeof(${t.sections}) = 'array' and jsonb_typeof(${t.contents}) = 'array'`),
  ],
);
