/**
 * Context handed to every demo seeder, including module seeders appended through the registry.
 * All lookups run on the seed's system-scope transaction.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { hashPassword } from '../../../common/utils/crypto';
import { companies, memberships, roles } from '../../schema/identity';
import type { Tx } from '../../db.types';
import { rowsOf } from '../../rows';
import type { SeedLogger } from '../support';
import type { EnvLike } from './guard';

export interface DemoSeedContext {
  tx: Tx;
  env: EnvLike;
  log: SeedLogger;
  /** The shared demo password (DEMO_PASSWORD or the development default). */
  password: string;
  /** scrypt hash of the demo password, computed once per run. */
  passwordHash(): Promise<string>;
  /** Id of a seeded company by code (e.g. "AU-042"); throws when missing. */
  companyId(code: string): Promise<string>;
  /** Id of a user by email; throws when missing. */
  userId(email: string): Promise<string>;
  /** Membership id of a user in a company; throws when missing. */
  membershipId(companyCode: string, email: string): Promise<string>;
  /** Id of a system role, e.g. roleId('company', 'installer'). */
  roleId(scope: 'company' | 'platform', code: string): Promise<string>;
}

export function createDemoContext(tx: Tx, env: EnvLike, log: SeedLogger, password: string): DemoSeedContext {
  let hash: Promise<string> | undefined;
  const cache = new Map<string, string>();
  const cached = async (key: string, load: () => Promise<string | undefined>, what: string): Promise<string> => {
    const hit = cache.get(key);
    if (hit) return hit;
    const id = await load();
    if (!id) throw new Error(`Demo seed: ${what} not found. Run the reference seed and earlier demo seeders first.`);
    cache.set(key, id);
    return id;
  };
  const ctx: DemoSeedContext = {
    tx,
    env,
    log,
    password,
    passwordHash: () => (hash ??= hashPassword(password)),
    companyId: (code) =>
      cached(`company:${code}`, async () => (await tx.select({ id: companies.id }).from(companies).where(eq(companies.code, code)).limit(1))[0]?.id, `company ${code}`),
    userId: (email) =>
      cached(
        `user:${email.toLowerCase()}`,
        async () => rowsOf<{ id: string | null }>(await tx.execute(sql`select find_user_id_by_email(${email.toLowerCase()}) as id`))[0]?.id ?? undefined,
        `user ${email}`,
      ),
    membershipId: async (companyCode, email) => {
      const companyId = await ctx.companyId(companyCode);
      const userId = await ctx.userId(email);
      return cached(
        `membership:${companyCode}:${email.toLowerCase()}`,
        async () =>
          (await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.companyId, companyId), eq(memberships.userId, userId))).limit(1))[0]?.id,
        `membership of ${email} in ${companyCode}`,
      );
    },
    roleId: (scope, code) =>
      cached(
        `role:${scope}:${code}`,
        async () =>
          (
            await tx
              .select({ id: roles.id })
              .from(roles)
              .where(and(eq(roles.scope, scope), eq(roles.kind, 'system'), eq(roles.code, code), isNull(roles.companyId)))
              .limit(1)
          )[0]?.id,
        `${scope} role ${code}`,
      ),
  };
  return ctx;
}
