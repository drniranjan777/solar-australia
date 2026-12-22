import { createHash } from 'node:crypto';
import type { SignatureRequestStatus, SignerRole, SignatureStroke, JobDeclarationSnapshot } from '../../database/schema';

/*
 * Pure rules of the signatures module (BRD p10, p13; C16, C43, UI-CA-07, M17–M21, M37–M41, M54).
 * Nothing here touches the database, so the rules are unit-tested in signature-rules.spec.ts.
 */

/** Professional roles in signing order; the customer signs last (BRD p10 "professionals first"). */
export const PROFESSIONAL_ROLES = ['installer', 'designer', 'electrician'] as const;
export type ProfessionalRole = (typeof PROFESSIONAL_ROLES)[number];
export const CARD_ROLES: readonly SignerRole[] = ['installer', 'designer', 'electrician', 'customer'];

export const ROLE_LABELS: Record<SignerRole, string> = { installer: 'Installer', designer: 'Designer', electrician: 'Electrician', customer: 'Customer' };

/** Signing order (signature_requests.sequence). */
export const ROLE_SEQUENCE: Record<SignerRole, number> = { installer: 1, designer: 2, electrician: 3, customer: 4 };

/** Permission that lets a professional sign their own declaration (permissions.ts). */
export const SIGN_PERMISSION: Record<ProfessionalRole, string> = {
  installer: 'signatures.sign_installer',
  designer: 'signatures.sign_designer',
  electrician: 'signatures.sign_electrician',
};

export const CHANNEL_LABELS: Record<string, string> = {
  in_app: 'In app',
  in_person: 'In person',
  email: 'Email',
  sms: 'SMS',
  email_and_sms: 'Email and SMS',
  email_link: 'Email link',
  sms_link: 'SMS link',
};

export const DECLINE_REASON_LABELS: Record<string, string> = {
  customer_details: 'Name or contact details',
  address: 'Address',
  equipment_details: 'Equipment details',
  installation_date: 'Installation date',
  declaration_wording: 'Declaration wording',
  other: 'Other',
};

/**
 * Card state shown on C16, M17 and UI-CA-07 (company-admin-2 C16 status pills). `awaiting` covers
 * requested professionals and customer links that are sent or viewed.
 */
export type SignatureDisplayStatus = 'signed' | 'awaiting' | 'not_requested' | 'expired' | 'declined' | 'invalidated' | 'not_required' | 'cancelled';

export function displayStatusOf(status: SignatureRequestStatus, expiresAt: Date | null, now = new Date()): SignatureDisplayStatus {
  switch (status) {
    case 'signed':
      return 'signed';
    case 'requested':
      return 'awaiting';
    case 'sent':
    case 'viewed':
      return expiresAt && expiresAt <= now ? 'expired' : 'awaiting';
    case 'expired':
      return 'expired';
    case 'declined':
      return 'declined';
    case 'invalidated':
      return 'invalidated';
    case 'not_required':
      return 'not_required';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'not_requested';
  }
}

/** Stable JSON (sorted keys, no whitespace) so the document hash never depends on key order. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function sha256(text: string | Buffer): string {
  return createHash('sha256').update(text).digest('hex');
}

/** BRD p10 "document hash": SHA-256 of the canonical declaration snapshot. */
export function documentHashOf(snapshot: JobDeclarationSnapshot): string {
  return sha256(canonicalJson(snapshot));
}

const STREET_TYPES: Record<string, string> = {
  road: 'Rd',
  street: 'St',
  avenue: 'Ave',
  drive: 'Dr',
  court: 'Ct',
  crescent: 'Cres',
  place: 'Pl',
  parade: 'Pde',
  highway: 'Hwy',
  lane: 'Ln',
  terrace: 'Tce',
  boulevard: 'Blvd',
  close: 'Cl',
  circuit: 'Cct',
  grove: 'Gr',
  way: 'Way',
};

/** Whether a declaration covers panels and a battery. A covered system without a capacity is named as "not entered". */
export function coveredSystems(s: Pick<JobDeclarationSnapshot, 'solarKwDc' | 'storageUsableKwh' | 'equipment'>): { hasSolar: boolean; hasStorage: boolean } {
  const has = (category: string) => s.equipment.some((e) => e.category === category);
  return { hasSolar: !!s.solarKwDc || has('panel'), hasStorage: !!s.storageUsableKwh || has('battery') };
}

