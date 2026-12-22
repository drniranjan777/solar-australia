import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  type PgTableExtraConfigValue,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, EQUIPMENT_CATEGORIES, pk, rowVersion, tstz, updatedAt, table } from './_common';
import { companies, devices, memberships, users } from './identity';
import { CAMERA_DEFAULTS, CORRECTION_POLICIES, products, productVersions, templateVersions } from './master';
import { jobDocuments, signatureRequests } from './outputs';
import { jobEquipment, jobs, jobTaskSlots, jobTasks, sitePinHistory, siteReviewRequests } from './work';

/*
 * Evidence capture, uploads, serials and review (BRD p8–p10, p13–p14; C11–C15, C18, C39–C45,
 * UI-CA-06, UI-CA-09, M07–M16, M27–M30, M35, M45–M50, M55, S20; acceptance tests T05–T07).
 *
 * Chain (BRD p14): job task -> attempt (original or resubmission) -> evidence assets and serial
 * records, each with its own capture metadata. Issues return one precise task or slot; decisions
 * are append-only. A slot is a job_task_slots row of the work domain ("Module 06"), referenced by
 * the key (job_task_id, slot_no); the field API's slotId resolves to that pair. The current record
 * of a slot is its latest non-superseded asset or serial, so attempt 01 stays on file when attempt
 * 02 corrects one slot (Task_matrix BAT-03, REV-01); task_attempt_items records what each attempt
 * submitted, including records carried forward from earlier attempts.
 *
 * Every table is tenant-owned (company_id + tenant_isolation policy). Task references use the
 * composite key (job_id, job_task_id) -> job_tasks (job_id, id), so a record can never point at a
 * task of another job.
 */

/** SQL list of a constant vocabulary for CHECK and partial-index predicates (compile-time constants only). */
const sqlList = (values: readonly string[]) => sql.raw(values.map((value) => `'${value}'`).join(', '));

/** Lower-case hex SHA-256, as a SQL literal (a plain string would become a bound parameter in DDL). */
const SHA256_HEX = sql.raw(`'^[0-9a-f]{64}$'`);

// ------------------------------------------------------------------ shared vocabularies

/** Reasons an offline attempt arrives in conflict (field-app §0.8: 202 restricted_review). */
export const ATTEMPT_CONFLICT_REASONS = ['job_version_changed', 'assignment_removed', 'template_changed', 'task_closed'] as const;
export type AttemptConflictReason = (typeof ATTEMPT_CONFLICT_REASONS)[number];

/**
 * Why a capture is held for restricted review instead of counting automatically (C13 "restricted",
 * C14): an attempt conflict, an authorised recovery upload from a revoked device (M01), or a serial
 * that may already be registered by another company (Q12; that company is never identified).
 */
export const RESTRICTED_REVIEW_REASONS = [...ATTEMPT_CONFLICT_REASONS, 'recovery_upload', 'external_duplicate'] as const;
export type RestrictedReviewReason = (typeof RESTRICTED_REVIEW_REASONS)[number];

/**
 * Why an asset or serial record was replaced (history stays attached, M55, T06): a resubmission
 * answering an issue, a field rescan or retake while policy allows, a manual correction of a scan, or
 * restoring the synced original (BAT-02 "Restore synced original").
 */
export const SUPERSEDE_REASONS = ['resubmission', 'rescan', 'retake', 'manual_correction', 'restored_original'] as const;
export type SupersedeReason = (typeof SUPERSEDE_REASONS)[number];

export const GPS_FIX_PROVIDERS = ['gps', 'fused', 'network', 'unknown'] as const;
export type GpsFixProvider = (typeof GPS_FIX_PROVIDERS)[number];

/** A location reading exactly as the device reported it (M09 site review, M30, discarded captures). */
export interface CaptureFix {
  lat: number;
  lng: number;
  /** Null when the device had a position but no accuracy for it. */
  accuracyM: number | null;
  /** GNSS fix time, ISO 8601 UTC. */
  fixAt?: string;
  fixAgeS?: number;
  altitudeM?: number;
  provider?: GpsFixProvider;
  /** The operating system marked the reading as simulated. */
  mock?: boolean;
}

// ------------------------------------------------------------------ task attempts (BRD p9, M10–M16, M35, C44)

export const ATTEMPT_KINDS = ['original', 'resubmission'] as const;
export type AttemptKind = (typeof ATTEMPT_KINDS)[number];

/**
 * draft: registered by the device while its captures sync; submitted: awaiting review;
 * conflict: submitted after the job version, assignment or template changed offline, kept for
 * restricted review and never discarded (BRD p9); accepted / returned / on_hold: review outcome;
 * superseded: replaced by a later attempt (the original stays on file).
 */
export const ATTEMPT_STATUSES = ['draft', 'submitted', 'conflict', 'accepted', 'returned', 'on_hold', 'superseded'] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

/** What a resubmission changed, driving the M35 receipt subhead ("{target} has been added to {job}"). */
export const ATTEMPT_CHANGE_KINDS = ['serial_added', 'evidence_replaced', 'document_added'] as const;
export type AttemptChangeKind = (typeof ATTEMPT_CHANGE_KINDS)[number];

/**
 * One submission for a task (BRD p14 "Task -> attempt -> asset"). A correction is a new attempt of
 * kind resubmission that answers an issue on the same task; the returned attempt is kept (BRD p9).
 * Capture fields are immutable once submitted (trigger).
 */
export const taskAttempts = table(
  'task_attempts',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    /** Task of the same job (task_attempts_job_task_fk). */
    jobTaskId: uuid().notNull(),
    /** Server-assigned sequence within the task; 1 is the original ("01 / original", C14). */
    attemptNo: integer().notNull(),
    kind: text({ enum: ATTEMPT_KINDS }).notNull().default('original'),
    /** Opened as draft by POST /field/tasks/{taskId}/attempts ("open or get the current attempt"). */
    status: text({ enum: ATTEMPT_STATUSES }).notNull().default('draft'),
    submittedBy: uuid().notNull(),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    deviceId: uuid().references(() => devices.id),
    /** Device-reported submission instant and server receipt are kept separately (BRD p9). */
    deviceSubmittedAt: tstz(),
    /** Server receipt of the attempt record (registration or first sync). */
    receivedAt: tstz().notNull().defaultNow(),
    /** Server time the attempt left draft. */
    submittedAt: tstz(),
    /** Client attempt id (clientAttemptId / clientResubmissionId): a retry never creates a second attempt (T05). */
    idempotencyKey: text().notNull(),
    /** The returned attempt this one corrects. */
    correctionOfAttemptId: uuid().references((): AnyPgColumn => taskAttempts.id),
    /**
     * Issue a resubmission answers. The composite key (issue_id, job_task_id) guarantees the issue is
     * on this task: only the returned task goes back (BRD p9, REV-01).
     */
    issueId: uuid(),
    /** Issue round answered (C15 "return again" raises the round). */
    issueRound: integer(),
    /** Reason given with every capture after a return, 10–500 characters (field-app M14/M35, T07). */
    reasonText: text(),
    /** Optional note for the reviewer. */
    note: text(),
    /** Set on resubmissions (M35 changeKind). */
    changeKind: text({ enum: ATTEMPT_CHANGE_KINDS }),
    /** Field app version that registered the attempt (support triage, S20). */
    appVersion: text(),
    /**
     * Reviewer assigned to decide this attempt (the issue's reviewer, else jobs.reviewer; M35 "Assigned
     * reviewer", C18 reviewer filter).
     */
    reviewerMembershipId: uuid().references(() => memberships.id),
    /**
     * Distinct slots received and required when the attempt was decided, so the attempt history keeps
     * "5 / 6" after later attempts change the task (C44, M15 TaskHistorySheet).
     */
    resultReceivedCount: integer(),
    resultRequiredCount: integer(),
    /** First conflict reason in precedence order; set when status is conflict. */
    conflictReason: text({ enum: ATTEMPT_CONFLICT_REASONS }),
    /** Job material version and checklist version the device captured against. */
    capturedJobVersion: integer(),
    capturedTemplateVersionId: uuid().references(() => templateVersions.id),
    acceptedBy: uuid(),
    acceptedAt: tstz(),
    returnedBy: uuid(),
    returnedAt: tstz(),
    /** Compliance hold placed on the attempt's task (M30, C15 escalate). */
    heldAt: tstz(),
    supersededByAttemptId: uuid().references((): AnyPgColumn => taskAttempts.id),
    supersededAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  // Return type annotated: task_attempts and review_issues reference each other's composite keys.
  (t): PgTableExtraConfigValue[] => [
    uniqueIndex('task_attempts_no_uq').on(t.jobTaskId, t.attemptNo),
    uniqueIndex('task_attempts_idempotency_uq').on(t.companyId, t.idempotencyKey),
    /** Target of the (attempt_id, job_task_id) keys on assets and serials. */
    unique('task_attempts_id_task_uq').on(t.id, t.jobTaskId),
    foreignKey({
      name: 'task_attempts_job_task_fk',
      columns: [t.jobId, t.jobTaskId],
      foreignColumns: [jobTasks.jobId, jobTasks.id],
    }),
    foreignKey({
      name: 'task_attempts_issue_task_fk',
      columns: [t.issueId, t.jobTaskId],
      foreignColumns: [reviewIssues.id, reviewIssues.jobTaskId],
    }),
    index('task_attempts_job_idx').on(t.jobId),
    index('task_attempts_review_idx').on(t.companyId, t.status, t.receivedAt),
    index('task_attempts_issue_idx')
      .on(t.issueId)
      .where(sql`${t.issueId} is not null`),
    check('task_attempts_no_ck', sql`${t.attemptNo} >= 1`),
    check(
      'task_attempts_resubmission_ck',
      sql`(${t.kind} = 'resubmission') = (${t.issueId} is not null) and (${t.kind} <> 'resubmission' or (${t.issueRound} is not null and ${t.issueRound} >= 1 and ${t.reasonText} is not null and char_length(btrim(${t.reasonText})) > 0))`,
    ),
    check('task_attempts_submitted_ck', sql`${t.status} = 'draft' or ${t.submittedAt} is not null`),
    check('task_attempts_conflict_ck', sql`${t.status} <> 'conflict' or ${t.conflictReason} is not null`),
    check('task_attempts_accepted_ck', sql`${t.status} <> 'accepted' or (${t.acceptedAt} is not null and ${t.acceptedBy} is not null)`),
    check('task_attempts_returned_ck', sql`${t.status} <> 'returned' or ${t.returnedAt} is not null`),
    check('task_attempts_superseded_ck', sql`${t.status} <> 'superseded' or ${t.supersededAt} is not null`),
    check('task_attempts_held_ck', sql`${t.status} <> 'on_hold' or ${t.heldAt} is not null`),
    /** Resubmission reason 10–500 characters (M16, T07); note up to 1,000. */
    check(
      'task_attempts_text_length_ck',
      sql`(${t.reasonText} is null or char_length(btrim(${t.reasonText})) between 10 and 500) and (${t.note} is null or char_length(${t.note}) <= 1000)`,
    ),
    check('task_attempts_change_kind_ck', sql`${t.changeKind} is null or ${t.kind} = 'resubmission'`),
    check(
      'task_attempts_result_counts_ck',
      sql`(${t.resultReceivedCount} is null or ${t.resultReceivedCount} >= 0) and (${t.resultRequiredCount} is null or ${t.resultRequiredCount} >= 0)`,
    ),
    /** No backdating: the server never records a submission before the attempt reached it (BRD p9, T07). */
    check('task_attempts_submitted_order_ck', sql`${t.submittedAt} is null or ${t.submittedAt} >= ${t.receivedAt}`),
    index('task_attempts_reviewer_idx')
      .on(t.reviewerMembershipId, t.status)
      .where(sql`${t.reviewerMembershipId} is not null`),
    check(
      'task_attempts_self_ck',
      sql`(${t.correctionOfAttemptId} is null or ${t.correctionOfAttemptId} <> ${t.id}) and (${t.supersededByAttemptId} is null or ${t.supersededByAttemptId} <> ${t.id})`,
    ),
  ],
);

