/**
 * Platform settings registry (S21 and every module's configurable thresholds).
 *
 * One typed definition per platform_settings key: the default seeded into new
 * databases, its value type, category, unit and editing rules. Services read the
 * stored value (`PlatformSettingsService` / `settingDefault()` as the fallback)
 * instead of hardcoding thresholds, so operators can tune them without a release.
 *
 * Several domains proposed the same concept under different names; the registry
 * keeps one key per concept (dotted camelCase, enforced by platform_settings_key_ck):
 *   session_timeout_minutes / security.sessionTimeoutMinutes -> security.sessionIdleMinutes
 *   auth.lockout*                                            -> security.lockout*
 *   password.minLength / password.min_length                 -> security.passwordMinLength
 *   invitation.ttlHours / invitation.codeAttempts            -> security.invitationTtlHours / security.invitationCodeAttempts
 *   support.accessMaxMinutes / support_access_max_minutes    -> support.maxDurationMinutes
 *   companies.expiringThresholdDays                          -> companies.expiringStatusDays
 *   field.offline_session_max_hours                          -> field.offlineSessionMaxHours
 *   defaultSiteRadiusM / defaultGpsAccuracyLimitM / defaultMaxFixAgeSeconds
 *                                                            -> field.siteRadiusM / field.accuracyLimitM / field.maxFixAgeSeconds
 *   jobRoleCredentialRequirements                            -> team.jobRoleCredentialRequirements
 *   stcRuleRequiredReviewers                                 -> stcRules.requiredReviewers
 *   catalogueExpiringDays / catalogueImportMax*              -> catalogue.expiringDays / catalogue.importMax*
 *   privacy.locationNoticeVersion                            -> field.locationNoticeVersion
 *   integrations.healthCheck (object)                        -> integrations.healthCheckMinutes + 3 scalar keys
 *
 * Values marked "proposed" in the descriptions are pilot defaults awaiting client
 * confirmation (BRD p2); none of them is a regulatory formula or price.
 */
import { sql } from 'drizzle-orm';
import type { JobRoleCredentialRequirements } from '../../schema/identity';
import { platformSettings, type SettingCategory, type SettingValueType } from '../../schema/platform';
import type { Tx } from '../../db.types';

export interface PlatformSettingDef<T = unknown> {
  key: string;
  category: SettingCategory;
  valueType: SettingValueType;
  /** Seeded value; null only when `nullable` (means "not configured yet"). */
  default: T;
  description: string;
  /** Unit shown next to numeric values. */
  unit?: 'seconds' | 'minutes' | 'hours' | 'days' | 'months' | 'metres' | 'bytes' | 'MB' | 'percent' | 'cents' | 'basis points' | 'rows' | 'attempts' | 'jobs';
  /** JSON null is a valid value (feature or policy not configured yet). */
  nullable?: boolean;
  /** Pilot restriction: the API refuses changes (BRD p2). */
  locked?: boolean;
  /** Changing the value needs step-up authentication (S21). */
  requiresStepUp?: boolean;
  /** Inclusive numeric bounds checked by the settings API. */
  min?: number;
  max?: number;
  /** Closed list of allowed values (string or integer settings). */
  allowed?: readonly (string | number)[];
}

const def = <K extends string, T>(d: PlatformSettingDef<T> & { key: K }): PlatformSettingDef<T> & { key: K } => d;

const jobRoleCredentialRequirements: JobRoleCredentialRequirements = {
  installer: { types: ['cec_installer'], scopesByJobType: { PV: ['pv', 'pv_battery'], PVB: ['pv_battery'] } },
  designer: { types: ['cec_designer'] },
  electrician: { types: ['electrical_licence'], stateMustMatchSite: true },
  technician: { types: [] },
};

