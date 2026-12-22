import { eq, inArray } from 'drizzle-orm';
import { DEFAULT_TIMEZONE, isValidTimeZone, localIsoDate } from '../../common/utils/dates';
import type { Tx } from '../../database/db.types';
import { platformSettings, users } from '../../database/schema';
import { settingDefault } from '../../database/seed/reference/platform-settings';
import type { IncludedUnitsAllocation } from './fee-preview';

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

/** Today's calendar date in the platform time zone. */
export async function platformToday(tx: Tx, now = new Date()): Promise<string> {
  return localIsoDate(now, await platformTimezone(tx));
}

export interface FeePreviewSampleSetting {
  pvUnits: number;
  batteryUnits: number;
}

export async function feePreviewSample(tx: Tx): Promise<FeePreviewSampleSetting> {
  const value = await readSetting<Partial<FeePreviewSampleSetting> | null>(tx, 'billing.feePreviewSample');
  const fallback = settingDefault<FeePreviewSampleSetting>('billing.feePreviewSample' as never);
  const whole = (n: unknown, d: number) => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : d);
  return { pvUnits: whole(value?.pvUnits, fallback.pvUnits), batteryUnits: whole(value?.batteryUnits, fallback.batteryUnits) };
}

export async function includedUnitsAllocation(tx: Tx): Promise<IncludedUnitsAllocation> {
  const value = await readSetting<string>(tx, 'billing.includedUnitsAllocation');
  return value === 'battery_first' ? 'battery_first' : 'pv_first';
}

/** "First Last" for each user id (missing ids are left out). */
export async function userNames(tx: Tx, ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const rows = await tx.select({ id: users.id, firstName: users.firstName, lastName: users.lastName }).from(users).where(inArray(users.id, unique));
  for (const r of rows) map.set(r.id, `${r.firstName} ${r.lastName}`.trim());
  return map;
}
