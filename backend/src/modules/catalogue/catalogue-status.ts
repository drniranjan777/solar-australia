/*
 * S08 listing status. Precedence (super-admin-1 S08): Retired → Draft → Expired (expiresOn < today) →
 * Unverified / Pending verification (verificationStatus) → Expiring (expiresOn − today ≤
 * catalogue.expiringDays) → Active. The SQL form drives the "Listing status" filter so filtering and
 * the pill always agree.
 */
import { sql, type SQL } from 'drizzle-orm';
import { products } from '../../database/schema/master';
import type { ProductStatus, ProductVerificationStatus } from '../../database/schema/master';
import type { DisplayStatus } from './catalogue.constants';

export interface StatusInput {
  status: ProductStatus;
  verificationStatus: ProductVerificationStatus;
  expiresOn: string | null;
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** ISO date `days` after `iso`. */
export function addIsoDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function displayStatusOf(p: StatusInput, today: string, expiringDays: number): DisplayStatus {
  if (p.status === 'retired') return 'retired';
  if (p.status === 'draft') return 'draft';
  if (p.expiresOn && p.expiresOn < today) return 'expired';
  if (p.verificationStatus === 'unverified') return 'unverified';
  if (p.verificationStatus === 'pending_verification') return 'pending_verification';
  if (p.expiresOn && daysBetween(today, p.expiresOn) <= expiringDays) return 'expiring';
  return 'active';
}

/** The same rule as a SQL expression over products (today and the window are bound parameters). */
export function displayStatusSql(today: string, expiringDays: number): SQL<string> {
  const horizon = addIsoDays(today, expiringDays);
  return sql<string>`case
    when ${products.status} = 'retired' then 'retired'
    when ${products.status} = 'draft' then 'draft'
    when ${products.expiresOn} is not null and ${products.expiresOn} < ${today}::date then 'expired'
    when ${products.verificationStatus} = 'unverified' then 'unverified'
    when ${products.verificationStatus} = 'pending_verification' then 'pending_verification'
    when ${products.expiresOn} is not null and ${products.expiresOn} <= ${horizon}::date then 'expiring'
    else 'active' end`;
}
