import type { PlatformSettingItem } from './api';

/** Display value of a registry setting: allowed labels, units, On/Off, lists and objects. */
export function formatSettingValue(s: Pick<PlatformSettingItem, 'value' | 'valueType' | 'unit' | 'allowed'>): string {
  const v = s.value;
  if (v === null || v === undefined || v === '') return 'Not set';
  if (s.valueType === 'boolean') return v === true ? 'On' : 'Off';
  const label = (x: unknown) => s.allowed?.find((a) => String(a.value) === String(x))?.label ?? String(x);
  if (Array.isArray(v)) return v.length ? v.map(label).join(', ') : 'None';
  if (typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>);
    return entries.length ? entries.map(([k, x]) => `${k}: ${typeof x === 'object' ? JSON.stringify(x) : String(x)}`).join(' • ') : 'None';
  }
  const listed = s.allowed?.some((a) => String(a.value) === String(v));
  return s.unit && typeof v === 'number' && !listed ? `${v} ${s.unit}` : label(v);
}
