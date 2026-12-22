/*
 * Platform settings and gates the catalogue reads on every request (S21 values win over registry defaults):
 * catalogue.expiringDays (S08 "Expiring"), catalogue.importMaxBytes / importMaxRows (S10 limits) and
 * platform.timezone ("today" for expiry checks). Also the product data source licence (BRD p17-12).
 */
import { and, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { localIsoDate } from '../../common/utils/dates';
import type { Tx } from '../../database/db.types';
import { platformSettings, productDataLicences } from '../../database/schema';
import { type PlatformSettingKey, settingDefault } from '../../database/seed/reference/platform-settings';

export interface CatalogueSettings {
  expiringDays: number;
  importMaxBytes: number;
  importMaxRows: number;
  timezone: string;
  /** Today in the platform time zone (YYYY-MM-DD). */
  today: string;
}

const KEYS = ['catalogue.expiringDays', 'catalogue.importMaxBytes', 'catalogue.importMaxRows', 'platform.timezone'] as const satisfies readonly PlatformSettingKey[];

export async function readCatalogueSettings(tx: Tx, now = new Date()): Promise<CatalogueSettings> {
  const rows = await tx.select({ key: platformSettings.key, value: platformSettings.value }).from(platformSettings).where(inArray(platformSettings.key, [...KEYS]));
  const value = <T>(key: (typeof KEYS)[number], check: (v: unknown) => boolean): T => {
    const row = rows.find((r) => r.key === key);
    return row && check(row.value) ? (row.value as T) : settingDefault<T>(key);
  };
  const isPositive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const timezone = value<string>('platform.timezone', (v) => typeof v === 'string' && v.length > 0);
  return {
    expiringDays: value<number>('catalogue.expiringDays', isPositive),
    importMaxBytes: value<number>('catalogue.importMaxBytes', isPositive),
    importMaxRows: value<number>('catalogue.importMaxRows', isPositive),
    timezone,
    today: localIsoDate(now, timezone),
  };
}

export interface ActiveLicence {
  id: string;
  sourceName: string;
  licenceReference: string;
  expiresOn: string | null;
}

/**
 * The active product data source licence covering `today` with the given right (BRD p17-12: "update and
 * usage rights for the product data source are obtained before real product selection is enabled").
 * `update` gates imports of non-demo data; `usage` gates real product selection on jobs.
 */
export async function activeLicence(tx: Tx, today: string, right: 'update' | 'usage'): Promise<ActiveLicence | null> {
  const [row] = await tx
    .select({ id: productDataLicences.id, sourceName: productDataLicences.sourceName, licenceReference: productDataLicences.licenceReference, expiresOn: productDataLicences.expiresOn })
    .from(productDataLicences)
    .where(
      and(
        eq(productDataLicences.status, 'active'),
        right === 'update' ? eq(productDataLicences.updateRights, true) : eq(productDataLicences.usageRights, true),
        lte(productDataLicences.startsOn, today),
        or(isNull(productDataLicences.expiresOn), gte(productDataLicences.expiresOn, today)),
      ),
    )
    .orderBy(productDataLicences.startsOn)
    .limit(1);
  return row ?? null;
}
