import { formatUnits } from '@solara/ui';
import type { DisplayStatus, EquipmentCategory, ExpiryFilter, ProductListItem, ProductRevision, ProductSource, SerialUnit } from './api';

export const CATEGORY_LABELS: Record<EquipmentCategory, string> = { panel: 'Panel', inverter: 'Inverter', battery: 'Battery' };

export const CATEGORY_OPTIONS = (Object.keys(CATEGORY_LABELS) as EquipmentCategory[]).map((value) => ({ value, label: CATEGORY_LABELS[value] }));

export const SOURCE_LABELS: Record<ProductSource, string> = {
  product_register: 'Product register',
  manufacturer_datasheet: 'Manufacturer datasheet',
  csv_import: 'CSV import',
  manual: 'Manual entry',
  demo_only: 'Demo only',
};

export const SOURCE_OPTIONS = (Object.keys(SOURCE_LABELS) as ProductSource[]).map((value) => ({ value, label: SOURCE_LABELS[value] }));

export const SERIAL_UNIT_LABELS: Record<SerialUnit, string> = { panel: 'Panel', inverter: 'Inverter', module: 'Module', system: 'System' };

/** S08 "Listing status" options in the order of the spec. */
export const LISTING_STATUS_OPTIONS: Array<{ value: DisplayStatus; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'expiring', label: 'Expiring' },
  { value: 'expired', label: 'Expired' },
  { value: 'unverified', label: 'Unverified' },
  { value: 'pending_verification', label: 'Pending verification' },
  { value: 'draft', label: 'Draft' },
  { value: 'retired', label: 'Retired' },
];

export const EXPIRY_OPTIONS: Array<{ value: ExpiryFilter; label: string }> = [
  { value: 'any', label: 'Any' },
  { value: 'expired', label: 'Expired' },
  { value: 'within_30', label: 'Within 30 days' },
  { value: 'within_90', label: 'Within 90 days' },
  { value: 'custom', label: 'Custom range' },
];

/** Rating column: "500 W" / "10 kW AC" / "5 kWh usable". */
export function ratingOf(p: Pick<ProductListItem, 'category' | 'panelW' | 'nominalAcKw' | 'usableKwh'>): string {
  if (p.category === 'panel') return p.panelW ? formatUnits(p.panelW, 'W') : '—';
  if (p.category === 'inverter') return p.nominalAcKw ? formatUnits(p.nominalAcKw, 'kW AC') : '—';
  return p.usableKwh ? formatUnits(p.usableKwh, 'kWh usable') : '—';
}

/** "AX series • AX5" small line under the model. */
export function seriesLine(p: Pick<ProductRevision, 'series' | 'variant'>): string {
  const parts = [p.series ? `${p.series} series` : null, p.variant || null].filter(Boolean);
  return parts.join(' • ');
}

/** Field labels of changed CSV columns ("usable_kwh" → "Usable capacity"). */
export const FIELD_LABELS: Record<string, string> = {
  category: 'Product type',
  manufacturer: 'Manufacturer',
  brand: 'Brand',
  series: 'Series',
  model: 'Model code',
  variant: 'Variant',
  listing_id: 'Listing ID',
  panel_w: 'Panel output',
  nominal_ac_kw: 'Nominal AC output',
  mppt_count: 'MPPT count',
  permitted_dc_loading_pct: 'Permitted DC loading',
  nominal_kwh: 'Nominal capacity',
  usable_kwh: 'Usable capacity',
  module_count: 'Module count',
  supported_configuration: 'Supported configuration',
  serial_unit: 'Serial unit',
  serial_pattern: 'Serial format',
  serial_example: 'Serial example',
  approved_on: 'Approved on',
  expires_on: 'Expiry date',
  source: 'Data source',
  verified_on: 'Verified on',
  status: 'Publication',
  version: 'Revision',
  image: 'Image',
};

export const MODEL_REQUEST_STATUS_LABELS: Record<string, string> = { open: 'Open', in_review: 'In review', added: 'Added', rejected: 'Rejected' };
