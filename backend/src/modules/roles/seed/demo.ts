/**
 * Demo custom role for C26: Bayline Solar (AU-042) keeps a "Site photographer" role for casual staff who
 * only capture evidence on assigned jobs in the field app (mobile login, no web access). Idempotent: an
 * existing active role with the same name is left alone.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { rolePermissions, roles } from '../../../database/schema';
import type { DemoSeeder } from '../../../database/seed/demo';

const ROLE = {
  name: 'Site photographer',
  description: 'Captures site photos and corrections on assigned jobs. Field app only.',
  icon: 'camera',
  grants: [
    ['jobs.read', 'assigned'],
    ['catalogue.read', 'company'],
    ['evidence.capture', 'assigned'],
    ['evidence.correct', 'assigned'],
    ['evidence.raise_issue', 'assigned'],
  ] as const,
};

export const demoSeeders: DemoSeeder[] = [
  {
    name: 'roles.demo-custom-role',
    order: 1100,
    async run(ctx) {
      const companyId = await ctx.companyId('AU-042');
      const [existing] = await ctx.tx
        .select({ id: roles.id })
        .from(roles)
        .where(and(eq(roles.companyId, companyId), isNull(roles.archivedAt), sql`lower(${roles.name}) = lower(${ROLE.name})`))
        .limit(1);
      if (existing) return;
      const [role] = await ctx.tx
        .insert(roles)
        .values({ companyId, scope: 'company', kind: 'custom', name: ROLE.name, description: ROLE.description, icon: ROLE.icon, webAccess: false, appAccess: true })
        .returning({ id: roles.id });
      await ctx.tx.insert(rolePermissions).values(
        ROLE.grants.map(([permission, scope]) => ({ roleId: role.id, permission, scope, webAccess: false, appAccess: true })),
      );
      ctx.log(`roles: added "${ROLE.name}" to AU-042`);
    },
  },
];
