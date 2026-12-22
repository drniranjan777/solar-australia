/*
 * Customer field rules shared by PUT /jobs/:jobId/customer (C03) and PATCH /customers/:customerId (UI-CA-03).
 * Format rules are enforced on save ("Save" in the company-admin-1 §0.9 catalogue); required names and
 * missing contact channels block assignment only and are reported by the job validation.
 */
import { formatAuMobile, isValidAbn, normaliseAuMobile, normaliseAuPhone } from '../../common/validation/au';
import type { FieldErrors } from '../../common/errors/app-errors';
import {
  CUSTOMER_MISSING_CHANNEL_REASONS,
  type CustomerContactChannel,
  type CustomerMissingChannelReason,
  type CustomerMissingChannelReasons,
  type CustomerType,
  customers,
} from '../../database/schema/work';

export type CustomerRow = typeof customers.$inferSelect;

/** Values a client may send for a customer (every field optional; null clears it). */
export interface CustomerFieldsInput {
  type?: CustomerType | null;
  firstName?: string | null;
  lastName?: string | null;
  organisationName?: string | null;
  abn?: string | null;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  missingChannelReasons?: { phone?: CustomerMissingChannelReason | null; mobile?: CustomerMissingChannelReason | null; email?: CustomerMissingChannelReason | null } | null;
  preferredChannel?: CustomerContactChannel | null;
  notes?: string | null;
}

/** Normalised column values ready for insert/update. */
export interface CustomerValues {
  type: CustomerType;
  firstName: string | null;
  lastName: string | null;
  organisationName: string | null;
  abn: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  missingChannelReasons: CustomerMissingChannelReasons;
  preferredChannel: CustomerContactChannel | null;
  notes: string | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const t = value.trim().replace(/\s+/g, ' ');
  return t.length ? t : null;
}

/** A key counts as sent when present and not undefined (DTO instances define every declared field). */
const has = <K extends keyof CustomerFieldsInput>(input: CustomerFieldsInput, key: K) => Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;

/**
 * Merges `input` over `existing` (absent keys keep the stored value) and validates formats.
 * Field error keys are `${prefix}${field}` (e.g. "customer.mobile" on the job route).
 */