// ------------------------------------------------------------------ authorised recovery of device originals (BRD p8-39, M01, field-app-1 Q26)

/**
 * active: the named device may upload its queued originals until expires_at; closed: the device reported
 * the queue empty (or the grantor closed it); expired: lapsed unused or partly used (sweep); revoked:
 * withdrawn by an authorised user with a reason.
 */
export const RECOVERY_GRANT_STATUSES = ['active', 'closed', 'expired', 'revoked'] as const;
export type RecoveryGrantStatus = (typeof RECOVERY_GRANT_STATUSES)[number];

/**
 * One-time, time-limited permission for a named user and device to upload genuine originals still held
 * in the device's encrypted queue after the device was revoked, the user removed or the company
 * suspended (BRD p8 "authorised recovery path"). Issued by a member holding evidence.recover (never to
 * themselves); lifetime from setting evidence.recoveryGrantHours. Every asset uploaded under it has
 * capture_source recovery_upload, names the grant and goes to restricted review (restricted_reason
 * recovery_upload); the server still verifies SHA-256 and keeps the device's capture metadata. The
 * grantee, device, scope and reason never change (trigger evidence_recovery_grants_guard); closed,
 * expired and revoked grants are final. Never deleted.
 */
export const evidenceRecoveryGrants = table(
  'evidence_recovery_grants',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    /** Person whose device holds the originals (may since have been removed from the company). */
    userId: uuid()
      .notNull()
      .references(() => users.id),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    /** The only device allowed to upload under this grant (usually revoked). */
    deviceId: uuid()
      .notNull()
      .references(() => devices.id),
    /** Optional limit to one job; null = any job of this company the device holds originals for. */
    jobId: uuid().references(() => jobs.id),
    /** Why recovery is authorised (10–500 characters; audited). */
    reason: text().notNull(),
    status: text({ enum: RECOVERY_GRANT_STATUSES }).notNull().default('active'),
    expiresAt: tstz().notNull(),
    /** Optional cap on the number of originals accepted under the grant. */
    maxAssets: integer(),
    /** Originals registered under the grant so far (maintained by the evidence service). */
    uploadedCount: integer().notNull().default(0),
    grantedBy: uuid()
      .notNull()
      .references(() => users.id),
    grantedByMembershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    firstUsedAt: tstz(),
    lastUsedAt: tstz(),
    closedAt: tstz(),
    closedBy: uuid(),
    expiredAt: tstz(),
    revokedAt: tstz(),
    revokedBy: uuid(),
    revokedReason: text(),
    /** Idempotency-Key of the issuing request. */
    idempotencyKey: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('evidence_recovery_grants_company_idx').on(t.companyId, t.createdAt),
    index('evidence_recovery_grants_device_idx').on(t.deviceId, t.status),
    /** One active grant per person and device. */
    uniqueIndex('evidence_recovery_grants_active_uq')
      .on(t.companyId, t.userId, t.deviceId)
      .where(sql`${t.status} = 'active'`),
    uniqueIndex('evidence_recovery_grants_idempotency_uq')
      .on(t.companyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    /** Expiry sweep. */
    index('evidence_recovery_grants_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'active'`),
    check('evidence_recovery_grants_reason_ck', sql`char_length(btrim(${t.reason})) between 10 and 500`),
    /** The grantor is never the person recovering the originals (BRD p4 separation of duties). */
    check('evidence_recovery_grants_independent_ck', sql`${t.grantedBy} <> ${t.userId}`),
    check(
      'evidence_recovery_grants_counts_ck',
      sql`${t.uploadedCount} >= 0 and (${t.maxAssets} is null or (${t.maxAssets} between 1 and 10000 and ${t.uploadedCount} <= ${t.maxAssets}))`,
    ),
    check('evidence_recovery_grants_expiry_ck', sql`${t.expiresAt} > ${t.createdAt}`),
    check('evidence_recovery_grants_closed_ck', sql`${t.status} <> 'closed' or ${t.closedAt} is not null`),
    check('evidence_recovery_grants_expired_ck', sql`${t.status} <> 'expired' or ${t.expiredAt} is not null`),
    check(
      'evidence_recovery_grants_revoked_ck',
      sql`(${t.status} = 'revoked') = (${t.revokedAt} is not null) and (${t.revokedAt} is null or (${t.revokedBy} is not null and ${t.revokedReason} is not null and char_length(${t.revokedReason}) <= 500))`,
    ),
    check('evidence_recovery_grants_used_ck', sql`(${t.firstUsedAt} is null) = (${t.lastUsedAt} is null) and (${t.uploadedCount} = 0 or ${t.firstUsedAt} is not null)`),
  ],
);

// ------------------------------------------------------------------ resumable uploads (BRD p9 offline queue, field-app §0.8, S20)

export const UPLOAD_PURPOSES = ['evidence', 'document', 'signature', 'credential'] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

/**
 * open: parts arriving; completed: multipart upload closed; verified: server SHA-256 equals the
 * device hash (only then is an asset registered); failed / aborted / expired: closed without a file.
 */
export const UPLOAD_SESSION_STATUSES = ['open', 'completed', 'verified', 'failed', 'aborted', 'expired'] as const;
export type UploadSessionStatus = (typeof UPLOAD_SESSION_STATUSES)[number];

/** Last error shown in the scoped support view (S20 "Last error code"). */
export const UPLOAD_ERROR_CODES = [
  'CHECKSUM_MISMATCH',
  'SIZE_MISMATCH',
  'PART_MISSING',
  'CONTENT_TYPE_REJECTED',
  'STORAGE_ERROR',
  'EXPIRED',
  'ABORTED',
  /** The antivirus engine or the built-in check found something; the file is quarantined. */
  'MALWARE_DETECTED',
  /** A configured engine could not be reached: the file stays unusable until a rescan (fail closed). */
  'SCAN_UNAVAILABLE',
] as const;
export type UploadErrorCode = (typeof UPLOAD_ERROR_CODES)[number];

/**
 * Resumable multipart upload with checksum verification. Init is idempotent on the client asset id,
 * so a retry resumes the same session and never re-stamps capture data (T05).
 */
export const uploadSessions = table(
  'upload_sessions',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    deviceId: uuid().references(() => devices.id),
    /** Client asset id for evidence (clientAssetId); otherwise the request Idempotency-Key. */
    idempotencyKey: text().notNull(),
    purpose: text({ enum: UPLOAD_PURPOSES }).notNull(),
    /**
     * Job and task of an evidence upload (S20 scoped "upload event": Job · Task · Attempt · Asset).
     * Sent at init when the device knows them, otherwise set when the asset registers.
     */
    jobId: uuid().references(() => jobs.id),
    /** Task of the same job (upload_sessions_job_task_fk). */
    jobTaskId: uuid(),
    fileName: text(),
    contentType: text().notNull(),
    expectedBytes: bigint({ mode: 'number' }).notNull(),
    /** SHA-256 (hex) the device computed at capture. */
    expectedSha256: text().notNull(),
    /** Bytes per part (setting uploads.partSizeBytes at init); the last part may be shorter. */
    partSize: integer().notNull(),
    /** Object-store multipart upload id. */
    storageUploadId: text(),
    /** Sum of the distinct parts received; maintained with upload_session_parts in one transaction. */
    receivedBytes: bigint({ mode: 'number' }).notNull().default(0),
    /** SHA-256 (hex) the server recomputed from the stored object (422 CHECKSUM_MISMATCH when different). */
    computedSha256: text(),
    status: text({ enum: UPLOAD_SESSION_STATUSES }).notNull().default('open'),
    storageKey: text(),
    /** Record created from the upload: evidence asset, document, signature or credential file. */
    resultId: uuid(),
    /** Inits and completions repeated with the same key (device retries). */
    retryCount: integer().notNull().default(0),
    lastErrorCode: text({ enum: UPLOAD_ERROR_CODES }),
    /** Detail of the last failure for support; never file content. */
    failureReason: text(),
    /**
     * Upload attempts and last client-side error the device reported with the completion call (BRD p2
     * pilot measure "upload retries", reported separately from paid units; S20 support view).
     */
    clientAttemptCount: integer().notNull().default(0),
    clientLastErrorCode: text(),
    /** MIME type detected from the stored bytes (magic numbers) at completion; must equal content_type. */
    detectedContentType: text(),
    /** Authorised recovery grant this upload runs under (capture source recovery_upload). */
    recoveryGrantId: uuid().references(() => evidenceRecoveryGrants.id),
    /** Device clock when the item entered the offline queue (S20 "Device time"). */
    deviceQueuedAt: tstz(),
    completedAt: tstz(),
    verifiedAt: tstz(),
    failedAt: tstz(),
    abortedAt: tstz(),
    expiresAt: tstz().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('upload_sessions_user_idx').on(t.userId),
    uniqueIndex('upload_sessions_idempotency_uq').on(t.companyId, t.idempotencyKey),
    foreignKey({
      name: 'upload_sessions_job_task_fk',
      columns: [t.jobId, t.jobTaskId],
      foreignColumns: [jobTasks.jobId, jobTasks.id],
    }),
    /** S20: a support grant without an upload reference opens the job's latest failed upload. */
    index('upload_sessions_job_idx')
      .on(t.jobId, t.createdAt)
      .where(sql`${t.jobId} is not null`),
    /** Platform expiry sweep across tenants. */
    index('upload_sessions_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'open'`),
    check('upload_sessions_size_ck', sql`${t.expectedBytes} > 0 and ${t.partSize} > 0 and ${t.receivedBytes} >= 0 and ${t.retryCount} >= 0`),
    check(
      'upload_sessions_hash_ck',
      sql`${t.expectedSha256} ~ ${SHA256_HEX} and (${t.computedSha256} is null or ${t.computedSha256} ~ ${SHA256_HEX})`,
    ),
    check('upload_sessions_task_job_ck', sql`${t.jobTaskId} is null or ${t.jobId} is not null`),
    check('upload_sessions_completed_ck', sql`${t.status} not in ('completed', 'verified') or ${t.completedAt} is not null`),
    check(
      'upload_sessions_verified_ck',
      sql`${t.status} <> 'verified' or (${t.verifiedAt} is not null and ${t.computedSha256} is not null and ${t.computedSha256} = ${t.expectedSha256})`,
    ),
    check('upload_sessions_failed_ck', sql`${t.status} <> 'failed' or (${t.failedAt} is not null and ${t.lastErrorCode} is not null)`),
    check('upload_sessions_aborted_ck', sql`${t.status} <> 'aborted' or ${t.abortedAt} is not null`),
    check(
      'upload_sessions_client_report_ck',
      sql`${t.clientAttemptCount} >= 0 and (${t.clientLastErrorCode} is null or ${t.clientLastErrorCode} ~ '^[A-Za-z0-9_.:-]{1,64}$')`,
    ),
    check('upload_sessions_detected_type_ck', sql`${t.detectedContentType} is null or char_length(${t.detectedContentType}) <= 100`),
    check('upload_sessions_recovery_ck', sql`${t.recoveryGrantId} is null or ${t.purpose} = 'evidence'`),
    index('upload_sessions_recovery_idx')
      .on(t.recoveryGrantId)
      .where(sql`${t.recoveryGrantId} is not null`),
  ],
);

/** Parts reported for a session; the source for resume ("4 of 6 parts", S20) and multipart completion. */
export const uploadSessionParts = table(
  'upload_session_parts',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    uploadSessionId: uuid()
      .notNull()
      .references(() => uploadSessions.id, { onDelete: 'cascade' }),
    partNo: integer().notNull(),
    sizeBytes: bigint({ mode: 'number' }).notNull(),
    /** Entity tag returned by the object store; a re-uploaded part replaces it. */
    etag: text().notNull(),
    /** Optional per-part SHA-256 (hex) reported by the device. */
    sha256: text(),
    receivedAt: tstz().notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('upload_session_parts_no_uq').on(t.uploadSessionId, t.partNo),
    index('upload_session_parts_company_idx').on(t.companyId, t.receivedAt),
    check('upload_session_parts_no_ck', sql`${t.partNo} between 1 and 10000`),
    check('upload_session_parts_size_ck', sql`${t.sizeBytes} > 0`),
    check('upload_session_parts_hash_ck', sql`${t.sha256} is null or ${t.sha256} ~ ${SHA256_HEX}`),
  ],
);

