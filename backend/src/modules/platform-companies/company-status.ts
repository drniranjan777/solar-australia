import { inArray } from 'drizzle-orm';
import { localIsoDate } from '../../common/utils/dates';
import type { Tx } from '../../database/db.types';
import { platformSettings, type CompanyStatus } from '../../database/schema';
import { settingDefault, type PlatformSettingKey } from '../../database/seed/reference/platform-settings';

/**
 * Status shown on S03/S04 (super-admin-1 §S03 "Display status"), derived in this order, first match wins:
 * archived → suspended → expired (stored, or Valid until before today) → invited (primary admin not yet
 * activated) → expiring (Valid until within companies.expiringStatusDays) → active.
 */
export const COMPANY_DISPLAY_STATUSES = ['active', 'expiring', 'invited', 'suspended', 'expired', 'archived'] as const;
export type CompanyDisplayStatus = (typeof COMPANY_DISPLAY_STATUSES)[number];

export interface DisplayStatusInput {
  status: CompanyStatus;
  endsOn: string | null;
}

/** Whole days from `today` to `isoDate` (both YYYY-MM-DD); negative when the date has passed. */
export function daysBetween(today: string, isoDate: string): number {
  return Math.round((Date.parse(`${isoDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export function displayStatusOf(company: DisplayStatusInput, today: string, expiringDays: number): CompanyDisplayStatus {
  if (company.status === 'archived') return 'archived';
  if (company.status === 'suspended') return 'suspended';
  if (company.status === 'expired' || (company.endsOn !== null && company.endsOn < today)) return 'expired';
  if (company.status === 'invited') return 'invited';
  if (company.endsOn !== null && daysBetween(today, company.endsOn) <= expiringDays) return 'expiring';
  return 'active';
}

/** Platform settings this module reads (values live in platform_settings, defaults from the reference seed). */
export interface CompanySettings {
  timezone: string;
  expiringStatusDays: number;
  renewalWarningDays: number;
}

export async function readSettings<K extends PlatformSettingKey>(tx: Tx, keys: K[]): Promise<Record<K, unknown>> {
  const rows = await tx.select({ key: platformSettings.key, value: platformSettings.value }).from(platformSettings).where(inArray(platformSettings.key, keys));
  const out = {} as Record<K, unknown>;
  for (const key of keys) {
    const row = rows.find((r) => r.key === key);
    out[key] = row && row.value !== null && row.value !== undefined ? row.value : settingDefault(key);
  }
  return out;
}

export async function companySettings(tx: Tx): Promise<CompanySettings> {
  const s = await readSettings(tx, ['platform.timezone', 'companies.expiringStatusDays', 'companies.renewalWarningDays']);
  return {
    timezone: typeof s['platform.timezone'] === 'string' ? (s['platform.timezone'] as string) : 'Australia/Melbourne',
    expiringStatusDays: Number(s['companies.expiringStatusDays']),
    renewalWarningDays: Number(s['companies.renewalWarningDays']),
  };
}

/** Today's date in the platform time zone (YYYY-MM-DD). */
export function platformToday(settings: Pick<CompanySettings, 'timezone'>, now = new Date()): string {
  return localIsoDate(now, settings.timezone);
}

/** Adds whole days to an ISO date. */
export function addIsoDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Adds calendar months to an ISO date (clamped to the month's last day). */
export function addIsoMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** Labels of S23 suspension categories (sent to the company: category only, never the internal note). */
export const SUSPENSION_REASON_LABELS: Record<string, string> = {
  subscription_review: 'Subscription review',
  payment_overdue: 'Payment overdue',
  security_incident: 'Security incident',
  company_request: 'Company request',
  compliance_review: 'Compliance review',
  contract_ended: 'Contract ended',
  other: 'Other',
};

/** Labels of S04/S22 change reasons. */
export const CHANGE_REASON_LABELS: Record<string, string> = {
  new_company: 'New company',
  renewal: 'Renewal',
  plan_change: 'Plan change',
  correction: 'Correction',
  customer_request: 'Customer request',
  security: 'Security',
  other: 'Other',
};
