import { and, eq, isNull, sql } from 'drizzle-orm';
import { rowsOf } from '../../src/database/rows';
import { roles } from '../../src/database/schema';
import type { TestApp } from './test-app';

/** Id of a seeded platform system role (platform_owner, platform_admin, ...). */
export async function platformRoleId(t: TestApp, code: string): Promise<string> {
  const [role] = await t.db.systemTx((tx) =>
    tx
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.scope, 'platform'), eq(roles.code, code), isNull(roles.companyId)))
      .limit(1),
  );
  if (!role) throw new Error(`Platform role "${code}" is not seeded`);
  return role.id;
}

/** Active, non-revoked sessions of a user. */
export async function openSessions(t: TestApp, userId: string): Promise<number> {
  const [row] = await t.db.systemTx(async (tx) =>
    rowsOf<{ n: number }>(await tx.execute(sql`select count(*)::int as n from sessions where user_id = ${userId}::uuid and revoked_at is null and expires_at > now()`)),
  );
  return Number(row?.n ?? 0);
}
