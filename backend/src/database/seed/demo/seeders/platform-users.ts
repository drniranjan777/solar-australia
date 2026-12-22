/** Super Admin users (super-admin-1/2 seed): Ava Cooper (platform owner), Rory Bell (finance), Morgan Ellis (compliance). */
import { eq } from 'drizzle-orm';
import { platformMemberships } from '../../../schema/identity';
import type { DemoSeedContext } from '../context';
import { DEMO_PLATFORM_USERS } from '../data';
import { ensureDemoUser } from './users';

export async function seedPlatformUsers(ctx: DemoSeedContext): Promise<void> {
  const now = new Date();
  for (const person of DEMO_PLATFORM_USERS) {
    const userId = await ensureDemoUser(ctx, person);
    const roleId = await ctx.roleId('platform', person.roleCode);
    const [existing] = await ctx.tx.select({ id: platformMemberships.id }).from(platformMemberships).where(eq(platformMemberships.userId, userId)).limit(1);
    if (existing) continue;
    await ctx.tx.insert(platformMemberships).values({ userId, roleId, status: 'active', title: person.title, mfaRequired: true, invitedAt: now, activatedAt: now });
  }
  ctx.log(`  platform users: ${DEMO_PLATFORM_USERS.length}`);
}
