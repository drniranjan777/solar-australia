/**
 * E2E harness: boots the real AppModule against in-memory PGlite with every
 * migration and the reference seed applied, behind the same HTTP setup as
 * production (prefix, cookies, CORS, guard, filter, validation).
 *
 *   const t = await createTestApp();
 *   const res = await t.http.get('/api/v1/health').expect(200);
 *   await t.drainOutbox();          // run queued emails/SMS/PDF work now
 *   await t.close();
 */
import 'reflect-metadata';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MiddlewareConsumer, NestModule, Type } from '@nestjs/common';
import { Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { overrideConfig } from '../../src/config/env';
import { DbService } from '../../src/database/db.service';
import { runMigrations } from '../../src/database/migrate';
import { OutboxProcessor } from '../../src/core/outbox/outbox.processor';

export const API = '/api/v1';

export interface TestApp {
  app: NestExpressApplication;
  /** supertest bound to the running app: t.http.get(`${API}/...`). */
  http: ReturnType<typeof request>;
  db: DbService;
  /** Processes all due outbox events (messages, PDFs, provider calls). */
  drainOutbox(): Promise<number>;
  close(): Promise<void>;
}

export interface TestAppOptions {
  /** Extra environment overrides, e.g. { PLATFORM_MFA_REQUIRED: 'true' }. */
  env?: Record<string, string>;
  /** Runs after migrations (and the reference seed when available) but before the app starts. */
  seed?: (db: DbService) => Promise<void>;
  /**
   * Boot only these feature modules (plus the core module) instead of every module in
   * src/modules/index.ts, e.g. { modules: [NotificationsModule] }. A module's e2e suite then does not
   * depend on unrelated modules. Test-only modules (a controller exercising a decorator) work too.
   * Default: the full AppModule.
   */
  modules?: Type<unknown>[];
}

export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const storageDir = mkdtempSync(join(tmpdir(), 'solara-test-'));
  overrideConfig({
    NODE_ENV: 'test',
    APP_ENV: 'test',
    DATABASE_URL: 'pglite://memory',
    WORKERS_IN_PROCESS: 'false',
    THROTTLE_LIMIT: '100000',
    // The suites simulate client IPs with X-Forwarded-For, as if behind one proxy.
    TRUST_PROXY: '1',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_DIR: storageDir,
    MAIL_DRIVER: 'console',
    SMS_DRIVER: 'console',
    PAYMENTS_PROVIDER: 'sandbox',
    GEOCODER: 'mock',
    // The suites sign in with a second factor; auth-password-only.e2e-spec.ts covers the default (off).
    WEB_MFA_ENABLED: 'true',
    LOG_LEVEL: 'error',
    ...options.env,
  });

  // Imported after the configuration override so module metadata sees test settings.
  const { configureApp } = await import('../../src/app.setup');
  const rootModule = options.modules ? await selectiveRoot(options.modules) : (await import('../../src/app.module')).AppModule;
  const moduleRef = await Test.createTestingModule({ imports: [rootModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true, logger: ['error'] });
  configureApp(app);

  const db = app.get(DbService);
  await runMigrations(db);
  await seedReferenceData(db);
  if (options.seed) await options.seed(db);
  await app.init();

  const outbox = app.get(OutboxProcessor);
  return {
    app,
    http: request(app.getHttpServer()),
    db,
    drainOutbox: () => outbox.drain(),
    close: async () => {
      await app.close();
      rmSync(storageDir, { recursive: true, force: true });
    },
  };
}

/** A root module like AppModule (core module + request context middleware) with only the given feature modules. */
async function selectiveRoot(modules: Type<unknown>[]): Promise<Type<unknown>> {
  const [{ CoreModule }, { RequestContextMiddleware }] = await Promise.all([
    import('../../src/core/core.module'),
    import('../../src/common/context/request-context.middleware'),
  ]);
  class SelectiveTestModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
      consumer.apply(RequestContextMiddleware).forRoutes('{*splat}');
    }
  }
  Module({ imports: [CoreModule, ...modules] })(SelectiveTestModule);
  return SelectiveTestModule;
}

/** Loads the reference seed (system roles, permissions, templates) when the seed module exists. */
async function seedReferenceData(db: DbService): Promise<void> {
  let mod: { seedReference?: (db: DbService) => Promise<void> } | undefined;
  try {
    mod = (await import('../../src/database/seed/reference')) as typeof mod;
  } catch (err) {
    if ((err as { code?: string }).code !== 'MODULE_NOT_FOUND') throw err;
  }
  if (mod?.seedReference) await mod.seedReference(db);
}
