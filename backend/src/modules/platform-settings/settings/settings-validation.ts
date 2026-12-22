/*
 * Validation of platform setting values against the typed registry
 * (database/seed/reference/platform-settings.ts): value type, nullability, allowed values, numeric
 * bounds and per-key rules (S21, BRD p13 localisation, p18-30 invoice issuer, p18-31 tax policy, M01
 * minimum versions). Pure functions, unit tested in settings-validation.spec.ts.
 */
import { AU_STATES, isValidAbn } from '../../../common/validation/au';
import { isValidTimeZone, parseIsoDate } from '../../../common/utils/dates';
import { READINESS_GATES } from '../../../database/schema';
import type { PlatformSettingDef } from '../../../database/seed/reference/platform-settings';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VERSION = /^\d{1,4}(\.\d{1,4}){0,2}$/;
const MIME = /^[a-z]+\/[a-z0-9.+-]+$/i;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const MAX_STRING = 2000;
const MAX_ARRAY_ITEMS = 50;
const MAX_OBJECT_JSON = 10_000;

/** Invoice issuer printed on invoices (BRD p18-30). */
export interface InvoiceIssuer {
  name: string;
  abn: string;
  address: string;
  email: string;
  phone?: string | null;
  footer?: string | null;
}

export type ValueCheck = { ok: true; value: unknown } | { ok: false; message: string };

const fail = (message: string): ValueCheck => ({ ok: false, message });
const ok = (value: unknown): ValueCheck => ({ ok: true, value });

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Per-key rules on top of the registry's type, bounds and allowed values. */
const KEY_RULES: Record<string, (value: unknown) => ValueCheck> = {
  'platform.displayName': (v) => {
    const s = String(v).trim();
    return s.length >= 2 && s.length <= 40 ? ok(s) : fail('Use 2 to 40 characters.');
  },
  'platform.timezone': (v) => {
    const s = String(v);
    return s.startsWith('Australia/') && isValidTimeZone(s) ? ok(s) : fail('Choose an Australian time zone.');
  },
  'platform.supportEmail': (v) => {
    const s = String(v).trim().toLowerCase();
    return s === '' || (EMAIL.test(s) && s.length <= 254) ? ok(s) : fail('Enter a valid email address, or leave it empty.');
  },
  'field.minAppVersion': versionRule('1.4.0'),
  'field.minAndroidVersion': versionRule('10'),
  'field.minIosVersion': versionRule('16.0'),
  'billing.taxPolicyEffectiveFrom': (v) => (parseIsoDate(String(v)) ? ok(String(v)) : fail('Enter a date as DD/MM/YYYY.')),
  'billing.reconciliationRunTime': (v) => (HHMM.test(String(v)) ? ok(String(v)) : fail('Enter a time as HH:MM (24-hour).')),
  'readiness.enforcedGates': (v) => {
    const list = v as string[];
    const unknown = list.filter((g) => !(READINESS_GATES as readonly string[]).includes(g));
    if (unknown.length) return fail(`Unknown gate: ${unknown.join(', ')}.`);
    return ok([...new Set(list)]);
  },
  'jobs.serviceAreaStates': (v) => {
    const list = (v as string[]).map((s) => s.toUpperCase());
    const unknown = list.filter((s) => !(AU_STATES as readonly string[]).includes(s));
    if (unknown.length) return fail(`Use state codes: ${AU_STATES.join(', ')}.`);
    if (!list.length) return fail('Choose at least one state.');
    return ok([...new Set(list)]);
  },
  'documents.allowedMimeTypes': (v) => {
    const list = v as string[];
    if (!list.length) return fail('Allow at least one file type.');
    return list.every((m) => MIME.test(m)) ? ok([...new Set(list.map((m) => m.toLowerCase()))]) : fail('Use MIME types such as application/pdf.');
  },
  'billing.invoiceIssuer': (v) => validateInvoiceIssuer(v),
};

function versionRule(example: string): (v: unknown) => ValueCheck {
  return (v) => {
    const s = String(v).trim();
    return VERSION.test(s) ? ok(s) : fail(`Enter a version number such as ${example}.`);
  };
}

export function validateInvoiceIssuer(v: unknown): ValueCheck {
  if (!isPlainObject(v)) return fail('Enter the issuer details.');
  const allowed = new Set(['name', 'abn', 'address', 'email', 'phone', 'footer']);
  const extra = Object.keys(v).filter((k) => !allowed.has(k));
  if (extra.length) return fail(`Unknown issuer field: ${extra.join(', ')}.`);
  const text = (k: string) => (typeof v[k] === 'string' ? (v[k] as string).trim() : '');
  const name = text('name');
  const abn = text('abn').replace(/\s+/g, '');
  const address = text('address');
  const email = text('email').toLowerCase();
  const phone = text('phone');
  const footer = text('footer');
  if (name.length < 2 || name.length > 160) return fail('Issuer name: use 2 to 160 characters.');
  if (!isValidAbn(abn)) return fail('ABN: enter a valid 11-digit ABN.');
  if (address.length < 5 || address.length > 300) return fail('Address: use 5 to 300 characters.');
  if (!EMAIL.test(email) || email.length > 254) return fail('Email: enter a valid email address.');
  if (phone.length > 40) return fail('Phone: use 40 characters or fewer.');
  if (footer.length > 500) return fail('Invoice footer: use 500 characters or fewer.');
  const issuer: InvoiceIssuer = { name, abn, address, email, phone: phone || null, footer: footer || null };
  return ok(issuer);
}

