import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/**
 * Environment configuration. Every value is validated at start-up so the API
 * fails fast on a bad deployment instead of misbehaving at runtime.
 */
const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === 'boolean' ? v : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const csv = (fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  API_PREFIX: z.string().default('api/v1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  /** postgres://user:pass@host:5432/db  |  pglite://./.data/pglite  |  pglite://memory */
  DATABASE_URL: z.string().default('pglite://./.data/pglite'),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(20),
  DATABASE_SSL: bool.default(false),
  /** Run pending migrations automatically at start-up (development convenience). */
  DATABASE_AUTO_MIGRATE: bool.default(false),
  /**
   * Role assumed with SET LOCAL ROLE inside every scoped transaction so row-level
   * security applies even when the connection user owns the tables or is a
   * superuser (PGlite, local Postgres). Created by migration 0002_app_role.
   * Set to an empty string only when the connection user is itself a
   * non-owner role without BYPASSRLS.
   */
  DATABASE_APP_ROLE: z.string().regex(/^[a-z_][a-z0-9_]*$|^$/, 'must be a plain lowercase role name').default('solara_app'),

  JWT_ACCESS_SECRET: z.string().min(32).default('dev-only-access-secret-change-me-0123456789abcdef'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),
  MOBILE_REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(60),
  /** base64 encoded 32 byte key for AES-256-GCM encryption of MFA secrets and similar values. */
  ENCRYPTION_KEY: z.string().default('ZGV2LW9ubHktZW5jcnlwdGlvbi1rZXktMzItYnl0ZXM='),
  MFA_ISSUER: z.string().default('Solara'),
  /**
   * Second factor on the web portals (product decision, December 2026: off, password only). While off, web
   * sign-in and web invitations never ask for a code and step-up confirms the password instead. The field
   * app is not affected. The settings below apply only while this is on.
   */
  WEB_MFA_ENABLED: bool.default(false),
  /** Require TOTP for platform administrators (BRD p13: MFA for administrators). */
  PLATFORM_MFA_REQUIRED: bool.default(true),
  COOKIE_SECURE: bool.default(false),
  COOKIE_DOMAIN: z.string().optional(),

  CORS_ORIGINS: csv('http://localhost:5173,http://localhost:5174,http://localhost:5175'),
  COMPANY_ADMIN_URL: z.string().default('http://localhost:5173'),
  SUPER_ADMIN_URL: z.string().default('http://localhost:5174'),
  /** Public website (website/). Company sign-up, sign-in and password reset links open on COMPANY_ADMIN_URL. */
  WEBSITE_URL: z.string().default('http://localhost:5175'),
  PUBLIC_API_URL: z.string().default('http://localhost:3000'),
  /** Base URL for customer signing links; the token is appended. */
  SIGNING_BASE_URL: z.string().default('http://localhost:5173/sign'),
  /** Deep link scheme for the field app (falls back to the web link). */
  APP_LINK_SCHEME: z.string().default('solara://'),

  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./.data/storage'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('ap-southeast-2'),
  S3_ENDPOINT: z.string().optional(),
  S3_FORCE_PATH_STYLE: bool.default(false),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().default(300),

  /** console logs a redacted line; file writes .eml + .html under MAIL_FILE_DIR (development); smtp sends through nodemailer. */
  MAIL_DRIVER: z.enum(['console', 'file', 'smtp']).default('console'),
  MAIL_FILE_DIR: z.string().default('./.data/mail'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: bool.default(false),
  MAIL_FROM: z.string().default('Solara <no-reply@solara.local>'),

  SMS_DRIVER: z.enum(['console', 'twilio']).default('console'),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM: z.string().optional(),

  PUSH_DRIVER: z.enum(['log', 'fcm']).default('log'),
  FCM_SERVICE_ACCOUNT_JSON: z.string().optional(),

  /**
   * Provider API addresses. The defaults are the providers' own; contract tests and approved relays may
   * replace them. Staging and production accept https only (loadConfig).
   */
  TWILIO_API_BASE_URL: z.string().url().default('https://api.twilio.com'),
  FCM_API_BASE_URL: z.string().url().default('https://fcm.googleapis.com'),
  STRIPE_API_BASE_URL: z.string().url().default('https://api.stripe.com'),
  /** Time allowed for one request to an email, SMS, push or payment provider. */
  PROVIDER_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(15_000),

  /**
   * Malware engine for uploaded documents. none = the built-in content checks only (shown as "No engine
   * configured"); clamd = a ClamAV daemon over TCP. With clamd, a file is usable only after the engine
   * answers "clean" (fail closed).
   */
  ANTIVIRUS_DRIVER: z.enum(['none', 'clamd']).default('none'),
  CLAMD_HOST: z.string().default('localhost'),
  CLAMD_PORT: z.coerce.number().int().positive().default(3310),
  CLAMD_TIMEOUT_MS: z.coerce.number().int().min(100).max(300_000).default(30_000),

  PAYMENTS_PROVIDER: z.enum(['sandbox', 'stripe']).default('sandbox'),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  PAYMENTS_SANDBOX_WEBHOOK_SECRET: z.string().default('sandbox-webhook-secret-change-me'),

  GEOCODER: z.enum(['mock', 'nominatim']).default('mock'),
  NOMINATIM_URL: z.string().default('https://nominatim.openstreetmap.org'),
  /** GEOCODER=mock: optional path to a JSON address dataset (customers/geo DatasetGeocoder). Unset = lookup "not configured". */
  GEOCODER_DATASET: z.string().optional(),

  /**
   * ABN Lookup web services (Australian Business Register) used by the website sign-up. Register at
   * abr.business.gov.au for a GUID. Unset = the checksum is checked and names are typed by the applicant.
   */
  ABR_GUID: z.string().optional(),
  ABR_API_BASE_URL: z.string().url().default('https://abr.business.gov.au'),

  WORKERS_IN_PROCESS: bool.default(true),
  OUTBOX_POLL_MS: z.coerce.number().int().positive().default(2000),
  /** Delivered outbox events are deleted after this many days (OutboxPurgeJob). */
  OUTBOX_RETENTION_DAYS: z.coerce.number().int().positive().default(14),
  /**
   * Express "trust proxy": how req.ip (every per-IP limit) is derived from X-Forwarded-For. `false`
   * (default) ignores the header; a hop count (e.g. 1 behind one AWS ALB) or a comma-separated list
   * of trusted proxy addresses/CIDRs. Tests set 1 because they simulate client IPs with the header.
   */
  TRUST_PROXY: z.string().default('false'),
  /** Skip database connection (used by the OpenAPI export script). */
  OPENAPI_EXPORT: bool.default(false),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(300),
  THROTTLE_TTL_SECONDS: z.coerce.number().int().positive().default(60),

  // ---------------------------------------------------------------- auth module (docs/contracts/auth.md)
  /** Base of field app activation links: {MOBILE_APP_LINK_BASE}/activate?token=... (M32 link mode). */
  MOBILE_APP_LINK_BASE: z.string().default('solara://app'),
  /** Breached-password check: `local` uses the bundled list, `off` skips it. */
  PASSWORD_BREACH_CHECK: z.enum(['local', 'off']).default('local'),
  /**
   * In-memory burst guard per client IP and minute on public credential endpoints, in front of the
   * configurable database-backed limit (security.signInAttemptsPerMinute, shared by every instance).
   */
  AUTH_THROTTLE_LIMIT: z.coerce.number().int().positive().default(30),
});

export type AppConfig = z.infer<typeof envSchema>;

let cached: AppConfig | undefined;

let envFileLoaded = false;

/** Loads backend/.env (if present) into process.env once; real environment variables take precedence. */
function loadEnvFile(): void {
  if (envFileLoaded) return;
  envFileLoaded = true;
  if (process.env.NODE_ENV === 'test' || process.env.SOLARA_SKIP_ENV_FILE === 'true') return;
  const file = resolve(process.cwd(), '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

export function loadConfig(source?: Record<string, string | undefined>): AppConfig {
  if (!source) {
    loadEnvFile();
    source = process.env;
  }
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const cfg = parsed.data;
  if (cfg.APP_ENV === 'production' || cfg.APP_ENV === 'staging') {
    if (cfg.JWT_ACCESS_SECRET.startsWith('dev-only')) throw new Error('JWT_ACCESS_SECRET must be set outside development');
    if (cfg.ENCRYPTION_KEY === 'ZGV2LW9ubHktZW5jcnlwdGlvbi1rZXktMzItYnl0ZXM=') throw new Error('ENCRYPTION_KEY must be set outside development');
    if (cfg.DATABASE_URL.startsWith('pglite://')) throw new Error('PGlite is for development and tests only');
    for (const key of ['TWILIO_API_BASE_URL', 'FCM_API_BASE_URL', 'STRIPE_API_BASE_URL', 'ABR_API_BASE_URL'] as const) {
      if (!cfg[key].startsWith('https://')) throw new Error(`${key} must use https outside development`);
    }
    if (cfg.MAIL_DRIVER === 'file') throw new Error('MAIL_DRIVER=file writes message bodies to disk and is for development only');
  }
  return cfg;
}

export function config(): AppConfig {
  if (!cached) cached = loadConfig();
  return cached;
}

/** Test helper: replace the cached configuration. */
export function overrideConfig(values: Partial<Record<keyof AppConfig, unknown>>): AppConfig {
  cached = loadConfig({ ...process.env, ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])) });
  return cached;
}

export const APP_CONFIG = Symbol('APP_CONFIG');