// ------------------------------------------------------------------ evidence assets (BRD p8–p9 "At capture", C13, C14, C39–C42)

export const ASSET_KINDS = ['photo', 'selfie', 'label', 'serial_frame', 'signature', 'document_scan'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

/**
 * Camera-only evidence (BRD p8): the in-app camera, the barcode scanner frame, or an authorised
 * re-upload of an in-app capture from a revoked device's encrypted queue (M01). There is no gallery
 * or file-import source; a CHECK constraint rejects any other value.
 */
export const CAPTURE_SOURCES = ['in_app_camera', 'scanner', 'recovery_upload'] as const;
export type CaptureSource = (typeof CAPTURE_SOURCES)[number];

export const CAPTURE_NETWORK_TYPES = ['wifi', 'cellular', 'none', 'unknown'] as const;
export type CaptureNetworkType = (typeof CAPTURE_NETWORK_TYPES)[number];

/**
 * Server location result: the first reason that applies in the order permission_denied, precise_off,
 * missing (no fix), mock_location, stale, poor_accuracy, out_of_range, else ok (field-app §0.9).
 */
export const LOCATION_STATUSES = ['ok', 'poor_accuracy', 'out_of_range', 'missing', 'stale', 'mock_location', 'permission_denied', 'precise_off'] as const;
export type LocationStatus = (typeof LOCATION_STATUSES)[number];

/**
 * Advisory findings beside the location result; never a pass/fail on their own (BRD p8). clock_drift
 * uses setting field.clockDriftToleranceSeconds and distance_mismatch field.distanceMismatchMetres,
 * the same values as site check-ins (field_check_ins.flags).
 */
export const ASSET_FLAGS = [
  'clock_drift',
  'distance_mismatch',
  'blur_suspected',
  'face_not_detected',
  'label_unreadable',
  'image_reused',
  'site_review_pending',
] as const;
export type AssetFlag = (typeof ASSET_FLAGS)[number];

/**
 * pending: awaiting review; accepted; flagged: reviewer flagged, correction not yet sent; returned:
 * a sent correction targets it; on_hold: compliance hold; superseded: replaced by a later capture
 * (kept); duplicate_blocked: frame of a blocked duplicate scan, kept but never counted (M12).
 */
export const ASSET_REVIEW_STATUSES = ['pending', 'accepted', 'flagged', 'returned', 'on_hold', 'superseded', 'duplicate_blocked'] as const;
export type AssetReviewStatus = (typeof ASSET_REVIEW_STATUSES)[number];

export const ASSET_VARIANT_STATUSES = ['pending', 'ready', 'failed'] as const;
export type AssetVariantStatus = (typeof ASSET_VARIANT_STATUSES)[number];

/** EXIF summary read from the original bytes at receipt (BRD p9; C14 metadata panel). */
export interface EvidenceExif {
  make?: string;
  model?: string;
  software?: string;
  /** EXIF DateTimeOriginal as written by the camera, without conversion. */
  dateTimeOriginal?: string;
  offsetTimeOriginal?: string;
  gpsLatitude?: number;
  gpsLongitude?: number;
  gpsAltitudeM?: number;
  gpsTimestamp?: string;
  orientation?: number;
  widthPx?: number;
  heightPx?: number;
}

/** On-device advisory checks reported with the capture (field-app §0.7 "advisory"). */
export interface CaptureAdvisory {
  blurScore?: number;
  faceDetected?: boolean;
  labelReadable?: boolean;
}

/**
 * An original evidence image with its capture metadata (BRD p9 "At capture"). Capture fields are
 * immutable after insert and the row can never be deleted (trigger); review fields may change.
 * Integrity is sha256 = device_sha256 (a mismatch disables accept, C14); within-radius is
 * distance_m <= radius_policy_m — both derived, not stored.
 */
export const evidenceAssets = table(
  'evidence_assets',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    /** Task of the same job (evidence_assets_job_task_fk). */
    jobTaskId: uuid().notNull(),
    /** Must belong to job_task_id: composite key (attempt_id, job_task_id). */
    attemptId: uuid().notNull(),
    /** Human reference issued per job, e.g. IMG-1048-06 (C14). */
    reference: text().notNull(),
    /** Slot of the task this capture fills: composite key (job_task_id, slot_no) -> job_task_slots. */
    slotNo: integer().notNull(),
    kind: text({ enum: ASSET_KINDS }).notNull(),
    captureSource: text({ enum: CAPTURE_SOURCES }).notNull().default('in_app_camera'),
    /** Recovery grant that authorised a recovery_upload (required for that source, BRD p8-39). */
    recoveryGrantId: uuid().references(() => evidenceRecoveryGrants.id),
    /** Upload that delivered the original bytes. */
    uploadSessionId: uuid().references(() => uploadSessions.id),
    /** Original object; served only through logged signed URLs (BRD p10). */
    storageKey: text().notNull(),
    previewKey: text(),
    thumbnailKey: text(),
    variantsStatus: text({ enum: ASSET_VARIANT_STATUSES }).notNull().default('pending'),
    variantsReadyAt: tstz(),
    contentType: text().notNull(),
    byteSize: bigint({ mode: 'number' }).notNull(),
    /** Server-computed SHA-256 (hex) of the original bytes. */
    sha256: text().notNull(),
    /** SHA-256 (hex) the device computed at capture. */
    deviceSha256: text().notNull(),
    widthPx: integer(),
    heightPx: integer(),
    exif: jsonb().$type<EvidenceExif>(),
    capturedBy: uuid().notNull(),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    deviceId: uuid().references(() => devices.id),
    cameraFacing: text({ enum: CAMERA_DEFAULTS }),
    /** Device clock reading converted to UTC, plus the raw local time with offset as reported. */
    deviceCapturedAt: tstz().notNull(),
    deviceLocalTime: text().notNull(),
    deviceTzOffsetMinutes: integer().notNull(),
    /** IANA zone of the site from the job package; job evidence is shown in site time (BRD p13). */
    siteTimezone: text(),
    serverReceivedAt: tstz().notNull().defaultNow(),
    /** Device clock minus server clock at first sync, in seconds. */
    clockDriftS: integer(),
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    accuracyM: doublePrecision(),
    /** GNSS fix time and its age at capture. */
    fixAt: tstz(),
    fixAgeS: doublePrecision(),
    altitudeM: doublePrecision(),
    locationProvider: text({ enum: GPS_FIX_PROVIDERS }),
    mockLocation: boolean().notNull().default(false),
    /**
     * Confirmed pin version the distance was measured against (the device's package version), with
     * its number and coordinates copied at receipt for the immutable capture record.
     */
    sitePinHistoryId: uuid().references(() => sitePinHistory.id),
    sitePinVersion: integer(),
    siteLatitude: doublePrecision(),
    siteLongitude: doublePrecision(),
    /** Server-computed geodesic distance, unrounded (BRD p9). */
    distanceM: doublePrecision(),
    deviceDistanceM: doublePrecision(),
    /**
     * Location policy applied at receipt: the task's rule or settings defaultSiteRadiusM (pilot 50),
     * defaultGpsAccuracyLimitM (pilot 20) and defaultMaxFixAgeSeconds. Kept so later setting
     * changes never re-grade past evidence (BRD p9 "configurable pilot values").
     */
    radiusPolicyM: integer(),
    accuracyLimitM: integer(),
    maxFixAgeS: integer(),
    locationStatus: text({ enum: LOCATION_STATUSES }).notNull(),
    connectivity: text({ enum: ['online', 'offline'] }).notNull(),
    networkType: text({ enum: CAPTURE_NETWORK_TYPES }),
    /** Field app version at capture (field-app §0.7). */
    appVersion: text(),
    /**
     * Job material version and checklist version in the device's package at capture; a mismatch with
     * the server sends the asset to restricted review (field-app §0.8, BRD p9).
     */
    capturedJobVersion: integer(),
    capturedTemplateVersionId: uuid().references(() => templateVersions.id),
    /** Site review the capture was taken under (flag site_review_pending until it is resolved; M09). */
    siteReviewRequestId: uuid().references(() => siteReviewRequests.id),
    deviceAdvisory: jsonb().$type<CaptureAdvisory>(),
    qualityFlags: jsonb().$type<AssetFlag[]>().notNull().default([]),
    restrictedReason: text({ enum: RESTRICTED_REVIEW_REASONS }),
    caption: text(),
    reviewStatus: text({ enum: ASSET_REVIEW_STATUSES }).notNull().default('pending'),
    reviewedBy: uuid(),
    reviewedAt: tstz(),
    /** Latest reviewer note (the full trail is review_decisions). */
    reviewNote: text(),
    /**
     * Reviewer accepted the capture despite its location status, with a required note (C14 "location
     * exception"); counted in the C45 "GPS exceptions" gate.
     */
    locationExceptionAccepted: boolean().notNull().default(false),
    /** Released from restricted review by a reviewer (C13 "Restricted review"; BRD p9). */
    restrictedReleasedBy: uuid(),
    restrictedReleasedAt: tstz(),
    supersededByAssetId: uuid().references((): AnyPgColumn => evidenceAssets.id),
    supersededAt: tstz(),
    supersededReason: text({ enum: SUPERSEDE_REASONS }),
    /** Client asset id: the same capture retried never creates a second record (T05). */
    idempotencyKey: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('evidence_assets_idempotency_uq').on(t.companyId, t.idempotencyKey),
    uniqueIndex('evidence_assets_reference_uq').on(t.companyId, t.reference),
    /** One accepted capture of each kind per slot; replacing it supersedes the old one first. */
    uniqueIndex('evidence_assets_slot_accepted_uq')
      .on(t.jobTaskId, t.slotNo, t.kind)
      .where(sql`${t.reviewStatus} = 'accepted'`),
    foreignKey({
      name: 'evidence_assets_job_task_fk',
      columns: [t.jobId, t.jobTaskId],
      foreignColumns: [jobTasks.jobId, jobTasks.id],
    }),
    foreignKey({
      name: 'evidence_assets_slot_fk',
      columns: [t.jobTaskId, t.slotNo],
      foreignColumns: [jobTaskSlots.jobTaskId, jobTaskSlots.slotNo],
    }),
    foreignKey({
      name: 'evidence_assets_attempt_task_fk',
      columns: [t.attemptId, t.jobTaskId],
      foreignColumns: [taskAttempts.id, taskAttempts.jobTaskId],
    }),
    index('evidence_assets_job_idx').on(t.jobId, t.createdAt),
    /** Slot history, newest first (current record = latest non-superseded). */
    index('evidence_assets_task_slot_idx').on(t.jobTaskId, t.slotNo, t.serverReceivedAt),
    index('evidence_assets_attempt_idx').on(t.attemptId),
    index('evidence_assets_review_idx').on(t.companyId, t.reviewStatus, t.serverReceivedAt),
    /** Reused-image detection within the tenant. */
    index('evidence_assets_hash_idx').on(t.companyId, t.sha256),
    index('evidence_assets_upload_idx')
      .on(t.uploadSessionId)
      .where(sql`${t.uploadSessionId} is not null`),
    check('evidence_assets_coordinates_ck', sql`(${t.latitude} is null) = (${t.longitude} is null)`),
    check(
      'evidence_assets_coordinate_range_ck',
      sql`${t.latitude} is null or (${t.latitude} between -90 and 90 and ${t.longitude} between -180 and 180)`,
    ),
    check(
      'evidence_assets_fix_values_ck',
      sql`(${t.accuracyM} is null or ${t.accuracyM} >= 0) and (${t.fixAgeS} is null or ${t.fixAgeS} >= 0) and (${t.distanceM} is null or ${t.distanceM} >= 0) and (${t.deviceDistanceM} is null or ${t.deviceDistanceM} >= 0)`,
    ),
    check(
      'evidence_assets_policy_ck',
      sql`(${t.radiusPolicyM} is null or ${t.radiusPolicyM} > 0) and (${t.accuracyLimitM} is null or ${t.accuracyLimitM} > 0) and (${t.maxFixAgeS} is null or ${t.maxFixAgeS} > 0)`,
    ),
    check('evidence_assets_capture_source_ck', sql`${t.captureSource} in (${sqlList(CAPTURE_SOURCES)})`),
    check('evidence_assets_recovery_device_ck', sql`${t.captureSource} <> 'recovery_upload' or ${t.deviceId} is not null`),
    /** A recovery upload always names its grant, and only recovery uploads do (BRD p8-39). */
    check('evidence_assets_recovery_grant_ck', sql`(${t.captureSource} = 'recovery_upload') = (${t.recoveryGrantId} is not null)`),
    index('evidence_assets_recovery_grant_idx')
      .on(t.recoveryGrantId)
      .where(sql`${t.recoveryGrantId} is not null`),
    check('evidence_assets_hash_ck', sql`${t.sha256} ~ ${SHA256_HEX} and ${t.deviceSha256} ~ ${SHA256_HEX}`),
    check(
      'evidence_assets_size_ck',
      sql`${t.byteSize} > 0 and (${t.widthPx} is null or ${t.widthPx} > 0) and (${t.heightPx} is null or ${t.heightPx} > 0)`,
    ),
    check('evidence_assets_site_pin_ck', sql`(${t.sitePinHistoryId} is null) = (${t.sitePinVersion} is null)`),
    check(
      'evidence_assets_site_pin_values_ck',
      sql`(${t.sitePinVersion} is null or ${t.sitePinVersion} >= 1) and (${t.distanceM} is null or ${t.sitePinVersion} is not null)`,
    ),
    check('evidence_assets_tz_offset_ck', sql`${t.deviceTzOffsetMinutes} between -720 and 840`),
    check(
      'evidence_assets_reviewed_ck',
      sql`${t.reviewStatus} not in ('accepted', 'flagged', 'returned') or (${t.reviewedAt} is not null and ${t.reviewedBy} is not null)`,
    ),
    check(
      'evidence_assets_superseded_ck',
      sql`${t.reviewStatus} <> 'superseded' or (${t.supersededAt} is not null and ${t.supersededReason} is not null)`,
    ),
    check(
      'evidence_assets_location_exception_ck',
      sql`not ${t.locationExceptionAccepted} or (${t.reviewStatus} in ('accepted', 'superseded') and ${t.reviewNote} is not null)`,
    ),
    check('evidence_assets_restricted_release_ck', sql`(${t.restrictedReleasedAt} is null) = (${t.restrictedReleasedBy} is null)`),
    check('evidence_assets_review_note_ck', sql`${t.reviewNote} is null or char_length(${t.reviewNote}) <= 1000`),
    check('evidence_assets_job_version_ck', sql`${t.capturedJobVersion} is null or ${t.capturedJobVersion} >= 1`),
    /** C13 "Restricted" filter. */
    index('evidence_assets_restricted_idx')
      .on(t.companyId, t.jobId)
      .where(sql`${t.restrictedReason} is not null and ${t.restrictedReleasedAt} is null`),
    index('evidence_assets_site_review_idx')
      .on(t.siteReviewRequestId)
      .where(sql`${t.siteReviewRequestId} is not null`),
    check('evidence_assets_superseded_self_ck', sql`${t.supersededByAssetId} is null or ${t.supersededByAssetId} <> ${t.id}`),
    check('evidence_assets_variants_ck', sql`${t.variantsStatus} <> 'ready' or (${t.previewKey} is not null and ${t.variantsReadyAt} is not null)`),
  ],
);

