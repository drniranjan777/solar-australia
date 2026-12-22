import type { ExtractTablesWithRelations } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from 'drizzle-orm/pg-core';
import type * as schema from './schema';

export type Schema = typeof schema;
/** Database handle (node-postgres in production, PGlite in development/tests). */
export type Db = PgDatabase<PgQueryResultHKT, Schema>;
/** Transaction handle. Every service query runs on one of these. */
export type Tx = PgTransaction<PgQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>;
export type DbOrTx = Db | Tx;

/** Row-level security scope applied to a transaction. */
export type TxScope =
  | { kind: 'tenant'; companyId: string; userId?: string }
  | { kind: 'platform'; userId?: string }
  | { kind: 'system' };
