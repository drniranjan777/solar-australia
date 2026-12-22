import { createHash } from 'node:crypto';

/*
 * Redaction for the message delivery log (BRD p5 "show redacted logs", p13; UI-11): addresses are
 * stored only as a hash plus a masked form, and provider errors lose anything that looks like an
 * address, number, token or link.
 */

/** sha256 (hex) of the normalised address, for lookups without storing it in clear. */
export function hashRecipient(address: string): string {
  return createHash('sha256').update(address.trim().toLowerCase()).digest('hex');
}

/** "lena.ng@example.test" → "l•••@example.test". */
export function maskEmail(email: string): string {
  const [local, domain] = email.trim().split('@');
  if (!domain) return '•••';
  return `${local.slice(0, 1)}•••@${domain}`;
}

/** "+61412345821" → "+61 4•• ••• 821"; other numbers keep only the last three digits. */
export function maskMobile(mobile: string): string {
  const digits = mobile.replace(/[^\d+]/g, '');
  if (/^\+614\d{8}$/.test(digits)) return `+61 4•• ••• ${digits.slice(-3)}`;
  if (/^04\d{8}$/.test(digits)) return `04•• ••• ${digits.slice(-3)}`;
  return digits.length > 3 ? `•••${digits.slice(-3)}` : '•••';
}

/** Removes emails, phone numbers, links and long tokens from a provider error before it is stored. */
export function redactError(message: string): string {
  return message
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[link]')
    .replace(/\+?\d[\d\s-]{7,}\d/g, '[number]')
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, '[token]')
    .slice(0, 500);
}