/** Same top-level keys and value kinds as the registry default (objects such as billing.feePreviewSample). */
function sameShape(value: Record<string, unknown>, template: Record<string, unknown>): string | null {
  const want = Object.keys(template).sort();
  const got = Object.keys(value).sort();
  if (want.join(',') !== got.join(',')) return `Use exactly these fields: ${want.join(', ')}.`;
  for (const key of want) {
    const a = template[key];
    const b = value[key];
    if (typeof a === 'number') {
      if (typeof b !== 'number' || !Number.isFinite(b) || b < 0) return `${key} must be a number of 0 or more.`;
      if (Number.isInteger(a) && !Number.isInteger(b)) return `${key} must be a whole number.`;
    } else if (Array.isArray(a)) {
      if (!Array.isArray(b)) return `${key} must be a list.`;
    } else if (isPlainObject(a)) {
      if (!isPlainObject(b)) return `${key} must be an object.`;
    } else if (typeof a !== typeof b) {
      return `${key} has the wrong type.`;
    }
  }
  return null;
}

/**
 * Checks and normalises one new value. Returns the value to store (trimmed strings, de-duplicated
 * lists) or a message for fieldErrors[key]. Locked settings are refused by the caller (422).
 */
export function validateSettingValue(def: PlatformSettingDef, raw: unknown): ValueCheck {
  if (raw === null || raw === undefined || (raw === '' && def.nullable && def.valueType === 'string')) {
    return def.nullable ? ok(null) : fail('A value is required.');
  }
  let value: unknown = raw;
  switch (def.valueType) {
    case 'string':
      if (typeof value !== 'string') return fail('Enter text.');
      if (value.length > MAX_STRING) return fail(`Use ${MAX_STRING.toLocaleString('en-AU')} characters or fewer.`);
      value = value.trim();
      break;
    case 'integer':
      if (typeof value !== 'number' || !Number.isSafeInteger(value)) return fail('Enter a whole number.');
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return fail('Enter a number.');
      break;
    case 'boolean':
      if (typeof value !== 'boolean') return fail('Choose on or off.');
      break;
    case 'string_array':
      if (!Array.isArray(value) || value.some((s) => typeof s !== 'string' || s.length === 0 || s.length > 200)) return fail('Enter a list of text values.');
      if (value.length > MAX_ARRAY_ITEMS) return fail(`Use ${MAX_ARRAY_ITEMS} values or fewer.`);
      value = (value as string[]).map((s) => s.trim());
      break;
    case 'integer_array':
      if (!Array.isArray(value) || value.some((n) => typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0)) return fail('Enter a list of whole numbers.');
      if (!value.length) return fail('Enter at least one value.');
      if (value.length > 20) return fail('Use 20 values or fewer.');
      break;
    case 'object': {
      if (!isPlainObject(value)) return fail('Enter an object value.');
      if (JSON.stringify(value).length > MAX_OBJECT_JSON) return fail('This value is too large.');
      if (!KEY_RULES[def.key] && isPlainObject(def.default)) {
        const problem = sameShape(value, def.default);
        if (problem) return fail(problem);
      }
      break;
    }
  }
  if (def.allowed && !def.allowed.includes(value as string | number)) {
    return fail(`Choose one of: ${def.allowed.join(', ')}.`);
  }
  if (typeof value === 'number') {
    if (def.min !== undefined && value < def.min) return fail(`Use ${def.min.toLocaleString('en-AU')} or more.`);
    if (def.max !== undefined && value > def.max) return fail(`Use ${def.max.toLocaleString('en-AU')} or less.`);
  }
  if (def.valueType === 'integer_array' && def.max !== undefined && (value as number[]).some((n) => n > def.max!)) {
    return fail(`Use values of ${def.max} or less.`);
  }
  const rule = KEY_RULES[def.key];
  return rule ? rule(value) : ok(value);
}

/** Tax policies that put a tax line on quotes and invoices (BRD p18-31). */
export const TAXED_POLICIES = ['gst_exclusive', 'gst_inclusive'] as const;

/**
 * Cross-setting rules once a batch is applied (BRD p18-31): a GST policy needs a rate and an effective
 * date. Returns field errors keyed by setting key.
 */
export function crossSettingProblems(values: ReadonlyMap<string, unknown>, changed: ReadonlySet<string>): Record<string, string[]> {
  const problems: Record<string, string[]> = {};
  const policy = values.get('billing.taxPolicy');
  const touched = ['billing.taxPolicy', 'billing.taxRateBp', 'billing.taxPolicyEffectiveFrom'].some((k) => changed.has(k));
  if (touched && typeof policy === 'string' && (TAXED_POLICIES as readonly string[]).includes(policy)) {
    const rate = values.get('billing.taxRateBp');
    if (typeof rate !== 'number' || rate <= 0) problems['billing.taxRateBp'] = ['Enter the tax rate for this tax policy.'];
    if (!values.get('billing.taxPolicyEffectiveFrom')) problems['billing.taxPolicyEffectiveFrom'] = ['Enter the date the tax policy applies from.'];
  }
  return problems;
}
