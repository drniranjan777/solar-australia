/**
 * Helpers for the platform-settings and communications (platform API) e2e suites.
 */
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { rowsOf } from '../../src/database/rows';
import { messageDeliveries, outboxEvents, platformMemberships, rolePermissions, roles } from '../../src/database/schema';
import { createUser, type TestUser, type UserOptions } from './auth';
import type { TestApp } from './test-app';

/**
 * A platform user whose role grants exactly the given permissions (a throw-away system role: platform
 * roles carry no company, so test roles are inserted as system roles with a unique code).
 */
export async function createPlatformUserWith(t: TestApp, permissions: string[], options: UserOptions = {}): Promise<TestUser> {
  const user = await createUser(t, { ...options, mfa: options.mfa ?? true });
  const roleId = randomUUID();
  await t.db.systemTx(async (tx) => {
    await tx.insert(roles).values({ id: roleId, scope: 'platform', kind: 'system', code: `test_${roleId.slice(0, 8)}`, name: `Test role ${roleId.slice(0, 8)}` });
    if (permissions.length) await tx.insert(rolePermissions).values(permissions.map((permission) => ({ roleId, permission, scope: 'company' as const })));
    await tx.insert(platformMemberships).values({ id: randomUUID(), userId: user.userId, roleId, status: 'active', title: 'Tester', activatedAt: new Date() });
  });
  return user;
}

export interface SeededDelivery {
  id: string;
  reference: string;
  outboxEventId: string;
}

/**
 * Inserts a delivery record and the outbox event it came from (as the delivery handler would have),
 * for message log and retry tests.
 */
export async function seedDelivery(
  t: TestApp,
  input: {
    reference: string;
    companyId: string | null;
    channel?: 'email' | 'sms' | 'push';
    status: 'queued' | 'sent' | 'delivered' | 'retry' | 'failed' | 'cancelled';
    templateKey?: string;
    triggerKey?: string | null;
    userId?: string | null;
    subject?: string;
    masked?: string;
    payload?: Record<string, unknown>;
    outboxStatus?: 'pending' | 'done' | 'failed';
    queuedAt?: Date;
    isTest?: boolean;
  },
): Promise<SeededDelivery> {
  const id = randomUUID();
  const eventId = randomUUID();
  const channel = input.channel ?? 'email';
  const now = input.queuedAt ?? new Date();
  await t.db.systemTx(async (tx) => {
    await tx.insert(outboxEvents).values({
      id: eventId,
      topic: 'message.send',
      payload: input.payload ?? { channel, to: { userId: input.userId ?? null, email: 'lena.ng@example.test', mobile: '+61412345821' }, templateKey: input.templateKey ?? 'correction_request', variables: {} },
      companyId: input.companyId,
      status: input.outboxStatus ?? (input.status === 'failed' ? 'failed' : 'done'),
      attempts: input.status === 'failed' ? 5 : 1,
      maxAttempts: 5,
    });
    await tx.insert(messageDeliveries).values({
      id,
      reference: input.reference,
      companyId: input.companyId,
      channel,
      triggerKey: input.triggerKey === undefined ? 'correction_request' : input.triggerKey,
      templateKey: input.templateKey ?? 'correction_request',
      recipientType: input.companyId ? 'company_user' : 'platform_user',
      recipientUserId: input.userId ?? null,
      recipientHash: 'a'.repeat(64),
      recipientMasked: input.masked ?? (channel === 'sms' ? '+61 4•• ••• 821' : 'l•••@example.test'),
      provider: 'console',
      status: input.status,
      attempts: input.status === 'failed' ? 5 : 1,
      maxAttempts: 5,
      subject: input.subject ?? 'One battery serial is missing',
      sentAt: ['sent', 'delivered'].includes(input.status) ? now : null,
      deliveredAt: input.status === 'delivered' ? now : null,
      failedAt: input.status === 'failed' ? now : null,
      lastErrorCode: input.status === 'failed' ? 'SMS_PROVIDER_UNAVAILABLE' : null,
      lastError: input.status === 'failed' ? 'The SMS provider could not be reached.' : null,
      nextAttemptAt: input.status === 'retry' ? new Date(now.getTime() + 60_000) : null,
      cancelledAt: input.status === 'cancelled' ? now : null,
      cancelReason: input.status === 'cancelled' ? 'The recipient has no mobile number for this message.' : null,
      isTest: input.isTest ?? false,
      dedupeKey: `outbox:${eventId}`,
      queuedAt: now,
    });
  });
  return { id, reference: input.reference, outboxEventId: eventId };
}

export async function deliveryById(t: TestApp, id: string) {
  const [row] = await t.db.systemTx((tx) => tx.select().from(messageDeliveries).where(eq(messageDeliveries.id, id)).limit(1));
  return row!;
}

export async function integrationRow(t: TestApp, kind: string) {
  const rows = await t.db.systemTx(async (tx) =>
    rowsOf<{ id: string; status: string; mode: string; provider: string; secret_refs: Record<string, string>; secret_last4: Record<string, string>; is_active: boolean; last_test_result: Record<string, unknown> | null }>(
      await tx.execute(sql`select id, status, mode, provider, secret_refs, secret_last4, is_active, last_test_result from integration_settings where kind = ${kind} and is_active`),
    ),
  );
  return rows[0];
}

/** Every audit entry of an action, newest last, with its snapshots. */
export async function auditEntries(t: TestApp, action: string) {
  return t.db.systemTx(async (tx) =>
    rowsOf<{ action: string; entity_id: string | null; company_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string | null; summary: string | null }>(
      await tx.execute(sql`select action, entity_id, company_id, before, after, reason, summary from audit_logs where action = ${action} order by created_at asc, seq asc`),
    ),
  );
}
