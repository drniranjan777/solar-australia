/*
 * Row validation of a catalogue import (S10 "Row validation"; BRD p6 Import/export, Revision, Source control).
 * Pure: the service supplies the parsed file, the column mapping, the matching catalogue records and today's
 * date; nothing here touches the database. One outcome per row:
 *   - match an existing product by listing_id, else by candidate key (category + manufacturer + model + variant)
 *   - no match → insert; match with changed fields → revise; identical → unchanged
 *   - any blocking problem → blocked (errors); non-blocking findings are warnings
 * Rows whose source is "Demo only" or that carry no verified_on import as Unverified.
 */
import type { EquipmentCategory } from '../../../database/schema/_common';
import type {
  CatalogueImportColumn,
  CatalogueImportColumnMapping,
  CatalogueImportIssue,
  CatalogueImportIssueCode,
  CatalogueImportRowAction,
  ProductVerificationStatus,
} from '../../../database/schema/master';
import { CATEGORY_LABELS, candidateKeyOf, parseCategory, parseSerialUnit, parseSource, parseStatus, percentToRatio, SOURCE_LABELS } from '../catalogue.constants';
import { changedColumns, COLUMN_TO_KEY, displayValue, type ProductValues, type ValueColumn, VALUE_COLUMNS } from '../product-values';
import type { ParsedFile } from './import-file';

export interface ExistingProduct {
  productId: string;
  candidateKey: string;
  listingId: string | null;
  currentVersionNo: number;
  values: ProductValues;
}

export interface CatalogueLookup {
  byListingId(listingId: string): ExistingProduct | undefined;
  byCandidateKey(candidateKey: string): ExistingProduct | undefined;
}

export interface RowChange {
  column: ValueColumn;
  previous: string | null;
  next: string | null;
}

export interface ValidatedRow {
  rowNo: number;
  raw: Record<string, string>;
  /** Merged values to publish (null when blocked before values could be built). */
  values: ProductValues | null;
  verificationStatus: ProductVerificationStatus;
  action: CatalogueImportRowAction;
  candidateKey: string | null;
  listingId: string | null;
  productId: string | null;
  baseVersionNo: number | null;
  errors: CatalogueImportIssue[];
  warnings: CatalogueImportIssue[];
  changeKind: 'new_product' | 'field_changed' | null;
  changes: RowChange[];
  /** Label for tables ("BC-5"). */
  label: string;
}

export interface ValidationSummary {
  rows: ValidatedRow[];
  insertCount: number;
  revisionCount: number;
  unchangedCount: number;
  blockedCount: number;
  productTypeCount: number;
}

const TEXT_LIMITS: Partial<Record<CatalogueImportColumn, number>> = {
  manufacturer: 80,
  brand: 80,
  series: 40,
  model: 60,
  variant: 40,
  listing_id: 60,
  supported_configuration: 120,
  serial_pattern: 200,
};

interface NumberRule {
  min: number;
  max: number;
  decimals: number;
  integer?: boolean;
  /** Strictly greater than min. */
  exclusiveMin?: boolean;
}

const NUMBER_RULES: Partial<Record<CatalogueImportColumn, NumberRule>> = {
  panel_w: { min: 0, max: 1000, decimals: 1, exclusiveMin: true },
  nominal_ac_kw: { min: 0, max: 200, decimals: 3, exclusiveMin: true },
  mppt_count: { min: 1, max: 12, decimals: 0, integer: true },
  nominal_kwh: { min: 0, max: 1000, decimals: 2, exclusiveMin: true },
  usable_kwh: { min: 0, max: 1000, decimals: 2, exclusiveMin: true },
  module_count: { min: 1, max: 1000, decimals: 0, integer: true },
  permitted_dc_loading_pct: { min: 100, max: 200, decimals: 1 },
};

/** Columns a row of each category must carry (in addition to category, manufacturer, brand and model). */
const REQUIRED_BY_CATEGORY: Record<EquipmentCategory, CatalogueImportColumn[]> = {
  panel: ['panel_w'],
  inverter: ['nominal_ac_kw'],
  battery: ['usable_kwh', 'serial_unit'],
};

/** Columns that do not apply to a category are ignored (kept null). */
const CATEGORY_ONLY: Partial<Record<CatalogueImportColumn, EquipmentCategory>> = {
  panel_w: 'panel',
  nominal_ac_kw: 'inverter',
  mppt_count: 'inverter',
  permitted_dc_loading_pct: 'inverter',
  nominal_kwh: 'battery',
  usable_kwh: 'battery',
  module_count: 'battery',
  supported_configuration: 'battery',
};

