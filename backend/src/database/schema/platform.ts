import { sql } from 'drizzle-orm';
import { type AnyPgColumn, bigint, boolean, check, date, index, integer, jsonb, numeric, smallint, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, pk, rowVersion, tstz, updatedAt, table } from './_common';
import { INTEGRATION_KINDS } from './commercial';
import { companies, devices, memberships, supportGrants, users } from './identity';
import { signingTokens } from './outputs';
import { jobs } from './work';

/*
 * Cross-cutting platform records (BRD p5, p10, p12–p14; S17, S17-A, S18, S18-A, S19, S21, UI-09–UI-13,
 * C27–C30, M23): typed platform settings, job types, in-app notifications and company notification
 * policies, delivery rules, message templates with draft/published versions, the redacted message
 * delivery log, the append-only audit log, file access log, asynchronous data exports, the
 * transactional outbox, reference counters and scheduled job runs.
 *
 * Spec entity names map onto these tables (never duplicated):
 *   platform_settings (single row in S21)                → platform_settings (one row per typed key)
 *   job_type                                             → job_types
 *   notification / inbox_notification (+ _read)          → notifications (one row per recipient)
 *   NotificationPolicy                                   → notification_policies
 *   notification_rule (trigger catalogue)                → notification_rules
 *   notification_template / notification_template_version→ message_templates / message_template_versions
 *   notification_message / ReceiptDelivery               → message_deliveries
 *   notification_channel_settings                        → commercial integration_settings (kinds email, sms)
 *   audit_event / activity_event / AuditLog              → audit_logs
 *   ReportDownload / file_access_log                     → file_access_log
 *   activity / report CSV exports over the sync limit    → data_exports
 *   reminders sent (once per occurrence)                 → reminder_dispatches
 *   malware scans and quarantine (BRD p13)               → file_scans, quarantined_files
 *   provider checks (UI-12)                              → integration_health_checks
 */

/** Lower-case hex SHA-256, as a SQL literal (a plain string would become a bound parameter in DDL). */
const SHA256_HEX = sql.raw(`'^[0-9a-f]{64}$'`);

// ------------------------------------------------------------------ platform settings (S21, UI-13; typed key registry)

/** JSON shape of a setting value; validated by CHECK (jsonb_typeof) and by the settings service. */
export const SETTING_VALUE_TYPES = ['string', 'integer', 'number', 'boolean', 'string_array', 'integer_array', 'object'] as const;
export type SettingValueType = (typeof SETTING_VALUE_TYPES)[number];

/** S21 groups and the module that owns each key. */
export const SETTING_CATEGORIES = [
  'localisation',
  'security',
  'support',
  'companies',
  'catalogue',
  'templates',
  'stc_rules',
  'billing',
  'field',
  'signing',
  'documents',
  'notifications',
  'communications',
  'reports',
  'integrations',
  'retention',
  'team',
  'jobs',
  'evidence',
  /** Release readiness register gates (BRD p2, p18). */
  'governance',
] as const;
export type SettingCategory = (typeof SETTING_CATEGORIES)[number];

/**
 * Platform-wide (no tenant column; readable by every session, written in platform scope only):
 * typed key/value defaults (localisation, security policy, expiry windows, thresholds, limits). Keys
 * are dotted camelCase ("signing.linkTtlHours"); the key list, types and defaults are seeded.
 * Settings marked locked (pilot restrictions, BRD p2) cannot be changed through the API.
 */
export const platformSettings = table(
  'platform_settings',
  {
    key: text().primaryKey(),
    value: jsonb().$type<unknown>().notNull(),
    valueType: text({ enum: SETTING_VALUE_TYPES }).notNull(),
    category: text({ enum: SETTING_CATEGORIES }).notNull(),
    description: text(),
    /** Unit shown next to numeric values (minutes, hours, days, metres, seconds, MB, percent). */
    unit: text(),
    /** Pilot-locked value (e.g. restricted modules); the API refuses changes. */
    locked: boolean().notNull().default(false),
    /** Changing it needs step-up authentication (S21 session timeout, admin MFA). */
    requiresStepUp: boolean().notNull().default(false),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('platform_settings_category_idx').on(t.category, t.key),
    check('platform_settings_key_ck', sql`${t.key} ~ '^[a-z][a-zA-Z0-9]*(\\.[a-z][a-zA-Z0-9]*)+$'`),
    check(
      'platform_settings_type_ck',
      // JSON null means "not configured yet" (e.g. billing.taxRateBp before Finance agrees a policy).
      sql`jsonb_typeof(${t.value}) = 'null' or case ${t.valueType}
        when 'string' then jsonb_typeof(${t.value}) = 'string'
        when 'integer' then jsonb_typeof(${t.value}) = 'number' and ${t.value}::text ~ '^-?[0-9]+$'
        when 'number' then jsonb_typeof(${t.value}) = 'number'
        when 'boolean' then jsonb_typeof(${t.value}) = 'boolean'
        when 'string_array' then jsonb_typeof(${t.value}) = 'array'
        when 'integer_array' then jsonb_typeof(${t.value}) = 'array'
        else jsonb_typeof(${t.value}) = 'object' end`,
    ),
  ],
);

// ------------------------------------------------------------------ job types (S21 "Enabled job types")

/** S21 job type codes; only PV and PVB are enabled in the pilot (BRD p2: battery-only, hot water and PRC stay disabled). */
export const JOB_TYPE_CODES = ['PV', 'PVB', 'BAT', 'SWH', 'PRC'] as const;
export type JobTypeCode = (typeof JOB_TYPE_CODES)[number];

/**
 * Platform-wide master data (no tenant column; readable by every session, written in platform scope):
 * labels, descriptions and enablement of job types. A restricted type can never be enabled.
 */
export const jobTypes = table(
  'job_types',
  {
    code: text({ enum: JOB_TYPE_CODES }).primaryKey(),
    label: text().notNull(),
    description: text().notNull(),
    /** Lucide icon name (sun, battery …). */
    icon: text().notNull(),
    enabled: boolean().notNull().default(false),
    /** Pilot-locked (BRD p2); cannot be enabled. */
    restricted: boolean().notNull().default(false),
    sortOrder: integer().notNull().default(0),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('job_types_label_uq').on(sql`lower(${t.label})`),
    check('job_types_restricted_ck', sql`not (${t.restricted} and ${t.enabled})`),
  ],
);

// ------------------------------------------------------------------ notifications (C29, UI-13, M23, UI-11)

