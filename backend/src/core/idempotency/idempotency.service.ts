import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { and, eq, lt } from 'drizzle-orm';
import { ConflictError } from '../../common/errors/app-errors';
import { DbService } from '../../database/db.service';
import { affectedRows } from '../../database/rows';
import { idempotencyKeys } from '../../database/schema';

/** Keys are kept (and replayed) for 24 hours (CONVENTIONS §2.1). */
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
/** A reservation not completed within this time is treated as abandoned (process crash). */
export const IDEMPOTENCY_LOCK_MS = 2 * 60 * 1000;

/** Who the key belongs to: one user in one tenant (or the platform), or one customer signing link. */
export interface IdempotencyPrincipal {
  scope: string;
  companyId: string | null;
  userId: string | null;
  signingTokenId: string | null;
}

export interface IdempotencyRequest {
  principal: IdempotencyPrincipal;
  key: string;
  method: string;
  path: string;
  requestHash: string;
}

export type IdempotencyBegin = { kind: 'proceed'; id: string } | { kind: 'replay'; status: number; body: unknown };

/** JSON with object keys sorted, so {a,b} and {b,a} hash the same. */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/** Fingerprint of a request: method, path (with query) and canonical body. */
export function requestFingerprint(method: string, path: string, body: unknown): string {
  return createHash('sha256').update(`${method.toUpperCase()}\n${path}\n${canonicalJson(body ?? null)}`).digest('hex');
}

/** Converts a handler result into the JSON value the client receives (Dates become ISO strings). */
export function toStoredBody(body: unknown): unknown {
  if (body === undefined || body === null) return null;
  if (Buffer.isBuffer(body) || typeof (body as { pipe?: unknown }).pipe === 'function' || typeof (body as { getStream?: unknown }).getStream === 'function') {
    return null;
  }
  const text = JSON.stringify(body);
  return text === undefined ? null : (JSON.parse(text) as unknown);
}

/**
 * Stores Idempotency-Key reservations and responses (CONVENTIONS §2.1). Every call runs in the
 * request's own scope (tenant, platform or signing), and keys are additionally namespaced by actor,
 * so one user's key never collides with another's.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly db: DbService) {}

  /**
   * Reserves the key, or answers with the stored response. Commits before the handler runs so a
   * concurrent duplicate sees the reservation.
   */
  async begin(req: IdempotencyRequest, now = new Date()): Promise<IdempotencyBegin> {
    const lockedUntil = new Date(now.getTime() + IDEMPOTENCY_LOCK_MS);
    const expiresAt = new Date(now.getTime() + IDEMPOTENCY_TTL_MS);
    return this.db.tx(async (tx) => {
      const [inserted] = await tx
        .insert(idempotencyKeys)
        .values({
          scope: req.principal.scope,
          key: req.key,
          companyId: req.principal.companyId,
          userId: req.principal.userId,
          signingTokenId: req.principal.signingTokenId,
          method: req.method,
          path: req.path,
          requestHash: req.requestHash,
          status: 'in_progress',
          lockedUntil,
          expiresAt,
        })
        .onConflictDoNothing({ target: [idempotencyKeys.scope, idempotencyKeys.key] })
        .returning({ id: idempotencyKeys.id });
      if (inserted) return { kind: 'proceed', id: inserted.id };

      const [existing] = await tx
        .select()
        .from(idempotencyKeys)
        .where(and(eq(idempotencyKeys.scope, req.principal.scope), eq(idempotencyKeys.key, req.key)))
        .for('update')
        .limit(1);
      if (!existing) {
        // Not visible in this scope (cannot happen for a well-formed scope); never reuse silently.
        throw new ConflictError('IDEMPOTENCY_IN_PROGRESS', 'This request is already being processed. Wait a moment and try again.');
      }

      const expired = existing.expiresAt <= now;
      const abandoned = existing.status === 'in_progress' && existing.lockedUntil <= now;
      if (expired || abandoned) {
        await tx
          .update(idempotencyKeys)
          .set({
            method: req.method,
            path: req.path,
            requestHash: req.requestHash,
            status: 'in_progress',
            responseStatus: null,
            responseBody: null,
            completedAt: null,
            lockedUntil,
            expiresAt,
          })
          .where(eq(idempotencyKeys.id, existing.id));
        return { kind: 'proceed', id: existing.id };
      }

      if (existing.requestHash !== req.requestHash) {
        throw new ConflictError(
          'IDEMPOTENCY_KEY_REUSED',
          'This request key was already used for a different request. Start the action again to send it as a new request.',
        );
      }
      if (existing.status === 'in_progress') {
        throw new ConflictError('IDEMPOTENCY_IN_PROGRESS', 'This request is already being processed. Wait a moment and try again.');
      }
      return { kind: 'replay', status: existing.responseStatus ?? 200, body: existing.responseBody ?? null };
    });
  }

  /** Stores the successful response for replay. */
  async complete(id: string, status: number, body: unknown): Promise<void> {
    await this.db.tx((tx) =>
      tx
        .update(idempotencyKeys)
        .set({ status: 'completed', responseStatus: status, responseBody: toStoredBody(body), completedAt: new Date() })
        .where(and(eq(idempotencyKeys.id, id), eq(idempotencyKeys.status, 'in_progress'))),
    );
  }

  /** Releases a reservation whose request failed, so a retry with the same key runs again. */
  async release(id: string): Promise<void> {
    await this.db.tx((tx) => tx.delete(idempotencyKeys).where(and(eq(idempotencyKeys.id, id), eq(idempotencyKeys.status, 'in_progress'))));
  }

  /** Deletes expired keys (scheduled job "idempotency.purge"). */
  async purgeExpired(now = new Date()): Promise<number> {
    return this.db.systemTx(async (tx) => affectedRows(await tx.delete(idempotencyKeys).where(lt(idempotencyKeys.expiresAt, now))));
  }
}
