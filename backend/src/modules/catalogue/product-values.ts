/*
 * One catalogue revision's values in database form (decimals as strings, dates as YYYY-MM-DD), keyed so the
 * form save (S09) and the CSV import (S10/S24) compute "changed fields" and change-log values the same way.
 */
import type { EquipmentCategory } from '../../database/schema/_common';
import type { CatalogueImportColumn, ProductSource, ProductStatus, SerialUnit, productVersions } from '../../database/schema/master';
import { CATEGORY_LABELS, ratioToPercent, SOURCE_LABELS, STATUS_LABELS, trimDecimal } from './catalogue.constants';

export interface ProductValues {
  category: EquipmentCategory;
  manufacturer: string;
  brand: string;
  series: string | null;
  model: string;
  variant: string;
  listingId: string | null;
  source: ProductSource | null;
  approvedOn: string | null;
  expiresOn: string | null;
  verifiedOn: string | null;
  panelW: string | null;
  nominalAcKw: string | null;
  mpptCount: number | null;
  maxDcLoadingRatio: string | null;
  nominalKwh: string | null;
  usableKwh: string | null;
  moduleCount: number | null;
  supportedConfiguration: string | null;
  serialUnit: SerialUnit | null;
  serialPattern: string | null;
  status: ProductStatus;
}

type ValueKey = keyof ProductValues;

/** CSV column ↔ value key (the import's `version` column is not a value). */
export const COLUMN_TO_KEY: Record<Exclude<CatalogueImportColumn, 'version'>, ValueKey> = {
  category: 'category',
  manufacturer: 'manufacturer',
  brand: 'brand',
  series: 'series',
  model: 'model',
  variant: 'variant',
  listing_id: 'listingId',
  panel_w: 'panelW',
  nominal_ac_kw: 'nominalAcKw',
  mppt_count: 'mpptCount',
  nominal_kwh: 'nominalKwh',
  usable_kwh: 'usableKwh',
  serial_unit: 'serialUnit',
  approved_on: 'approvedOn',
  expires_on: 'expiresOn',
  source: 'source',
  verified_on: 'verifiedOn',
  status: 'status',
  module_count: 'moduleCount',
  supported_configuration: 'supportedConfiguration',
  permitted_dc_loading_pct: 'maxDcLoadingRatio',
  serial_pattern: 'serialPattern',
};

export type ValueColumn = keyof typeof COLUMN_TO_KEY;
export const VALUE_COLUMNS = Object.keys(COLUMN_TO_KEY) as ValueColumn[];

const NUMERIC_KEYS = new Set<ValueKey>(['panelW', 'nominalAcKw', 'maxDcLoadingRatio', 'nominalKwh', 'usableKwh', 'mpptCount', 'moduleCount']);

/** Values of the current revision as stored (status from the product record). */
export function valuesOfVersion(version: typeof productVersions.$inferSelect, productStatus: ProductStatus): ProductValues {
  return {
    category: version.category,
    manufacturer: version.manufacturer,
    brand: version.brand,
    series: version.series,
    model: version.model,
    variant: version.variant,
    listingId: version.listingId,
    source: version.source,
    approvedOn: version.approvedOn,
    expiresOn: version.expiresOn,
    verifiedOn: version.verifiedOn,
    panelW: version.panelW,
    nominalAcKw: version.nominalAcKw,
    mpptCount: version.mpptCount,
    maxDcLoadingRatio: version.maxDcLoadingRatio,
    nominalKwh: version.nominalKwh,
    usableKwh: version.usableKwh,
    moduleCount: version.moduleCount,
    supportedConfiguration: version.supportedConfiguration,
    serialUnit: version.serialUnit,
    serialPattern: version.serialPattern,
    status: productStatus,
  };
}

function same(key: ValueKey, a: unknown, b: unknown): boolean {
  if ((a === null || a === undefined || a === '') && (b === null || b === undefined || b === '')) return true;
  if (NUMERIC_KEYS.has(key)) return a !== null && b !== null && a !== undefined && b !== undefined && Number(a) === Number(b);
  // Text is compared exactly: case, spacing, hyphens and leading zeros are part of the identity (BRD p6).
  return a === b;
}

/** Columns whose values differ (only the given columns when a subset is provided). */
export function changedColumns(previous: ProductValues, next: ProductValues, columns: readonly ValueColumn[] = VALUE_COLUMNS): ValueColumn[] {
  return columns.filter((column) => {
    const key = COLUMN_TO_KEY[column];
    return !same(key, previous[key], next[key]);
  });
}

/** Value as shown in the S24 change log and the CSV export ("5.0" → "5", status "Active", source label). */
export function displayValue(column: ValueColumn, values: ProductValues | null): string | null {
  if (!values) return null;
  const raw = values[COLUMN_TO_KEY[column]];
  if (raw === null || raw === undefined || raw === '') return null;
  switch (column) {
    case 'category':
      return CATEGORY_LABELS[raw as EquipmentCategory];
    case 'source':
      return SOURCE_LABELS[raw as ProductSource];
    case 'status':
      return STATUS_LABELS[raw as ProductStatus];
    case 'permitted_dc_loading_pct':
      return ratioToPercent(raw as string);
    case 'panel_w':
    case 'nominal_ac_kw':
    case 'nominal_kwh':
    case 'usable_kwh':
      return trimDecimal(raw as string);
    default:
      return String(raw);
  }
}

/** Value written to a CSV cell of the export (re-importable: codes for enums would also work, labels read better). */
export function exportValue(column: ValueColumn, values: ProductValues): string {
  return displayValue(column, values) ?? '';
}