// ------------------------------------------------------------------ discarded captures (field-app capture-events)

export const CAPTURE_EVENT_TYPES = ['discarded'] as const;
export type CaptureEventType = (typeof CAPTURE_EVENT_TYPES)[number];

/**
 * Why a capture was discarded on the device: retake on the review screen (M08/M45–M47), rescan of a
 * not-yet-uploaded serial (M55), a scan frame with no readable code (M11/M49), or a duplicate the
 * user abandoned (M12).
 */
export const CAPTURE_DISCARD_REASONS = ['retake', 'rescan', 'no_code_found', 'duplicate_abandoned', 'other'] as const;
export type CaptureDiscardReason = (typeof CAPTURE_DISCARD_REASONS)[number];

/**
 * Metadata-only record of a capture the field user discarded before upload (retake). The image
 * itself is never stored; its hash, device time and fix prove what was discarded. Append-only.
 */
export const captureEvents = table(
  'capture_events',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    /** Task of the same job (capture_events_job_task_fk). */
    jobTaskId: uuid().notNull(),
    /** Attempt the capture was taken under, when the server already knows it. */
    attemptId: uuid().references(() => taskAttempts.id),
    /** Slot of the discarded capture, when known: composite key (job_task_id, slot_no). */
    slotNo: integer(),
    eventType: text({ enum: CAPTURE_EVENT_TYPES }).notNull(),
    discardReason: text({ enum: CAPTURE_DISCARD_REASONS }).notNull().default('retake'),
    /** Kind of capture that was discarded. */
    assetKind: text({ enum: ASSET_KINDS }),
    /** Device id of the discarded capture (same id space as evidence_assets.idempotency_key). */
    clientAssetId: text().notNull(),
    sha256: text().notNull(),
    appVersion: text(),
    deviceCapturedAt: tstz(),
    /** Device clock when the capture was discarded. */
    deviceEventAt: tstz().notNull(),
    fix: jsonb().$type<CaptureFix>(),
    userId: uuid().notNull(),
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    deviceId: uuid().references(() => devices.id),
    serverReceivedAt: tstz().notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('capture_events_client_uq').on(t.companyId, t.clientAssetId, t.eventType),
    foreignKey({
      name: 'capture_events_job_task_fk',
      columns: [t.jobId, t.jobTaskId],
      foreignColumns: [jobTasks.jobId, jobTasks.id],
    }),
    foreignKey({
      name: 'capture_events_slot_fk',
      columns: [t.jobTaskId, t.slotNo],
      foreignColumns: [jobTaskSlots.jobTaskId, jobTaskSlots.slotNo],
    }),
    index('capture_events_task_idx').on(t.jobTaskId, t.serverReceivedAt),
    check('capture_events_hash_ck', sql`${t.sha256} ~ ${SHA256_HEX}`),
  ],
);

// ------------------------------------------------------------------ serial records (BRD p8, C11, C45, M10–M14, M55, T06)

/** scan vs manual: barcode and qr are decoded by the scanner; manual_correction is typed (M14). */
export const SERIAL_CAPTURE_METHODS = ['barcode', 'qr', 'manual_correction'] as const;
export type SerialCaptureMethod = (typeof SERIAL_CAPTURE_METHODS)[number];

export const SERIAL_SYMBOLOGIES = ['code128', 'code39', 'code93', 'ean13', 'ean8', 'upc_a', 'itf', 'datamatrix', 'qr', 'pdf417', 'aztec', 'other'] as const;
export type SerialSymbology = (typeof SERIAL_SYMBOLOGIES)[number];

/** Result of the advisory catalogue serial pattern of the job's product revision (BRD p8; never blocks capture). */
export const SERIAL_FORMAT_CHECKS = ['matched', 'mismatch', 'no_pattern'] as const;
export type SerialFormatCheck = (typeof SERIAL_FORMAT_CHECKS)[number];

