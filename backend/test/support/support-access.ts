/**
 * Fixtures for the support-access suite: request bodies, ticket references and direct reads of
 * support_grants and support_access_events.
 */
import { eq, sql } from 'drizzle-orm';
import { rowsOf } from '../../src/database/rows';
import { supportGrants } from '../../src/database/schema';
import type { TestApp } from './test-app';

let ticketSeq = 0;

/** A unique case reference (SUP-<digits>). */
export function nextTicket(): string {
  ticketSeq += 1;
  return `SUP-${String(Date.now() % 1_000_000).padStart(6, '0')}${ticketSeq % 100}`.slice(0, 12);
}

export function supportRequestBody(companyId: string, overrides: Record<string, unknown> = {}) {
  return {
    companyId,
    ticket: nextTicket(),
    scopeType: 'user_access',
    durationMinutes: 30,
    reason: 'Check why a coordinator cannot sign in to the portal',
    ...overrides,
  };
}

export async function grantRow(t: TestApp, id: string): Promise<typeof supportGrants.$inferSelect> {
  const [row] = await t.db.systemTx((tx) => tx.select().from(supportGrants).where(eq(supportGrants.id, id)));
  return row;
}

export async function accessEvents(t: TestApp, grantId: string): Promise<Array<{ action: string; result: string; denial_code: string | null; actor_user_id: string }>> {
  return t.db.systemTx(async (tx) =>
    rowsOf(await tx.execute(sql`select action, result, denial_code, actor_user_id from support_access_events where support_grant_id = ${grantId} order by occurred_at`)),
  );
}

/** Moves a pending request's decision window into the past. */
export async function lapseRequest(t: TestApp, id: string): Promise<void> {
  await t.db.systemTx((tx) => tx.execute(sql`update support_grants set request_expires_at = now() - interval '1 minute' where id = ${id}`));
}

/** Moves an active grant's expiry into the past. */
export async function expireGrant(t: TestApp, id: string): Promise<void> {
  await t.db.systemTx((tx) =>
    tx.execute(sql`update support_grants set starts_at = now() - interval '2 hours', expires_at = now() - interval '1 minute' where id = ${id} and status = 'active'`),
  );
}

export async function platformInbox(t: TestApp, userId: string): Promise<Array<{ type: string; title: string; company_id: string | null }>> {
  return t.db.systemTx(async (tx) => rowsOf(await tx.execute(sql`select type, title, company_id from notifications where user_id = ${userId} order by created_at`)));
}
