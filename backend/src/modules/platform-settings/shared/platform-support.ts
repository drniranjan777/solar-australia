import { and, eq, inArray, ne } from 'drizzle-orm';
import { type Actor, RequestContext } from '../../../common/context/request-context';
import { ForbiddenError } from '../../../common/errors/app-errors';
import { encryptSecret } from '../../../common/utils/crypto';
import { DEFAULT_TIMEZONE, isValidTimeZone } from '../../../common/utils/dates';
import type { Tx } from '../../../database/db.types';
import { platformMemberships, platformSettings, rolePermissions, users } from '../../../database/schema';
import { settingDefault } from '../../../database/seed/reference/platform-settings';

/** UUID v1-v8 (route ids are validated before they reach a query). */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/**
 * Routes marked @AuthenticatedOnly() under /platform must still refuse company and field sessions:
 * the global guard only checks platform permissions for @RequirePermissions routes.
 */
export function requirePlatformActor(actor: Actor = RequestContext.requireActor()): Actor {
  if (actor.surface !== 'platform') throw new ForbiddenError('This page is part of the Super Admin portal.', 'WORKSPACE_DENIED');
  return actor;
}

export function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

/** Stored value of a platform setting, falling back to the registry default (never a hardcoded value). */
export async function readSetting<T>(tx: Tx, key: string): Promise<T> {
  const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
  if (row && row.value !== undefined) return row.value as T;
  return settingDefault<T>(key as never);
}

export async function platformTimezone(tx: Tx): Promise<string> {
  const tz = await readSetting<string>(tx, 'platform.timezone');
  return typeof tz === 'string' && isValidTimeZone(tz) ? tz : DEFAULT_TIMEZONE;
}

export interface PersonRefShape {
  id: string;
  name: string;
}

/** "First Last" for each user id (missing ids are left out). */
export async function userNames(tx: Tx, ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => isUuid(id)))];
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const rows = await tx.select({ id: users.id, firstName: users.firstName, lastName: users.lastName }).from(users).where(inArray(users.id, unique));
  for (const r of rows) map.set(r.id, `${r.firstName} ${r.lastName}`.trim());
  return map;
}

export function personRef(id: string | null | undefined, names: Map<string, string>): PersonRefShape | null {
  if (!id) return null;
  return { id, name: names.get(id) ?? 'Former user' };
}

/** Active platform users holding a platform permission, optionally excluding one person (the requester). */
export async function platformPermissionHolders(tx: Tx, permission: string, exceptUserId?: string | null): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ id: users.id })
    .from(platformMemberships)
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, platformMemberships.roleId))
    .innerJoin(users, eq(users.id, platformMemberships.userId))
    .where(
      and(
        eq(platformMemberships.status, 'active'),
        eq(rolePermissions.permission, permission),
        eq(users.status, 'active'),
        ...(exceptUserId ? [ne(users.id, exceptUserId)] : []),
      ),
    );
  return rows.map((r) => r.id);
}

/**
 * Integration secrets are write-only (UI-12-A, S17): the value is encrypted with ENCRYPTION_KEY
 * (AES-256-GCM, common/utils/crypto) and stored as a local secret reference "enc:v1...."; only the last
 * four characters are kept in clear for the masked display. Nothing ever returns the value.
 */
export const LOCAL_SECRET_PREFIX = 'enc:';

export function sealSecret(value: string): { ref: string; last4: string } {
  const trimmed = value.trim();
  return { ref: `${LOCAL_SECRET_PREFIX}${encryptSecret(trimmed)}`, last4: trimmed.slice(-4) };
}

/** Readable form of the change for audit entries: names of secrets that changed, never values. */
export function secretChangeSummary(names: string[]): Record<string, string> {
  return Object.fromEntries(names.map((n) => [n, '[changed]']));
}
