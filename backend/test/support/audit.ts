import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { platformMemberships, rolePermissions, roles } from '../../src/database/schema';
import { AccessLogService, type LocationAccessInput } from '../../src/modules/audit/access-log.service';
import { createUser, type TestUser } from './auth';
import type { TestApp } from './test-app';

/**
 * A platform user whose role grants exactly the given permissions (a throw-away platform system role),
 * e.g. to prove that a route answers 403 without platform.audit.read, which every seeded role holds.
 */
export async function createPlatformUserWithPermissions(t: TestApp, permissions: string[]): Promise<TestUser> {
  const user = await createUser(t, { mfa: true });
  const roleId = randomUUID();
  const code = `test_role_${randomBytes(4).toString('hex')}`;
  await t.db.systemTx(async (tx) => {
    await tx.insert(roles).values({ id: roleId, scope: 'platform', kind: 'system', code, name: `Test ${code}` });
    if (permissions.length) await tx.insert(rolePermissions).values(permissions.map((permission) => ({ roleId, permission })));
    await tx.insert(platformMemberships).values({ id: randomUUID(), userId: user.userId, roleId, status: 'active', activatedAt: new Date() });
  });
  return user;
}

export interface TestAuditEvent {
  action: string;
  entityType?: string;
  entityId?: string | null;
  companyId?: string | null;
  jobId?: string | null;
  actorType?: 'user' | 'system' | 'support' | 'signer' | 'provider';
  actorUserId?: string | null;
  actorLabel?: string | null;
  summary?: string | null;
  referenceDisplay?: string | null;
  module?: string | null;
  result?: string | null;
  reason?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  correlationId?: string | null;
  createdAt?: Date;
}

/** Appends an audit entry in system scope (the chain trigger assigns seq, prev_hash and hash). Returns its id. */
export async function insertAuditEvent(t: TestApp, e: TestAuditEvent): Promise<string> {
  const id = randomUUID();
  await t.db.systemTx((tx) =>
    tx.execute(sql`
      insert into audit_logs (id, company_id, actor_user_id, actor_type, actor_label, action, module, entity_type, entity_id, job_id, summary,
        reference_display, result, before, after, reason, correlation_id, created_at)
      values (${id}::uuid, ${e.companyId ?? null}, ${e.actorUserId ?? null}, ${e.actorType ?? (e.actorUserId ? 'user' : 'system')}, ${e.actorLabel ?? null},
        ${e.action}, ${e.module ?? null}, ${e.entityType ?? 'test_entity'}, ${e.entityId ?? null}, ${e.jobId ?? null}, ${e.summary ?? null},
        ${e.referenceDisplay ?? null}, ${e.result ?? null},
        ${e.before ? JSON.stringify(e.before) : null}::jsonb, ${e.after ? JSON.stringify(e.after) : null}::jsonb,
        ${e.reason ?? null}, ${e.correlationId ?? null}, ${(e.createdAt ?? new Date()).toISOString()}::timestamptz)`),
  );
  return id;
}

/** Records a location read through the real AccessLogService (system scope, no request: actor "system"). */
export async function recordLocationAccess(t: TestApp, input: LocationAccessInput): Promise<void> {
  const service = t.app.get(AccessLogService);
  await t.db.systemTx((tx) => service.record(input, tx));
}
