/**
 * Demo equipment catalogue: the three models of docs/reference/Equipment_template.csv (embedded; the spec
 * test compares them with the CSV) plus the S08/S09 rows and the UI-folder samples.
 *
 * super-admin-1 "Catalogue" seed note: the CSV marks its rows Draft / "Demo only" because it is the import
 * template example, while v3 S08 shows the same models Active, source "Product register", verified
 * 15 Dec 2026. The seed follows S08 for the catalogue records (open question 22); the CSV keeps its role as
 * the downloadable template and an import test file.
 */
import type { EquipmentCategory } from '../../schema/_common';
import type { ProductSource, ProductVerificationStatus, SerialUnit } from '../../schema/master';

/** One Equipment_template.csv row, column for column (strings as in the file). */
export interface EquipmentTemplateRow {
  category: string;
  manufacturer: string;
  brand: string;
  series: string;
  model: string;
  variant: string;
  listing_id: string;
  panel_w: string;
  nominal_ac_kw: string;
  mppt_count: string;
  nominal_kwh: string;
  usable_kwh: string;
  serial_unit: string;
  approved_on: string;
  expires_on: string;
  source: string;
  verified_on: string;
  status: string;
  version: string;
}

export const EQUIPMENT_TEMPLATE_ROWS: readonly EquipmentTemplateRow[] = [
  { category: 'Panel', manufacturer: 'Aurora Works', brand: 'Aurora Works', series: 'AX', model: 'AX-500', variant: 'AX5', listing_id: 'DEMO-AX-500', panel_w: '500', nominal_ac_kw: '', mppt_count: '', nominal_kwh: '', usable_kwh: '', serial_unit: 'panel', approved_on: '2025-06-03', expires_on: '2028-06-03', source: 'Demo only', verified_on: '2026-12-15', status: 'Draft', version: '3' },
  { category: 'Inverter', manufacturer: 'Kindred Power', brand: 'Kindred Power', series: 'Hybrid', model: 'KP10', variant: 'KP', listing_id: 'DEMO-KP10', panel_w: '', nominal_ac_kw: '10', mppt_count: '2', nominal_kwh: '', usable_kwh: '', serial_unit: 'inverter', approved_on: '2025-04-12', expires_on: '2028-04-12', source: 'Demo only', verified_on: '2026-12-15', status: 'Draft', version: '1' },
  { category: 'Battery', manufacturer: 'Baycell', brand: 'Baycell', series: 'Stack', model: 'BC-5', variant: 'BC05', listing_id: 'DEMO-BC-5', panel_w: '', nominal_ac_kw: '', mppt_count: '', nominal_kwh: '5.2', usable_kwh: '5', serial_unit: 'module', approved_on: '2025-06-21', expires_on: '2028-06-21', source: 'Demo only', verified_on: '2026-12-15', status: 'Draft', version: '1' },
];

export interface DemoProduct {
  category: EquipmentCategory;
  manufacturer: string;
  brand: string;
  series: string | null;
  model: string;
  variant: string;
  listingId: string | null;
  panelW?: string;
  nominalAcKw?: string;
  mpptCount?: number;
  nominalKwh?: string;
  usableKwh?: string;
  serialUnit: SerialUnit | null;
  serialPattern?: string;
  serialExample?: string;
  approvedOn: string | null;
  expiresOn: string | null;
  source: ProductSource;
  verifiedOn: string | null;
  verificationStatus: ProductVerificationStatus;
  /** Lifecycle of the product record. */
  status: 'draft' | 'active' | 'retired';
  retiredReason?: string;
  /** Current revision number; earlier revisions are generated as superseded history. */
  versionNo: number;
}

