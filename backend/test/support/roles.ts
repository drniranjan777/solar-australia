/**
 * Roles fixtures for e2e suites: role request bodies (C50) and direct lookups in system scope.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { roles } from '../../src/database/schema';
import type { TestApp } from './test-app';

let seq = 0;

export interface RoleBodyGrant {
  permission: string;
  web: boolean;
  app: boolean;
}

/** A valid custom role body: web-only job viewing unless overridden. */
export function roleBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  seq += 1;
  return {
    name: `Test role ${Date.now().toString(36)}${seq}`,
    description: 'Created by the roles e2e suite.',
    accessScope: 'company',
    webAccess: true,
    appAccess: false,
    grants: [
      { permission: 'jobs.read', web: true, app: false },
      { permission: 'dashboard.read', web: true, app: false },
    ] satisfies RoleBodyGrant[],
    ...overrides,
  };
}

/** Id of a seeded system company role (e.g. 'installer'). */
export async function systemRoleId(t: TestApp, code: string): Promise<string> {
  const [row] = await t.db.systemTx((tx) =>
    tx.select({ id: roles.id }).from(roles).where(and(eq(roles.scope, 'company'), eq(roles.kind, 'system'), eq(roles.code, code), isNull(roles.companyId))).limit(1),
  );
  if (!row) throw new Error(`System role ${code} not seeded`);
  return row.id;
}

/** Custom role id by name within a company. */
export async function customRoleId(t: TestApp, companyId: string, name: string): Promise<string> {
  const [row] = await t.db.systemTx((tx) => tx.select({ id: roles.id }).from(roles).where(and(eq(roles.companyId, companyId), eq(roles.name, name))).limit(1));
  if (!row) throw new Error(`Role ${name} not found`);
  return row.id;
}
