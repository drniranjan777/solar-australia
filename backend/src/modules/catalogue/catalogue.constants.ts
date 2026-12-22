/*
 * Catalogue vocabulary shared by the products, imports and model-request services: display labels
 * (S08/S09 copy), the CSV template columns (docs/reference/Equipment_template.csv) and the label ↔ code
 * maps used when a CSV cell carries a label ("Panel", "Demo only", "Draft") instead of a code.
 */
import { EQUIPMENT_CATEGORIES, type EquipmentCategory } from '../../database/schema/_common';
import {
  CATALOGUE_IMPORT_COLUMNS,
  type CatalogueImportColumn,
  PRODUCT_SOURCES,
  type ProductSource,
  type ProductStatus,
  SERIAL_UNITS,
  type SerialUnit,
} from '../../database/schema/master';

export const CATEGORY_LABELS: Record<EquipmentCategory, string> = { panel: 'Panel', inverter: 'Inverter', battery: 'Battery' };

export const SOURCE_LABELS: Record<ProductSource, string> = {
  product_register: 'Product register',
  manufacturer_datasheet: 'Manufacturer datasheet',
  csv_import: 'CSV import',
  manual: 'Manual entry',
  demo_only: 'Demo only',
};

export const STATUS_LABELS: Record<ProductStatus, string> = { draft: 'Draft', active: 'Active', retired: 'Retired' };

/** S08 "Listing status" values, in the precedence order of super-admin-1 S08. */
export const DISPLAY_STATUSES = ['retired', 'draft', 'expired', 'unverified', 'pending_verification', 'expiring', 'active'] as const;
export type DisplayStatus = (typeof DISPLAY_STATUSES)[number];

/** S08 "Expiry date" filter. */
export const EXPIRY_FILTERS = ['any', 'expired', 'within_30', 'within_90', 'custom'] as const;
export type ExpiryFilter = (typeof EXPIRY_FILTERS)[number];

/** The columns of docs/reference/Equipment_template.csv, in file order (S10 "Template columns"). */
export const TEMPLATE_COLUMNS: readonly CatalogueImportColumn[] = [
  'category',
  'manufacturer',
  'brand',
  'series',
  'model',
  'variant',
  'listing_id',
  'panel_w',
  'nominal_ac_kw',
  'mppt_count',
  'nominal_kwh',
  'usable_kwh',
  'serial_unit',
  'approved_on',
  'expires_on',
  'source',
  'verified_on',
  'status',
  'version',
];

/** Optional extension columns the importer and the export also understand (fields the template lacks). */
export const EXTENSION_COLUMNS: readonly CatalogueImportColumn[] = CATALOGUE_IMPORT_COLUMNS.filter((c) => !TEMPLATE_COLUMNS.includes(c));

/** Every column of the catalogue CSV export: template first, then extensions (re-importable). */
export const EXPORT_COLUMNS: readonly CatalogueImportColumn[] = [...TEMPLATE_COLUMNS, ...EXTENSION_COLUMNS];

/** Display label of an import column for S10/S24 tables ("listing_id" stays as typed; "Status" for the status field). */
export const COLUMN_LABELS: Partial<Record<CatalogueImportColumn, string>> = { listing_id: 'Listing ID', status: 'Status' };

function normaliseKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

/** "Panel", "panels", " PANEL " → panel. */
export function parseCategory(value: string): EquipmentCategory | null {
  const key = normaliseKey(value).replace(/s$/, '');
  return (EQUIPMENT_CATEGORIES as readonly string[]).includes(key) ? (key as EquipmentCategory) : null;
}

/** "Demo only" / "demo_only" / "Manual entry" → code. */
export function parseSource(value: string): ProductSource | null {
  const key = normaliseKey(value);
  if ((PRODUCT_SOURCES as readonly string[]).includes(key)) return key as ProductSource;
  const byLabel = (Object.entries(SOURCE_LABELS) as Array<[ProductSource, string]>).find(([, label]) => normaliseKey(label) === key);
  return byLabel ? byLabel[0] : null;
}

/** "Draft" / "Active" / "Retired" (any case) → status. */
export function parseStatus(value: string): ProductStatus | null {
  const key = normaliseKey(value);
  return key === 'draft' || key === 'active' || key === 'retired' ? key : null;
}

/** "Module" / "system" → serial unit. */
export function parseSerialUnit(value: string): SerialUnit | null {
  const key = normaliseKey(value);
  return (SERIAL_UNITS as readonly string[]).includes(key) ? (key as SerialUnit) : null;
}

/** Maps a file header onto a catalogue column (case, spaces and hyphens ignored), or null. */
export function matchColumn(header: string): CatalogueImportColumn | null {
  const key = normaliseKey(header);
  return (CATALOGUE_IMPORT_COLUMNS as readonly string[]).includes(key) ? (key as CatalogueImportColumn) : null;
}

/** "500.00" → "500", "5.200" → "5.2"; null stays null. Numeric DB values are strings. */
export function trimDecimal(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value);
  if (!text.includes('.')) return text;
  return text.replace(/0+$/, '').replace(/\.$/, '');
}

/** Ratio 1.333 → "133.3" (S09 shows permitted DC loading as a percentage). */
export function ratioToPercent(ratio: string | null): string | null {
  if (ratio === null) return null;
  return trimDecimal((Number(ratio) * 100).toFixed(1));
}

/** Percentage 133.3 → ratio "1.333". */
export function percentToRatio(percent: number | string | null | undefined): string | null {
  if (percent === null || percent === undefined || percent === '') return null;
  return (Number(percent) / 100).toFixed(3);
}

/** Candidate key exactly as products.candidate_key computes it (category|manufacturer|model|variant). */
export function candidateKeyOf(category: string, manufacturer: string, model: string, variant: string | null | undefined): string {
  return `${category}|${manufacturer.trim().toLowerCase()}|${model.trim().toLowerCase()}|${(variant ?? '').trim().toLowerCase()}`;
}

/** Fields whose change means the listing must be confirmed again by a second person (BRD p6 "Source control"). */
export const LISTING_FIELDS = new Set([
  'category',
  'manufacturer',
  'model',
  'variant',
  'listing_id',
  'approved_on',
  'expires_on',
  'source',
  'panel_w',
  'nominal_ac_kw',
  'nominal_kwh',
  'usable_kwh',
  'permitted_dc_loading_pct',
]);

/** Outbox topic: a company asked for a missing model (notifies the platform catalogue team). */
export const MODEL_REQUEST_CREATED_TOPIC = 'catalogue.model_request.created';