/**
 * Where a duplicate was found (C45 duplicateCheck): job = duplicate_in_job, company =
 * duplicate_in_company, platform = possible_duplicate_external (no other-tenant identifier is kept).
 * Null = clear.
 */
export const SERIAL_DUPLICATE_SCOPES = ['job', 'company', 'platform'] as const;
export type SerialDuplicateScope = (typeof SERIAL_DUPLICATE_SCOPES)[number];

export const SERIAL_CORRECTION_REASONS = ['label_damaged', 'barcode_unreadable', 'other'] as const;
export type SerialCorrectionReason = (typeof SERIAL_CORRECTION_REASONS)[number];

/**
 * pending_review, accepted, returned (correction requested), on_hold (restricted review, e.g. a
 * possible external duplicate), duplicate (blocked duplicate, kept but never counted), rejected,
 * superseded (replaced by a rescan or correction; history kept, M55).
 */
export const SERIAL_STATUSES = ['pending_review', 'accepted', 'returned', 'on_hold', 'duplicate', 'rejected', 'superseded'] as const;
export type SerialStatus = (typeof SERIAL_STATUSES)[number];

/** Statuses that occupy a slot and take part in duplicate checks. */
export const SERIAL_LIVE_STATUSES = ['pending_review', 'accepted', 'returned', 'on_hold'] as const;

/**
 * One serial per physical unit (slot of an equipment line). The text is preserved exactly
 * (leading zeros); normalized_serial is used for matching. Capture fields are immutable (trigger);
 * corrections insert a new record and supersede the old one.
 */
export const serialRecords = table(
  'serial_records',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    /** Task of the same job (serial_records_job_task_fk). */
    jobTaskId: uuid().notNull(),
    /** Must belong to job_task_id: composite key (attempt_id, job_task_id). */
    attemptId: uuid().notNull(),
    /** Equipment line of the same job (serial_records_job_equipment_fk). */
    jobEquipmentId: uuid().notNull(),
    productId: uuid()
      .notNull()
      .references(() => products.id),
    category: text({ enum: EQUIPMENT_CATEGORIES }).notNull(),
    /** Unit slot the serial fills: composite key (job_task_id, slot_no) -> job_task_slots. */
    slotNo: integer().notNull(),
    serial: text().notNull(),
    normalizedSerial: text().notNull(),
    /** Raw payload decoded from the barcode (may carry prefixes); null for manual entry. */
    decodedValue: text(),
    captureMethod: text({ enum: SERIAL_CAPTURE_METHODS }).notNull(),
    symbology: text({ enum: SERIAL_SYMBOLOGIES }),
    /**
     * Source frame the serial was read from; it stays attached to a manual correction (M14). The
     * device registers the frame asset before the serial, so it is always present.
     */
    frameAssetId: uuid()
      .notNull()
      .references(() => evidenceAssets.id),
    /** Separate label photo, when the requirement has one. */
    labelAssetId: uuid().references(() => evidenceAssets.id),
    formatCheck: text({ enum: SERIAL_FORMAT_CHECKS }).notNull(),
    /**
     * Catalogue version whose serial pattern was applied, and the pattern itself as applied, so a
     * later catalogue change never re-grades the record (BRD p8 advisory pattern; field-app Q10).
     */
    productVersionId: uuid().references(() => productVersions.id),
    serialPatternApplied: text(),
    status: text({ enum: SERIAL_STATUSES }).notNull().default('pending_review'),
    /** Held for restricted review (e.g. external_duplicate, offline conflict); C14, M12 Q12. */
    restrictedReason: text({ enum: RESTRICTED_REVIEW_REASONS }),
    /** Same-company record it duplicates (composite key keeps it inside the tenant). */
    duplicateOfId: uuid(),
    duplicateScope: text({ enum: SERIAL_DUPLICATE_SCOPES }),
    duplicateCheckedAt: tstz(),
    correctionReason: text({ enum: SERIAL_CORRECTION_REASONS }),
    /** Note required with a manual correction (10–500 characters, M14). */
    correctionNote: text(),
    capturedBy: uuid().notNull(),
    membershipId: uuid().references(() => memberships.id),
    /** Device capture instant (UTC) of the scan or correction; never changed by a retry (T05). */
    capturedAt: tstz().notNull(),
    /** Server receipt, kept separate from capture time (C45 "Received", M55). */
    serverReceivedAt: tstz().notNull().defaultNow(),
    deviceId: uuid().references(() => devices.id),
    reviewedBy: uuid(),
    reviewedAt: tstz(),
    /** Latest reviewer note or rejection reason (the full trail is review_decisions). */
    reviewNote: text(),
    supersededById: uuid().references((): AnyPgColumn => serialRecords.id),
    supersededBy: uuid(),
    supersededAt: tstz(),
    supersededReason: text({ enum: SUPERSEDE_REASONS }),
    /** Client serial id (clientSerialId): a retry never creates a second record. */
    idempotencyKey: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    // The same serial cannot fill two slots of a model in a job (M12, T06).
    uniqueIndex('serial_records_job_serial_uq')
      .on(t.jobId, t.productId, t.normalizedSerial)
      .where(sql`${t.status} in (${sqlList(SERIAL_LIVE_STATUSES)})`),
    // One live serial per unit slot; a rescan or correction supersedes the old record first.
    uniqueIndex('serial_records_slot_uq')
      .on(t.jobTaskId, t.slotNo)
      .where(sql`${t.status} in (${sqlList(SERIAL_LIVE_STATUSES)})`),
    uniqueIndex('serial_records_idempotency_uq').on(t.companyId, t.idempotencyKey),
    /** Target of the same-tenant duplicate key. */
    unique('serial_records_company_id_uq').on(t.companyId, t.id),
    foreignKey({
      name: 'serial_records_duplicate_of_fk',
      columns: [t.companyId, t.duplicateOfId],
      foreignColumns: [t.companyId, t.id],
    }),
    foreignKey({
      name: 'serial_records_attempt_task_fk',
      columns: [t.attemptId, t.jobTaskId],
      foreignColumns: [taskAttempts.id, taskAttempts.jobTaskId],
    }),
    foreignKey({
      name: 'serial_records_job_task_fk',
      columns: [t.jobId, t.jobTaskId],
      foreignColumns: [jobTasks.jobId, jobTasks.id],
    }),
    foreignKey({
      name: 'serial_records_job_equipment_fk',
      columns: [t.jobId, t.jobEquipmentId],
      foreignColumns: [jobEquipment.jobId, jobEquipment.id],
    }),
    foreignKey({
      name: 'serial_records_slot_fk',
      columns: [t.jobTaskId, t.slotNo],
      foreignColumns: [jobTaskSlots.jobTaskId, jobTaskSlots.slotNo],
    }),
    index('serial_records_lookup_idx').on(t.companyId, t.productId, t.normalizedSerial),
    /** Cross-tenant existence check (boolean-only function, no identifiers returned). */
    index('serial_records_product_serial_idx')
      .on(t.productId, t.normalizedSerial)
      .where(sql`${t.status} in (${sqlList(SERIAL_LIVE_STATUSES)})`),
    index('serial_records_attempt_idx').on(t.attemptId),
    check('serial_records_length_ck', sql`char_length(${t.serial}) between 1 and 128 and char_length(${t.normalizedSerial}) between 1 and 128`),
    check(
      'serial_records_manual_reason_ck',
      sql`${t.captureMethod} <> 'manual_correction' or (${t.correctionReason} is not null and ${t.correctionNote} is not null and char_length(btrim(${t.correctionNote})) between 10 and 500)`,
    ),
    check('serial_records_duplicate_ck', sql`${t.status} <> 'duplicate' or ${t.duplicateScope} is not null`),
    /** Never keep another company's record id (BRD p4, p15). */
    check('serial_records_external_duplicate_ck', sql`${t.duplicateScope} is distinct from 'platform' or ${t.duplicateOfId} is null`),
    check(
      'serial_records_reviewed_ck',
      sql`${t.status} not in ('accepted', 'returned', 'rejected') or (${t.reviewedAt} is not null and ${t.reviewedBy} is not null)`,
    ),
    check(
      'serial_records_superseded_ck',
      sql`${t.status} <> 'superseded' or (${t.supersededAt} is not null and ${t.supersededReason} is not null)`,
    ),
    check('serial_records_rejected_note_ck', sql`${t.status} <> 'rejected' or ${t.reviewNote} is not null`),
    check('serial_records_on_hold_ck', sql`${t.status} <> 'on_hold' or ${t.restrictedReason} is not null`),
    check(
      'serial_records_pattern_ck',
      sql`(${t.formatCheck} = 'no_pattern') = (${t.serialPatternApplied} is null) and (${t.serialPatternApplied} is null or char_length(${t.serialPatternApplied}) <= 200)`,
    ),
    /** Scans keep the symbology and raw decoded payload; a manual correction has neither (M14). */
    check(
      'serial_records_capture_method_ck',
      sql`case when ${t.captureMethod} = 'manual_correction' then ${t.symbology} is null and ${t.decodedValue} is null else ${t.symbology} is not null and ${t.decodedValue} is not null end`,
    ),
    /** Serial history per slot, newest first (M55, C45). */
    index('serial_records_task_slot_idx').on(t.jobTaskId, t.slotNo, t.serverReceivedAt),
    index('serial_records_equipment_idx').on(t.jobEquipmentId, t.status),
    index('serial_records_review_idx').on(t.companyId, t.status, t.serverReceivedAt),
    check(
      'serial_records_self_ck',
      sql`(${t.supersededById} is null or ${t.supersededById} <> ${t.id}) and (${t.duplicateOfId} is null or ${t.duplicateOfId} <> ${t.id})`,
    ),
  ],
);

// ------------------------------------------------------------------ attempt composition (M16 items[], C44 compare; field-app task_attempt_item)

/**
 * What an attempt submitted, slot by slot: the records captured under it and, for a resubmission,
 * the accepted or unaffected records of earlier attempts carried forward unchanged (carried_forward,
 * carried_from_attempt_id). Only the returned slots receive new records; accepted unrelated work is
 * retained (BRD p9, REV-01). Written when the attempt is submitted; append-only.
 */
