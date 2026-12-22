import { config } from '../../config/env';
import { PasswordPolicyError } from './auth.errors';
import { emailLocalPart } from './auth.util';
import { isBreachedPassword } from './breached-passwords';

/** Contract bounds (docs/contracts/auth.md): 12–128 characters. The minimum is raised, never lowered, by security.passwordMinLength. */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
/**
 * Request-size cap of every password field (DTO MaxLength and OpenAPI maxLength), bounding argon2 input.
 * New passwords longer than PASSWORD_MAX_LENGTH pass the DTO and get the policy's "Use 128 characters or
 * fewer." (PASSWORD_POLICY) so the form shows one consistent error.
 */
export const PASSWORD_INPUT_MAX_LENGTH = 256;

export const PASSWORD_MESSAGES = {
  tooShort: 'Use at least 12 characters.',
  tooLong: 'Use 128 characters or fewer.',
  containsEmail: "Don't include your email name in your password.",
  breached: 'This password has appeared in a data breach. Choose another.',
} as const;

export interface PasswordPolicyContext {
  email?: string | null;
  /** security.passwordMinLength (platform setting); at least the contract minimum. */
  minLength?: number;
}

/** Every problem with a proposed password (empty when it meets the policy). */
export function passwordPolicyProblems(password: string, ctx: PasswordPolicyContext = {}): string[] {
  const problems: string[] = [];
  const min = Math.max(PASSWORD_MIN_LENGTH, ctx.minLength ?? PASSWORD_MIN_LENGTH);
  const length = [...password].length;
  if (length < min) problems.push(min === PASSWORD_MIN_LENGTH ? PASSWORD_MESSAGES.tooShort : `Use at least ${min} characters.`);
  if (length > PASSWORD_MAX_LENGTH) problems.push(PASSWORD_MESSAGES.tooLong);
  const local = emailLocalPart(ctx.email);
  if (local && local.length >= 3 && password.toLowerCase().includes(local)) problems.push(PASSWORD_MESSAGES.containsEmail);
  if (config().PASSWORD_BREACH_CHECK === 'local' && isBreachedPassword(password)) problems.push(PASSWORD_MESSAGES.breached);
  return problems;
}

/** Throws 400 PASSWORD_POLICY with fieldErrors[field] when the password does not meet the policy. */
export function assertPasswordPolicy(password: string, field: 'password' | 'newPassword', ctx: PasswordPolicyContext = {}): void {
  const problems = passwordPolicyProblems(password, ctx);
  if (problems.length) throw new PasswordPolicyError({ [field]: problems });
}
