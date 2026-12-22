import { describe, expect, it } from 'vitest';
import { formatSecret } from '../components/MfaEnrolmentForm';
import { readError } from '../api/errors';
import { environmentTitle, isProduction, resolveEnvironment } from './environment';
import { safeNext } from './navigation';
import { emailLocalPart, emailSchema, newPasswordSchema, otpSchema, passwordChecks } from './validation';

describe('validation', () => {
  it('normalises one-time codes', () => {
    expect(otpSchema().parse('184 062')).toBe('184062');
    expect(otpSchema().safeParse('18406').success).toBe(false);
    expect(otpSchema().safeParse('abcdef').success).toBe(false);
  });

  it('trims emails and enforces the format', () => {
    expect(emailSchema.parse('  nina@example.test ')).toBe('nina@example.test');
    expect(emailSchema.safeParse('nina@').success).toBe(false);
    expect(emailSchema.safeParse(`${'a'.repeat(250)}@x.au`).success).toBe(false);
  });

  it('applies the password policy', () => {
    expect(newPasswordSchema().safeParse('elevenchars').success).toBe(false);
    expect(newPasswordSchema().safeParse('twelve chars').success).toBe(true);
    expect(newPasswordSchema().safeParse('x'.repeat(129)).success).toBe(false);
    const withEmail = newPasswordSchema('nina').safeParse('my-nina-password-1');
    expect(withEmail.success).toBe(false);
    expect(withEmail.error?.issues[0]?.message).toBe("Don’t include your email name in your password.");
    expect(emailLocalPart('Nina@example.test')).toBe('nina');
    expect(passwordChecks('a much longer passphrase', 'nina').every((check) => check.met)).toBe(true);
  });
});

describe('safeNext', () => {
  it('accepts same-app paths only', () => {
    expect(safeNext('/jobs?status=open')).toBe('/jobs?status=open');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('https://evil.example')).toBe('/');
    expect(safeNext('/\\evil.example')).toBe('/');
    expect(safeNext('/sign-in?next=/x')).toBe('/');
    expect(safeNext(null, '/dashboard')).toBe('/dashboard');
  });
});

describe('environment', () => {
  it('names non-production environments', () => {
    expect(resolveEnvironment('staging')).toBe('staging');
    expect(resolveEnvironment()).toBe('test');
    expect(isProduction('production')).toBe(true);
    expect(environmentTitle('development')).toBe('Development environment');
  });
});

describe('helpers', () => {
  it('groups the manual key', () => {
    expect(formatSecret('JBSWY3DPEHPK3PXP')).toBe('JBSW Y3DP EHPK 3PXP');
  });

  it('reads API errors and network failures', () => {
    expect(readError({ status: 423, code: 'ACCOUNT_LOCKED', message: 'Locked', fieldErrors: {} }).code).toBe('ACCOUNT_LOCKED');
    expect(readError(new TypeError('Failed to fetch')).code).toBe('NETWORK_ERROR');
    expect(readError('boom').code).toBe('UNEXPECTED_ERROR');
  });
});