export function normaliseCustomer(input: CustomerFieldsInput, existing: CustomerRow | null, prefix = ''): { values: CustomerValues; fieldErrors: FieldErrors } {
  const errors: FieldErrors = {};
  const err = (field: string, message: string) => (errors[`${prefix}${field}`] = [message]);
  const pick = <K extends keyof CustomerFieldsInput>(key: K, current: unknown) => (has(input, key) ? input[key] : current);

  const type = (pick('type', existing?.type) ?? 'individual') as CustomerType;
  const values: CustomerValues = {
    type,
    firstName: text(pick('firstName', existing?.firstName) as string | null),
    lastName: text(pick('lastName', existing?.lastName) as string | null),
    organisationName: text(pick('organisationName', existing?.organisationName) as string | null),
    abn: null,
    contactName: text(pick('contactName', existing?.contactName) as string | null),
    email: null,
    phone: null,
    mobile: null,
    missingChannelReasons: {},
    preferredChannel: (pick('preferredChannel', existing?.preferredChannel) ?? null) as CustomerContactChannel | null,
    notes: text(pick('notes', existing?.notes) as string | null),
  };

  if (values.firstName && values.firstName.length > 60) err('firstName', 'Use 60 characters or fewer.');
  if (values.lastName && values.lastName.length > 60) err('lastName', 'Use 60 characters or fewer.');
  if (values.organisationName && values.organisationName.length > 120) err('organisationName', 'Use 120 characters or fewer.');
  if (values.contactName && values.contactName.length > 120) err('contactName', 'Use 120 characters or fewer.');
  if (values.notes && values.notes.length > 2000) err('notes', 'Keep this under 2,000 characters.');

  const abnRaw = text(pick('abn', existing?.abn) as string | null);
  if (abnRaw && type === 'organisation') {
    const digits = abnRaw.replace(/\s+/g, '');
    if (!/^\d{11}$/.test(digits) || !isValidAbn(digits)) err('abn', 'Enter a valid 11-digit ABN.');
    else values.abn = digits;
  }

  const emailRaw = text(pick('email', existing?.email) as string | null);
  if (emailRaw) {
    const email = emailRaw.toLowerCase();
    if (email.length > 254 || !EMAIL.test(email)) err('email', 'Enter a valid email address.');
    else values.email = email;
  }
  const phoneRaw = text(pick('phone', existing?.phone) as string | null);
  if (phoneRaw) {
    const phone = normaliseAuPhone(phoneRaw);
    if (!phone) err('phone', 'Enter a valid Australian phone number.');
    else values.phone = phone;
  }
  const mobileRaw = text(pick('mobile', existing?.mobile) as string | null);
  if (mobileRaw) {
    const mobile = normaliseAuMobile(mobileRaw);
    if (!mobile) err('mobile', 'Enter a valid Australian mobile number.');
    else values.mobile = mobile;
  }

  // Organisation vs individual: the server stores only the selected type's fields (C03).
  if (type === 'organisation') {
    values.firstName = null;
    values.lastName = null;
  } else {
    values.organisationName = null;
    values.abn = null;
    values.contactName = null;
  }

  // Missing-channel reasons (BRD p7 "Explain any missing contact channel").
  const storedReasons = existing?.missingChannelReasons ?? {};
  const inputReasons = has(input, 'missingChannelReasons') ? (input.missingChannelReasons ?? {}) : null;
  for (const channel of ['phone', 'mobile', 'email'] as const) {
    const reason = inputReasons && inputReasons[channel] !== undefined ? inputReasons[channel] : storedReasons[channel];
    if (!reason || values[channel]) continue; // a channel with a value carries no reason
    if (!(CUSTOMER_MISSING_CHANNEL_REASONS as readonly string[]).includes(reason.code)) {
      err(`missingChannelReasons.${channel}`, 'Choose why there isn’t one.');
      continue;
    }
    if (reason.code === 'no_landline' && channel !== 'phone') err(`missingChannelReasons.${channel}`, 'This reason applies to the phone number only.');
    if (reason.code === 'no_mobile' && channel !== 'mobile') err(`missingChannelReasons.${channel}`, 'This reason applies to the mobile number only.');
    const note = text(reason.note);
    if (reason.code === 'other' && !note) err(`missingChannelReasons.${channel}`, 'Describe why there isn’t one.');
    if (note && note.length > 200) err(`missingChannelReasons.${channel}`, 'Use 200 characters or fewer.');
    values.missingChannelReasons[channel] = reason.code === 'other' ? { code: 'other', note: note ?? undefined } : { code: reason.code };
  }

  return { values, fieldErrors: errors };
}

/** At least one identifying value (customers_name_ck): names or a contact channel. */
export function hasIdentifyingValue(v: CustomerValues): boolean {
  return [v.firstName, v.lastName, v.organisationName, v.email, v.phone, v.mobile].some((x) => !!x);
}

export function displayNameOf(v: Pick<CustomerValues, 'type' | 'firstName' | 'lastName' | 'organisationName'>): string | null {
  if (v.type === 'organisation') return v.organisationName ?? null;
  const name = [v.firstName, v.lastName].filter(Boolean).join(' ').trim();
  return name || null;
}

/** "0491 •••• 006" style masking for match suggestions (values stay out of URLs and logs). */
export function maskMobile(e164: string | null): string | null {
  if (!e164) return null;
  const local = formatAuMobile(e164);
  return local.replace(/^(\d{4}) (\d{3}) (\d{3})$/, '$1 ••• $3');
}

export function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  if (!domain) return null;
  return `${local.slice(0, 1)}•••@${domain}`;
}

/** Digits of a search string as they appear in stored E.164 numbers ("0491 570" → "61491570"). */
export function phoneSearchDigits(q: string): string | null {
  const digits = q.replace(/\D/g, '');
  if (digits.length < 3) return null;
  return digits.startsWith('0') ? `61${digits.slice(1)}` : digits;
}
