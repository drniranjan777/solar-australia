/**
 * Demo sign-in material. Every demo user shares one password (env DEMO_PASSWORD, default below) and has
 * a deterministic TOTP secret derived from their email, so `npm run dev:otp -- <email>` can print the
 * current code without a database connection (the PGlite data directory may be held by the running API).
 *
 * The secret is stored only encrypted (`encryptSecret`, AES-256-GCM with ENCRYPTION_KEY), exactly like a
 * factor enrolled through the auth flow. None of this runs in production (see ./guard).
 */
import { createHmac } from 'node:crypto';
import { passwordProblems } from '../../../common/utils/crypto';
import { base32Encode, totpAt } from '../../../common/utils/totp';
import type { EnvLike } from './guard';

/** Development default; documented in backend/README.md ("Seed data"). Override with DEMO_PASSWORD. */
export const DEFAULT_DEMO_PASSWORD = 'Solara-Demo-2026!';
/** Key of the TOTP derivation; override with DEMO_TOTP_SEED to rotate every demo factor at once. */
export const DEFAULT_DEMO_TOTP_SEED = 'solara-demo-totp';

/** The shared demo password, checked against the platform's password policy. */
export function demoPassword(env: EnvLike = process.env): string {
  const password = env.DEMO_PASSWORD?.length ? env.DEMO_PASSWORD : DEFAULT_DEMO_PASSWORD;
  const problems = passwordProblems(password);
  if (password.length > 128) problems.push('Use at most 128 characters.');
  if (problems.length) throw new Error(`DEMO_PASSWORD does not meet the password policy: ${problems.join(' ')}`);
  return password;
}

/** Rejects a password that contains the local part of an email (auth contract password policy). */
export function assertPasswordAllowedFor(password: string, email: string): void {
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  if (local.length >= 3 && password.toLowerCase().includes(local)) {
    throw new Error(`DEMO_PASSWORD must not contain the email name "${local}".`);
  }
}

/** Base32 TOTP secret (160 bits) for a demo user: HMAC-SHA256(seed, lower-case email), first 20 bytes. */
export function demoTotpSecret(email: string, env: EnvLike = process.env): string {
  const seed = env.DEMO_TOTP_SEED?.length ? env.DEMO_TOTP_SEED : DEFAULT_DEMO_TOTP_SEED;
  const digest = createHmac('sha256', seed).update(email.trim().toLowerCase()).digest();
  return base32Encode(digest.subarray(0, 20));
}

/** Current 6-digit code and the seconds left in its 30-second window. */
export function currentOtp(secret: string, nowMs = Date.now()): { code: string; secondsLeft: number } {
  return { code: totpAt(secret, nowMs), secondsLeft: 30 - (Math.floor(nowMs / 1000) % 30) };
}