export const PLATFORM_SETTINGS = [
  // ---------------------------------------------------------------- localisation (S21)
  def({ key: 'platform.displayName', category: 'localisation', valueType: 'string', default: 'Solara', description: 'Display name used in emails, sign-in and PDF packs (2–40 characters).' }),
  def({ key: 'platform.market', category: 'localisation', valueType: 'string', default: 'AU', locked: true, allowed: ['AU'], description: 'Market. Australia only in the pilot.' }),
  def({ key: 'platform.timezone', category: 'localisation', valueType: 'string', default: 'Australia/Melbourne', description: 'Platform reporting time zone (Australia/* IANA zone).' }),
  def({ key: 'platform.currency', category: 'localisation', valueType: 'string', default: 'AUD', locked: true, allowed: ['AUD'], description: 'Currency. AUD only.' }),
  def({ key: 'platform.dateFormat', category: 'localisation', valueType: 'string', default: 'DD/MM/YYYY', allowed: ['DD/MM/YYYY', 'D MMM YYYY'], description: 'Default date format for exports and PDFs.' }),
  def({ key: 'platform.language', category: 'localisation', valueType: 'string', default: 'en-AU', locked: true, allowed: ['en-AU'], description: 'Language. Australian English only.' }),
  def({ key: 'platform.supportEmail', category: 'localisation', valueType: 'string', default: '', description: 'Address behind "Email the platform operator" (C29). Set by the operator; empty hides the link.' }),
  def({
    key: 'platform.restrictedModules',
    category: 'localisation',
    valueType: 'string_array',
    default: ['battery_only', 'hot_water', 'prc', 'external_trading'],
    locked: true,
    description: 'Modules disabled in the pilot (BRD p2), shown as the S21 restricted modules alert.',
  }),

  // ---------------------------------------------------------------- security and sign-in (auth contract, S01, S21)
  def({ key: 'security.adminMfaRequired', category: 'security', valueType: 'boolean', default: true, locked: true, description: 'MFA is required for every web portal user (cannot be turned off).' }),
  def({ key: 'security.adminMfaPhishingResistant', category: 'security', valueType: 'boolean', default: false, requiresStepUp: true, description: 'S21 "Required (phishing-resistant)": web portal users must use a passkey.' }),
  def({ key: 'security.smsMfaEnabled', category: 'security', valueType: 'boolean', default: false, requiresStepUp: true, description: 'Allow SMS as an MFA method.' }),
  def({ key: 'security.sessionIdleMinutes', category: 'security', valueType: 'integer', default: 30, unit: 'minutes', allowed: [15, 30, 60], requiresStepUp: true, description: 'Idle timeout of web portal sessions (S01, S21).' }),
  def({ key: 'security.sessionAbsoluteHours', category: 'security', valueType: 'integer', default: 12, unit: 'hours', min: 1, max: 24, requiresStepUp: true, description: 'Absolute lifetime of a web portal session regardless of activity (proposed).' }),
  def({ key: 'security.fieldSessionHours', category: 'security', valueType: 'integer', default: 12, unit: 'hours', min: 1, max: 72, description: 'Field app session length when "Remember me" is off (M01).' }),
  def({ key: 'security.stepUpMinutes', category: 'security', valueType: 'integer', default: 10, unit: 'minutes', min: 1, max: 30, requiresStepUp: true, description: 'How long a step-up verification stays valid (auth contract).' }),
  def({ key: 'security.lockoutAttempts', category: 'security', valueType: 'integer', default: 5, unit: 'attempts', min: 3, max: 20, description: 'Consecutive failed sign-ins before the account locks.' }),
  def({ key: 'security.lockoutMinutes', category: 'security', valueType: 'integer', default: 15, unit: 'minutes', min: 1, max: 1440, description: 'Lockout duration after the failure limit.' }),
  def({ key: 'security.signInAttemptsPerMinute', category: 'security', valueType: 'integer', default: 10, unit: 'attempts', min: 1, max: 1000, description: 'Credential endpoint requests per IP address per minute.' }),
  def({ key: 'security.invitationTtlHours', category: 'security', valueType: 'integer', default: 72, unit: 'hours', min: 1, max: 336, description: 'Company member invitation validity (C25, M32).' }),
  def({ key: 'security.primaryAdminInvitationTtlHours', category: 'security', valueType: 'integer', default: 168, unit: 'hours', min: 1, max: 336, description: 'Primary company administrator invitation validity (S22).' }),
  def({ key: 'security.platformInvitationTtlHours', category: 'security', valueType: 'integer', default: 168, unit: 'hours', min: 1, max: 336, description: 'Platform administrator invitation validity (UI-03).' }),
  def({ key: 'security.invitationResendsPerDay', category: 'security', valueType: 'integer', default: 5, min: 1, max: 50, description: 'Maximum invitation resends per member per day (C25).' }),
  def({ key: 'security.invitationCodeAttempts', category: 'security', valueType: 'integer', default: 5, unit: 'attempts', min: 1, max: 20, description: 'Wrong invitation codes before the invitation locks (M32).' }),
  def({ key: 'security.invitationAttemptsPerHour', category: 'security', valueType: 'integer', default: 10, unit: 'attempts', min: 1, max: 1000, description: 'Invitation look-ups and acceptances per IP address and device per hour (M32).' }),
  def({ key: 'security.passwordMinLength', category: 'security', valueType: 'integer', default: 12, min: 8, max: 128, requiresStepUp: true, description: 'Minimum password length.' }),
  def({ key: 'security.signInLinkMinutes', category: 'security', valueType: 'integer', default: 15, unit: 'minutes', min: 5, max: 60, description: 'Validity of emailed sign-in links (website sign-in).' }),
  def({ key: 'security.passwordResetLinkMinutes', category: 'security', valueType: 'integer', default: 30, unit: 'minutes', min: 5, max: 1440, description: 'Validity of password reset and recovery links.' }),
  def({ key: 'security.passwordResetCodeMinutes', category: 'security', valueType: 'integer', default: 15, unit: 'minutes', min: 5, max: 60, description: 'Validity of six-digit password reset codes.' }),
  def({ key: 'security.passwordResetCodeAttempts', category: 'security', valueType: 'integer', default: 5, unit: 'attempts', min: 1, max: 20, description: 'Wrong reset codes before the code locks.' }),
  def({ key: 'security.mfaEnrolmentMinutes', category: 'security', valueType: 'integer', default: 15, unit: 'minutes', min: 5, max: 60, description: 'How long a pending MFA enrolment stays valid.' }),
  def({ key: 'security.mfaEnrolmentAttempts', category: 'security', valueType: 'integer', default: 5, unit: 'attempts', min: 1, max: 20, description: 'Wrong codes before a pending MFA enrolment locks (C37).' }),
  def({ key: 'security.mfaEnrolmentLockMinutes', category: 'security', valueType: 'integer', default: 15, unit: 'minutes', min: 1, max: 1440, description: 'Enrolment lock duration after the attempt limit (C37).' }),

  // ---------------------------------------------------------------- support access (S20, C51)
  def({ key: 'support.maxDurationMinutes', category: 'support', valueType: 'integer', default: 60, unit: 'minutes', min: 5, max: 1440, description: 'Maximum support access duration; no extensions.' }),
  def({ key: 'support.durationOptionsMinutes', category: 'support', valueType: 'integer_array', default: [15, 20, 30, 45, 60], unit: 'minutes', description: 'Duration choices offered on S20, capped by the maximum duration.' }),
  def({ key: 'support.requestLapseHours', category: 'support', valueType: 'integer', default: 24, unit: 'hours', min: 1, max: 168, description: 'Undecided support requests lapse after this many hours.' }),

  // ---------------------------------------------------------------- companies and team
  def({ key: 'companies.expiringStatusDays', category: 'companies', valueType: 'integer', default: 7, unit: 'days', min: 1, max: 90, description: 'A company shows as "Expiring" when its subscription ends within this many days (S03, S19).' }),
  def({ key: 'companies.renewalWarningDays', category: 'companies', valueType: 'integer', default: 30, unit: 'days', min: 1, max: 180, description: 'Renewal warning threshold for companies (S03).' }),
  def({ key: 'team.credentialExpiringSoonDays', category: 'team', valueType: 'integer', default: 30, unit: 'days', min: 1, max: 180, description: 'Default "Expiring" window for credentials; companies may override it in their settings (C24, M24).' }),
  def({
    key: 'team.jobRoleCredentialRequirements',
    category: 'team',
    valueType: 'object',
    default: jobRoleCredentialRequirements,
    description: 'Credential each job role needs before assignment and signing (C07, T04). Scope-per-job-type mapping is proposed and needs client confirmation.',
  }),
  def({
    key: 'roles.maxRolesPerMember',
    category: 'team',
    valueType: 'integer',
    default: 4,
    min: 1,
    max: 10,
    description: 'Most roles one member may hold in a company; 1 = a single role each (BRD p4, C24, C25; proposed, company-admin-3 Q10).',
  }),
  def({
    key: 'roles.permittedCombinations',
    category: 'team',
    valueType: 'object',
    default: {
      combinations: [
        ['installer', 'designer', 'electrician'],
        ['installer', 'technician'],
        ['operations_coordinator', 'finance'],
        ['operations_coordinator', 'designer'],
        ['company_admin', 'designer', 'electrician', 'installer'],
      ],
    },
    description:
      'System role codes that may be held together: a member may hold several system roles only when they all appear in one listed set. Custom roles are checked against roles.separationOfDutiesPairs only. Refusals return 422 ROLE_COMBINATION_NOT_ALLOWED (BRD p4; proposed, company-admin-3 Q10).',
  }),
  def({
    key: 'roles.separationOfDutiesPairs',
    category: 'team',
    valueType: 'object',
    default: {
      pairs: [
        { first: 'evidence.capture', second: 'jobs.approve', reason: 'The person who submits field work does not approve the job.' },
        { first: 'evidence.capture', second: 'evidence.review', reason: 'The person who captures evidence does not accept it.' },
        { first: 'billing.checkout', second: 'roles.manage', reason: 'Payments and access control stay with different people.' },
      ],
    },
    description:
      'Permission pairs one member may not combine across roles: refused when the member’s roles grant both but no single role grants both (Company Admin alone is therefore allowed; the per-job independent review rule still applies). Checked whenever roles are assigned or a role is edited; refusals return 422 ROLE_COMBINATION_NOT_ALLOWED (BRD p4; proposed).',
  }),

  // ---------------------------------------------------------------- jobs (company-admin-1)
  def({ key: 'jobs.serviceAreaStates', category: 'jobs', valueType: 'string_array', default: ['VIC'], description: 'States inside the pilot service area; sites elsewhere show a warning (C04, BRD p2).' }),
  def({ key: 'jobs.pinAddressWarningMetres', category: 'jobs', valueType: 'integer', default: 200, unit: 'metres', min: 10, max: 5000, description: 'Warn when the confirmed pin is further than this from the geocoded address (C04).' }),
  def({ key: 'jobs.defaultNumberPrefix', category: 'jobs', valueType: 'string', default: 'SL', description: 'Job number prefix when a company has not set its own.' }),
  def({ key: 'jobs.firstNumber', category: 'jobs', valueType: 'integer', default: 1001, min: 1, description: 'First job number of a new company sequence.' }),
  def({ key: 'jobs.installationDateWarnPastDays', category: 'jobs', valueType: 'integer', default: 90, unit: 'days', min: 1, max: 3650, description: 'Warn when the installation date is more than this many days ago (C03).' }),
  def({ key: 'jobs.installationDateWarnFutureDays', category: 'jobs', valueType: 'integer', default: 365, unit: 'days', min: 1, max: 3650, description: 'Warn when the installation date is more than this many days ahead (C03).' }),
  def({
    key: 'jobs.duplicateDateWindowDays',
    category: 'jobs',
    valueType: 'integer',
    default: 0,
    unit: 'days',
    min: 0,
    max: 30,
    description: 'Installation dates within this many days count as the same date in the duplicate-job check; 0 = same date only (C08, BRD p7, proposed).',
  }),
  def({
    key: 'jobs.duplicateEquipmentTolerancePercent',
    category: 'jobs',
    valueType: 'integer',
    default: 0,
    unit: 'percent',
    min: 0,
    max: 100,
    description: 'Quantity difference still treated as a similar equipment set in the duplicate-job check; 0 = identical quantities (C08, BRD p7, proposed).',
  }),
  def({
    key: 'jobs.minPanelCountWarning',
    category: 'jobs',
    valueType: 'integer',
    default: null,
    nullable: true,
    min: 1,
    max: 1000,
    description: 'Non-blocking C05 warning when a job has fewer panels than this; empty = no warning until the client agrees a minimum (BRD p3; returned by GET /jobs/{id}/rule-options).',
  }),
  def({
    key: 'jobs.externalStatusOptions',
    category: 'jobs',
    valueType: 'string_array',
    default: ['not_submitted', 'submitted', 'pending', 'accepted', 'failed', 'withdrawn'],
    description: 'External registry status values offered on C09 and in the C02/C33 filter; lower_snake_case codes, kept apart from the job status (BRD p10; proposed, manual entry only).',
  }),
  def({ key: 'jobs.csvExportAsyncThreshold', category: 'jobs', valueType: 'integer', default: 5000, unit: 'rows', min: 100, max: 50000, description: 'Job list exports above this many rows run in the background (C02).' }),

  // ---------------------------------------------------------------- catalogue, task library and STC rules
  def({ key: 'catalogue.expiringDays', category: 'catalogue', valueType: 'integer', default: 90, unit: 'days', min: 1, max: 365, description: 'An active listing shows as "Expiring" within this many days of expiry (S08).' }),
  def({ key: 'catalogue.importMaxBytes', category: 'catalogue', valueType: 'integer', default: 5_242_880, unit: 'bytes', min: 1024, max: 52_428_800, description: 'Maximum catalogue CSV upload size (S10).' }),
  def({ key: 'catalogue.importMaxRows', category: 'catalogue', valueType: 'integer', default: 5000, unit: 'rows', min: 1, max: 50000, description: 'Maximum data rows per catalogue import batch (S10).' }),
  def({
    key: 'templates.checklistPreviewDefaults',
    category: 'templates',
    valueType: 'object',
    default: { panels: 22, inverters: 1, batteryModules: 6, installers: 1 },
    description: 'Sample quantities for the first version of a checklist preview (S13); later versions copy their base version.',
  }),
  def({ key: 'stcRules.requiredReviewers', category: 'stc_rules', valueType: 'integer', default: 2, min: 1, max: 5, requiresStepUp: true, description: 'Distinct approvals (excluding the author) before an STC rule version can publish (S07).' }),

  // ---------------------------------------------------------------- field capture (BRD p8-p9, field-app)
  def({ key: 'field.siteRadiusM', category: 'field', valueType: 'integer', default: 50, unit: 'metres', min: 10, max: 1000, description: 'Site radius when a task location policy sets none (BRD p9 pilot value).' }),
  def({ key: 'field.accuracyLimitM', category: 'field', valueType: 'integer', default: 20, unit: 'metres', min: 1, max: 200, description: 'GPS accuracy limit when a task location policy sets none (BRD p9 pilot value).' }),
  def({ key: 'field.maxFixAgeSeconds', category: 'field', valueType: 'integer', default: 30, unit: 'seconds', min: 1, max: 600, description: 'Oldest GPS fix accepted at check-in or capture.' }),
  def({ key: 'field.clockDriftToleranceSeconds', category: 'field', valueType: 'integer', default: 120, unit: 'seconds', min: 1, max: 3600, description: 'Device clock drift above which captures are flagged (proposed).' }),
  def({ key: 'field.distanceMismatchMetres', category: 'field', valueType: 'integer', default: 5, unit: 'metres', min: 1, max: 1000, description: 'Device versus server distance difference that flags a capture (proposed).' }),
  def({ key: 'field.offlineSessionMaxHours', category: 'field', valueType: 'integer', default: 72, unit: 'hours', min: 1, max: 336, description: 'How long the field app may work offline since its last token refresh (M01).' }),
  def({ key: 'field.localPurgeDays', category: 'field', valueType: 'integer', default: 14, unit: 'days', min: 1, max: 90, description: 'Days after confirmed sync when local originals may be purged from the device.' }),
  def({ key: 'field.upcomingDays', category: 'field', valueType: 'integer', default: 14, unit: 'days', min: 1, max: 90, description: 'Horizon of the upcoming visits list (M42).' }),
  def({ key: 'field.completedDays', category: 'field', valueType: 'integer', default: 30, unit: 'days', min: 1, max: 365, description: 'Horizon of the completed visits list (M43).' }),
  def({ key: 'field.prepareOfflineMaxJobs', category: 'field', valueType: 'integer', default: 10, unit: 'jobs', min: 1, max: 50, description: 'Most job packages "Prepare offline jobs" downloads in one run (M42).' }),
  def({
    key: 'field.minAppVersion',
    category: 'field',
    valueType: 'string',
    default: null,
    nullable: true,
    description: 'Oldest field app version allowed to sign in (semantic version, e.g. "1.4.0"); empty = not enforced until the supported versions are confirmed (M01, BRD p18).',
  }),
  def({
    key: 'field.minAndroidVersion',
    category: 'field',
    valueType: 'string',
    default: null,
    nullable: true,
    description: 'Oldest Android version supported by the field app (e.g. "10"); empty = not enforced until confirmed (M01, BRD p18).',
  }),
  def({
    key: 'field.minIosVersion',
    category: 'field',
    valueType: 'string',
    default: null,
    nullable: true,
    description: 'Oldest iOS version supported by the field app (e.g. "16.0"); empty = not enforced until confirmed (M01, BRD p18).',
  }),
  def({ key: 'field.locationNoticeVersion', category: 'field', valueType: 'string', default: '1', description: 'Current location notice version; the app asks again when a user consented to an older one (M02, BRD p14).' }),

  // ---------------------------------------------------------------- evidence uploads and review
  def({ key: 'uploads.partSizeBytes', category: 'evidence', valueType: 'integer', default: 5_242_880, unit: 'bytes', min: 5_242_880, max: 104_857_600, description: 'Part size for resumable evidence uploads.' }),
  def({ key: 'uploads.sessionTtlHours', category: 'evidence', valueType: 'integer', default: 24, unit: 'hours', min: 1, max: 168, description: 'Lifetime of an open upload session before the expiry sweep.' }),
  def({
    key: 'uploads.singlePartMaxBytes',
    category: 'evidence',
    valueType: 'integer',
    default: 16_777_216,
    unit: 'bytes',
    min: 5_242_880,
    max: 5_368_709_120,
    description: 'Files up to this size upload with one signed PUT; larger files use resumable multipart parts of uploads.partSizeBytes (proposed).',
  }),
  def({ key: 'uploads.urlTtlMinutes', category: 'evidence', valueType: 'integer', default: 15, unit: 'minutes', min: 1, max: 60, description: 'Lifetime of a signed upload URL (single PUT or one part); expired parts are re-signed on resume (proposed).' }),
  def({ key: 'uploads.evidenceMaxBytes', category: 'evidence', valueType: 'integer', default: 26_214_400, unit: 'bytes', min: 1_048_576, max: 104_857_600, description: 'Largest original photo or scan frame accepted from the field app (proposed).' }),
  def({
    key: 'uploads.evidenceAllowedMimeTypes',
    category: 'evidence',
    valueType: 'string_array',
    default: ['image/jpeg', 'image/heic', 'image/heif', 'image/png'],
    description: 'Image types accepted for camera evidence; the stored bytes must match the declared type (magic numbers) (proposed).',
  }),
  def({ key: 'evidence.recoveryGrantHours', category: 'evidence', valueType: 'integer', default: 24, unit: 'hours', min: 1, max: 168, description: 'Lifetime of an authorised recovery grant for originals held on a revoked device (BRD p8, proposed).' }),
  def({ key: 'evidence.exportTtlHours', category: 'evidence', valueType: 'integer', default: 72, unit: 'hours', min: 1, max: 336, description: 'How long a ready originals zip can be downloaded.' }),
  def({ key: 'evidence.previewUrlTtlSeconds', category: 'evidence', valueType: 'integer', default: 300, unit: 'seconds', min: 30, max: 3600, description: 'Signed preview URL lifetime.' }),
  def({ key: 'review.correctionDefaultDueHours', category: 'evidence', valueType: 'integer', default: 3, unit: 'hours', min: 1, max: 336, description: 'Default due offset for a new correction request (C15, proposed).' }),
  def({
    key: 'review.correctionReasonCodes',
    category: 'evidence',
    valueType: 'string_array',
    default: [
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
      'document_incorrect',
      'original_unavailable',
      'original_pending_upload',
      'other',
    ],
    description:
      'Correction reasons offered on C15 (codes of review_issues.reason_code). Proposed list awaiting the compliance lead\'s approval in the release readiness register (BRD p18-14, company-admin-2 Q69).',
  }),
  def({ key: 'review.dueReminderMinutes', category: 'evidence', valueType: 'integer', default: 60, unit: 'minutes', min: 5, max: 1440, description: 'Minutes before an issue is due when the assignee reminder is sent.' }),

  // ---------------------------------------------------------------- signing (C43, M17-M21, M37, M54)
  def({ key: 'signing.linkTtlHours', category: 'signing', valueType: 'integer', default: 24, unit: 'hours', min: 1, max: 168, description: 'Default customer signing link validity.' }),
  def({ key: 'signing.linkTtlOptionsHours', category: 'signing', valueType: 'integer_array', default: [24, 48, 72, 168], unit: 'hours', description: 'Link validity options shown on C43 and M37.' }),
  def({ key: 'signing.linkTtlMaxHours', category: 'signing', valueType: 'integer', default: 168, unit: 'hours', min: 1, max: 720, description: 'Server cap on signing link validity.' }),
  def({ key: 'signing.linkSendsPerHour', category: 'signing', valueType: 'integer', default: 5, min: 1, max: 50, description: 'Link sends per signature request per hour.' }),
  def({ key: 'signing.renewalRequestsPerDay', category: 'signing', valueType: 'integer', default: 3, min: 1, max: 20, description: '"Request a new link" submissions per link per 24 hours (M54).' }),
  def({ key: 'signing.renewalRequestsPerIpPerHour', category: 'signing', valueType: 'integer', default: 10, min: 1, max: 1000, description: 'Renewal requests per IP address per hour (proposed).' }),
  def({
    key: 'signing.orderExceptionReasonCodes',
    category: 'signing',
    valueType: 'string_array',
    default: null,
    nullable: true,
    description:
      'Approved reasons for letting the customer sign before the professionals (lower_snake_case codes; BRD p10-13, p18-14). Empty = not configured: signature-order exceptions cannot be requested until the compliance lead approves the list.',
  }),
  def({ key: 'signing.handoverMinutes', category: 'signing', valueType: 'integer', default: 30, unit: 'minutes', min: 5, max: 240, description: 'In-person handover token lifetime (M17).' }),
  def({ key: 'signing.otpTtlMinutes', category: 'signing', valueType: 'integer', default: 10, unit: 'minutes', min: 1, max: 60, description: 'Customer verification code lifetime.' }),
  def({ key: 'signing.otpMaxAttempts', category: 'signing', valueType: 'integer', default: 5, unit: 'attempts', min: 1, max: 20, description: 'Code attempts before the signing link locks.' }),
  def({ key: 'signing.otpMaxSends', category: 'signing', valueType: 'integer', default: 3, min: 1, max: 10, description: 'Maximum code sends per signing link.' }),
  def({ key: 'signing.otpResendSeconds', category: 'signing', valueType: 'integer', default: 60, unit: 'seconds', min: 10, max: 600, description: 'Wait before "Resend code" is enabled.' }),
  def({ key: 'signing.sessionIdleMinutes', category: 'signing', valueType: 'integer', default: 15, unit: 'minutes', min: 1, max: 60, description: 'Idle timeout of the restricted web signing session.' }),
  def({ key: 'signing.sessionAbsoluteMinutes', category: 'signing', valueType: 'integer', default: 60, unit: 'minutes', min: 5, max: 240, description: 'Absolute limit of the restricted web signing session.' }),
  def({ key: 'signing.customerModeIdleMinutes', category: 'signing', valueType: 'integer', default: 5, unit: 'minutes', min: 1, max: 30, description: 'Idle timeout of in-app customer mode.' }),
  def({ key: 'signing.completeAutoCloseSeconds', category: 'signing', valueType: 'integer', default: 120, unit: 'seconds', min: 10, max: 600, description: 'Seconds before the signing confirmation closes automatically (M21).' }),
  def({
    key: 'signing.signatureMinInk',
    category: 'signing',
    valueType: 'object',
    default: { minStrokes: 2, minPathPx: 150, minBoxWidthPx: 40, minBoxHeightPx: 20 },
    description: 'Minimum-ink rule a drawn signature must meet (M18, M20).',
  }),

  // ---------------------------------------------------------------- documents, reports and exports
  def({ key: 'documents.maxSizeMb', category: 'documents', valueType: 'integer', default: 25, unit: 'MB', min: 1, max: 100, description: 'Job document upload size limit (C17, M52).' }),
  def({ key: 'documents.allowedMimeTypes', category: 'documents', valueType: 'string_array', default: ['application/pdf', 'image/jpeg', 'image/png'], description: 'Accepted job document types.' }),
  def({ key: 'documents.downloadUrlMinutes', category: 'documents', valueType: 'integer', default: 5, unit: 'minutes', min: 1, max: 15, description: 'Signed URL lifetime for document and declaration files.' }),
  def({ key: 'reports.downloadUrlMinutes', category: 'reports', valueType: 'integer', default: 5, unit: 'minutes', min: 1, max: 15, description: 'Evidence pack download URL lifetime.' }),
  def({ key: 'reports.operationsMaxRangeDays', category: 'reports', valueType: 'integer', default: 366, unit: 'days', min: 1, max: 1096, description: 'Maximum date range of the operations report (C27).' }),
  def({ key: 'reports.generationMaxAttempts', category: 'reports', valueType: 'integer', default: 3, unit: 'attempts', min: 1, max: 10, description: 'Automatic evidence pack generation attempts before the pack shows "Generation failed" with Retry (C19, C48; proposed).' }),
  def({ key: 'dashboard.maxRangeDays', category: 'reports', valueType: 'integer', default: 366, unit: 'days', min: 1, max: 1096, description: 'Maximum date range of the installation dashboard (C01: "Choose a range of up to 12 months").' }),
  def({ key: 'exports.csvMaxRows', category: 'reports', valueType: 'integer', default: 50000, unit: 'rows', min: 1000, max: 500000, description: 'Row cap of synchronous CSV exports.' }),
  def({ key: 'exports.activitySyncRowLimit', category: 'reports', valueType: 'integer', default: 10000, unit: 'rows', min: 100, max: 50000, description: 'Activity log exports above this many rows run in the background (C30).' }),
  def({ key: 'exports.auditMaxRows', category: 'reports', valueType: 'integer', default: 100000, unit: 'rows', min: 1000, max: 1000000, description: 'Maximum rows of a platform audit export (S18).' }),
  def({ key: 'exports.backgroundMaxRows', category: 'reports', valueType: 'integer', default: 200000, unit: 'rows', min: 1000, max: 1000000, description: 'Row cap of an export built in the background (C02, C30, UI-11, S14, S16); the platform audit export has its own cap.' }),
  def({ key: 'exports.maxActivePerUser', category: 'reports', valueType: 'integer', default: 3, min: 1, max: 20, description: 'Background exports one person may have queued or building at the same time.' }),
  def({ key: 'exports.ttlHours', category: 'reports', valueType: 'integer', default: 24, unit: 'hours', min: 1, max: 168, description: 'Lifetime of background export files.' }),

  // ---------------------------------------------------------------- notifications and storage
  def({ key: 'notifications.maxAttempts', category: 'notifications', valueType: 'integer', default: 5, unit: 'attempts', min: 1, max: 20, description: 'Automatic delivery attempts per message (UI-11).' }),
  def({ key: 'notifications.retryBackoffMinutes', category: 'notifications', valueType: 'integer_array', default: [1, 5, 15, 60, 240], unit: 'minutes', description: 'Retry back-off schedule (UI-11).' }),
  def({ key: 'notifications.retentionDays', category: 'retention', valueType: 'integer', default: 365, unit: 'days', min: 30, max: 3650, description: 'In-app notification retention (proposed).' }),
  def({ key: 'storage.signedUrlMinutes', category: 'integrations', valueType: 'integer', default: 5, unit: 'minutes', min: 1, max: 15, description: 'Default signed URL lifetime (UI-12).' }),
  def({ key: 'integrations.healthCheckMinutes', category: 'integrations', valueType: 'integer', default: 5, unit: 'minutes', min: 1, max: 60, description: 'Integration health check interval (UI-12).' }),
  def({ key: 'integrations.outageConsecutiveFailures', category: 'integrations', valueType: 'integer', default: 3, min: 1, max: 20, description: 'Consecutive failed checks that mean "Outage".' }),
  def({ key: 'integrations.degradedErrorRatePercent', category: 'integrations', valueType: 'integer', default: 5, unit: 'percent', min: 1, max: 100, description: 'Error rate that means "Degraded".' }),
  def({ key: 'integrations.degradedWindowMinutes', category: 'integrations', valueType: 'integer', default: 15, unit: 'minutes', min: 1, max: 1440, description: 'Window over which the degraded error rate is measured.' }),

  // ---------------------------------------------------------------- privacy and retention (BRD p14)
  // Periods are agreed with Privacy and IT. Empty = not configured: nothing is proposed, deleted or given a due date.
  def({ key: 'privacy.responseDays', category: 'retention', valueType: 'integer', default: null, nullable: true, requiresStepUp: true, unit: 'days', min: 1, max: 365, description: 'Days to answer a personal-data request; sets its due date. Empty until agreed with Privacy.' }),
  def({ key: 'retention.customerRecordsMonths', category: 'retention', valueType: 'integer', default: null, nullable: true, requiresStepUp: true, unit: 'months', min: 1, max: 1200, description: 'Months after the last job closes before a customer is proposed for de-identification (a person approves each one). Empty = not configured.' }),
  def({ key: 'retention.evidenceMonths', category: 'retention', valueType: 'integer', default: null, nullable: true, requiresStepUp: true, unit: 'months', min: 1, max: 1200, description: 'Agreed retention of evidence originals after the job closes; reported on the retention schedule. Empty = not configured.' }),
  def({ key: 'retention.signedRecordsMonths', category: 'retention', valueType: 'integer', default: null, nullable: true, requiresStepUp: true, unit: 'months', min: 1, max: 1200, description: 'Agreed retention of declarations, signatures and evidence packs; reported on the retention schedule. Empty = not configured.' }),
  def({ key: 'retention.financialRecordsMonths', category: 'retention', valueType: 'integer', default: null, nullable: true, requiresStepUp: true, unit: 'months', min: 1, max: 1200, description: 'Agreed retention of invoices, payments and the usage ledger; reported on the retention schedule. Empty = not configured.' }),
  def({ key: 'retention.auditRecordsMonths', category: 'retention', valueType: 'integer', default: null, nullable: true, requiresStepUp: true, unit: 'months', min: 1, max: 1200, description: 'Agreed retention of audit, file access and location access history; reported on the retention schedule. Empty = not configured.' }),

  // ---------------------------------------------------------------- billing (C19-C23, C35, C46-C49, S14-S16)
  def({ key: 'billing.quoteValidityMinutes', category: 'billing', valueType: 'integer', default: 30, unit: 'minutes', min: 5, max: 1440, description: 'Fee quote lifetime; expired quotes are re-quoted on load (C22).' }),
  def({ key: 'billing.providerSessionMinutes', category: 'billing', valueType: 'integer', default: 30, unit: 'minutes', min: 5, max: 1440, description: 'Hosted checkout session lifetime and credit reservation hold.' }),
  def({ key: 'billing.pendingWarningMinutes', category: 'billing', valueType: 'integer', default: 15, unit: 'minutes', min: 1, max: 1440, description: '"Still waiting for the provider" threshold (C47).' }),
  def({ key: 'billing.paymentLookupCooldownSeconds', category: 'billing', valueType: 'integer', default: 30, unit: 'seconds', min: 5, max: 3600, description: 'Minimum gap between provider status look-ups.' }),
  def({
    key: 'billing.taxPolicy',
    category: 'billing',
    valueType: 'string',
    default: 'to_be_confirmed',
    allowed: ['to_be_confirmed', 'gst_exclusive', 'gst_inclusive', 'gst_free'],
    requiresStepUp: true,
    description: 'Tax policy snapshotted on new quotes, credit purchases and invoices. GST on service fees is an open BRD decision.',
  }),
  def({
    key: 'billing.taxPolicyEffectiveFrom',
    category: 'billing',
    valueType: 'string',
    default: null,
    nullable: true,
    requiresStepUp: true,
    description: 'Date (YYYY-MM-DD, platform time zone) from which the tax policy applies to new quotes and invoices; set with the policy after Finance approval (BRD p18).',
  }),
  def({ key: 'billing.taxRateBp', category: 'billing', valueType: 'integer', default: null, nullable: true, unit: 'basis points', min: 0, max: 10000, requiresStepUp: true, description: 'Tax rate in basis points (1000 = 10%) once Finance agrees a policy.' }),
  def({
    key: 'billing.invoiceIssuer',
    category: 'billing',
    valueType: 'object',
    default: null,
    nullable: true,
    requiresStepUp: true,
    description: 'Issuer details printed on invoices ({ name, abn, address, email, phone, footer }; name, 11-digit ABN and address required). Invoices cannot be issued until it is set.',
  }),
  def({ key: 'billing.feePreviewSample', category: 'billing', valueType: 'object', default: { pvUnits: 65, batteryUnits: 154 }, description: 'Sample STC quantities used by the plan fee preview (S06).' }),
  def({ key: 'billing.includedUnitsAllocation', category: 'billing', valueType: 'string', default: 'pv_first', allowed: ['pv_first', 'battery_first'], description: 'Order in which included units reduce billable units (proposed).' }),
  def({ key: 'billing.creditsAllocation', category: 'billing', valueType: 'string', default: 'higher_rate_first', allowed: ['higher_rate_first', 'pv_first', 'battery_first'], description: 'Order in which prepaid credits cover PV and battery units (to be confirmed).' }),
  def({ key: 'billing.creditPurchaseLimits', category: 'billing', valueType: 'object', default: { minUnits: 1, maxUnits: 100000 }, description: 'Bounds of "Units to purchase" (C46).' }),
  def({ key: 'billing.minimumChargeCents', category: 'billing', valueType: 'integer', default: null, nullable: true, unit: 'cents', min: 0, description: 'Minimum credit purchase charge; empty means no minimum (C46).' }),
  def({
    key: 'billing.creditPurchaseRefundPolicy',
    category: 'billing',
    valueType: 'string',
    default: 'unused_credits_only',
    allowed: ['unused_credits_only', 'not_refundable'],
    requiresStepUp: true,
    description: 'Whether credit purchases can be refunded: only credits the company has not used (assumed), or not at all. A Finance decision (BRD p12, S16).',
  }),
  def({ key: 'billing.receiptResendPerHour', category: 'billing', valueType: 'integer', default: 3, min: 1, max: 20, description: '"Resend receipt" limit per invoice per hour (C35).' }),
  def({ key: 'billing.invoiceDownloadUrlMinutes', category: 'billing', valueType: 'integer', default: 5, unit: 'minutes', min: 1, max: 15, description: 'Signed URL lifetime of invoice and receipt PDFs (C35 "Download PDF").' }),
  def({ key: 'billing.ledgerExportMaxRows', category: 'billing', valueType: 'integer', default: 100000, unit: 'rows', min: 1000, max: 1000000, description: 'Ledger CSV export cap (S14).' }),
  def({ key: 'billing.reconciliationRunTime', category: 'billing', valueType: 'string', default: '02:00', description: 'Daily gateway reconciliation time (HH:MM, platform time zone).' }),

  // ---------------------------------------------------------------- public website (sign-up, demo and contact forms)
  def({ key: 'website.signupEnabled', category: 'companies', valueType: 'boolean', default: true, description: 'Companies can create their own account on the website. Each one starts without a plan until you assign it.' }),
  def({ key: 'website.signupLinkHours', category: 'companies', valueType: 'integer', default: 24, unit: 'hours', min: 1, max: 168, description: 'How long the link that confirms a website sign-up works.' }),
  def({ key: 'website.formsPerHour', category: 'companies', valueType: 'integer', default: 30, min: 5, max: 500, description: 'Website form requests (sign-up, demo, contact, ABN lookup) allowed per visitor address each hour.' }),
  def({ key: 'website.showPlans', category: 'companies', valueType: 'boolean', default: false, description: 'Show active plans and their prices on the website pricing page. Off: the page asks visitors to book a demo.' }),

  // ---------------------------------------------------------------- governance (release readiness register; BRD p2, p18)
  def({
    key: 'readiness.enforcedGates',
    category: 'governance',
    valueType: 'string_array',
    default: ['live_payments', 'terms_publication'],
    requiresStepUp: true,
    description: 'Production features refused until an approved release readiness item names their gate (values from READINESS_GATES in schema/platform.ts; BRD p18). Live payments and terms publication are enforced from the start; add the others before go-live.',
  }),
];

