import { z } from 'zod';

/** Client rules mirror the API (docs/contracts/auth.md, CONVENTIONS §2.4); the server stays the authority. */
export const MESSAGES = {
  email: 'Enter a valid email address.',
  emailRequired: 'Enter your work email.',
  password: 'Enter your password.',
  otp: 'Enter the 6-digit code from your authenticator app.',
  invitationCode: 'Enter the 6-digit code from your invitation.',
  passwordLength: 'Use at least 12 characters.',
  passwordMax: 'Use 128 characters or fewer.',
  passwordEmail: "Don’t include your email name in your password.",
  passwordBreach: 'This password has appeared in a data breach. Choose another.',
  passwordMismatch: "Passwords don’t match.",
  codeMismatch: "That code didn’t match. Try again.",
} as const;

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

export const emailSchema = z
  .string()
  .trim()
  .min(1, MESSAGES.emailRequired)
  .max(254, MESSAGES.email)
  .pipe(z.email({ message: MESSAGES.email }));

/** Six digits; spaces and dashes are ignored ("184 062" is valid). */
export function otpSchema(message: string = MESSAGES.otp) {
  return z
    .string()
    .transform((value) => value.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, message));
}

/** The local part of an email ("nina" for nina@example.test), lower-cased. */
export function emailLocalPart(email: string | null | undefined): string | null {
  if (!email) return null;
  const local = email.split('@')[0]?.trim().toLowerCase();
  return local && local.length >= 3 ? local : null;
}

export interface PasswordCheck {
  id: 'length' | 'email';
  label: string;
  met: boolean;
}

/** Live checks shown under a new-password field (the breach check runs on the server). */
export function passwordChecks(password: string, localPart?: string | null): PasswordCheck[] {
  const checks: PasswordCheck[] = [{ id: 'length', label: 'At least 12 characters', met: password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX }];
  if (localPart) checks.push({ id: 'email', label: "Doesn’t include your email name", met: password.length > 0 && !password.toLowerCase().includes(localPart) });
  return checks;
}

/** New password per the policy: 12–128 characters and not containing the email name when known. */
export function newPasswordSchema(localPart?: string | null) {
  return z
    .string()
    .min(PASSWORD_MIN, MESSAGES.passwordLength)
    .max(PASSWORD_MAX, MESSAGES.passwordMax)
    .refine((value) => !localPart || !value.toLowerCase().includes(localPart), MESSAGES.passwordEmail);
}