export const taskAttemptItems = table(
  'task_attempt_items',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    /** Task of the same job (task_attempt_items_job_task_fk). */
    jobTaskId: uuid().notNull(),
    /** Composite key (attempt_id, job_task_id): the attempt belongs to the task. */
    attemptId: uuid().notNull(),
    /** Slot the item fills: composite key (job_task_id, slot_no) -> job_task_slots. */
    slotNo: integer().notNull(),
    assetId: uuid().references(() => evidenceAssets.id),
    serialRecordId: uuid().references(() => serialRecords.id),
    /** True when the record was submitted under an earlier attempt and kept as is. */
    carriedForward: boolean().notNull().default(false),
    carriedFromAttemptId: uuid().references(() => taskAttempts.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('task_attempt_items_asset_uq')
      .on(t.attemptId, t.assetId)
      .where(sql`${t.assetId} is not null`),
    uniqueIndex('task_attempt_items_serial_uq')
      .on(t.attemptId, t.serialRecordId)
      .where(sql`${t.serialRecordId} is not null`),
    index('task_attempt_items_company_idx').on(t.companyId, t.jobId),
    index('task_attempt_items_attempt_idx').on(t.attemptId, t.slotNo),
    foreignKey({
      name: 'task_attempt_items_job_task_fk',
      columns: [t.jobId, t.jobTaskId],
      foreignColumns: [jobTasks.jobId, jobTasks.id],
    }),
    foreignKey({
      name: 'task_attempt_items_attempt_task_fk',
      columns: [t.attemptId, t.jobTaskId],
      foreignColumns: [taskAttempts.id, taskAttempts.jobTaskId],
    }),
    foreignKey({
      name: 'task_attempt_items_slot_fk',
      columns: [t.jobTaskId, t.slotNo],
      foreignColumns: [jobTaskSlots.jobTaskId, jobTaskSlots.slotNo],
    }),
    check('task_attempt_items_record_ck', sql`${t.assetId} is not null or ${t.serialRecordId} is not null`),
    check(
      'task_attempt_items_carried_ck',
      sql`${t.carriedForward} = (${t.carriedFromAttemptId} is not null) and (${t.carriedFromAttemptId} is null or ${t.carriedFromAttemptId} <> ${t.attemptId})`,
    ),
  ],
);

// ------------------------------------------------------------------ review issues (BRD p9–p10, C15, C40, C44, UI-CA-09, M15, M16, M30, M35)

/**
 * correction (AUD-): office return of a task or slots; hold (HOLD-): compliance hold for missing
 * historic proof, raised in the field (M30) or by escalation (C15); missing_unit and duplicate_serial
 * (AUD-): raised by reconciliation; site_review, declaration_issue, design_mismatch (REQ-): field
 * requests (M09, M30); customer_change (REQ-): a customer's "Request a change" on the signing page,
 * linked to the declined signature request (M39, F2-Q12).
 */
export const ISSUE_KINDS = [
  'correction',
  'hold',
  'missing_unit',
  'duplicate_serial',
  'site_review',
  'declaration_issue',
  'design_mismatch',
  'customer_change',
] as const;
export type IssueKind = (typeof ISSUE_KINDS)[number];

/** Per-tenant reference series by kind (F2-Q3): AUD-79, HOLD-184, REQ-12. */
export const ISSUE_REFERENCE_PREFIXES: Readonly<Record<IssueKind, 'AUD' | 'HOLD' | 'REQ'>> = {
  correction: 'AUD',
  hold: 'HOLD',
  missing_unit: 'AUD',
  duplicate_serial: 'AUD',
  site_review: 'REQ',
  declaration_issue: 'REQ',
  design_mismatch: 'REQ',
  customer_change: 'REQ',
};

/**
 * draft (C15 autosave; may be deleted), open (waiting for the assignee), resubmitted,
 * under_assessment (compliance is assessing a hold or an escalated correction), resolved, cancelled.
 */
export const ISSUE_STATUSES = ['draft', 'open', 'resubmitted', 'under_assessment', 'resolved', 'cancelled'] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

/** Issues that still block or await work (review queue, approval gates, BRD p10). */
export const ISSUE_ACTIVE_STATUSES = ['open', 'resubmitted', 'under_assessment'] as const;

export const ISSUE_SEVERITIES = ['blocker', 'warning'] as const;
export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];

export const ISSUE_ORIGINS = ['office', 'field', 'system', 'customer'] as const;
export type IssueOrigin = (typeof ISSUE_ORIGINS)[number];

/** Reason codes of C15 (office), M09/M30 (field) and M39 (customer change request). */
export const ISSUE_REASON_CODES = [
  'missing_serial',
  'invalid_serial',
  'duplicate_serial',
  'unreadable_label',
  'wrong_equipment',
  'wrong_subject',
  'blurred',
  'missing_photo',
  'outside_radius',
  'low_gps_accuracy',
  'location_exception',
  'pin_incorrect',
  'gps_unreliable',
  'document_incorrect',
  'original_unavailable',
  'original_pending_upload',
  'original_damaged',
  'stage_missed',
  'equipment_details',
  'customer_details',
  'evidence_attribution',
  'electrical_details',
  'design_mismatch',
  'design_revision',
  'address',
  'installation_date',
  'declaration_wording',
  'other',
] as const;
export type IssueReasonCode = (typeof ISSUE_REASON_CODES)[number];

/** Reporting groups of the C27 "Reasons for return" chart. */
export const ISSUE_REASON_GROUP_CODES = ['serial', 'gps', 'photo', 'document', 'signature', 'other'] as const;
export type IssueReasonGroup = (typeof ISSUE_REASON_GROUP_CODES)[number];

export const ISSUE_REASON_GROUPS: Readonly<Record<IssueReasonCode, IssueReasonGroup>> = {
  missing_serial: 'serial',
  invalid_serial: 'serial',
  duplicate_serial: 'serial',
  unreadable_label: 'serial',
  wrong_equipment: 'other',
  wrong_subject: 'photo',
  blurred: 'photo',
  missing_photo: 'photo',
  outside_radius: 'gps',
  low_gps_accuracy: 'gps',
  location_exception: 'gps',
  pin_incorrect: 'gps',
  gps_unreliable: 'gps',
  document_incorrect: 'document',
  original_unavailable: 'photo',
  original_pending_upload: 'photo',
  original_damaged: 'photo',
  stage_missed: 'photo',
  equipment_details: 'signature',
  customer_details: 'signature',
  evidence_attribution: 'signature',
  electrical_details: 'signature',
  design_mismatch: 'other',
  design_revision: 'other',
  address: 'signature',
  installation_date: 'signature',
  declaration_wording: 'signature',
  other: 'other',
};

/**
 * accepted_resubmission (correction closed by an accepted attempt), records_accepted and
 * eligibility_unresolved (hold outcomes), waived_with_reason, escalated (correction closed into a
 * hold), corrected and no_change (field requests), withdrawn (raiser withdrew), cancelled.
 */
export const ISSUE_RESOLUTIONS = [
  'accepted_resubmission',
  'records_accepted',
  'eligibility_unresolved',
  'waived_with_reason',
  'escalated',
  'corrected',
  'no_change',
  'withdrawn',
  'cancelled',
] as const;
export type IssueResolution = (typeof ISSUE_RESOLUTIONS)[number];

export const ISSUE_NOTIFY_CHANNELS = ['in_app', 'email', 'sms'] as const;
export type IssueNotifyChannel = (typeof ISSUE_NOTIFY_CHANNELS)[number];

/**
 * Device context sent with a field-raised hold, declaration issue or design mismatch (M30). A site
 * review keeps its reading on site_review_requests instead.
 */
export interface IssueFieldContext {
  /** Device clock when the request was raised (ISO 8601 with offset). */
  deviceTime?: string;
  fix?: CaptureFix;
  /** On-device search for the missing original before a hold was raised (M30 stage evidence). */
  localSearch?: { originalFound: boolean; queueCount: number };
  /** Declaration or design fields reported as wrong (M30 declaration issue, design mismatch). */
  fields?: string[];
}

/**
 * Returned items, compliance holds, reconciliation alerts and field requests. A correction targets
 * one task (and optionally slots, an asset or a serial) with reason, instructions, owner and due
 * date (BRD p9 Review -> Rework). Unresolved blockers stay visible and block approval (BRD p10).
 * Field preview (C15/C40 "View mobile request") is computed from these fields, not stored.
 */
