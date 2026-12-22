import { randomBytes } from 'node:crypto';
import { hmacSha256Hex, randomToken, sha256Hex } from '../../common/utils/crypto';
import { normaliseAuMobile } from '../../common/validation/au';
import { config } from '../../config/env';
import type { SessionSurface } from '../../database/schema';

/** Web portal surfaces and their refresh cookies (docs/contracts/auth.md). */
export const WEB_SURFACES = ['platform', 'company'] as const;
export type WebSurface = (typeof WEB_SURFACES)[number];

export const REFRESH_COOKIE: Record<WebSurface, string> = {
  platform: 'solara_rt_platform',
  company: 'solara_rt_company',
};

/** Header every web refresh/logout call must send (CSRF guard). */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'solara';

/** Portal that hosts each web surface. */
export const SURFACE_CLIENT_APP: Record<WebSurface, 'super-admin' | 'company-admin'> = {
  platform: 'super-admin',
  company: 'company-admin',
};

/** Protocol lifetimes fixed by the auth contract. */
export const SELECTION_TTL_SECONDS = 5 * 60;
export const CHALLENGE_TTL_SECONDS = 5 * 60;
export const HANDOFF_TTL_SECONDS = 60;
/** GET /auth/sessions covers the last 30 days (C37, M24). */
export const SESSION_LIST_DAYS = 30;
export const RECOVERY_CODE_COUNT = 10;

export function isWebSurface(surface: SessionSurface): surface is WebSurface {
  return surface === 'platform' || surface === 'company';
}

/** sha256 of a high-entropy link token (stored in auth_tokens.token_hash, sessions.refresh_token_hash). */
export function hashToken(token: string): string {
  return sha256Hex(token);
}

/**
 * Keyed hash of a short code (6-digit codes, recovery codes). Bound to its owner (token, enrolment or
 * user id) so equal codes never share a hash and a stolen table cannot be brute-forced without the key.
 */
export function hashCode(owner: string, code: string): string {
  return hmacSha256Hex(config().ENCRYPTION_KEY, `${owner}:${code.trim().toLowerCase()}`);
}

/** Opaque prefixed token, e.g. rt_..., st_..., ct_... */
export function prefixedToken(prefix: string): string {
  return `${prefix}_${randomToken(32)}`;
}

const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** One recovery code in the xxxx-xxxx format (no ambiguous characters). */
export function recoveryCode(): string {
  const bytes = randomBytes(8);
  const chars = [...bytes].map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

export const RECOVERY_CODE_PATTERN = /^[a-z0-9]{4}-[a-z0-9]{4}$/i;

export type NormalisedLogin = { kind: 'email'; value: string } | { kind: 'mobile'; value: string } | { kind: 'invalid'; value: string };

/** A login is an email address or an Australian mobile number (normalised to E.164). */
export function normaliseLogin(login: string): NormalisedLogin {
  const trimmed = login.trim();
  if (trimmed.includes('@')) return { kind: 'email', value: trimmed.toLowerCase() };
  const mobile = normaliseAuMobile(trimmed);
  if (mobile) return { kind: 'mobile', value: mobile };
  return { kind: 'invalid', value: trimmed.toLowerCase() };
}

/** "ava.cooper@bayline.com.au" → "a•••@bayline.com.au" */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  if (!domain) return null;
  return `${local.slice(0, 1)}•••@${domain}`;
}

/** "+61412345678" → "04•• ••• 678" */
export function maskMobile(mobile: string | null | undefined): string | null {
  if (!mobile) return null;
  const m = /^\+61(4\d{2})(\d{3})(\d{3})$/.exec(mobile);
  if (m) return `0${m[1].slice(0, 1)}•• ••• ${m[3]}`;
  return `•••${mobile.slice(-3)}`;
}

export function initialsOf(firstName: string, lastName: string): string {
  return `${firstName.trim().slice(0, 1)}${lastName.trim().slice(0, 1)}`.toUpperCase();
}

/** The local part of an email ("ava.cooper" of ava.cooper@...). */
export function emailLocalPart(email: string | null | undefined): string | null {
  if (!email) return null;
  const local = email.split('@')[0]?.trim().toLowerCase();
  return local ? local : null;
}

/** "Chrome on Windows" style label from a user agent (C37 session list). */
export function deviceLabelFromUserAgent(userAgent: string | undefined | null): string | null {
  if (!userAgent) return null;
  const ua = userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : null;
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /iPhone|iPad|iOS/.test(ua)
      ? 'iOS'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? 'Web browser';
}

/** True when the user agent is a phone or tablet browser ("Mobile web" in C37). */
export function isMobileUserAgent(userAgent: string | undefined | null): boolean {
  return !!userAgent && /Mobile|iPhone|iPad|Android/.test(userAgent);
}

export function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1000);
}

export function addMinutes(date: Date, minutes: number): Date {
  return addSeconds(date, minutes * 60);
}

export function addHours(date: Date, hours: number): Date {
  return addSeconds(date, hours * 3600);
}

export function addDays(date: Date, days: number): Date {
  return addSeconds(date, days * 86400);
}

/**
 * Base URL of the portal for a surface (links in messages point only at configured app URLs). `website` is the
 * client of the company account pages (sign-in, sign-up, password reset); Company Admin's host serves them.
 */
export function portalUrl(app: 'super-admin' | 'company-admin' | 'website'): string {
  const cfg = config();
  return (app === 'super-admin' ? cfg.SUPER_ADMIN_URL : cfg.COMPANY_ADMIN_URL).replace(/\/+$/, '');
}

export function mobileAppLinkBase(): string {
  return config().MOBILE_APP_LINK_BASE.replace(/\/+$/, '');
}

/** en-AU date and time in the platform zone, e.g. "21 Dec 2026, 4:30 pm AEDT" (message variables). */
export function formatAuDateTime(date: Date, timeZone = 'Australia/Melbourne'): string {
  return new Intl.DateTimeFormat('en-AU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'short',
  }).format(date);
}
