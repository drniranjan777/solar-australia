import type { SettingCategory } from '../../../database/schema';

/** S21 registry group headings. */
export const SETTING_CATEGORY_LABELS: Record<SettingCategory, string> = {
  localisation: 'Localisation',
  security: 'Security and sign-in',
  support: 'Support access',
  companies: 'Companies',
  catalogue: 'Equipment catalogue',
  templates: 'Task library',
  stc_rules: 'STC rules',
  billing: 'Billing',
  field: 'Field app',
  signing: 'Signing',
  documents: 'Documents',
  notifications: 'Notifications',
  communications: 'Email and SMS',
  reports: 'Reports and exports',
  integrations: 'Integrations',
  retention: 'Retention',
  team: 'Team',
  jobs: 'Jobs',
  evidence: 'Evidence',
  governance: 'Release readiness',
};

/** Australian IANA zones offered for the platform reporting time zone (S21). */
export const AUSTRALIAN_TIME_ZONES = [
  'Australia/Melbourne',
  'Australia/Sydney',
  'Australia/Brisbane',
  'Australia/Adelaide',
  'Australia/Darwin',
  'Australia/Perth',
  'Australia/Hobart',
] as const;

/** Display labels of closed-list values (the stored values stay machine codes). */
export const SETTING_VALUE_LABELS: Record<string, Record<string, string>> = {
  'platform.market': { AU: 'Australia' },
  'platform.currency': { AUD: 'AUD' },
  'platform.language': { 'en-AU': 'English (AU)' },
  'platform.dateFormat': { 'DD/MM/YYYY': 'DD/MM/YYYY', 'D MMM YYYY': 'D MMM YYYY' },
  'security.sessionIdleMinutes': { '15': '15 minutes', '30': '30 minutes', '60': '60 minutes' },
  'billing.taxPolicy': {
    to_be_confirmed: 'To be confirmed (no tax line)',
    gst_exclusive: 'GST added to fees',
    gst_inclusive: 'Fees include GST',
    gst_free: 'GST-free',
  },
  'billing.creditPurchaseRefundPolicy': { unused_credits_only: 'Unused credits only', not_refundable: 'Not refundable' },
  'billing.includedUnitsAllocation': { pv_first: 'PV units first', battery_first: 'Battery units first' },
  'billing.creditsAllocation': { higher_rate_first: 'Higher rate first', pv_first: 'PV units first', battery_first: 'Battery units first' },
};

/** Explicit labels where the key does not read well on its own. */
const KEY_LABELS: Record<string, string> = {
  'platform.displayName': 'Display name',
  'platform.timezone': 'Time zone',
  'platform.dateFormat': 'Default date format',
  'security.sessionIdleMinutes': 'Session timeout',
  'security.adminMfaRequired': 'Admin MFA required',
  'security.adminMfaPhishingResistant': 'Admin MFA: passkey or security key only',
  'security.smsMfaEnabled': 'SMS as an MFA method',
  'billing.taxPolicy': 'Tax policy',
  'billing.taxPolicyEffectiveFrom': 'Tax policy applies from',
  'billing.taxRateBp': 'Tax rate',
  'billing.invoiceIssuer': 'Invoice issuer',
  'billing.quoteValidityMinutes': 'Quote validity',
  'billing.invoiceDownloadUrlMinutes': 'Invoice download link validity',
  'billing.receiptResendPerHour': 'Receipt resends per hour',
  'reports.generationMaxAttempts': 'Evidence pack generation attempts',
  'reports.downloadUrlMinutes': 'Pack download link validity',
  'reports.operationsMaxRangeDays': 'Operations report maximum range',
  'dashboard.maxRangeDays': 'Dashboard maximum date range',
  'field.minAppVersion': 'Minimum field app version',
  'field.minAndroidVersion': 'Minimum Android version',
  'field.minIosVersion': 'Minimum iOS version',
  'readiness.enforcedGates': 'Enforced release gates',
  'privacy.responseDays': 'Personal-data request response time',
  'retention.customerRecordsMonths': 'Customer records retention',
  'retention.evidenceMonths': 'Evidence retention',
  'retention.signedRecordsMonths': 'Signed records retention',
  'retention.financialRecordsMonths': 'Financial records retention',
  'retention.auditRecordsMonths': 'Audit history retention',
  'exports.maxActivePerUser': 'Background exports per person',
};

/** "security.sessionIdleMinutes" → "Session idle minutes" unless an explicit label exists. */
export function settingLabel(key: string): string {
  const explicit = KEY_LABELS[key];
  if (explicit) return explicit;
  const leaf = key.split('.').slice(1).join(' ');
  const words = leaf.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