export const reviewIssues = table(
  'review_issues',
  {
    id: pk(),
    /** Per-tenant reference AUD-/HOLD-/REQ- (ISSUE_REFERENCE_PREFIXES), issued at creation. */
    reference: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    /** Task of the same job (review_issues_job_task_fk). */
    jobTaskId: uuid(),
    /** Attempt returned by this issue; composite key (attempt_id, job_task_id) keeps it on the issue's task. */
    attemptId: uuid(),
    assetId: uuid().references((): AnyPgColumn => evidenceAssets.id),
    serialRecordId: uuid().references((): AnyPgColumn => serialRecords.id),
    documentId: uuid().references(() => jobDocuments.id),
    signatureRequestId: uuid().references(() => signatureRequests.id),
    /** Field request a site review issue manages (M09 -> M30 site_review mode); one issue per request. */
    siteReviewRequestId: uuid().references(() => siteReviewRequests.id),
    /**
     * job_task_slots ids of the task that need action (C15 slots[], field slotIds[]); empty = the
     * whole task. Fixed once sent; the service checks every id is a slot of job_task_id.
     */
    slotIds: uuid().array().notNull().default(sql`array[]::uuid[]`),
    kind: text({ enum: ISSUE_KINDS }).notNull(),
    /** blocker issues block approval while active (field-app-2 blocksApproval). */
    severity: text({ enum: ISSUE_SEVERITIES }).notNull().default('blocker'),
    reasonCode: text({ enum: ISSUE_REASON_CODES }).notNull(),
    /** Details written by the raiser; required for reason code other. */
    reasonText: text(),
    /** What the assignee must do (C15, 10–1000 characters). */
    instructions: text(),
    /** Correction path allowed by the task's policy when the issue was raised. */
    correctionPath: text({ enum: CORRECTION_POLICIES }).notNull().default('retake_current_stage'),
    raisedVia: text({ enum: ISSUE_ORIGINS }).notNull().default('office'),
    /** clientRequestId of a field request, or the Idempotency-Key of an office request. */
    idempotencyKey: text(),
    /** Assignee who must act (owner). */
    ownerMembershipId: uuid().references(() => memberships.id),
    /** Reviewer of the response: the raiser or a designated reviewer (C18). */
    reviewerMembershipId: uuid().references(() => memberships.id),
    dueAt: tstz(),
    /** Scheduler markers so the due-soon reminder and the overdue alert are sent once per round (C40 "Overdue"). */
    dueReminderSentAt: tstz(),
    overdueNotifiedAt: tstz(),
    notifyChannels: text({ enum: ISSUE_NOTIFY_CHANNELS }).array().notNull().default(sql`array[]::text[]`),
    /** Raised by "return again" (C15). */
    round: integer().notNull().default(1),
    /**
     * Job revision (jobs.materialVersion) the issue was raised against (BRD p15 "link issue ... to the
     * applicable version"); issues without an attempt stay tied to their revision after a material edit (T11).
     */
    jobVersion: integer().notNull(),
    status: text({ enum: ISSUE_STATUSES }).notNull().default('open'),
    raisedBy: uuid(),
    raisedByMembershipId: uuid().references(() => memberships.id),
    /** Device of a field-raised request (M30). */
    deviceId: uuid().references(() => devices.id),
    raisedAt: createdAt(),
    sentBy: uuid(),
    sentAt: tstz(),
    /** Latest response: a new attempt on the same task (composite key), or a replacement document version. */
    resubmittedAttemptId: uuid(),
    resubmittedDocumentId: uuid().references(() => jobDocuments.id),
    resubmittedAt: tstz(),
    assessmentStartedBy: uuid(),
    assessmentStartedAt: tstz(),
    /** Correction this hold was escalated from (M30 correction_escalation, C15 escalate mode). */
    escalatedFromIssueId: uuid().references((): AnyPgColumn => reviewIssues.id),
    fieldContext: jsonb().$type<IssueFieldContext>(),
    resolvedBy: uuid(),
    resolvedAt: tstz(),
    resolution: text({ enum: ISSUE_RESOLUTIONS }),
    /** Resolution or cancellation reason (cancel requires a reason, C40). */
    resolutionNote: text(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t): PgTableExtraConfigValue[] => [
    uniqueIndex('review_issues_reference_uq').on(t.companyId, t.reference),
    uniqueIndex('review_issues_idempotency_uq')
      .on(t.companyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    /** One active compliance hold per task (field-app-2 409 HOLD_EXISTS). */
    uniqueIndex('review_issues_active_hold_uq')
      .on(t.jobTaskId)
      .where(sql`${t.kind} = 'hold' and ${t.status} in ('open', 'under_assessment')`),
    uniqueIndex('review_issues_site_review_uq')
      .on(t.siteReviewRequestId)
      .where(sql`${t.siteReviewRequestId} is not null`),
    /** Target of the (issue_id, job_task_id) key on task_attempts. */
    unique('review_issues_id_task_uq').on(t.id, t.jobTaskId),
    foreignKey({
      name: 'review_issues_job_task_fk',
      columns: [t.jobId, t.jobTaskId],
      foreignColumns: [jobTasks.jobId, jobTasks.id],
    }),
    foreignKey({
      name: 'review_issues_attempt_task_fk',
      columns: [t.attemptId, t.jobTaskId],
      foreignColumns: [taskAttempts.id, taskAttempts.jobTaskId],
    }),
    foreignKey({
      name: 'review_issues_resubmitted_attempt_task_fk',
      columns: [t.resubmittedAttemptId, t.jobTaskId],
      foreignColumns: [taskAttempts.id, taskAttempts.jobTaskId],
    }),
    index('review_issues_job_idx').on(t.jobId, t.status),
    index('review_issues_job_version_idx').on(t.jobId, t.jobVersion),
    index('review_issues_owner_idx').on(t.ownerMembershipId, t.status),
    index('review_issues_company_status_idx').on(t.companyId, t.status, t.dueAt),
    index('review_issues_task_idx')
      .on(t.jobTaskId, t.status)
      .where(sql`${t.jobTaskId} is not null`),
    index('review_issues_reviewer_idx')
      .on(t.reviewerMembershipId, t.status)
      .where(sql`${t.reviewerMembershipId} is not null`),
    index('review_issues_escalated_from_idx')
      .on(t.escalatedFromIssueId)
      .where(sql`${t.escalatedFromIssueId} is not null`),
    check('review_issues_reference_ck', sql`${t.reference} ~ '^(AUD|HOLD|REQ)-[0-9]+$'`),
    check('review_issues_round_ck', sql`${t.round} >= 1 and ${t.jobVersion} >= 1`),
    check('review_issues_slots_ck', sql`cardinality(${t.slotIds}) = 0 or ${t.jobTaskId} is not null`),
    check(
      'review_issues_site_review_ck',
      sql`(${t.siteReviewRequestId} is null or ${t.kind} = 'site_review') and (${t.kind} <> 'site_review' or ${t.raisedVia} <> 'field' or ${t.siteReviewRequestId} is not null)`,
    ),
    check('review_issues_task_target_ck', sql`${t.kind} not in ('correction', 'hold') or ${t.jobTaskId} is not null`),
    check(
      'review_issues_attempt_task_ck',
      sql`(${t.attemptId} is null and ${t.resubmittedAttemptId} is null) or ${t.jobTaskId} is not null`,
    ),
    check('review_issues_hold_blocker_ck', sql`${t.kind} <> 'hold' or ${t.severity} = 'blocker'`),
    check('review_issues_other_reason_ck', sql`${t.reasonCode} <> 'other' or ${t.reasonText} is not null`),
    /** Customers are not users: a customer change request names the signature request instead. */
    check('review_issues_raised_by_ck', sql`${t.raisedVia} in ('system', 'customer') or ${t.raisedBy} is not null`),
    check(
      'review_issues_correction_ck',
      sql`${t.kind} <> 'correction' or ${t.status} = 'draft' or (${t.instructions} is not null and ${t.ownerMembershipId} is not null and ${t.dueAt} is not null)`,
    ),
    check('review_issues_sent_ck', sql`${t.status} = 'draft' or ${t.sentAt} is not null`),
    check(
      'review_issues_resubmitted_ck',
      sql`${t.status} <> 'resubmitted' or (${t.resubmittedAt} is not null and (${t.resubmittedAttemptId} is not null or ${t.resubmittedDocumentId} is not null))`,
    ),
    check('review_issues_assessment_ck', sql`${t.status} <> 'under_assessment' or ${t.assessmentStartedAt} is not null`),
    check(
      'review_issues_closed_ck',
      sql`(${t.status} in ('resolved', 'cancelled')) = (${t.resolvedAt} is not null) and (${t.resolvedAt} is null) = (${t.resolution} is null)`,
    ),
    check(
      'review_issues_cancelled_ck',
      sql`${t.status} <> 'cancelled' or (${t.resolution} in ('cancelled', 'withdrawn') and ${t.resolutionNote} is not null)`,
    ),
    check('review_issues_waiver_note_ck', sql`${t.resolution} is distinct from 'waived_with_reason' or ${t.resolutionNote} is not null`),
    check(
      'review_issues_customer_change_ck',
      sql`${t.kind} <> 'customer_change' or (${t.signatureRequestId} is not null and ${t.raisedVia} = 'customer')`,
    ),
    /** C15 instructions 10–1000 characters; field details 10–500 (M30); free text capped. */
    check(
      'review_issues_text_length_ck',
      sql`(${t.instructions} is null or char_length(btrim(${t.instructions})) between 10 and 1000) and (${t.reasonText} is null or char_length(${t.reasonText}) <= 1000) and (${t.resolutionNote} is null or char_length(${t.resolutionNote}) <= 1000)`,
    ),
    check('review_issues_due_markers_ck', sql`(${t.dueReminderSentAt} is null and ${t.overdueNotifiedAt} is null) or ${t.dueAt} is not null`),
    /** Due-soon and overdue sweeps across open issues. */
    index('review_issues_due_idx')
      .on(t.dueAt)
      .where(sql`${t.status} in (${sqlList(ISSUE_ACTIVE_STATUSES)}) and ${t.dueAt} is not null`),
    index('review_issues_signature_request_idx')
      .on(t.signatureRequestId)
      .where(sql`${t.signatureRequestId} is not null`),
    check('review_issues_escalated_self_ck', sql`${t.escalatedFromIssueId} is null or ${t.escalatedFromIssueId} <> ${t.id}`),
  ],
);

// ------------------------------------------------------------------ bulk decisions (C13 "Accept selected")

export const BULK_DECISIONS = ['accept'] as const;
export type BulkDecision = (typeof BULK_DECISIONS)[number];

/** Why a selected asset was left out of a bulk decision (C13 skipped[{assetId, reason}]). */
export const BULK_SKIP_REASONS = [
  'not_pending',
  'location_exception',
  'integrity_mismatch',
  'restricted_review',
  'own_capture',
  'open_issue',
  'version_conflict',
] as const;
export type BulkSkipReason = (typeof BULK_SKIP_REASONS)[number];

export interface BulkDecisionSkip {
  assetId: string;
  reason: BulkSkipReason;
}

/**
 * One "Accept selected" request. Each accepted asset gets its own review_decisions row pointing here;
 * skipped assets and their reasons are kept so a retry with the same key replays the same answer.
 * Append-only.
 */
export const reviewBulkDecisions = table(
  'review_bulk_decisions',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    decision: text({ enum: BULK_DECISIONS }).notNull(),
    skipped: jsonb().$type<BulkDecisionSkip[]>().notNull().default([]),
    decidedBy: uuid().notNull(),
    idempotencyKey: text(),
    jobVersion: integer(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('review_bulk_decisions_idempotency_uq')
      .on(t.companyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index('review_bulk_decisions_company_idx').on(t.companyId, t.createdAt),
    index('review_bulk_decisions_job_idx').on(t.jobId, t.createdAt),
  ],
);

// ------------------------------------------------------------------ review decisions (BRD p10: every version and decision)

export const REVIEW_DECISION_TARGETS = ['asset', 'serial_record', 'attempt', 'issue', 'document', 'job'] as const;
export type ReviewDecisionTarget = (typeof REVIEW_DECISION_TARGETS)[number];

/**
 * accept / flag / reject: item decisions; return, accept_resubmission, report_mismatch: correction
 * loop (C15, C44, C45); hold, start_assessment, accept_records, mark_eligibility_unresolved, waive,
 * escalate, withdraw: compliance holds and field requests (M30, M48; BRD p9 "escalate or mark
 * eligibility unresolved"); release: restricted review released (C13); cancel: issue cancelled with a
 * reason (C40); approve_job / reopen_job: job version decisions (C45, BRD p10).
 */
export const REVIEW_DECISIONS = [
  'accept',
  'flag',
  'reject',
  'return',
  'accept_resubmission',
  'report_mismatch',
  'waive',
  'hold',
  'start_assessment',
  'accept_records',
  'mark_eligibility_unresolved',
  'release',
  'escalate',
  'withdraw',
  'cancel',
  'approve_job',
  'reopen_job',
] as const;
export type ReviewDecisionValue = (typeof REVIEW_DECISIONS)[number];

/** Explicit reviewer confirmations recorded with a decision (C45 "label_matches_register"). */
export const REVIEW_CONFIRMATIONS = ['label_matches_register', 'location_exception_reviewed', 'original_label_inspected'] as const;
export type ReviewConfirmation = (typeof REVIEW_CONFIRMATIONS)[number];

/**
 * Every reviewer decision on an asset, serial, attempt, issue, document or job, kept as history
 * (append-only trigger). The target columns give context; target_type names the decided record.
 */
export const reviewDecisions = table(
  'review_decisions',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    targetType: text({ enum: REVIEW_DECISION_TARGETS }).notNull(),
    jobTaskId: uuid().references(() => jobTasks.id),
    attemptId: uuid().references(() => taskAttempts.id),
    assetId: uuid().references(() => evidenceAssets.id),
    serialRecordId: uuid().references(() => serialRecords.id),
    documentId: uuid().references(() => jobDocuments.id),
    issueId: uuid().references(() => reviewIssues.id),
    bulkDecisionId: uuid().references(() => reviewBulkDecisions.id),
    decision: text({ enum: REVIEW_DECISIONS }).notNull(),
    reasonCode: text({ enum: ISSUE_REASON_CODES }),
    /** Reviewer note (required for a location exception, C14; for cancel and waive). */
    reason: text(),
    confirmations: text({ enum: REVIEW_CONFIRMATIONS }).array().notNull().default(sql`array[]::text[]`),
    reviewerId: uuid().notNull(),
    reviewerMembershipId: uuid().references(() => memberships.id),
    /** Status of the decided record before and after the decision (traceability of every change, BRD p10). */
    previousStatus: text(),
    resultingStatus: text(),
    /** Issue round the decision belongs to (C15 "return again"). */
    issueRound: integer(),
    /** True when a reviewer acted on their own submitted work (flagged for independent review, BRD p4). */
    selfReview: boolean().notNull().default(false),
    jobVersion: integer(),
    idempotencyKey: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('review_decisions_job_task_idx').on(t.jobTaskId)
      .where(sql`${t.jobTaskId} is not null`),
    index('review_decisions_job_idx').on(t.jobId, t.createdAt),
    index('review_decisions_company_idx').on(t.companyId, t.createdAt),
    index('review_decisions_asset_idx')
      .on(t.assetId, t.createdAt)
      .where(sql`${t.assetId} is not null`),
    index('review_decisions_serial_idx')
      .on(t.serialRecordId, t.createdAt)
      .where(sql`${t.serialRecordId} is not null`),
    index('review_decisions_issue_idx')
      .on(t.issueId, t.createdAt)
      .where(sql`${t.issueId} is not null`),
    index('review_decisions_bulk_idx')
      .on(t.bulkDecisionId)
      .where(sql`${t.bulkDecisionId} is not null`),
    uniqueIndex('review_decisions_idempotency_uq')
      .on(t.companyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check(
      'review_decisions_target_ck',
      sql`(${t.targetType} <> 'asset' or ${t.assetId} is not null) and (${t.targetType} <> 'serial_record' or ${t.serialRecordId} is not null) and (${t.targetType} <> 'attempt' or ${t.attemptId} is not null) and (${t.targetType} <> 'issue' or ${t.issueId} is not null) and (${t.targetType} <> 'document' or ${t.documentId} is not null)`,
    ),
    check('review_decisions_job_decision_ck', sql`${t.decision} not in ('approve_job', 'reopen_job') or ${t.targetType} = 'job'`),
    check(
      'review_decisions_issue_decision_ck',
      sql`${t.decision} not in ('accept_resubmission', 'report_mismatch', 'waive', 'cancel') or ${t.targetType} = 'issue'`,
    ),
    check(
      'review_decisions_reason_ck',
      sql`${t.decision} not in ('return', 'report_mismatch', 'waive', 'cancel', 'hold', 'escalate', 'reopen_job') or ${t.reasonCode} is not null or ${t.reason} is not null`,
    ),
    check(
      'review_decisions_hold_decision_ck',
      sql`${t.decision} not in ('start_assessment', 'accept_records', 'mark_eligibility_unresolved', 'withdraw') or ${t.targetType} = 'issue'`,
    ),
    /** Eligibility unresolved, withdrawal and rejection always carry the reason (BRD p9: no fabricated pass). */
    check(
      'review_decisions_outcome_reason_ck',
      sql`${t.decision} not in ('reject', 'mark_eligibility_unresolved', 'withdraw', 'accept_records', 'release') or ${t.reason} is not null`,
    ),
    check('review_decisions_round_ck', sql`${t.issueRound} is null or ${t.issueRound} >= 1`),
    check('review_decisions_reason_length_ck', sql`${t.reason} is null or char_length(${t.reason}) <= 1000`),
    index('review_decisions_attempt_idx')
      .on(t.attemptId, t.createdAt)
      .where(sql`${t.attemptId} is not null`),
    index('review_decisions_reviewer_idx').on(t.companyId, t.reviewerId, t.createdAt),
    check('review_decisions_bulk_ck', sql`${t.bulkDecisionId} is null or (${t.targetType} = 'asset' and ${t.decision} = 'accept')`),
  ],
);

// ------------------------------------------------------------------ review queue (C18, UI-CA-06)

export const REVIEW_QUEUE_ITEM_TYPES = [
  'resubmission',
  'document_review',
  'location_flag',
  'duplicate_serial',
  'signature_expired',
  'signature_declined',
  'compliance_hold',
  'field_submitted',
  'ready_for_approval',
  /** Offline conflict or external-duplicate capture held for restricted review (C13, BRD p9). */
  'restricted_review',
  /** REQ- field or customer request: site review, declaration issue, design mismatch, customer change. */
  'field_request',
  /** Customer asked for a new signing link (M54, F2-Q24). */
  'signing_renewal',
] as const;
export type ReviewQueueItemType = (typeof REVIEW_QUEUE_ITEM_TYPES)[number];

/** Record an item points at; field_submitted items point at the field_submissions hand-off (M51). */
export const REVIEW_QUEUE_SOURCE_TYPES = ['issue', 'attempt', 'asset', 'serial_record', 'document', 'signature_request', 'field_submission', 'job'] as const;
export type ReviewQueueSourceType = (typeof REVIEW_QUEUE_SOURCE_TYPES)[number];

export const REVIEW_QUEUE_ITEM_STATUSES = ['open', 'resolved'] as const;
export type ReviewQueueItemStatus = (typeof REVIEW_QUEUE_ITEM_STATUSES)[number];

/**
 * Durable queue state behind C18: one open item per source and type, written in the same transaction
 * as the source change and resolved when the source no longer waits for a decision. Sorted blocking
 * first, then oldest waiting. Approval gates always re-read the sources; this table only orders work.
 * Labels, tones and routes are computed when read.
 */
export const reviewQueueItems = table(
  'review_queue_items',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    itemType: text({ enum: REVIEW_QUEUE_ITEM_TYPES }).notNull(),
    sourceType: text({ enum: REVIEW_QUEUE_SOURCE_TYPES }).notNull(),
    sourceId: uuid().notNull(),
    blocking: boolean().notNull().default(false),
    /** Task the item concerns, when there is one (C18 subject label, deep links). */
    jobTaskId: uuid().references(() => jobTasks.id),
    /** Deadline shown and sorted on (issue due date, signing link expiry). */
    dueAt: tstz(),
    /** Assigned reviewer: the issue raiser or the designated reviewer (C18 "All reviewers"). */
    reviewerMembershipId: uuid().references(() => memberships.id),
    waitingSince: tstz().notNull(),
    status: text({ enum: REVIEW_QUEUE_ITEM_STATUSES }).notNull().default('open'),
    resolvedBy: uuid(),
    resolvedAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('review_queue_items_job_task_idx').on(t.jobTaskId)
      .where(sql`${t.jobTaskId} is not null`),
    uniqueIndex('review_queue_items_open_uq')
      .on(t.sourceType, t.sourceId, t.itemType)
      .where(sql`${t.status} = 'open'`),
    index('review_queue_items_queue_idx').on(t.companyId, t.status, t.blocking, t.waitingSince),
    index('review_queue_items_reviewer_idx')
      .on(t.reviewerMembershipId, t.status)
      .where(sql`${t.reviewerMembershipId} is not null`),
    index('review_queue_items_job_idx').on(t.jobId, t.status),
    check('review_queue_items_resolved_ck', sql`(${t.status} = 'resolved') = (${t.resolvedAt} is not null)`),
    check(
      'review_queue_items_source_ck',
      sql`(${t.itemType} not in ('resubmission', 'compliance_hold', 'field_request') or ${t.sourceType} = 'issue') and (${t.itemType} <> 'field_submitted' or ${t.sourceType} = 'field_submission') and (${t.itemType} <> 'ready_for_approval' or ${t.sourceType} = 'job') and (${t.itemType} <> 'document_review' or ${t.sourceType} = 'document')`,
    ),
  ],
);

// ------------------------------------------------------------------ evidence exports (C13 originals zip)

export const EVIDENCE_EXPORT_STATUSES = ['queued', 'building', 'ready', 'failed', 'expired'] as const;
export type EvidenceExportStatus = (typeof EVIDENCE_EXPORT_STATUSES)[number];

/**
 * Asynchronous zip of selected original assets with their capture metadata (C13; 202 {exportId}).
 * Separate from versioned evidence packs (report_exports). Every download is written to
 * file_access_log (BRD p10 restricted access to originals).
 */
export const evidenceExports = table(
  'evidence_exports',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references(() => jobs.id),
    requestedBy: uuid().notNull(),
    idempotencyKey: text(),
    /** Include the capture-metadata manifest (times, fix, distance, hashes) in the archive. */
    includeMetadata: boolean().notNull().default(true),
    /** Number of originals selected (evidence_export_items rows). */
    assetCount: integer().notNull(),
    status: text({ enum: EVIDENCE_EXPORT_STATUSES }).notNull().default('queued'),
    storageKey: text(),
    sha256: text(),
    byteSize: bigint({ mode: 'number' }),
    startedAt: tstz(),
    completedAt: tstz(),
    failedAt: tstz(),
    errorCode: text(),
    /** Support detail of the failure; never file content. */
    failureReason: text(),
    /** Archive availability (setting evidence.exportTtlHours). */
    expiresAt: tstz(),
    downloadCount: integer().notNull().default(0),
    lastDownloadedAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('evidence_exports_idempotency_uq')
      .on(t.companyId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index('evidence_exports_company_idx').on(t.companyId, t.createdAt),
    index('evidence_exports_job_idx').on(t.jobId, t.createdAt),
    check(
      'evidence_exports_ready_ck',
      sql`${t.status} <> 'ready' or (${t.storageKey} is not null and ${t.sha256} is not null and ${t.completedAt} is not null)`,
    ),
    check('evidence_exports_failed_ck', sql`${t.status} <> 'failed' or (${t.failedAt} is not null and ${t.errorCode} is not null)`),
    check('evidence_exports_hash_ck', sql`${t.sha256} is null or ${t.sha256} ~ ${SHA256_HEX}`),
    check(
      'evidence_exports_counts_ck',
      sql`${t.downloadCount} >= 0 and ${t.assetCount} >= 1 and (${t.byteSize} is null or ${t.byteSize} > 0)`,
    ),
    check('evidence_exports_ready_expiry_ck', sql`${t.status} not in ('ready', 'expired') or ${t.expiresAt} is not null`),
    /** Expiry sweep of ready archives. */
    index('evidence_exports_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'ready'`),
  ],
);

/** Assets included in an export (which originals left the platform, and when). Append-only. */
export const evidenceExportItems = table(
  'evidence_export_items',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    exportId: uuid()
      .notNull()
      .references(() => evidenceExports.id),
    assetId: uuid()
      .notNull()
      .references(() => evidenceAssets.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('evidence_export_items_uq').on(t.exportId, t.assetId), index('evidence_export_items_asset_idx').on(t.companyId, t.assetId)],
);