const fromTemplate = (row: EquipmentTemplateRow, extra: Partial<DemoProduct>): DemoProduct => ({
  category: row.category.toLowerCase() as EquipmentCategory,
  manufacturer: row.manufacturer,
  brand: row.brand,
  series: row.series || null,
  model: row.model,
  variant: row.variant,
  listingId: row.listing_id || null,
  panelW: row.panel_w || undefined,
  nominalAcKw: row.nominal_ac_kw || undefined,
  mpptCount: row.mppt_count ? Number(row.mppt_count) : undefined,
  nominalKwh: row.nominal_kwh || undefined,
  usableKwh: row.usable_kwh || undefined,
  serialUnit: (row.serial_unit || null) as SerialUnit | null,
  approvedOn: row.approved_on || null,
  expiresOn: row.expires_on || null,
  // S08: shown as Active, source "Product register", verified (see header note).
  source: 'product_register',
  verifiedOn: row.verified_on || null,
  verificationStatus: 'verified',
  status: 'active',
  versionNo: Number(row.version),
  ...extra,
});

export const DEMO_PRODUCTS: readonly DemoProduct[] = [
  fromTemplate(EQUIPMENT_TEMPLATE_ROWS[0], { serialPattern: '^AX5[0-9]{9}$', serialExample: 'AX5250384001' }),
  fromTemplate(EQUIPMENT_TEMPLATE_ROWS[1], { serialPattern: '^KP10[0-9]{8}$', serialExample: 'KP1025038400' }),
  fromTemplate(EQUIPMENT_TEMPLATE_ROWS[2], { serialPattern: '^[0-9]{12}$', serialExample: '250384761029' }),
  { category: 'panel', manufacturer: 'Aurora Works', brand: 'Aurora Works', series: 'AX', model: 'AX-460', variant: 'AX4', listingId: 'DEMO-AX-460', panelW: '460', serialUnit: 'panel', approvedOn: '2024-01-20', expiresOn: '2027-01-20', source: 'product_register', verifiedOn: '2026-12-15', verificationStatus: 'verified', status: 'active', versionNo: 1 },
  { category: 'inverter', manufacturer: 'Kindred Power', brand: 'Kindred Power', series: 'Hybrid', model: 'KP6', variant: 'KP', listingId: 'DEMO-KP6', nominalAcKw: '6', mpptCount: 2, serialUnit: 'inverter', approvedOn: '2025-04-12', expiresOn: '2028-04-12', source: 'product_register', verifiedOn: '2026-12-15', verificationStatus: 'verified', status: 'active', versionNo: 1 },
  { category: 'battery', manufacturer: 'Baycell', brand: 'Baycell', series: 'Stack', model: 'BC-4', variant: 'BC04', listingId: 'DEMO-BC-4', usableKwh: '4', serialUnit: 'module', approvedOn: '2023-05-10', expiresOn: '2026-05-10', source: 'product_register', verifiedOn: '2025-11-03', verificationStatus: 'verified', status: 'retired', retiredReason: 'Listing expired on 10 May 2026.', versionNo: 1 },
  // UI-folder samples awaiting verification (drafts are visible to the platform only).
  { category: 'panel', manufacturer: 'Demo Solar', brand: 'Demo Solar', series: null, model: 'PV-500', variant: '', listingId: null, panelW: '500', serialUnit: 'panel', approvedOn: null, expiresOn: null, source: 'demo_only', verifiedOn: null, verificationStatus: 'pending_verification', status: 'draft', versionNo: 1 },
  { category: 'inverter', manufacturer: 'Demo Energy', brand: 'Demo Energy', series: null, model: 'INV-10', variant: '', listingId: null, nominalAcKw: '10', serialUnit: 'inverter', approvedOn: null, expiresOn: null, source: 'demo_only', verifiedOn: null, verificationStatus: 'pending_verification', status: 'draft', versionNo: 1 },
  { category: 'battery', manufacturer: 'Demo Storage', brand: 'Demo Storage', series: null, model: 'BAT-5', variant: '', listingId: null, usableKwh: '5', serialUnit: 'module', approvedOn: null, expiresOn: null, source: 'demo_only', verifiedOn: null, verificationStatus: 'pending_verification', status: 'draft', versionNo: 1 },
];
