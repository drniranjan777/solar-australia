import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, pk, table, tstz } from './_common';

/*
 * Request infrastructure that is not a business record: idempotency keys for create, commit, publish,
 * schedule and payment POSTs (CONVENTIONS §2.1, BRD p13 "retries never duplicate"). RLS: nullable
 * tenant (company_id NULL for platform sessions), see 0001_security_policies.sql.
 */

export const IDEMPOTENCY_KEY_STATUSES = ['in_progress', 'completed'] as const;
export type IdempotencyKeyStatus = (typeof IDEMPOTENCY_KEY_STATUSES)[number];

/**
 * One row per actor scope and Idempotency-Key header. The first request reserves the key
 * (in_progress), runs the handler and stores the response (completed); a repeat with the same key and
 * the same request fingerprint returns the stored status and body, a different fingerprint is 409
 * IDEMPOTENCY_KEY_REUSED and a repeat while the first is running is 409 IDEMPOTENCY_IN_PROGRESS.
 * A failed request releases its key so the client can retry. Rows expire after 24 hours and are
 * purged by the scheduled job "idempotency.purge".
 */
export const idempotencyKeys = table(
  'idempotency_keys',
  {
    id: pk(),
    /** Actor scope: "user:<userId>:company:<companyId>", "user:<userId>:platform" or "signing:<tokenId>". */
    scope: text().notNull(),
    /** The client's Idempotency-Key header (a UUID per user intent). */
    key: text().notNull(),
    /** Tenant of the session; null for platform sessions. */
    companyId: uuid(),
    userId: uuid(),
    signingTokenId: uuid(),
    method: text().notNull(),
    /** Request path (with query string) the key was first used for. */
    path: text().notNull(),
    /** sha256 of method, path and canonical JSON body. */
    requestHash: text().notNull(),
    status: text({ enum: IDEMPOTENCY_KEY_STATUSES }).notNull().default('in_progress'),
    responseStatus: integer(),
    responseBody: jsonb().$type<unknown>(),
    /** An in-progress reservation older than this is treated as abandoned (crashed process). */
    lockedUntil: tstz().notNull(),
    createdAt: createdAt(),
    completedAt: tstz(),
    expiresAt: tstz().notNull(),
  },
  (t) => [
    uniqueIndex('idempotency_keys_scope_key_uq').on(t.scope, t.key),
    index('idempotency_keys_expires_idx').on(t.expiresAt),
    check('idempotency_keys_hash_ck', sql`${t.requestHash} ~ '^[0-9a-f]{64}$'`),
    check('idempotency_keys_key_ck', sql`char_length(${t.key}) between 1 and 255`),
    check(
      'idempotency_keys_completed_ck',
      sql`(${t.status} = 'completed') = (${t.completedAt} is not null) and (${t.status} <> 'completed' or ${t.responseStatus} between 100 and 599)`,
    ),
    check('idempotency_keys_principal_ck', sql`${t.userId} is not null or ${t.signingTokenId} is not null`),
  ],
);
