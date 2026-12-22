/**
 * Reference seed: data every environment needs: system roles and their permission grants, platform
 * settings, job types, message templates and delivery rules, sample declaration wording and the global task
 * library with the PV and PVB checklists. Idempotent: safe to run on every deploy and in every test
 * database. Module-owned reference data is added by registering a seeder in REFERENCE_SEEDERS below.
 *
 * `npm run db:seed` runs it; demo data (development and staging only) lives in ./demo.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { COMPANY_SYSTEM_ROLES, PLATFORM_SYSTEM_ROLES } from '../../common/auth/permissions';
import type { DbService } from '../db.service';
import type { Tx } from '../db.types';
import { rolePermissions, roles } from '../schema';
import { seedDeclarationTemplates } from './reference/declaration-templates';
import { repairJobCapacities } from './reference/job-capacities';
import { seedJobTypes } from './reference/job-types';
import { seedMessageTemplates, seedNotificationRules } from './reference/message-templates';
import { seedPlatformSettings } from './reference/platform-settings';
import { seedTaskLibrary } from './reference/task-library';

export type ReferenceSeeder = (tx: Tx) => Promise<void>;

/**
 * Additional idempotent reference seeders, run in this order after the system roles (append, keep each in
 * its own file under seed/reference/). Reference data is production-safe: no people, companies or prices.
 */
export const REFERENCE_SEEDERS: Array<{ name: string; run: ReferenceSeeder }> = [
  { name: 'platform-settings', run: seedPlatformSettings },
  { name: 'job-types', run: seedJobTypes },
  { name: 'message-templates', run: seedMessageTemplates },
  // Rules reference templates by key, so they follow the templates.
  { name: 'notification-rules', run: seedNotificationRules },
  { name: 'declaration-templates', run: seedDeclarationTemplates },
  { name: 'task-library', run: seedTaskLibrary },
  { name: 'job-capacities', run: repairJobCapacities },
];

export async function seedReference(db: DbService): Promise<void> {
  await db.systemTx(async (tx) => {
    await seedSystemRoles(tx);
    for (const seeder of REFERENCE_SEEDERS) await seeder.run(tx);
  });
}

async function upsertSystemRole(
  tx: Tx,
  scope: 'company' | 'platform',
  def: { code: string; name: string; description: string; webAccess?: boolean; appAccess?: boolean },
  grants: Array<[string, 'company' | 'assigned']>,
): Promise<void> {
  const [existing] = await tx
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.scope, scope), eq(roles.kind, 'system'), eq(roles.code, def.code), isNull(roles.companyId)))
    .limit(1);
  const values = {
    name: def.name,
    description: def.description,
    webAccess: def.webAccess ?? true,
    appAccess: def.appAccess ?? false,
  };
  let roleId: string;
  if (existing) {
    roleId = existing.id;
    await tx.update(roles).set(values).where(eq(roles.id, roleId));
  } else {
    const [created] = await tx.insert(roles).values({ scope, kind: 'system', code: def.code, ...values }).returning({ id: roles.id });
    roleId = created.id;
  }
  // System role grants always mirror the catalogue in code.
  await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
  if (grants.length) await tx.insert(rolePermissions).values(grants.map(([permission, scope]) => ({ roleId, permission, scope })));
}

export async function seedSystemRoles(tx: Tx): Promise<void> {
  for (const def of COMPANY_SYSTEM_ROLES) await upsertSystemRole(tx, 'company', def, def.grants);
  for (const def of PLATFORM_SYSTEM_ROLES) {
    await upsertSystemRole(tx, 'platform', { ...def, webAccess: true, appAccess: false }, def.grants.map((code) => [code, 'company']));
  }
}