const DEFAULT_SERIAL_UNIT: Record<EquipmentCategory, 'panel' | 'inverter' | null> = { panel: 'panel', inverter: 'inverter', battery: null };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function issue(code: CatalogueImportIssueCode, column: string | null, problem: string, correction: string, originalValue?: string | null): CatalogueImportIssue {
  return { column, code, problem, correction, ...(originalValue !== undefined ? { originalValue } : {}) };
}

function isValidPattern(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates every row. `mapping` maps file headers to catalogue columns; headers mapped to "ignore" (or not
 * at all) are skipped. `today` is the platform-local date (YYYY-MM-DD).
 */
export function validateRows(file: ParsedFile, mapping: CatalogueImportColumnMapping, lookup: CatalogueLookup, today: string): ValidationSummary {
  const columnIndex = new Map<CatalogueImportColumn, number>();
  file.headers.forEach((header, i) => {
    const target = mapping[header];
    if (target && target !== 'ignore') columnIndex.set(target, i);
  });
  const mappedValueColumns = VALUE_COLUMNS.filter((c) => columnIndex.has(c));

  const seenListing = new Map<string, number>();
  const seenCandidate = new Map<string, number>();
  const categories = new Set<EquipmentCategory>();
  const rows: ValidatedRow[] = [];

  for (const { rowNo, cells } of file.rows) {
    const raw: Record<string, string> = {};
    file.headers.forEach((h, i) => (raw[h] = cells[i] ?? ''));
    const cell = (column: CatalogueImportColumn): string | undefined => {
      const i = columnIndex.get(column);
      return i === undefined ? undefined : (cells[i] ?? '');
    };
    const present = (column: CatalogueImportColumn) => columnIndex.has(column);
    const text = (column: CatalogueImportColumn): string | null => {
      const v = cell(column);
      return v === undefined || v.trim() === '' ? null : v.trim();
    };

    const errors: CatalogueImportIssue[] = [];
    const warnings: CatalogueImportIssue[] = [];
    const label = text('model') ?? `Row ${rowNo}`;

    // ---- identity
    const categoryText = text('category');
    let category: EquipmentCategory | null = null;
    if (!present('category')) errors.push(issue('missing_column', 'category', 'Column category is missing', 'Add the category column from the template'));
    else if (!categoryText) errors.push(issue('missing_value', 'category', 'Value missing', 'Enter Panel, Inverter or Battery', ''));
    else {
      category = parseCategory(categoryText);
      if (!category) errors.push(issue('invalid_option', 'category', 'Unknown product type', 'Use Panel, Inverter or Battery', categoryText));
    }
    if (category) categories.add(category);

    const required: CatalogueImportColumn[] = ['manufacturer', 'brand', 'model', ...(category ? REQUIRED_BY_CATEGORY[category] : [])];

    // Typed values for the mapped columns of this row.
    const parsed: Partial<Record<ValueColumn, unknown>> = {};
    for (const column of mappedValueColumns) {
      if (column === 'category') continue;
      const only = CATEGORY_ONLY[column];
      if (only && category && only !== category) continue;
      const value = text(column);
      const original = cell(column) ?? null;
      if (value === null) {
        parsed[column] = null;
        continue;
      }
      const limit = TEXT_LIMITS[column];
      if (limit && value.length > limit) {
        errors.push(issue('invalid_option', column, 'Value too long', `Use at most ${limit} characters`, original));
        continue;
      }
      const rule = NUMBER_RULES[column];
      if (rule) {
        if (!/^\d+(\.\d+)?$/.test(value)) {
          errors.push(issue('invalid_number', column, 'Not a number', 'Use digits only, e.g. 6.6', original));
          continue;
        }
        const decimals = value.includes('.') ? value.split('.')[1].length : 0;
        const n = Number(value);
        if ((rule.integer && decimals > 0) || decimals > rule.decimals) {
          errors.push(issue('invalid_number', column, 'Too many decimal places', rule.integer ? 'Use a whole number' : `Use at most ${rule.decimals} decimal places`, original));
          continue;
        }
        if ((rule.exclusiveMin ? n <= rule.min : n < rule.min) || n > rule.max) {
          errors.push(issue('invalid_number', column, 'Value out of range', `Use a value ${rule.exclusiveMin ? 'above' : 'from'} ${rule.min} to ${rule.max}`, original));
          continue;
        }
        parsed[column] = column === 'permitted_dc_loading_pct' ? percentToRatio(value) : rule.integer ? n : value;
        continue;
      }
      switch (column) {
        case 'approved_on':
        case 'expires_on':
        case 'verified_on':
          if (!isIsoDate(value)) {
            errors.push(issue('invalid_date', column, 'Invalid date', 'Use YYYY-MM-DD', original));
            continue;
          }
          parsed[column] = value;
          break;
        case 'source': {
          const source = parseSource(value);
          if (!source) errors.push(issue('invalid_option', column, 'Unknown data source', `Use one of: ${Object.values(SOURCE_LABELS).join(', ')}`, original));
          else parsed[column] = source;
          break;
        }
        case 'status': {
          const status = parseStatus(value);
          if (!status) errors.push(issue('invalid_option', column, 'Unknown status', 'Use Draft, Active or Retired', original));
          else parsed[column] = status;
          break;
        }
        case 'serial_unit': {
          const unit = parseSerialUnit(value);
          if (!unit) errors.push(issue('invalid_option', column, 'Unknown serial unit', 'Use panel, inverter, module or system', original));
          else parsed[column] = unit;
          break;
        }
        case 'serial_pattern':
          if (!isValidPattern(value)) errors.push(issue('invalid_option', column, 'Invalid serial format', 'Use a valid regular expression, e.g. ^AX5[0-9]{9}$', original));
          else parsed[column] = value;
          break;
        default:
          // Identity and descriptive text are kept exactly as written (inner spacing and case included).
          parsed[column] = (cell(column) ?? '').trim();
      }
    }

    for (const column of required) {
      if (!present(column)) {
        errors.push(
          issue('missing_column', column, `Column ${column} is missing`, category ? `Add the ${column} column for ${CATEGORY_LABELS[category].toLowerCase()} rows` : `Add the ${column} column`),
        );
      } else if (text(column) === null) {
        errors.push(issue('missing_value', column, 'Value missing', `Enter ${column}`, ''));
      }
    }

    let baseVersionNo: number | null = null;
    const versionText = text('version');
    if (versionText !== null) {
      if (!/^\d+$/.test(versionText) || Number(versionText) < 1) errors.push(issue('invalid_number', 'version', 'Not a revision number', 'Use the revision number from the exported catalogue', versionText));
      else baseVersionNo = Number(versionText);
    }

    const manufacturer = (parsed.manufacturer as string | null | undefined) ?? null;
    const model = (parsed.model as string | null | undefined) ?? null;
    const variant = (parsed.variant as string | null | undefined) ?? '';
    const listingId = (parsed.listing_id as string | null | undefined) ?? null;
    const candidateKey = category && manufacturer && model ? candidateKeyOf(category, manufacturer, model, variant) : null;

    // ---- in-file duplicates (the first occurrence stays; later ones are blocked)
    if (listingId) {
      const key = listingId.toLowerCase();
      const first = seenListing.get(key);
      if (first !== undefined) errors.push(issue('duplicate_in_file', 'listing_id', 'Duplicate entry', 'Keep one approved row', listingId));
      else seenListing.set(key, rowNo);
    }
    if (candidateKey) {
      const first = seenCandidate.get(candidateKey);
      if (first !== undefined && !errors.some((e) => e.code === 'duplicate_in_file')) {
        errors.push(issue('duplicate_in_file', 'model', 'Duplicate entry', 'Keep one approved row', model));
      } else if (first === undefined) seenCandidate.set(candidateKey, rowNo);
    }

    // ---- match against the catalogue
    let existing: ExistingProduct | undefined;
    if (listingId) {
      existing = lookup.byListingId(listingId);
      if (existing && candidateKey && existing.candidateKey !== candidateKey) {
        errors.push(issue('listing_conflict', 'listing_id', 'Listing ID belongs to another model', 'Check the listing ID against the product register', listingId));
        existing = undefined;
      }
    }
    if (!existing && candidateKey && !errors.some((e) => e.code === 'listing_conflict')) {
      const byKey = lookup.byCandidateKey(candidateKey);
      if (byKey && listingId && byKey.listingId && byKey.listingId.toLowerCase() !== listingId.toLowerCase()) {
        errors.push(issue('listing_conflict', 'listing_id', `Catalogue lists this model as ${byKey.listingId}`, 'Use the catalogue listing ID or correct the model', listingId));
      } else {
        existing = byKey;
      }
    }

    if (existing && baseVersionNo !== null && baseVersionNo !== existing.currentVersionNo) {
      errors.push(
        issue(
          'stale_revision',
          'version',
          `Based on revision ${baseVersionNo}; current is ${existing.currentVersionNo}`,
          'Export the latest catalogue and reapply your changes',
          versionText,
        ),
      );
    }

    // ---- merged values
    let values: ProductValues | null = null;
    if (category && manufacturer && model && (parsed.brand as string | null | undefined)) {
      const base: ProductValues = existing
        ? { ...existing.values }
        : {
            category,
            manufacturer,
            brand: '',
            series: null,
            model,
            variant: '',
            listingId: null,
            source: null,
            approvedOn: null,
            expiresOn: null,
            verifiedOn: null,
            panelW: null,
            nominalAcKw: null,
            mpptCount: null,
            maxDcLoadingRatio: null,
            nominalKwh: null,
            usableKwh: null,
            moduleCount: null,
            supportedConfiguration: null,
            serialUnit: DEFAULT_SERIAL_UNIT[category],
            serialPattern: null,
            status: 'draft',
          };
      values = { ...base, category };
      for (const column of mappedValueColumns) {
        if (!(column in parsed)) continue;
        const key = COLUMN_TO_KEY[column];
        const v = parsed[column];
        if (column === 'variant') values.variant = (v as string | null) ?? '';
        else if (column === 'status') values.status = (v as ProductValues['status'] | null) ?? base.status;
        else (values as unknown as Record<string, unknown>)[key] = v ?? null;
      }
      if (!values.serialUnit) values.serialUnit = DEFAULT_SERIAL_UNIT[category];

      if (values.usableKwh !== null && values.nominalKwh !== null && Number(values.usableKwh) > Number(values.nominalKwh)) {
        errors.push(issue('capacity_exceeds_nominal', 'usable_kwh', 'Value exceeds nominal', 'Check data source', values.usableKwh));
      }
      if (values.approvedOn && values.expiresOn && values.expiresOn <= values.approvedOn) {
        errors.push(issue('expiry_not_after_approval', 'expires_on', 'Expiry is not after approval', 'Check the approval and expiry dates', values.expiresOn));
      }
      if (values.status === 'active') {
        for (const [column, key] of [
          ['listing_id', 'listingId'],
          ['approved_on', 'approvedOn'],
          ['expires_on', 'expiresOn'],
        ] as const) {
          if (!values[key] && !errors.some((e) => e.column === column)) {
            errors.push(issue('missing_value', column, 'Required for an active listing', `Enter ${column} or import the row as Draft`, ''));
          }
        }
        if (values.expiresOn && values.expiresOn < today) {
          errors.push(issue('listing_expired', 'expires_on', 'Listing expired', 'Import as Retired or update the expiry date', values.expiresOn));
        }
      }
    }

    let verificationStatus: ProductVerificationStatus = 'unverified';
    if (values) {
      if (values.source === 'demo_only' || !values.verifiedOn) {
        verificationStatus = 'unverified';
        warnings.push(
          issue(
            'unverified_source',
            values.source === 'demo_only' ? 'source' : 'verified_on',
            'Imports as unverified',
            values.source === 'demo_only' ? 'Demo-only rows stay unverified' : 'Add verified_on from a verified source',
            values.source === 'demo_only' ? SOURCE_LABELS.demo_only : (cell('verified_on') ?? null),
          ),
        );
      } else {
        // A verified_on date in the file is a claim, not a verification: S09 requires a second administrator
        // (never the person who saved the revision), so imported rows wait in "Pending verification".
        verificationStatus = 'pending_verification';
      }
    }

    let action: CatalogueImportRowAction;
    let changes: RowChange[] = [];
    let changeKind: ValidatedRow['changeKind'] = null;
    if (errors.length || !values) {
      action = 'blocked';
      if (!errors.length) errors.push(issue('missing_value', null, 'Row incomplete', 'Fill in the product type, manufacturer, brand and model'));
    } else if (!existing) {
      action = 'insert';
      changeKind = 'new_product';
      changes = [{ column: 'listing_id', previous: null, next: displayValue('listing_id', values) }];
    } else {
      const diff = changedColumns(existing.values, values, [...new Set<ValueColumn>(['category', ...mappedValueColumns])]);
      if (!diff.length) action = 'unchanged';
      else {
        action = 'revise';
        changeKind = 'field_changed';
        changes = diff.map((column) => ({ column, previous: displayValue(column, existing!.values), next: displayValue(column, values) }));
      }
    }

    rows.push({
      rowNo,
      raw,
      values,
      verificationStatus,
      action,
      candidateKey,
      listingId,
      productId: existing?.productId ?? null,
      baseVersionNo,
      errors,
      warnings,
      changeKind,
      changes,
      label,
    });
  }

  return {
    rows,
    insertCount: rows.filter((r) => r.action === 'insert').length,
    revisionCount: rows.filter((r) => r.action === 'revise').length,
    unchangedCount: rows.filter((r) => r.action === 'unchanged').length,
    blockedCount: rows.filter((r) => r.action === 'blocked').length,
    productTypeCount: categories.size,
  };
}
