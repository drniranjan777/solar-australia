/*
 * Platform settings read by the customers and jobs modules (S21 values win over the registry defaults in
 * database/seed/reference/platform-settings.ts). Regulatory and business values come from here, never
 * from constants in code.
 */
import { inArray } from 'drizzle-orm';
import type { Tx } from '../../database/db.types';
import { platformSettings } from '../../database/schema';
import { type PlatformSettingKey, settingDefault } from '../../database/seed/reference/platform-settings';

export interface JobSettings {
  serviceAreaStates: string[];
  pinAddressWarningMetres: number;
  defaultNumberPrefix: string;
  firstNumber: number;
  installationDateWarnPastDays: number;
  installationDateWarnFutureDays: number;
  duplicateDateWindowDays: number;
  duplicateEquipmentTolerancePercent: number;
  /** Null = no warning configured (BRD p3-04: the minimum comes from settings or the rule, never a constant). */
  minPanelCountWarning: number | null;
  externalStatusOptions: Array<{ code: string; label: string }>;
  csvExportAsyncThreshold: number;
  timezone: string;
}

const KEYS = [
  'jobs.serviceAreaStates',
  'jobs.pinAddressWarningMetres',
  'jobs.defaultNumberPrefix',
  'jobs.firstNumber',
  'jobs.installationDateWarnPastDays',
  'jobs.installationDateWarnFutureDays',
  'jobs.duplicateDateWindowDays',
  'jobs.duplicateEquipmentTolerancePercent',
  'jobs.minPanelCountWarning',
  'jobs.externalStatusOptions',
  'jobs.csvExportAsyncThreshold',
  'platform.timezone',
] as const;

type Key = (typeof KEYS)[number];

function safeDefault<T>(key: string): T | null {
  try {
    return settingDefault<T>(key as PlatformSettingKey);
  } catch {
    return null;
  }
}

const isNonNegative = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Normalises jobs.externalStatusOptions, which may be stored as codes or {code,label} objects. */
export function externalStatusOptionsOf(value: unknown): Array<{ code: string; label: string }> {
  if (!Array.isArray(value)) return [];
  const label = (code: string) => code.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  return value
    .map((v) => {
      if (typeof v === 'string') return { code: v, label: label(v) };
      if (v && typeof v === 'object' && typeof (v as { code?: unknown }).code === 'string') {
        const o = v as { code: string; label?: unknown };
        return { code: o.code, label: typeof o.label === 'string' && o.label ? o.label : label(o.code) };
      }
      return null;
    })
    .filter((v): v is { code: string; label: string } => !!v && /^[a-z][a-z0-9_]{0,39}$/.test(v.code));
}

export async function readJobSettings(tx: Tx): Promise<JobSettings> {
  const rows = await tx.select({ key: platformSettings.key, value: platformSettings.value }).from(platformSettings).where(inArray(platformSettings.key, [...KEYS]));
  const raw = (key: Key): unknown => {
    const row = rows.find((r) => r.key === key);
    return row ? row.value : safeDefault(key);
  };
  const num = (key: Key, fallbackKey = key): number => {
    const v = raw(key);
    if (isNonNegative(v)) return v as number;
    const d = safeDefault<number>(fallbackKey);
    if (!isNonNegative(d)) throw new Error(`Platform setting ${key} has no usable value`);
    return d as number;
  };
  const minPanel = raw('jobs.minPanelCountWarning');
  const states = raw('jobs.serviceAreaStates');
  const prefix = raw('jobs.defaultNumberPrefix');
  const tz = raw('platform.timezone');
  return {
    serviceAreaStates: Array.isArray(states) ? states.filter((s): s is string => typeof s === 'string') : [],
    pinAddressWarningMetres: num('jobs.pinAddressWarningMetres'),
    defaultNumberPrefix: typeof prefix === 'string' && /^[A-Z][A-Z0-9]{0,5}$/.test(prefix) ? prefix : (safeDefault<string>('jobs.defaultNumberPrefix') ?? ''),
    firstNumber: Math.max(1, num('jobs.firstNumber')),
    installationDateWarnPastDays: num('jobs.installationDateWarnPastDays'),
    installationDateWarnFutureDays: num('jobs.installationDateWarnFutureDays'),
    duplicateDateWindowDays: num('jobs.duplicateDateWindowDays'),
    duplicateEquipmentTolerancePercent: num('jobs.duplicateEquipmentTolerancePercent'),
    minPanelCountWarning: typeof minPanel === 'number' && Number.isInteger(minPanel) && minPanel > 0 ? minPanel : null,
    externalStatusOptions: externalStatusOptionsOf(raw('jobs.externalStatusOptions')),
    csvExportAsyncThreshold: num('jobs.csvExportAsyncThreshold'),
    timezone: typeof tz === 'string' && tz ? tz : 'Australia/Melbourne',
  };
}
