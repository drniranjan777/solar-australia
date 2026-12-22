import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { config } from '../config/env';
import { RequestContext } from '../common/context/request-context';
import { ForbiddenError } from '../common/errors/app-errors';
import * as schema from './schema';
import type { Db, Tx, TxScope } from './db.types';

interface Ambient {
  tx: Tx;
  scope: TxScope;
}

/**
 * Owns the database connection and the transaction discipline:
 *
 *  - tx()          tenant-scoped transaction for the current request's company
 *                  (or platform scope for platform sessions). Sets the GUCs that
 *                  PostgreSQL row-level security policies read, so RLS acts as a
 *                  second isolation layer behind service-level scoping (BRD p14).
 *  - tenantTx()    explicit tenant scope (workers, signing links, support grants).
 *  - platformTx()  platform scope; only for platform sessions/system code.
 *  - systemTx()    unrestricted scope for migrations, seeds and workers.
 *
 * Nested calls reuse the ambient transaction, so a service can call another
 * service and both writes commit atomically.
 */
@Injectable()
export class DbService implements OnModuleDestroy {
  private readonly logger = new Logger(DbService.name);
  private readonly ambient = new AsyncLocalStorage<Ambient>();
  private handle?: Db;
  private closeFn?: () => Promise<void>;
  private connecting?: Promise<Db>;
  /** 'postgres' or 'pglite' */
  driver: 'postgres' | 'pglite' = 'postgres';

  /** Connects lazily on first use (the OpenAPI exporter never connects). */
  async connect(): Promise<Db> {
    if (this.handle) return this.handle;
    if (!this.connecting) this.connecting = this.open();
    return this.connecting;
  }

  private async open(): Promise<Db> {
    const url = config().DATABASE_URL;
    if (url.startsWith('pglite://')) {
      this.driver = 'pglite';
      const { PGlite } = await import('@electric-sql/pglite');
      const { drizzle } = await import('drizzle-orm/pglite');
      const target = url.slice('pglite://'.length);
      let client: InstanceType<typeof PGlite>;
      if (target === 'memory' || target === '') {
        client = new PGlite();
      } else {
        const dir = resolve(process.cwd(), target);
        mkdirSync(dir, { recursive: true });
        client = new PGlite(dir);
      }
      await client.waitReady;
      this.handle = drizzle(client, { schema, casing: 'snake_case' }) as unknown as Db;
      this.closeFn = async () => {
        await client.close();
      };
      this.logger.log(`Connected to PGlite (${target || 'memory'})`);
    } else {
      this.driver = 'postgres';
      const { Pool } = await import('pg');
      const { drizzle } = await import('drizzle-orm/node-postgres');
      const pool = new Pool({
        connectionString: url,
        max: config().DATABASE_POOL_MAX,
        ssl: config().DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
        application_name: 'solara-api',
      });
      pool.on('error', (err) => this.logger.error(`PostgreSQL pool error: ${err.message}`));
      this.handle = drizzle(pool, { schema, casing: 'snake_case' }) as unknown as Db;
      this.closeFn = async () => {
        await pool.end();
      };
      this.logger.log('Connected to PostgreSQL');
    }
    return this.handle;
  }

  /** Raw handle WITHOUT tenant scope. Only for infrastructure code that sets its own scope. */
  async raw(): Promise<Db> {
    return this.connect();
  }

  /** The transaction currently in progress on this async path, if any. */
  currentTx(): Tx | undefined {
    return this.ambient.getStore()?.tx;
  }

  /**
   * Runs fn in a transaction scoped to the authenticated request:
   * tenant scope for company/field sessions and signing links, platform scope
   * for platform sessions. Reuses an ambient transaction when present.
   */
  async tx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const existing = this.ambient.getStore();
    if (existing) return fn(existing.tx);
    const store = RequestContext.current();
    const actor = store?.actor;
    if (actor?.companyId) return this.run({ kind: 'tenant', companyId: actor.companyId, userId: actor.userId }, fn);
    if (store?.signing) return this.run({ kind: 'tenant', companyId: store.signing.companyId }, fn);
    if (actor?.surface === 'platform') return this.run({ kind: 'platform', userId: actor.userId }, fn);
    // Unauthenticated public routes (login, invitation acceptance, webhooks) run with system scope;
    // those services must scope every query explicitly.
    return this.run({ kind: 'system' }, fn);
  }

  /** Transaction scoped to one tenant (workers, signing links, approved support grants). */
  async tenantTx<T>(companyId: string, fn: (tx: Tx) => Promise<T>, userId?: string): Promise<T> {
    const existing = this.ambient.getStore();
    if (existing) {
      if (existing.scope.kind === 'tenant' && existing.scope.companyId !== companyId) {
        throw new ForbiddenError('Cross-tenant operation blocked.', 'CROSS_TENANT');
      }
      return fn(existing.tx);
    }
    return this.run({ kind: 'tenant', companyId, userId }, fn);
  }

  /**
   * Platform scope for a signed-in platform user; callers must already have verified a platform
   * permission. Fails closed without a platform actor: a platform transaction without a user would be
   * system scope (app_is_system()), which also reads tenant-private customer data. Workers and
   * unauthenticated flows that need unrestricted scope call systemTx() explicitly.
   */
  async platformTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const existing = this.ambient.getStore();
    if (existing) return fn(existing.tx);
    const actor = RequestContext.actor();
    if (!actor || actor.surface !== 'platform' || !actor.userId) {
      throw new ForbiddenError('Platform scope requires a platform session.', 'PLATFORM_ONLY');
    }
    return this.run({ kind: 'platform', userId: actor.userId }, fn);
  }

  /** Unrestricted scope for migrations, seeds, auth bootstrap and background workers. */
  async systemTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const existing = this.ambient.getStore();
    if (existing) return fn(existing.tx);
    return this.run({ kind: 'system' }, fn);
  }

  private async run<T>(scope: TxScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const db = await this.connect();
    const appRole = config().DATABASE_APP_ROLE;
    return db.transaction(async (tx) => {
      const companyId = scope.kind === 'tenant' ? scope.companyId : '';
      const userId = scope.kind !== 'system' ? (scope.userId ?? '') : '';
      const platform = scope.kind === 'tenant' ? 'off' : 'on';
      const requestId = RequestContext.requestId() ?? '';
      // set_config('role', ...) is SET LOCAL ROLE: RLS applies even to table owners/superusers.
      await tx.execute(
        appRole
          ? sql`select set_config('role', ${appRole}, true), set_config('app.company_id', ${companyId}, true), set_config('app.user_id', ${userId}, true), set_config('app.is_platform', ${platform}, true), set_config('app.request_id', ${requestId}, true)`
          : sql`select set_config('app.company_id', ${companyId}, true), set_config('app.user_id', ${userId}, true), set_config('app.is_platform', ${platform}, true), set_config('app.request_id', ${requestId}, true)`,
      );
      return this.ambient.run({ tx: tx as unknown as Tx, scope }, () => fn(tx as unknown as Tx));
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.closeFn) await this.closeFn();
    this.handle = undefined;
    this.connecting = undefined;
  }
}