export type PlatformSettingKey = (typeof PLATFORM_SETTINGS)[number]['key'];

export const PLATFORM_SETTING_INDEX: ReadonlyMap<string, PlatformSettingDef> = new Map(PLATFORM_SETTINGS.map((d): [string, PlatformSettingDef] => [d.key, d]));

/** Registry default of a key (the fallback when a row is missing). Throws for unknown keys. */
export function settingDefault<T = unknown>(key: PlatformSettingKey): T {
  const d = PLATFORM_SETTING_INDEX.get(key);
  if (!d) throw new Error(`Unknown platform setting ${key}`);
  return d.default as T;
}

/** Idempotent: inserts keys that are missing and never overwrites a value an operator has changed. */
export async function seedPlatformSettings(tx: Tx): Promise<void> {
  await tx
    .insert(platformSettings)
    .values(
      PLATFORM_SETTINGS.map((d: PlatformSettingDef) => ({
        key: d.key,
        value: sql`${JSON.stringify(d.default)}::jsonb`,
        valueType: d.valueType,
        category: d.category,
        description: d.description,
        unit: d.unit ?? null,
        locked: d.locked ?? false,
        requiresStepUp: d.requiresStepUp ?? false,
      })),
    )
    .onConflictDoNothing({ target: platformSettings.key });
}
