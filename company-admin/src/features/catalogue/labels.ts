import type { CompanyProductItem } from './api';

export const CATEGORY_LABELS: Record<string, string> = { panel: 'Panel', inverter: 'Inverter', battery: 'Battery' };
export const CATEGORY_PLURALS: Record<string, string> = { panel: 'Panels', inverter: 'Inverters', battery: 'Batteries' };

export const LISTING_STATUS_OPTIONS = [
  { value: '', label: 'Active, expiring and pending' },
  { value: 'active', label: 'Active' },
  { value: 'expiring', label: 'Expiring' },
  { value: 'pending_verification', label: 'Pending verification' },
  { value: 'expired', label: 'Expired' },
  { value: 'retired', label: 'Retired' },
  { value: 'all', label: 'All statuses' },
];

export const EXPIRY_OPTIONS = [
  { value: 'any', label: 'Any expiry date' },
  { value: 'within_30', label: 'Within 30 days' },
  { value: 'within_90', label: 'Within 90 days' },
  { value: 'expired', label: 'Already expired' },
];

export const SOURCE_LABELS: Record<string, string> = {
  product_register: 'Product register',
  manufacturer_datasheet: 'Manufacturer datasheet',
  csv_import: 'Catalogue import',
  manual: 'Platform team',
  demo_only: 'Demonstration data',
};

export const MODEL_REQUEST_KIND_LABELS: Record<string, string> = { missing: 'Missing model', correction: 'Correction' };

function trimNumber(value: string): string {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('en-AU', { maximumFractionDigits: 3 }) : value;
}

/** "500 W", "10 kW AC", "5 kWh usable". */
export function ratingLabel(p: Pick<CompanyProductItem, 'category' | 'panelW' | 'nominalAcKw' | 'nominalKwh' | 'usableKwh'>): string {
  if (p.category === 'panel' && p.panelW) return `${trimNumber(p.panelW)} W`;
  if (p.category === 'inverter' && p.nominalAcKw) return `${trimNumber(p.nominalAcKw)} kW AC`;
  if (p.category === 'battery') {
    if (p.usableKwh) return `${trimNumber(p.usableKwh)} kWh usable`;
    if (p.nominalKwh) return `${trimNumber(p.nominalKwh)} kWh`;
  }
  return '—';
}

export function modelTitle(p: Pick<CompanyProductItem, 'manufacturer' | 'model'>): string {
  return `${p.manufacturer} · ${p.model}`;
}

export function modelSubtitle(p: Pick<CompanyProductItem, 'series' | 'variant'>): string {
  return [p.series ? `${p.series} series` : null, p.variant || null].filter(Boolean).join(' • ');
}

export { trimNumber };