/** "18 Linden Rd, Brighton" (M19 Address row; the full address never leaves the office). */
export function shortAddress(site: { unitNumber?: string | null; streetNumber?: string | null; streetName?: string | null; streetType?: string | null; suburb?: string | null; formattedAddress?: string | null } | null): string {
  if (!site) return '';
  const type = site.streetType ? (STREET_TYPES[site.streetType.trim().toLowerCase()] ?? site.streetType.trim()) : '';
  const number = [site.unitNumber ? `${site.unitNumber}/` : '', site.streetNumber ?? ''].join('');
  const street = [number, site.streetName ?? '', type].filter((p) => p && p.trim()).join(' ');
  const out = [street, site.suburb ?? ''].filter((p) => p && p.trim()).join(', ');
  return out || site.formattedAddress || '';
}

/** "a•••@example.test" — never the clear address (M21 "Copy sent to", C43, M37 when contacts are hidden). */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  if (!local || !domain) return null;
  return `${local.slice(0, 1)}•••@${domain}`;
}

/** "0491 ••• 006" from an E.164 Australian mobile. */
export function maskMobile(mobile: string | null | undefined): string | null {
  if (!mobile) return null;
  const digits = mobile.replace(/\D/g, '');
  const local = digits.startsWith('61') ? `0${digits.slice(2)}` : digits;
  if (local.length < 7) return null;
  return `${local.slice(0, 4)} ••• ${local.slice(-3)}`;
}

/** "0491 570 006" from +61491570006. */
export function displayMobile(mobile: string | null | undefined): string | null {
  if (!mobile) return null;
  const digits = mobile.replace(/\D/g, '');
  const local = digits.startsWith('61') ? `0${digits.slice(2)}` : digits;
  return local.length === 10 ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : mobile;
}

export interface MinInk {
  minStrokes: number;
  minPathPx: number;
  minBoxWidthPx: number;
  minBoxHeightPx: number;
}

/**
 * Minimum-ink rule of M18/M20 (setting signing.signatureMinInk): at least `minStrokes` strokes or a
 * path of `minPathPx`, and a bounding box of at least `minBoxWidthPx` × `minBoxHeightPx`.
 */
export function meetsMinimumInk(strokes: SignatureStroke[], rule: MinInk): boolean {
  let length = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const stroke of strokes) {
    for (let i = 0; i < stroke.length; i += 1) {
      const p = stroke[i]!;
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
      if (i > 0) {
        const q = stroke[i - 1]!;
        length += Math.hypot(p.x - q.x, p.y - q.y);
      }
    }
  }
  if (!Number.isFinite(minX)) return false;
  const enough = strokes.length >= rule.minStrokes || length >= rule.minPathPx;
  return enough && maxX - minX >= rule.minBoxWidthPx && maxY - minY >= rule.minBoxHeightPx;
}

/** PNG files start with these eight bytes. */
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Decodes a base64 (optionally data-URL) PNG and checks its magic bytes; null when it is not a PNG. */
export function decodePng(input: string): Buffer | null {
  const base64 = input.startsWith('data:') ? (input.split(',', 2)[1] ?? '') : input;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64)) return null;
  const buf = Buffer.from(base64, 'base64');
  if (buf.length < PNG_MAGIC.length + 12 || !buf.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) return null;
  return buf;
}

/** "approved_by_compliance" → "Approved by compliance" (labels of configured reason codes). */
export function humaniseCode(code: string): string {
  const text = code.replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : code;
}

/** Joins role labels: "Designer and Electrician", "Installer, Designer and Electrician". */
export function joinLabels(labels: string[]): string {
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

/** Customer channel defaults: email and SMS when both contacts exist, else the one that does. */
export function defaultCustomerChannel(email: string | null | undefined, mobile: string | null | undefined): 'email_and_sms' | 'email' | 'sms' | null {
  if (email && mobile) return 'email_and_sms';
  if (email) return 'email';
  if (mobile) return 'sms';
  return null;
}

/** First name for greetings ("Hello Amelia"). */
export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

/** Renders {{variable}} placeholders of a platform message template; unknown variables stay empty. */
export function renderPlaceholders(text: string, variables: Record<string, string>): string {
  return text.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_m, name: string) => variables[name] ?? '');
}
