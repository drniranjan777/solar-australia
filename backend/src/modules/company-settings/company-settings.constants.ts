import type { AuState } from '../../common/validation/au';
import type { IntegrationKind } from '../../database/schema';

/** Permission codes of C28 (permissions.ts: the specs' settings.view is settings.read). */
export const SETTINGS_READ = 'settings.read';
export const SETTINGS_MANAGE = 'settings.manage';

/** Full state names shown in the C28 State select ("Victoria"). */
export const AU_STATE_NAMES: Record<AuState, string> = {
  ACT: 'Australian Capital Territory',
  NSW: 'New South Wales',
  NT: 'Northern Territory',
  QLD: 'Queensland',
  SA: 'South Australia',
  TAS: 'Tasmania',
  VIC: 'Victoria',
  WA: 'Western Australia',
};

/**
 * Australian IANA zones offered by C28 ("Time zone"). Changing the State pre-selects the state's
 * default zone (company-admin-3 C28 Inputs). Broken Hill, Lord Howe and Eucla are the exceptions a
 * company picks by hand.
 */
export const AU_TIMEZONES = [
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Brisbane',
  'Australia/Adelaide',
  'Australia/Darwin',
  'Australia/Perth',
  'Australia/Hobart',
  'Australia/Lord_Howe',
  'Australia/Broken_Hill',
  'Australia/Eucla',
] as const;
export type AuTimezone = (typeof AU_TIMEZONES)[number];

export const STATE_DEFAULT_TIMEZONES: Record<AuState, AuTimezone> = {
  ACT: 'Australia/Sydney',
  NSW: 'Australia/Sydney',
  NT: 'Australia/Darwin',
  QLD: 'Australia/Brisbane',
  SA: 'Australia/Adelaide',
  TAS: 'Australia/Hobart',
  VIC: 'Australia/Melbourne',
  WA: 'Australia/Perth',
};

/** C28 "Customer updates" labels. */
export const CUSTOMER_UPDATE_LABELS: Record<string, string> = {
  email_sms: 'Email and SMS',
  email: 'Email only',
  sms: 'SMS only',
  off: 'Off',
};

/** C28 notification "When" choices (minutes before due; notification_policies_lead_time_ck). */
export const LEAD_TIME_LABELS: Record<number, string> = {
  15: '15 minutes before',
  30: '30 minutes before',
  60: 'One hour before',
  120: 'Two hours before',
  1440: 'One day before',
};

/** Channel words for policy summaries ("Push and email"). */
export const CHANNEL_WORDS: Record<string, string> = { push: 'push', email: 'email', sms: 'SMS' };

/** UI-14 / C28 "Integration status" rows, in display order, and the integration kinds behind each. */
export const COMPANY_INTEGRATIONS: ReadonlyArray<{ key: string; label: string; icon: string; kinds: IntegrationKind[] }> = [
  { key: 'maps_geocoding', label: 'Maps / geocoding', icon: 'map', kinds: ['maps', 'geocoding'] },
  { key: 'email_sms', label: 'Email & SMS', icon: 'mail', kinds: ['email', 'sms'] },
  { key: 'payment_gateway', label: 'Payment gateway', icon: 'credit-card', kinds: ['payments'] },
  { key: 'file_storage', label: 'Private file storage', icon: 'hard-drive', kinds: ['storage'] },
  { key: 'equipment_data', label: 'Approved equipment data', icon: 'boxes', kinds: ['equipment_data'] },
];

export const COMPANY_INTEGRATION_STATUSES = ['connected', 'degraded', 'outage', 'not_connected'] as const;
export type CompanyIntegrationStatus = (typeof COMPANY_INTEGRATION_STATUSES)[number];

/** Partner kinds (company_partners.kind) with the C28/C03 labels. */
export const PARTNER_KIND_LABELS: Record<string, string> = { partner: 'Authorised partner', retailer: 'Solar retailer' };

/** Logo upload limits (C28 branding). */
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

/** Default credential "Expiring" window bounds (platform setting team.credentialExpiringSoonDays: 1–180). */
export const CREDENTIAL_WARNING_MIN_DAYS = 1;
export const CREDENTIAL_WARNING_MAX_DAYS = 180;

/** PNG or JPEG by magic number (never trust the client's content type). */
export function imageKind(buffer: Buffer): 'png' | 'jpeg' | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  return null;
}

/** "Push and email", "Email", "Push, email and SMS". */
export function channelSummary(channels: readonly string[]): string {
  const words = channels.map((c) => CHANNEL_WORDS[c] ?? c);
  if (!words.length) return 'No channels';
  const text = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Health of one company-facing integration row from the active integration_settings rows behind it
 * (company_integration_status()): any outage or error → outage; any degraded → degraded; every kind
 * connected → connected; some connected → degraded (partly available); otherwise not connected
 * (missing, not configured, untested or disabled).
 */
export function rollupIntegration(rows: ReadonlyArray<{ status: string; health: string }>, expectedKinds: number): CompanyIntegrationStatus {
  if (!rows.length) return 'not_connected';
  if (rows.some((r) => r.health === 'outage' || r.status === 'error')) return 'outage';
  if (rows.some((r) => r.health === 'degraded')) return 'degraded';
  const connected = rows.filter((r) => r.status === 'connected').length;
  if (connected >= expectedKinds) return 'connected';
  if (connected > 0) return 'degraded';
  return 'not_connected';
}
