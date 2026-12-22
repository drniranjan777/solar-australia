/**
 * Environment guards for development tooling (demo seed, dev:otp, db:reset).
 *
 * Demo data and the dev OTP helper are for development and staging only. They refuse to run when
 * NODE_ENV=production (unless APP_ENV=staging says this is a staging deployment built in production mode)
 * and always when APP_ENV=production. db:reset is stricter: development and test only.
 */

import { DEFAULT_DEMO_PASSWORD, DEFAULT_DEMO_TOTP_SEED } from './credentials';

export type EnvLike = Record<string, string | undefined>;

export class DevToolRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DevToolRefusedError';
  }
}

const norm = (v: string | undefined) => (v ?? '').trim().toLowerCase();

/** True when demo data and dev:otp may run (development, test and staging). */
export function isDemoAllowed(env: EnvLike = process.env): boolean {
  const nodeEnv = norm(env.NODE_ENV);
  const appEnv = norm(env.APP_ENV);
  if (appEnv === 'production') return false;
  if (nodeEnv === 'production' && appEnv !== 'staging') return false;
  return true;
}

export function assertDemoAllowed(tool: string, env: EnvLike = process.env): void {
  if (!isDemoAllowed(env)) {
    throw new DevToolRefusedError(
      `${tool} is for development and staging only and refuses to run in production ` +
        `(NODE_ENV=${env.NODE_ENV ?? ''}, APP_ENV=${env.APP_ENV ?? ''}).`,
    );
  }
  // The repository publishes the default demo password and TOTP seed: a reachable deployment must use its own.
  if (isStagingLike(env)) {
    const missing = [
      !env.DEMO_PASSWORD?.length || env.DEMO_PASSWORD === DEFAULT_DEMO_PASSWORD ? 'DEMO_PASSWORD' : null,
      !env.DEMO_TOTP_SEED?.length || env.DEMO_TOTP_SEED === DEFAULT_DEMO_TOTP_SEED ? 'DEMO_TOTP_SEED' : null,
    ].filter((v): v is string => v !== null);
    if (missing.length) {
      throw new DevToolRefusedError(
        `${tool} on staging needs its own ${missing.join(' and ')} (the repository defaults are public); set ${missing.length > 1 ? 'them' : 'it'} and run again.`,
      );
    }
  }
}

/** Staging, or a production build used as staging: anything other than local development and tests. */
function isStagingLike(env: EnvLike): boolean {
  return norm(env.APP_ENV) === 'staging' || norm(env.NODE_ENV) === 'production';
}

/** db:reset wipes the database: development and test only. */
export function assertResetAllowed(env: EnvLike = process.env): void {
  const nodeEnv = norm(env.NODE_ENV);
  const appEnv = norm(env.APP_ENV);
  if (nodeEnv === 'production' || appEnv === 'production' || appEnv === 'staging') {
    throw new DevToolRefusedError(
      `db:reset deletes every record and is for development only; refusing to run (NODE_ENV=${env.NODE_ENV ?? ''}, APP_ENV=${env.APP_ENV ?? ''}).`,
    );
  }
}