/** Company tabs (job, signature, billing, support; team/security under All), platform tabs (approvals … templates), field filters (Tasks = job). */
export const NOTIFICATION_CATEGORIES = [
  'job',
  'signature',
  'billing',
  'support',
  'team',
  'security',
  'system',
  'approvals',
  'payments',
  'delivery',
  'companies',
  'catalogue',
  'templates',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_SEVERITIES = ['info', 'success', 'warning', 'critical', 'neutral'] as const;
export type NotificationSeverity = (typeof NOTIFICATION_SEVERITIES)[number];

/**
 * State of the linked record shown as the item pill (C29 actionState, M23 "live state of the linked
 * object", UI-11 pills); recomputed when the record changes.
 */
export const NOTIFICATION_ACTION_STATES = [
  'none',
  'review',
  'flagged',
  'received',
  'resend',
  'pending',
  'resolved',
  'open',
  'retry',
  'active',
  'granted',
  'declined',
  'closed',
  'failed',
  'refunded',
  'outage',
  'new',
  'ready',
  'expiring',
] as const;
export type NotificationActionState = (typeof NOTIFICATION_ACTION_STATES)[number];

/**
 * In-app notifications, one row per recipient (BRD p10 "a notification for each return, signature
 * request, expiry and decision"). Company and field items carry the tenant; platform inbox items have
 * a null companyId. Permission-addressed platform items are fanned out to the holders at creation
 * (audiencePermission records the rule) and deduplicated by dedupeKey per recipient. Read state is per
 * row. Never deleted by users; retention by setting notifications.retentionDays.
 */
export const notifications = table(
  'notifications',
  {
    id: pk(),
    /** Null for platform inbox items. */
    companyId: uuid().references(() => companies.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    /** Dotted event type, e.g. "signature.link_expired", "correction_returned" (M23 catalogue). */
    type: text().notNull(),
    category: text({ enum: NOTIFICATION_CATEGORIES }).notNull().default('system'),
    title: text().notNull(),
    /** Context line ("SL-1048 • module 06"); no customer personal data in staff items. */
    body: text().notNull(),
    severity: text({ enum: NOTIFICATION_SEVERITIES }).notNull().default('info'),
    /** Lucide icon of the item mark. */
    icon: text(),
    /** Human reference shown in the item ("SUP-081", "MSG-921"). */
    reference: text(),
    /** Relative deep link, e.g. /jobs/{id}/photos */
    link: text(),
    entityType: text(),
    entityId: uuid(),
    jobId: uuid().references(() => jobs.id),
    requiresAction: text({ enum: ['none', 'approval', 'response'] })
      .notNull()
      .default('none'),
    actionState: text({ enum: NOTIFICATION_ACTION_STATES }).notNull().default('none'),
    actionStateChangedAt: tstz(),
    /** Platform permission the item was addressed to (UI-11 audience_type permission). */
    audiencePermission: text(),
    dedupeKey: text(),
    readAt: tstz(),
    /** The linked approval or alert was resolved (UI-11 resolved_at). */
    resolvedAt: tstz(),
    archivedAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [
    index('notifications_user_idx').on(t.userId, t.readAt, t.createdAt),
    index('notifications_user_category_idx').on(t.userId, t.companyId, t.category, t.createdAt),
    index('notifications_unread_idx')
      .on(t.userId, t.companyId, t.category)
      .where(sql`${t.readAt} is null and ${t.archivedAt} is null`),
    index('notifications_company_idx').on(t.companyId, t.createdAt),
    index('notifications_entity_idx')
      .on(t.entityType, t.entityId)
      .where(sql`${t.entityId} is not null`),
    uniqueIndex('notifications_dedupe_uq')
      .on(t.userId, t.dedupeKey)
      .where(sql`${t.dedupeKey} is not null`),
    check('notifications_platform_permission_ck', sql`${t.audiencePermission} is null or (${t.companyId} is null and ${t.audiencePermission} like 'platform.%')`),
  ],
);

// ------------------------------------------------------------------ delivery rules and company policies (S17, C28)

export const MESSAGE_CHANNELS = ['email', 'sms', 'push'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

/** S17 "Timing". */
export const NOTIFICATION_TIMINGS = ['immediate', 'after_professionals_sign', 'before_due', 'reminder_until_done', 'before_expiry'] as const;
export type NotificationTiming = (typeof NOTIFICATION_TIMINGS)[number];

/** Who receives messages of a trigger; customer templates may carry the signing link. */
export const NOTIFICATION_AUDIENCES = ['company_staff', 'field_staff', 'customer', 'platform_staff'] as const;
export type NotificationAudience = (typeof NOTIFICATION_AUDIENCES)[number];

/**
 * Platform-wide (no tenant column; readable by every session, written in platform scope): the trigger
 * catalogue with channels, timing and reminders (S17 "Delivery rules"; BRD p5 communication). Locked
 * rules cannot be disabled (correction request, signature request, user invitation, payment receipt).
 * Companies only choose enabled channels and lead times through notification_policies (C28).
 */
export const notificationRules = table(
  'notification_rules',
  {
    /** e.g. job_assignment, signature_request, signature_reminder, task_due, security_change. */
    triggerKey: text().primaryKey(),
    name: text().notNull(),
    description: text(),
    audience: text({ enum: NOTIFICATION_AUDIENCES }).notNull(),
    /** Notification category of the in-app item the trigger creates. */
    category: text({ enum: NOTIFICATION_CATEGORIES }).notNull(),
    channels: text({ enum: MESSAGE_CHANNELS }).array().notNull(),
    /** Channels the template supports (limits S17 and C28 choices). */
    supportedChannels: text({ enum: MESSAGE_CHANNELS }).array().notNull(),
    timing: text({ enum: NOTIFICATION_TIMINGS }).notNull().default('immediate'),
    /** before_due: hours before (1–48). */
    timingHours: integer(),
    /** reminder_until_done: interval (1–72 h) and cap (0–5). */
    remindEveryHours: integer(),
    maxReminders: smallint(),
    /** before_expiry: days before (plan expiry 30/14/7, credential expiry 30). */
    daysBefore: integer().array(),
    enabled: boolean().notNull().default(true),
    locked: boolean().notNull().default(false),
    /** Companies may change channels and lead time (C28); false for platform-only triggers. */
    companyConfigurable: boolean().notNull().default(false),
    templateKey: text()
      .notNull()
      .references((): AnyPgColumn => messageTemplates.key),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    check('notification_rules_key_ck', sql`${t.triggerKey} ~ '^[a-z][a-z0-9_]*$'`),
    check('notification_rules_channels_ck', sql`cardinality(${t.channels}) >= 1 and ${t.channels} <@ ${t.supportedChannels}`),
    check('notification_rules_locked_ck', sql`not ${t.locked} or ${t.enabled}`),
    check(
      'notification_rules_timing_ck',
      sql`(${t.timing} <> 'before_due' or ${t.timingHours} between 1 and 48) and (${t.timing} <> 'reminder_until_done' or (${t.remindEveryHours} between 1 and 72 and ${t.maxReminders} between 0 and 5)) and (${t.timing} <> 'before_expiry' or cardinality(${t.daysBefore}) >= 1)`,
    ),
  ],
);

/** C28 "When" options (minutes before due). */
export const NOTIFICATION_LEAD_TIMES_MINUTES = [15, 30, 60, 120, 1440] as const;

/**
 * Company notification preferences (C28 "Notifications"; BRD p5: schedules and templates are
 * platform-owned, companies choose enabled channels and lead times). One row per company and
 * configurable trigger; a missing row means the rule's defaults. Security changes are locked on.
 */
export const notificationPolicies = table(
  'notification_policies',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    eventKey: text()
      .notNull()
      .references(() => notificationRules.triggerKey),
    enabled: boolean().notNull().default(true),
    channels: text({ enum: MESSAGE_CHANNELS }).array().notNull(),
    /** "When" for due-task reminders (C28: 15, 30, 60, 120 or 1440 minutes before). */
    leadTimeMinutes: integer(),
    /** Copied from the rule (security changes cannot be turned off). */
    locked: boolean().notNull().default(false),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('notification_policies_event_uq').on(t.companyId, t.eventKey),
    check('notification_policies_channels_ck', sql`cardinality(${t.channels}) >= 1 or not ${t.enabled}`),
    check('notification_policies_locked_ck', sql`not ${t.locked} or ${t.enabled}`),
    check('notification_policies_lead_time_ck', sql`${t.leadTimeMinutes} is null or ${t.leadTimeMinutes} in (15, 30, 60, 120, 1440)`),
  ],
);

// ------------------------------------------------------------------ message templates (S17, S17-A)

/**
 * Platform-wide (no tenant column; platform scope only): one template per key with its allowed
 * variables; content lives in versions. {signing.link} is allowed only in customer signature
 * templates (allowsSigningLink) and is never stored in logs.
 */
export const messageTemplates = table(
  'message_templates',
  {
    id: pk(),
    key: text().notNull(),
    /** S17 preview eyebrow ("Return for correction"). */
    name: text().notNull(),
    description: text(),
    audience: text({ enum: NOTIFICATION_AUDIENCES }).notNull(),
    /** Variables the content may use, e.g. recipient.first_name, job.number. */
    allowedVariables: text().array().notNull().default(sql`array[]::text[]`),
    /** Sample value per variable (S17-A "Sample values"). */
    sampleValues: jsonb().$type<Record<string, string>>().notNull().default({}),
    allowsSigningLink: boolean().notNull().default(false),
    hasCta: boolean().notNull().default(false),
    /** Uses personal variables (S17 small "no personal site data" when false). */
    usesPersonalData: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    // A constraint (not an index): notification_rules.template_key references it and drizzle-kit adds FKs before indexes.
    unique('message_templates_key_uq').on(t.key),
    check('message_templates_key_ck', sql`${t.key} ~ '^[a-z][a-z0-9_.]*$'`),
    check('message_templates_signing_link_ck', sql`not ${t.allowsSigningLink} or ${t.audience} = 'customer'`),
  ],
);

export const MESSAGE_TEMPLATE_VERSION_STATUSES = ['draft', 'published', 'archived'] as const;
export type MessageTemplateVersionStatus = (typeof MESSAGE_TEMPLATE_VERSION_STATUSES)[number];

/**
 * Template content versions (S17-A): one draft and one published version per template; publishing
 * archives the previous published version. Published content is immutable (trigger); messages
 * already queued keep the version they were rendered from.
 */
export const messageTemplateVersions = table(
  'message_template_versions',
  {
    id: pk(),
    templateId: uuid()
      .notNull()
      .references(() => messageTemplates.id),
    versionNo: integer().notNull(),
    status: text({ enum: MESSAGE_TEMPLATE_VERSION_STATUSES }).notNull().default('draft'),
    /** Email subject and push title (≤ 120). */
    title: text().notNull(),
    /** Email body (≤ 1,000). */
    body: text().notNull(),
    /** ≤ 320 characters. */
    smsText: text(),
    /** ≤ 178 characters. */
    pushText: text(),
    /** ≤ 24 characters. */
    ctaLabel: text(),
    /** Required to publish (≤ 500). */
    changeNote: text(),
    basedOnVersionId: uuid().references((): AnyPgColumn => messageTemplateVersions.id),
    authorId: uuid().references(() => users.id),
    publishedBy: uuid(),
    publishedAt: tstz(),
    archivedAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('message_template_versions_no_uq').on(t.templateId, t.versionNo),
    uniqueIndex('message_template_versions_one_published_uq')
      .on(t.templateId)
      .where(sql`${t.status} = 'published'`),
    uniqueIndex('message_template_versions_one_draft_uq')
      .on(t.templateId)
      .where(sql`${t.status} = 'draft'`),
    check(
      'message_template_versions_lengths_ck',
      sql`${t.versionNo} >= 1 and char_length(${t.title}) between 1 and 120 and char_length(${t.body}) between 1 and 1000 and (${t.smsText} is null or char_length(${t.smsText}) <= 320) and (${t.pushText} is null or char_length(${t.pushText}) <= 178) and (${t.ctaLabel} is null or char_length(${t.ctaLabel}) <= 24) and (${t.changeNote} is null or char_length(${t.changeNote}) <= 500)`,
    ),
    check(
      'message_template_versions_published_ck',
      sql`${t.status} = 'draft' or (${t.publishedAt} is not null and ${t.publishedBy} is not null and ${t.changeNote} is not null)`,
    ),
    check('message_template_versions_archived_ck', sql`${t.status} <> 'archived' or ${t.archivedAt} is not null`),
  ],
);

// ------------------------------------------------------------------ message delivery log (S17, S18-A, UI-11, C35 receipts; BRD p12)

/** UI-11: queued (spec "pending") → sending → sent → delivered; retry = automatic retry scheduled; failed = retries exhausted. */
export const MESSAGE_DELIVERY_STATUSES = ['queued', 'sending', 'sent', 'delivered', 'retry', 'failed', 'bounced', 'cancelled'] as const;
export type MessageDeliveryStatus = (typeof MESSAGE_DELIVERY_STATUSES)[number];

export const MESSAGE_RECIPIENT_TYPES = ['platform_user', 'company_user', 'field_user', 'customer', 'external'] as const;
export type MessageRecipientType = (typeof MESSAGE_RECIPIENT_TYPES)[number];

/**
 * Redacted delivery log (MSG-###), retried independently of the triggering action (BRD p12) with
 * back-off from settings (notifications.retryBackoffMinutes). Rendered bodies, addresses and signing
 * links are never stored; a retry re-renders from the template version and never resends a used or
 * expired signing token (422 SIGNING_LINK_EXPIRED). companyId is null for platform messages.
 */
export const messageDeliveries = table(
  'message_deliveries',
  {
    id: pk(),
    /** MSG-### (platform-wide sequence). */
    reference: text().notNull(),
    companyId: uuid().references(() => companies.id),
    channel: text({ enum: MESSAGE_CHANNELS }).notNull(),
    triggerKey: text().references(() => notificationRules.triggerKey),
    templateKey: text().notNull(),
    templateVersionId: uuid().references(() => messageTemplateVersions.id),
    recipientType: text({ enum: MESSAGE_RECIPIENT_TYPES }).notNull(),
    recipientUserId: uuid().references(() => users.id),
    /** sha256 of the normalised address, for lookups without storing it in clear */
    recipientHash: text().notNull(),
    /** e.g. a•••@example.com, +61 4•• ••• 123 */
    recipientMasked: text().notNull(),
    /** In-app notification the message accompanies. */
    notificationId: uuid().references(() => notifications.id),
    /** Customer signing link carried by the message (the link itself is never stored). */
    signingTokenId: uuid().references(() => signingTokens.id),
    /** Adapter key (sandbox, smtp, sms provider, fcm). */
    provider: text().notNull(),
    providerMessageId: text(),
    status: text({ enum: MESSAGE_DELIVERY_STATUSES }).notNull().default('queued'),
    attempts: integer().notNull().default(0),
    maxAttempts: integer().notNull().default(5),
    nextAttemptAt: tstz(),
    lastErrorCode: text(),
    /** Redacted provider error. */
    lastError: text(),
    /** Rendered subject with personal data removed. */
    subject: text(),
    relatedEntityType: text(),
    relatedEntityId: uuid(),
    jobId: uuid().references(() => jobs.id),
    /** S17 "Send test" messages. */
    isTest: boolean().notNull().default(false),
    /** Idempotency of the enqueueing operation (e.g. outbox dedupe key) so retries never double-send. */
    dedupeKey: text(),
    /** Manual retries (S18-A, UI-11) require confirming the recipient channel. */
    manualRetryCount: integer().notNull().default(0),
    lastManualRetryBy: uuid(),
    lastManualRetryAt: tstz(),
    correlationId: text(),
    queuedAt: createdAt(),
    sentAt: tstz(),
    deliveredAt: tstz(),
    failedAt: tstz(),
    cancelledAt: tstz(),
    cancelReason: text(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('message_deliveries_reference_uq').on(t.reference),
    uniqueIndex('message_deliveries_dedupe_uq')
      .on(t.dedupeKey)
      .where(sql`${t.dedupeKey} is not null`),
    // Provider delivery receipts (Twilio status callback) find their message by provider id.
    index('message_deliveries_provider_message_idx')
      .on(t.provider, t.providerMessageId)
      .where(sql`${t.providerMessageId} is not null`),
    index('message_deliveries_status_idx').on(t.status, t.queuedAt),
    index('message_deliveries_due_idx')
      .on(t.nextAttemptAt)
      .where(sql`${t.status} in ('queued', 'retry')`),
    index('message_deliveries_company_idx').on(t.companyId, t.queuedAt),
    index('message_deliveries_trigger_idx').on(t.triggerKey, t.queuedAt),
    index('message_deliveries_related_idx')
      .on(t.relatedEntityType, t.relatedEntityId)
      .where(sql`${t.relatedEntityId} is not null`),
    index('message_deliveries_token_idx')
      .on(t.signingTokenId)
      .where(sql`${t.signingTokenId} is not null`),
    check('message_deliveries_hash_ck', sql`${t.recipientHash} ~ ${SHA256_HEX}`),
    check('message_deliveries_attempts_ck', sql`${t.attempts} between 0 and ${t.maxAttempts} + ${t.manualRetryCount} and ${t.maxAttempts} >= 1 and ${t.manualRetryCount} >= 0`),
    check('message_deliveries_retry_ck', sql`${t.status} <> 'retry' or ${t.nextAttemptAt} is not null`),
    check('message_deliveries_sent_ck', sql`${t.status} not in ('sent', 'delivered') or ${t.sentAt} is not null`),
    check('message_deliveries_delivered_ck', sql`${t.status} <> 'delivered' or ${t.deliveredAt} is not null`),
    check('message_deliveries_failed_ck', sql`${t.status} not in ('failed', 'bounced') or (${t.failedAt} is not null and ${t.lastErrorCode} is not null)`),
    check('message_deliveries_cancelled_ck', sql`${t.status} <> 'cancelled' or (${t.cancelledAt} is not null and ${t.cancelReason} is not null)`),
    check('message_deliveries_customer_ck', sql`${t.recipientType} = 'customer' or ${t.signingTokenId} is null`),
  ],
);

// ------------------------------------------------------------------ audit log (S18, S18-A, C30, UI-10; BRD p5, p13)

export const AUDIT_ACTOR_TYPES = ['user', 'system', 'support', 'signer', 'provider'] as const;
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

/** S18 "All modules" plus the company activity groups (C30 "Event type"). */
export const AUDIT_MODULES = [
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
  'jobs',
  'field_capture',
  'corrections',
  'reviews',
  'signatures',
  'documents',
  'estimates',
  'billing',
  'exports',
  'assignments',
  'team',
  /** Release readiness register, terms of use, pilot baselines, data source licences (BRD p2, p17, p18). */
  'governance',
] as const;
export type AuditModule = (typeof AUDIT_MODULES)[number];

/** S18 "All outcomes". */
export const AUDIT_RESULTS = ['processed', 'published', 'approved', 'saved', 'sent', 'draft', 'pending', 'failed', 'rejected', 'denied', 'closed', 'revoked', 'expired'] as const;
export type AuditResult = (typeof AUDIT_RESULTS)[number];

/** S18-A "Source". */
export const AUDIT_SOURCES = ['super_admin_web', 'company_admin_web', 'field_app', 'signing_page', 'api', 'worker', 'provider_webhook'] as const;
export type AuditSource = (typeof AUDIT_SOURCES)[number];

/**
 * Append-only audit trail (BRD p5: before/after values for non-secret changes, actor, reason, time
 * and correlation id; secrets "[changed]"). UPDATE/DELETE blocked by trigger. prevHash/hash form a
 * tamper-evident chain filled by a BEFORE INSERT trigger (S18 rule). companyId is null for
 * platform-wide events. Tenant job history (C30) and platform administration (S18) both read here.
 */
export const auditLogs = table(
  'audit_logs',
  {
    id: pk(),
    seq: bigint({ mode: 'number' }).generatedAlwaysAsIdentity(),
    companyId: uuid(),
    actorUserId: uuid(),
    actorMembershipId: uuid(),
    actorType: text({ enum: AUDIT_ACTOR_TYPES }).notNull(),
    actorLabel: text(),
    /** Dotted key, e.g. "signature.signed", "communications.template_published". */
    action: text().notNull(),
    module: text({ enum: AUDIT_MODULES }),
    entityType: text().notNull(),
    entityId: text(),
    jobId: uuid(),
    /** Human-readable action label ("Verified webhook"). */
    summary: text(),
    /** Reference shown and linked in S18/C30 ("TX-3519", "Pack v2", "MSG-921"). */
    referenceDisplay: text(),
    result: text({ enum: AUDIT_RESULTS }),
    before: jsonb().$type<Record<string, unknown>>(),
    after: jsonb().$type<Record<string, unknown>>(),
    reason: text(),
    source: text({ enum: AUDIT_SOURCES }),
    correlationId: text(),
    requestId: text(),
    /** Grant that authorised a support actor's action (actorType 'support'; BRD p5, S20). */
    supportGrantId: uuid().references(() => supportGrants.id),
    deviceId: uuid(),
    ip: text(),
    userAgent: text(),
    /** Hash chain (sha256 of the previous row's hash and this row's canonical content), set by trigger. */
    prevHash: text(),
    hash: text(),
    createdAt: createdAt(),
  },
  (t) => [
    /** Chain order: seq is assigned under the chain lock by audit_logs_hash_chain (prev_hash = hash of seq - 1). */
    uniqueIndex('audit_logs_seq_uq').on(t.seq),
    index('audit_logs_company_idx').on(t.companyId, t.createdAt),
    /** S20 "what support accessed". */
    index('audit_logs_support_grant_idx')
      .on(t.supportGrantId)
      .where(sql`${t.supportGrantId} is not null`),
    index('audit_logs_job_idx').on(t.jobId, t.createdAt),
    index('audit_logs_entity_idx').on(t.entityType, t.entityId),
    index('audit_logs_created_idx').on(t.createdAt),
    index('audit_logs_module_idx').on(t.module, t.createdAt),
    index('audit_logs_actor_idx').on(t.actorUserId, t.createdAt),
    index('audit_logs_correlation_idx')
      .on(t.correlationId)
      .where(sql`${t.correlationId} is not null`),
    index('audit_logs_reference_idx')
      .on(t.referenceDisplay)
      .where(sql`${t.referenceDisplay} is not null`),
    check('audit_logs_hash_ck', sql`(${t.hash} is null or ${t.hash} ~ ${SHA256_HEX}) and (${t.prevHash} is null or ${t.prevHash} ~ ${SHA256_HEX})`),
  ],
);

// ------------------------------------------------------------------ outbox (BRD p13)

export const OUTBOX_STATUSES = ['pending', 'processing', 'done', 'failed'] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

/** Transactional outbox: work enqueued in the same transaction as the change that caused it (BRD p13). Platform scope reads; tenants may insert. */
export const outboxEvents = table(
  'outbox_events',
  {
    id: pk(),
    topic: text().notNull(),
    payload: jsonb().$type<Record<string, unknown>>().notNull(),
    companyId: uuid(),
    dedupeKey: text(),
    status: text({ enum: OUTBOX_STATUSES }).notNull().default('pending'),
    attempts: integer().notNull().default(0),
    maxAttempts: integer().notNull().default(8),
    availableAt: tstz().notNull().defaultNow(),
    lockedAt: tstz(),
    lockedBy: text(),
    lastError: text(),
    lastErrorAt: tstz(),
    /** Request that enqueued the event (trace across audit and deliveries). */
    correlationId: text(),
    createdAt: createdAt(),
    processedAt: tstz(),
    failedAt: tstz(),
  },
  (t) => [
    index('outbox_events_pending_idx').on(t.status, t.availableAt),
    index('outbox_events_topic_idx').on(t.topic, t.createdAt),
    uniqueIndex('outbox_events_dedupe_uq').on(t.dedupeKey).where(sql`${t.dedupeKey} is not null`),
    check('outbox_events_attempts_ck', sql`${t.attempts} >= 0 and ${t.maxAttempts} >= 1`),
  ],
);

// ------------------------------------------------------------------ file access log (BRD p5, p10, p13)

/** What was opened or downloaded (company-admin-2 file_access_log.object_type). */
export const FILE_RESOURCE_TYPES = [
  'evidence_original',
  'evidence_preview',
  'evidence_export',
  'document',
  'declaration',
  'signature',
  'signed_record',
  'report_export',
  'report_preview',
  'invoice',
  'data_export',
  'credential_file',
  'catalogue_import',
] as const;
export type FileResourceType = (typeof FILE_RESOURCE_TYPES)[number];

export const FILE_ACCESS_ACTIONS = ['view', 'download', 'signed_url', 'preview'] as const;
export const FILE_ACCESS_OUTCOMES = ['allowed', 'denied'] as const;

/**
 * Record of every evidence/file/export access, including support access and denied attempts
 * (BRD p5, p10 "log download", p13). Also the pack download log (ReportDownload). Append-only.
 */
export const fileAccessLog = table(
  'file_access_log',
  {
    id: pk(),
    companyId: uuid().references(() => companies.id),
    userId: uuid(),
    membershipId: uuid().references(() => memberships.id),
    actorType: text({ enum: ['user', 'support', 'signer', 'system'] }).notNull(),
    resourceType: text({ enum: FILE_RESOURCE_TYPES }).notNull(),
    resourceId: uuid().notNull(),
    jobId: uuid(),
    action: text({ enum: FILE_ACCESS_ACTIONS }).notNull(),
    outcome: text({ enum: FILE_ACCESS_OUTCOMES }).notNull().default('allowed'),
    /** Short purpose recorded with original-asset access (e.g. "review", "support"). */
    purpose: text(),
    supportGrantId: uuid().references(() => supportGrants.id),
    signingTokenId: uuid().references(() => signingTokens.id),
    deviceId: uuid().references(() => devices.id),
    signedUrlExpiresAt: tstz(),
    correlationId: text(),
    ip: text(),
    userAgent: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('file_access_log_support_grant_idx').on(t.supportGrantId)
      .where(sql`${t.supportGrantId} is not null`),
    index('file_access_log_company_idx').on(t.companyId, t.createdAt),
    index('file_access_log_resource_idx').on(t.resourceType, t.resourceId),
    index('file_access_log_job_idx')
      .on(t.jobId, t.createdAt)
      .where(sql`${t.jobId} is not null`),
    check('file_access_log_support_ck', sql`${t.actorType} <> 'support' or ${t.supportGrantId} is not null`),
  ],
);

// ------------------------------------------------------------------ asynchronous data exports (C30, C27, S18, S19, UI-11)

export const DATA_EXPORT_KINDS = [
  'activity',
  'operations_report',
  'installations_report',
  'audit_events',
  'notification_messages',
  'platform_report',
  'billing_invoices',
  'credit_ledger',
  /** C02 job list CSV above jobs.csvExportAsyncThreshold rows (202 { dataExportId }). */
  'jobs_list',
  /** Location data access log (C30, S18). */
  'location_access',
] as const;
export type DataExportKind = (typeof DATA_EXPORT_KINDS)[number];

export const DATA_EXPORT_STATUSES = ['queued', 'building', 'ready', 'failed', 'expired'] as const;
export type DataExportStatus = (typeof DATA_EXPORT_STATUSES)[number];

/**
 * CSV exports larger than the synchronous limit (C30: > 10,000 rows → 202 + notification with a signed
 * link; S18 up to 100,000 rows). Filters are stored as sent; the file is private and expires
 * (setting exports.ttlHours). companyId null = platform export. Exports are audited ("<entity>.exported").
 */
export const dataExports = table(
  'data_exports',
  {
    id: pk(),
    companyId: uuid().references(() => companies.id),
    kind: text({ enum: DATA_EXPORT_KINDS }).notNull(),
    /** Query filters exactly as requested (keys vary by kind). */
    filters: jsonb().$type<Record<string, string | number | boolean | string[] | null>>().notNull().default({}),
    status: text({ enum: DATA_EXPORT_STATUSES }).notNull().default('queued'),
    requestedBy: uuid().notNull(),
    /** Company membership of the requester; the worker rebuilds the session's permissions and scope from it. */
    membershipId: uuid().references(() => memberships.id),
    idempotencyKey: text(),
    attempts: integer().notNull().default(0),
    /** File name offered on download, e.g. "stc-jobs-2026-12-21.csv". */
    fileName: text(),
    rowCount: integer(),
    storageKey: text(),
    sha256: text(),
    byteSize: bigint({ mode: 'number' }),
    startedAt: tstz(),
    completedAt: tstz(),
    failedAt: tstz(),
    errorCode: text(),
    expiresAt: tstz(),
    downloadCount: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('data_exports_company_idx').on(t.companyId, t.createdAt),
    index('data_exports_requester_idx').on(t.requestedBy, t.createdAt),
    index('data_exports_pending_idx')
      .on(t.status, t.createdAt)
      .where(sql`${t.status} in ('queued', 'building')`),
    uniqueIndex('data_exports_idempotency_uq')
      .on(t.requestedBy, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check(
      'data_exports_ready_ck',
      sql`${t.status} <> 'ready' or (${t.storageKey} is not null and ${t.sha256} is not null and ${t.completedAt} is not null and ${t.expiresAt} is not null and ${t.rowCount} is not null)`,
    ),
    // Company exports always name the member they run for; platform exports have neither.
    check('data_exports_member_ck', sql`(${t.companyId} is null) = (${t.membershipId} is null)`),
    check('data_exports_failed_ck', sql`${t.status} <> 'failed' or (${t.failedAt} is not null and ${t.errorCode} is not null)`),
    check('data_exports_hash_ck', sql`${t.sha256} is null or ${t.sha256} ~ ${SHA256_HEX}`),
    check('data_exports_counts_ck', sql`${t.downloadCount} >= 0 and (${t.rowCount} is null or ${t.rowCount} >= 0) and (${t.byteSize} is null or ${t.byteSize} > 0) and ${t.attempts} >= 0`),
  ],
);

// ------------------------------------------------------------------ reminders sent (S17 rules, C28 policies)

/**
 * One row per reminder sent (task due, correction due or overdue, signature, document, plan expiry).
 * The unique key makes the scheduler safe to repeat and to run on several instances: the row is
 * inserted in the transaction that queues the message, and a conflict means it was already sent.
 * Append-only; no customer personal data.
 */
export const reminderDispatches = table(
  'reminder_dispatches',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    triggerKey: text()
      .notNull()
      .references(() => notificationRules.triggerKey),
    /** job_task, review_issue, signature_request, job, credential or company_subscription. */
    subjectType: text().notNull(),
    subjectId: uuid().notNull(),
    jobId: uuid().references(() => jobs.id),
    /** Staff recipient; null for a customer or a company-wide reminder. */
    recipientUserId: uuid().references(() => users.id),
    /**
     * What the reminder is about, so a changed due time starts again: "due:2026-12-21T03:00:00.000Z",
     * "expiry:2027-01-31:30".
     */
    occurrence: text().notNull(),
    /** 1 for the first reminder of an occurrence, then 2, 3… up to the rule's maxReminders. */
    sequenceNo: integer().notNull().default(1),
    sentAt: createdAt(),
  },
  (t) => [
    uniqueIndex('reminder_dispatches_once_uq').on(
      t.triggerKey,
      t.subjectType,
      t.subjectId,
      t.occurrence,
      t.sequenceNo,
      sql`coalesce(${t.recipientUserId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    ),
    index('reminder_dispatches_company_idx').on(t.companyId, t.sentAt),
    index('reminder_dispatches_subject_idx').on(t.subjectId, t.triggerKey, t.sentAt),
    check('reminder_dispatches_sequence_ck', sql`${t.sequenceNo} >= 1 and char_length(${t.occurrence}) between 1 and 200 and ${t.subjectType} ~ '^[a-z][a-z_]*$'`),
  ],
);

// ------------------------------------------------------------------ malware scanning (BRD p13 "scan documents")

export const SCANNED_SOURCE_TYPES = ['job_document', 'credential_upload'] as const;
export type ScannedSourceType = (typeof SCANNED_SOURCE_TYPES)[number];
/** builtin = content checks only (no engine configured); clamd = ClamAV daemon protocol. */
export const SCAN_ENGINES = ['builtin', 'clamd'] as const;
export type ScanEngine = (typeof SCAN_ENGINES)[number];
/** unavailable = a configured engine did not answer; the file stays blocked (fail closed). */
export const SCAN_VERDICTS = ['clean', 'infected', 'unavailable'] as const;
export type ScanVerdict = (typeof SCAN_VERDICTS)[number];
export const SCAN_TRIGGERS = ['upload', 'rescan', 'retry'] as const;

/** Every scan of an uploaded file with the engine that gave the verdict. Append-only. */
export const fileScans = table(
  'file_scans',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    sourceType: text({ enum: SCANNED_SOURCE_TYPES }).notNull(),
    /** job_documents.id or upload_sessions.id. */
    sourceId: uuid().notNull(),
    sha256: text().notNull(),
    engine: text({ enum: SCAN_ENGINES }).notNull(),
    /** Engine and signature database version as reported. */
    engineVersion: text(),
    verdict: text({ enum: SCAN_VERDICTS }).notNull(),
    /** Signature name, or a redacted reason. */
    detail: text(),
    trigger: text({ enum: SCAN_TRIGGERS }).notNull().default('upload'),
    requestedBy: uuid(),
    durationMs: integer(),
    createdAt: createdAt(),
  },
  (t) => [
    index('file_scans_source_idx').on(t.sourceType, t.sourceId, t.createdAt),
    index('file_scans_company_idx').on(t.companyId, t.createdAt),
    index('file_scans_verdict_idx').on(t.verdict, t.createdAt),
    check('file_scans_hash_ck', sql`${t.sha256} ~ ${SHA256_HEX}`),
    check('file_scans_detail_ck', sql`(${t.detail} is null or char_length(${t.detail}) <= 500) and (${t.durationMs} is null or ${t.durationMs} >= 0)`),
  ],
);

export const QUARANTINE_STATUSES = ['quarantined', 'released', 'deleted'] as const;
export type QuarantineStatus = (typeof QUARANTINE_STATUSES)[number];

/**
 * Files moved out of reach after an infected verdict. The object lives under a quarantine key that no
 * download route signs. It is released only by a later clean scan, or deleted by a person with a reason.
 */
export const quarantinedFiles = table(
  'quarantined_files',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    sourceType: text({ enum: SCANNED_SOURCE_TYPES }).notNull(),
    sourceId: uuid().notNull(),
    jobId: uuid().references(() => jobs.id),
    fileName: text().notNull(),
    byteSize: bigint({ mode: 'number' }).notNull(),
    sha256: text().notNull(),
    originalKey: text().notNull(),
    quarantineKey: text().notNull(),
    /** Scan that caused the quarantine. */
    scanId: uuid()
      .notNull()
      .references(() => fileScans.id),
    signatureName: text(),
    status: text({ enum: QUARANTINE_STATUSES }).notNull().default('quarantined'),
    quarantinedAt: createdAt(),
    /** Clean scan that released the file. */
    releaseScanId: uuid().references(() => fileScans.id),
    resolvedBy: uuid(),
    resolvedAt: tstz(),
    resolutionNote: text(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('quarantined_files_open_uq')
      .on(t.sourceType, t.sourceId)
      .where(sql`${t.status} = 'quarantined'`),
    index('quarantined_files_company_idx').on(t.companyId, t.status, t.quarantinedAt),
    check('quarantined_files_hash_ck', sql`${t.sha256} ~ ${SHA256_HEX} and ${t.byteSize} > 0 and ${t.originalKey} <> ${t.quarantineKey}`),
    check(
      'quarantined_files_resolution_ck',
      sql`(${t.status} = 'quarantined') = (${t.resolvedAt} is null) and (${t.status} <> 'released' or ${t.releaseScanId} is not null) and (${t.status} <> 'deleted' or (${t.resolvedBy} is not null and char_length(btrim(${t.resolutionNote})) >= 3))`,
    ),
  ],
);

// ------------------------------------------------------------------ provider health checks (UI-12, readiness)

/**
 * One row per provider check, scheduled (integrations.healthCheckMinutes) or manual. The error rate over
 * integrations.degradedWindowMinutes gives "Degraded", consecutive failures give "Outage". Platform only;
 * old rows are purged by the check itself.
 */
export const integrationHealthChecks = table(
  'integration_health_checks',
  {
    id: pk(),
    kind: text({ enum: INTEGRATION_KINDS }).notNull(),
    provider: text().notNull(),
    ok: boolean().notNull(),
    latencyMs: integer(),
    errorCode: text(),
    /** Redacted; never a credential, address or token. */
    message: text(),
    trigger: text({ enum: ['schedule', 'manual'] }).notNull().default('schedule'),
    checkedBy: uuid(),
    checkedAt: createdAt(),
  },
  (t) => [
    index('integration_health_checks_kind_idx').on(t.kind, t.checkedAt),
    check('integration_health_checks_values_ck', sql`(${t.latencyMs} is null or ${t.latencyMs} >= 0) and (${t.ok} or ${t.errorCode} is not null) and (${t.message} is null or char_length(${t.message}) <= 500)`),
  ],
);

// ------------------------------------------------------------------ reference counters and scheduled runs

/**
 * Platform reference counters (e.g. TX-, INV-, SUP-, MSG-, Q- numbering). Per-tenant sequences
 * (AUD-, HOLD-, REQ-) namespace the name with the company id ("issue.aud:{companyId}"). Platform-wide;
 * incremented inside the caller's transaction so references stay gap-free.
 */
export const referenceCounters = table(
  'reference_counters',
  {
    name: text().primaryKey(),
    prefix: text().notNull(),
    nextValue: integer().notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check('reference_counters_value_ck', sql`${t.nextValue} >= 1`)],
);

export const JOB_RUN_STATUSES = ['running', 'succeeded', 'failed'] as const;
export const JOB_RUN_TRIGGERS = ['schedule', 'manual', 'startup'] as const;

/**
 * Scheduled maintenance job runs (reconciliation, expiry sweeps, health checks, reminders, purges),
 * for operations visibility (BRD p13). Platform-only.
 */
export const jobRuns = table(
  'job_runs',
  {
    id: pk(),
    name: text().notNull(),
    status: text({ enum: JOB_RUN_STATUSES }).notNull(),
    trigger: text({ enum: JOB_RUN_TRIGGERS }).notNull().default('schedule'),
    triggeredBy: uuid(),
    /** Worker instance that ran it. */
    workerId: text(),
    /** Slot the run covers (e.g. 02:00 reconciliation day). */
    scheduledFor: tstz(),
    itemsProcessed: integer().notNull().default(0),
    itemsFailed: integer().notNull().default(0),
    startedAt: createdAt(),
    finishedAt: tstz(),
    /** Counts by outcome, e.g. { expired: 3, notified: 2 }. */
    summary: jsonb().$type<Record<string, unknown>>(),
    error: text(),
  },
  (t) => [
    index('job_runs_name_idx').on(t.name, t.startedAt),
    index('job_runs_status_idx')
      .on(t.status, t.startedAt)
      .where(sql`${t.status} <> 'succeeded'`),
    check('job_runs_counts_ck', sql`${t.itemsProcessed} >= 0 and ${t.itemsFailed} >= 0`),
    check('job_runs_finished_ck', sql`(${t.status} = 'running') = (${t.finishedAt} is null) and (${t.status} <> 'failed' or ${t.error} is not null)`),
  ],
);

// ------------------------------------------------------------------ location data access log (BRD p14; C30, S18)

/** What an API response disclosed about a location (BRD p14 "every access to location data"). */
export const LOCATION_DATA_KINDS = ['coordinates', 'map', 'distance'] as const;
export type LocationDataKind = (typeof LOCATION_DATA_KINDS)[number];

/** Record whose location data was read (C14, C39, M08 detail reads; support views under a grant). */
export const LOCATION_SUBJECT_TYPES = [
  'job',
  'site',
  'site_pin_history',
  'evidence_asset',
  'capture_event',
  'field_check_in',
  'site_review_request',
  'job_visit',
  /** Professional signatures may carry the device fix at signing. */
  'signature',
] as const;
export type LocationSubjectType = (typeof LOCATION_SUBJECT_TYPES)[number];

/**
 * Every read of location data (coordinates, map tiles centred on a site, computed distances), written by
 * the API in the same transaction that returns the data (BRD p14). One row per response: list reads carry
 * a null subjectId and the number of items disclosed. Shown in C30 (the tenant's own rows) and S18
 * (platform scope). Tenant RLS, append-only; support reads name their grant.
 */
export const locationAccessLog = table(
  'location_access_log',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    actorType: text({ enum: ['user', 'support', 'signer', 'system'] }).notNull(),
    userId: uuid().references(() => users.id),
    membershipId: uuid().references(() => memberships.id),
    deviceId: uuid().references(() => devices.id),
    supportGrantId: uuid().references(() => supportGrants.id),
    jobId: uuid().references(() => jobs.id),
    subjectType: text({ enum: LOCATION_SUBJECT_TYPES }).notNull(),
    /** The record read; null for a list response. */
    subjectId: uuid(),
    /** Records whose location the response disclosed (1 for a detail read). */
    itemCount: integer().notNull().default(1),
    dataKinds: text().array().notNull(),
    /** Why the data was read, e.g. "evidence_review", "field_navigation", "support" (≤ 120 characters). */
    purpose: text().notNull(),
    source: text({ enum: AUDIT_SOURCES }),
    /** Route template that returned the data, e.g. "GET /jobs/:jobId/evidence/:assetId". */
    endpoint: text(),
    correlationId: text(),
    ip: text(),
    userAgent: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('location_access_log_company_idx').on(t.companyId, t.createdAt),
    index('location_access_log_job_idx')
      .on(t.jobId, t.createdAt)
      .where(sql`${t.jobId} is not null`),
    index('location_access_log_subject_idx')
      .on(t.subjectType, t.subjectId)
      .where(sql`${t.subjectId} is not null`),
    index('location_access_log_support_grant_idx')
      .on(t.supportGrantId)
      .where(sql`${t.supportGrantId} is not null`),
    index('location_access_log_user_idx').on(t.userId, t.createdAt),
    check(
      'location_access_log_kinds_ck',
      sql`cardinality(${t.dataKinds}) >= 1 and ${t.dataKinds} <@ array[${sql.raw(LOCATION_DATA_KINDS.map((k) => `'${k}'`).join(', '))}]::text[]`,
    ),
    check('location_access_log_count_ck', sql`${t.itemCount} >= 0 and (${t.subjectId} is null or ${t.itemCount} = 1)`),
    check('location_access_log_purpose_ck', sql`char_length(${t.purpose}) between 1 and 120`),
    check('location_access_log_support_ck', sql`${t.actorType} <> 'support' or ${t.supportGrantId} is not null`),
    check('location_access_log_user_ck', sql`${t.actorType} not in ('user', 'support') or ${t.userId} is not null`),
  ],
);

// ------------------------------------------------------------------ release readiness register (BRD p2, p8, p9, p12, p17, p18)

/** What is being approved (BRD p2 release gate, p18 decisions and "evidence of agreement" rows). */
export const READINESS_ITEM_KINDS = [
  'checklist_version',
  'task_matrix',
  'stc_rule_version',
  'calculation_tests',
  'terms_of_use',
  'evidence_pack',
  'billing_trigger',
  'pricing_table',
  'tax_policy',
  'invoice_issuer',
  'minimum_charge',
  'refund_policy',
  'credit_policy',
  'payment_gateway',
  'sandbox_reconciliation',
  'location_tolerances',
  'battery_evidence',
  'exception_list',
  'work_classification',
  'product_data_licence',
  'pilot_baseline',
  'service_area',
  'client_signoff',
  'other',
] as const;
export type ReadinessItemKind = (typeof READINESS_ITEM_KINDS)[number];

/**
 * Production feature an approved item unlocks (BRD p18 "each listed decision is resolved before the
 * matching production feature is configured"). Which gates are enforced is the platform setting
 * readiness.enforcedGates.
 */
export const READINESS_GATES = [
  'live_use',
  'live_payments',
  'first_company_activation',
  'rule_publication',
  'template_publication',
  'terms_publication',
  'tax_policy',
  'billing_trigger_alternatives',
  'service_area_blocking',
  'real_product_selection',
] as const;
export type ReadinessGate = (typeof READINESS_GATES)[number];

/** Whose agreement the BRD asks for (p2 business owner and compliance adviser; p18 Finance, Operations, compliance lead …). */
export const READINESS_APPROVER_ROLES = [
  'business_owner',
  'business_lead',
  'compliance_adviser',
  'compliance_lead',
  'finance',
  'operations',
  'scheme_specialist',
  'privacy_it',
] as const;
export type ReadinessApproverRole = (typeof READINESS_APPROVER_ROLES)[number];

/**
 * draft → pending_approval (submitted; content frozen) → approved | returned ("review again": editable,
 * resubmitted as a new round) ; draft/returned/pending → withdrawn ; approved → revoked (with a reason,
 * e.g. the approved version was replaced). Withdrawn and revoked are final.
 */
export const READINESS_ITEM_STATUSES = ['draft', 'pending_approval', 'approved', 'returned', 'withdrawn', 'revoked'] as const;
export type ReadinessItemStatus = (typeof READINESS_ITEM_STATUSES)[number];

/** BRD p18 client sign-off: approve, approve with changes, or review again. */
export const READINESS_DECISIONS = ['approved', 'approved_with_changes', 'review_again'] as const;
export type ReadinessDecision = (typeof READINESS_DECISIONS)[number];

/**
 * Release readiness register (BRD p2 "approve the checklist, calculation tests, terms of use and evidence
 * pack ... and record that approval"; p18 decisions and evidence of agreement; S21 panel). Each item names
 * what is approved (kind, linked record and its version, the named document and design version), whose
 * approval is needed and the gate it unlocks. Decisions are recorded in release_readiness_decisions by a
 * platform user other than the requester. Platform-only, never deleted.
 */
export const releaseReadinessItems = table(
  'release_readiness_items',
  {
    id: pk(),
    /** RR-### from ReferenceService ("readiness", prefix RR). */
    reference: text().notNull(),
    kind: text({ enum: READINESS_ITEM_KINDS }).notNull(),
    /** ≤ 160 characters, e.g. "PVB checklist v5 battery evidence". */
    title: text().notNull(),
    /** ≤ 2,000 characters. */
    description: text(),
    /** Production feature this approval unlocks; null for evidence-only items. */
    gate: text({ enum: READINESS_GATES }),
    /** Linked record (template_version, stc_rule_version, stc_rule_test_run, terms_document, plan_version, payment, report_export, product_data_licence, pilot_measure_baseline, platform_setting …). */
    subjectType: text(),
    /** Id of the linked record; platform settings use subjectKey instead. */
    subjectId: uuid(),
    /** Natural key of a linked record without a uuid, e.g. the setting key "billing.taxPolicy". */
    subjectKey: text(),
    /** Version shown with the item, e.g. "PVB v5", "TX-3519", "Terms of use v2". */
    subjectLabel: text(),
    /** Named document and design version the approval refers to (BRD p18-02), e.g. "Task_matrix.csv v1.2". */
    documentReference: text(),
    requiredApproverRole: text({ enum: READINESS_APPROVER_ROLES }).notNull(),
    status: text({ enum: READINESS_ITEM_STATUSES }).notNull().default('draft'),
    /** Incremented on each submission; a decision belongs to one round. */
    submissionNo: integer().notNull().default(0),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    /** Who submitted the current round; never the person who records the decision. */
    requestedBy: uuid().references(() => users.id),
    requestedAt: tstz(),
    /** Decision that approved the item (current round). */
    approvalDecisionId: uuid().references((): AnyPgColumn => releaseReadinessDecisions.id),
    approvedAt: tstz(),
    withdrawnBy: uuid(),
    withdrawnAt: tstz(),
    revokedBy: uuid(),
    revokedAt: tstz(),
    revokedReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('release_readiness_items_reference_uq').on(t.reference),
    index('release_readiness_items_gate_idx')
      .on(t.gate, t.status)
      .where(sql`${t.gate} is not null`),
    index('release_readiness_items_subject_idx')
      .on(t.subjectType, t.subjectId)
      .where(sql`${t.subjectId} is not null`),
    index('release_readiness_items_status_idx').on(t.status, t.updatedAt),
    index('release_readiness_items_kind_idx').on(t.kind, t.status),
    check('release_readiness_items_reference_ck', sql`${t.reference} ~ '^[A-Z]{2,5}-[0-9]{1,8}$'`),
    check(
      'release_readiness_items_text_ck',
      sql`char_length(${t.title}) between 3 and 160 and (${t.description} is null or char_length(${t.description}) <= 2000) and (${t.documentReference} is null or char_length(${t.documentReference}) <= 300) and (${t.subjectLabel} is null or char_length(${t.subjectLabel}) <= 120)`,
    ),
    check('release_readiness_items_subject_ck', sql`(${t.subjectId} is null and ${t.subjectKey} is null) or ${t.subjectType} is not null`),
    check(
      'release_readiness_items_state_ck',
      sql`${t.submissionNo} >= 0
        and (${t.status} = 'draft' or ${t.status} = 'withdrawn' or (${t.submissionNo} >= 1 and ${t.requestedBy} is not null and ${t.requestedAt} is not null))
        and (${t.status} <> 'approved' or (${t.approvalDecisionId} is not null and ${t.approvedAt} is not null))
        and (${t.status} <> 'withdrawn' or (${t.withdrawnAt} is not null and ${t.withdrawnBy} is not null))
        and (${t.status} <> 'revoked' or (${t.revokedAt} is not null and ${t.revokedBy} is not null and ${t.revokedReason} is not null and ${t.approvedAt} is not null))`,
    ),
  ],
);

/**
 * Decisions on readiness items, one per submission round (BRD p18-46: decision, name and role, date and
 * comments; BRD p18-02: against a named document version). decidedBy is the platform user who records the
 * decision (holds platform.readiness.approve, never the requester); approverName and approverRole name the
 * person whose agreement it records (e.g. the business owner). Approvals need an evidence reference
 * (signed minutes, email or document version). Platform-only, append-only.
 */
export const releaseReadinessDecisions = table(
  'release_readiness_decisions',
  {
    id: pk(),
    itemId: uuid()
      .notNull()
      .references(() => releaseReadinessItems.id),
    submissionNo: integer().notNull(),
    decision: text({ enum: READINESS_DECISIONS }).notNull(),
    /** Requester of the decided round (copied; must differ from decidedBy). */
    requestedBy: uuid()
      .notNull()
      .references(() => users.id),
    decidedBy: uuid()
      .notNull()
      .references(() => users.id),
    approverName: text().notNull(),
    approverRole: text({ enum: READINESS_APPROVER_ROLES }).notNull(),
    /** Where the agreement is evidenced (≤ 500 characters). Required for approvals. */
    evidenceReference: text(),
    /** Required for "approved with changes" and "review again" (≤ 2,000 characters). */
    comment: text(),
    decidedAt: tstz().notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('release_readiness_decisions_round_uq').on(t.itemId, t.submissionNo),
    index('release_readiness_decisions_decider_idx').on(t.decidedBy, t.decidedAt),
    check('release_readiness_decisions_second_person_ck', sql`${t.decidedBy} <> ${t.requestedBy}`),
    check('release_readiness_decisions_round_ck', sql`${t.submissionNo} >= 1`),
    check(
      'release_readiness_decisions_content_ck',
      sql`char_length(${t.approverName}) between 2 and 120
        and (${t.decision} = 'review_again' or (${t.evidenceReference} is not null and char_length(${t.evidenceReference}) between 3 and 500))
        and (${t.decision} = 'approved' or ${t.comment} is not null)
        and (${t.comment} is null or char_length(${t.comment}) <= 2000)`,
    ),
  ],
);

// ------------------------------------------------------------------ terms of use (BRD p2 "approved terms of use ... accepted by users")

export const TERMS_DOCUMENT_KINDS = ['terms_of_use', 'privacy_notice'] as const;
export type TermsDocumentKind = (typeof TERMS_DOCUMENT_KINDS)[number];

/**
 * Who must accept the document; "all" applies to every user surface. customers: the privacy (collection)
 * notice shown to customers on the signing page (BRD p14-45); never accepted by users, its version is
 * recorded on the customer's signature (signatures.privacy_notice_id). Only for kind privacy_notice.
 */
export const TERMS_AUDIENCES = ['all', 'platform_staff', 'company_users', 'field_users', 'customers'] as const;
export type TermsAudience = (typeof TERMS_AUDIENCES)[number];

/** draft → published (needs an approved readiness item of kind terms_of_use) → superseded by the next version; retired when withdrawn. */
export const TERMS_DOCUMENT_STATUSES = ['draft', 'published', 'superseded', 'retired'] as const;
export type TermsDocumentStatus = (typeof TERMS_DOCUMENT_STATUSES)[number];

/**
 * Versioned, platform-managed terms of use (BRD p2). One draft and one published version per kind and
 * audience; publishing supersedes the previous version, and sign-in, web activation and field activation
 * (M32) block until the user has accepted the published version when requiresReacceptance is set. Text
 * and hash are frozen once published (trigger terms_documents_immutable). Master data: every session reads
 * published, superseded and retired versions; drafts stay in platform scope.
 */
export const termsDocuments = table(
  'terms_documents',
  {
    id: pk(),
    kind: text({ enum: TERMS_DOCUMENT_KINDS }).notNull().default('terms_of_use'),
    audience: text({ enum: TERMS_AUDIENCES }).notNull().default('all'),
    versionNo: integer().notNull(),
    status: text({ enum: TERMS_DOCUMENT_STATUSES }).notNull().default('draft'),
    /** ≤ 160 characters. */
    title: text().notNull(),
    /** Document text (Markdown, ≤ 100,000 characters). */
    body: text().notNull(),
    /** sha256 (lower-case hex) of the body, fixed at publication; acceptances record the hash they saw. */
    bodySha256: text(),
    /** Required to publish (≤ 500 characters). */
    changeNote: text(),
    basedOnVersionId: uuid().references((): AnyPgColumn => termsDocuments.id),
    /** Users who accepted an earlier version must accept this one (false only for corrections that change nothing material). */
    requiresReacceptance: boolean().notNull().default(true),
    /** Acceptance is required from this instant (set at publication; may be in the future). */
    effectiveFrom: tstz(),
    createdBy: uuid()
      .notNull()
      .references(() => users.id),
    publishedBy: uuid().references(() => users.id),
    publishedAt: tstz(),
    supersededAt: tstz(),
    retiredBy: uuid(),
    retiredAt: tstz(),
    retiredReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('terms_documents_no_uq').on(t.kind, t.audience, t.versionNo),
    uniqueIndex('terms_documents_one_published_uq')
      .on(t.kind, t.audience)
      .where(sql`${t.status} = 'published'`),
    uniqueIndex('terms_documents_one_draft_uq')
      .on(t.kind, t.audience)
      .where(sql`${t.status} = 'draft'`),
    check(
      'terms_documents_text_ck',
      sql`${t.versionNo} >= 1 and char_length(${t.title}) between 2 and 160 and char_length(${t.body}) between 1 and 100000 and (${t.changeNote} is null or char_length(${t.changeNote}) <= 500)`,
    ),
    check('terms_documents_hash_ck', sql`${t.bodySha256} is null or ${t.bodySha256} ~ ${SHA256_HEX}`),
    check(
      'terms_documents_published_ck',
      sql`${t.status} = 'draft' or (${t.status} = 'retired' and ${t.publishedAt} is null) or (${t.publishedAt} is not null and ${t.publishedBy} is not null and ${t.bodySha256} is not null and ${t.changeNote} is not null and ${t.effectiveFrom} is not null)`,
    ),
    check('terms_documents_superseded_ck', sql`${t.status} <> 'superseded' or ${t.supersededAt} is not null`),
    check('terms_documents_retired_ck', sql`${t.status} <> 'retired' or (${t.retiredAt} is not null and ${t.retiredReason} is not null)`),
    check('terms_documents_customer_audience_ck', sql`${t.audience} <> 'customers' or ${t.kind} = 'privacy_notice'`),
  ],
);

export const TERMS_ACCEPTANCE_SURFACES = ['platform', 'company', 'field'] as const;
export type TermsAcceptanceSurface = (typeof TERMS_ACCEPTANCE_SURFACES)[number];

/**
 * A user's acceptance of one terms version (BRD p2): user, version, document hash, time and context.
 * Platform staff accept with no company; company and field users record the company and membership they
 * signed in to. One row per user and version; append-only. Nullable tenant RLS with the owner column, so
 * a user reads their own acceptances in any scope and the company reads its members' rows.
 */
export const termsAcceptances = table(
  'terms_acceptances',
  {
    id: pk(),
    termsDocumentId: uuid()
      .notNull()
      .references(() => termsDocuments.id),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    /** Company the user was signed in to; null for platform staff. */
    companyId: uuid().references(() => companies.id),
    membershipId: uuid().references(() => memberships.id),
    deviceId: uuid().references(() => devices.id),
    surface: text({ enum: TERMS_ACCEPTANCE_SURFACES }).notNull(),
    /** Hash of the text the user accepted (terms_documents.body_sha256). */
    bodySha256: text().notNull(),
    /** Device time of the acceptance (field app, possibly offline). */
    clientRecordedAt: tstz(),
    /** Client idempotency key for offline replay. */
    clientRequestId: text(),
    ip: text(),
    userAgent: text(),
    acceptedAt: createdAt(),
  },
  (t) => [
    uniqueIndex('terms_acceptances_user_document_uq').on(t.userId, t.termsDocumentId),
    uniqueIndex('terms_acceptances_client_request_uq')
      .on(t.userId, t.clientRequestId)
      .where(sql`${t.clientRequestId} is not null`),
    index('terms_acceptances_document_idx').on(t.termsDocumentId, t.acceptedAt),
    index('terms_acceptances_company_idx')
      .on(t.companyId, t.acceptedAt)
      .where(sql`${t.companyId} is not null`),
    check('terms_acceptances_hash_ck', sql`${t.bodySha256} ~ ${SHA256_HEX}`),
    check(
      'terms_acceptances_context_ck',
      sql`(${t.surface} = 'platform' and ${t.companyId} is null and ${t.membershipId} is null) or (${t.surface} <> 'platform' and ${t.companyId} is not null and ${t.membershipId} is not null)`,
    ),
  ],
);

// ------------------------------------------------------------------ pilot measure baselines (BRD p2 "establish a baseline"; S19, C27)

/** BRD p2 pilot measures. */
export const PILOT_MEASURES = [
  'first_pass_approval_rate',
  'incomplete_serial_sets_per_job',
  'returns_by_reason',
  'median_assignment_to_export_hours',
  'upload_retries',
  'paid_units',
  'duplicate_charges',
] as const;
export type PilotMeasure = (typeof PILOT_MEASURES)[number];

export const PILOT_MEASURE_UNITS = ['percent', 'ratio', 'count', 'per_job', 'hours', 'units'] as const;
export type PilotMeasureUnit = (typeof PILOT_MEASURE_UNITS)[number];

/** proposed → approved (by Operations, a second person) | rejected ; approved → superseded by a later baseline. */
export const PILOT_BASELINE_STATUSES = ['proposed', 'approved', 'rejected', 'superseded'] as const;
export type PilotBaselineStatus = (typeof PILOT_BASELINE_STATUSES)[number];

/**
 * Baseline value of a pilot measure over a baseline period, platform-wide (companyId null) or for one
 * company, optionally per dimension (e.g. the return reason for returns_by_reason). S19 and C27 show the
 * approved baseline beside current values. Recorded by platform staff and approved by a different person;
 * values are frozen once decided. Tenant-read RLS: the company reads its own rows, platform scope writes.
 */
export const pilotMeasureBaselines = table(
  'pilot_measure_baselines',
  {
    id: pk(),
    measure: text({ enum: PILOT_MEASURES }).notNull(),
    /** Breakdown value, e.g. a return reason code (≤ 80 characters); null = the whole measure. */
    dimension: text(),
    /** Null = platform-wide baseline. */
    companyId: uuid().references(() => companies.id),
    periodStart: date().notNull(),
    periodEnd: date().notNull(),
    value: numeric({ precision: 14, scale: 4 }).notNull(),
    unit: text({ enum: PILOT_MEASURE_UNITS }).notNull(),
    /** Number of jobs, submissions or payments the value is based on. */
    sampleSize: integer(),
    /** How the value was measured (report, query or manual count; ≤ 500 characters). */
    source: text().notNull(),
    note: text(),
    status: text({ enum: PILOT_BASELINE_STATUSES }).notNull().default('proposed'),
    recordedBy: uuid()
      .notNull()
      .references(() => users.id),
    decidedBy: uuid().references(() => users.id),
    decidedAt: tstz(),
    /** Required to reject (≤ 500 characters). */
    decisionNote: text(),
    supersededById: uuid().references((): AnyPgColumn => pilotMeasureBaselines.id),
    supersededAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('pilot_measure_baselines_one_approved_uq')
      .on(t.measure, sql`coalesce(${t.dimension}, '')`, sql`coalesce(${t.companyId}, '00000000-0000-0000-0000-000000000000'::uuid)`)
      .where(sql`${t.status} = 'approved'`),
    index('pilot_measure_baselines_company_idx').on(t.companyId, t.measure),
    index('pilot_measure_baselines_status_idx').on(t.status, t.createdAt),
    check('pilot_measure_baselines_period_ck', sql`${t.periodEnd} >= ${t.periodStart}`),
    check(
      'pilot_measure_baselines_values_ck',
      sql`${t.value} >= 0 and (${t.sampleSize} is null or ${t.sampleSize} >= 0) and char_length(${t.source}) between 3 and 500 and (${t.note} is null or char_length(${t.note}) <= 500) and (${t.dimension} is null or char_length(${t.dimension}) between 1 and 80) and (${t.decisionNote} is null or char_length(${t.decisionNote}) <= 500)`,
    ),
    check('pilot_measure_baselines_second_person_ck', sql`${t.decidedBy} is null or ${t.decidedBy} <> ${t.recordedBy}`),
    check(
      'pilot_measure_baselines_decision_ck',
      sql`(${t.status} = 'proposed' or (${t.decidedBy} is not null and ${t.decidedAt} is not null)) and (${t.status} <> 'rejected' or ${t.decisionNote} is not null) and (${t.status} <> 'superseded' or ${t.supersededAt} is not null)`,
    ),
  ],
);
