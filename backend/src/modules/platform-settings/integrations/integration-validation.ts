/*
 * Per-service settings validation for UI-12-A (pure, unit tested). Returns the normalised settings to
 * store or field errors keyed "settings.<name>".
 */
import type { EditableIntegrationKey } from './integration-catalogue';

const BUCKET = /^(?!xn--)(?!.*\.\.)[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const KEY_ALIAS = /^alias\/[A-Za-z0-9/_-]{1,250}$/;
const BUNDLE_ID = /^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)+$/;
const KEY_ID = /^[A-Z0-9]{10}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export type SettingsCheck = { ok: true; settings: Record<string, unknown> } | { ok: false; errors: Record<string, string[]> };

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function validateIntegrationSettings(key: EditableIntegrationKey, input: Record<string, unknown>, environment: string): SettingsCheck {
  const errors: Record<string, string[]> = {};
  const err = (field: string, message: string) => (errors[`settings.${field}`] = [message]);
  let settings: Record<string, unknown> = {};

  switch (key) {
    case 'maps': {
      const layers = Array.isArray(input.layers) ? [...new Set(input.layers.filter((l): l is string => typeof l === 'string'))] : [];
      if (!layers.length || layers.some((l) => !['map', 'satellite'].includes(l))) err('layers', 'Choose Map, Satellite or both.');
      // Address country is fixed to Australia (BRD p13); manual pin confirmation is always available.
      settings = { country: 'AU', layers };
      break;
    }
    case 'push': {
      const keyId = str(input.keyId).toUpperCase();
      const teamId = str(input.teamId).toUpperCase();
      const appBundleId = str(input.appBundleId);
      if (keyId && !KEY_ID.test(keyId)) err('keyId', 'Key ID is 10 letters or digits.');
      if (teamId && !KEY_ID.test(teamId)) err('teamId', 'Team ID is 10 letters or digits.');
      if (!appBundleId) err('appBundleId', 'Enter the app bundle ID, for example au.com.solara.field.');
      else if (!BUNDLE_ID.test(appBundleId) || appBundleId.length > 155) err('appBundleId', 'Use a reverse-domain bundle ID, for example au.com.solara.field.');
      if (environment === 'live' && (!keyId || !teamId)) {
        if (!keyId) err('keyId', 'Key ID is required for live push.');
        if (!teamId) err('teamId', 'Team ID is required for live push.');
      }
      settings = { keyId: keyId || undefined, teamId: teamId || undefined, appBundleId };
      break;
    }
    case 'file-storage': {
      const bucket = str(input.bucket).toLowerCase();
      const region = str(input.region);
      const encryptionKeyAlias = str(input.encryptionKeyAlias);
      const minutes = input.signedUrlMinutes;
      if (!BUCKET.test(bucket)) err('bucket', 'Use a valid S3 bucket name (3–63 lower-case letters, digits, dots or hyphens).');
      if (!['ap-southeast-2', 'ap-southeast-4'].includes(region)) err('region', 'Choose an Australian region (Sydney or Melbourne).');
      if (!KEY_ALIAS.test(encryptionKeyAlias)) err('encryptionKeyAlias', 'Enter a key alias such as alias/solara-evidence.');
      if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > 15) err('signedUrlMinutes', 'Use 1 to 15 minutes.');
      settings = { bucket, region, encryptionKeyAlias, signedUrlMinutes: minutes };
      break;
    }
    case 'equipment-data': {
      const sourceName = str(input.sourceName);
      const syncMode = str(input.syncMode);
      if (sourceName.length < 2 || sourceName.length > 120) err('sourceName', 'Use 2 to 120 characters.');
      if (!['manual_csv', 'scheduled_feed'].includes(syncMode)) err('syncMode', 'Choose Manual CSV import or Scheduled feed.');
      settings = { sourceName, syncMode };
      if (syncMode === 'scheduled_feed') {
        const feedUrl = str(input.feedUrl);
        const dailyRunTime = str(input.dailyRunTime);
        let valid = false;
        let internal = false;
        try {
          const url = new URL(feedUrl);
          valid = url.protocol === 'https:';
          internal = isInternalHost(url.hostname);
        } catch {
          valid = false;
        }
        if (!valid || feedUrl.length > 500) err('feedUrl', 'Enter the feed address starting with https://.');
        else if (internal) err('feedUrl', 'Use the public address of the data provider, not a local or private network address.');
        if (!HHMM.test(dailyRunTime)) err('dailyRunTime', 'Enter a time as HH:MM (24-hour).');
        settings = { ...settings, feedUrl, dailyRunTime };
      }
      break;
    }
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, settings: JSON.parse(JSON.stringify(settings)) as Record<string, unknown> };
}

/** Plain-language result of a settings-only check, used when the service has no live probe here. */
export function missingForTest(key: EditableIntegrationKey, settings: Record<string, unknown>): string | null {
  if (key === 'push' && !settings.appBundleId) return 'Enter the app bundle ID first.';
  if (key === 'file-storage' && !settings.bucket) return 'Enter the bucket first.';
  if (key === 'equipment-data' && !settings.sourceName) return 'Enter the source name first.';
  return null;
}

/**
 * Hosts a feed address may not point at (the connection test sends the stored feed credentials there):
 * localhost, internal names and loopback, private, link-local and unique-local IP literals.
 */
export function isInternalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || (!host.includes('.') && !host.includes(':'))) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (host.includes(':')) {
    return host === '::' || host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80') || host.startsWith('::ffff:');
  }
  return false;
}
