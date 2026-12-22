import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  primaryKey,
  smallint,
  text,
  time,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  createdAt,
  EQUIPMENT_CATEGORIES,
  type EquipmentCategory,
  JOB_ROLES,
  JOB_TYPES,
  pk,
  rowVersion,
  SIGNER_ROLES,
  table,
  tstz,
  updatedAt,
} from './_common';
import { companies, CREDENTIAL_TYPES, users } from './identity';

/*
 * Master data owned by the platform (BRD p6, p11, p14 "Master data"): equipment
 * catalogue, task library (checklist templates), declaration wording and STC
 * calculation rules. Every table in this file is PLATFORM-WIDE (no company_id)
 * except model_requests, which is tenant-owned. Tenants read published versions;
 * only platform scope may write (RLS write policies; T01 "company authoring fails").
 *
 * Versioning model: published versions are immutable (database triggers); a
 * change is a new draft (copy-on-write, based_on_version_id) that a second person
 * approves (master_approvals) and that takes effect from a date. Rows that jobs,
 * estimates or signatures reference are retired or superseded, never deleted (T09).
 * Regulatory values are never hard-coded: they live in versioned, typed parameters.
 */

// ------------------------------------------------------------------ equipment catalogue (S08–S10, S24, UI-CA-05)

/** Publication state of a catalogue record (S09 "Publication"). Listing verification is tracked separately. */
export const PRODUCT_STATUSES = ['draft', 'active', 'retired'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

/** Lifecycle of one immutable revision; exactly one non-superseded revision per product is current. */
export const PRODUCT_VERSION_STATUSES = ['draft', 'active', 'superseded', 'retired'] as const;
export type ProductVersionStatus = (typeof PRODUCT_VERSION_STATUSES)[number];

/** Where the listing data came from (S09 "Data source"; Equipment_template.csv "source"). */
export const PRODUCT_SOURCES = ['product_register', 'manufacturer_datasheet', 'csv_import', 'manual', 'demo_only'] as const;
export type ProductSource = (typeof PRODUCT_SOURCES)[number];

/**
 * Listing verification (BRD p6 "Source control"): an imported row is not eligible until the listing
 * and date are confirmed; a source outage is recorded as pending verification. Demo-only rows and
 * rows without verified_on import as unverified (S10).
 */
export const PRODUCT_VERIFICATION_STATUSES = ['verified', 'pending_verification', 'unverified'] as const;
export type ProductVerificationStatus = (typeof PRODUCT_VERIFICATION_STATUSES)[number];

/** What one serial number identifies (Task_matrix PV-04, INV-01, BAT-03). */
export const SERIAL_UNITS = ['panel', 'inverter', 'module', 'system'] as const;
export type SerialUnit = (typeof SERIAL_UNITS)[number];

/** Extra technical values; the unit is preserved with each value (BRD p6 "Technical fields"). */
export type ProductTechnicalValues = Record<string, { value: string | number; unit?: string }>;

/**
 * Dated copy of a catalogue revision stored on job equipment lines (BRD p6 "dated copy"; C05).
 * Decimal values are strings exactly as stored in product_versions.
 */
export interface ProductSnapshot {
  productId: string;
  productVersionId: string;
  versionNo: number;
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
  verificationStatus: ProductVerificationStatus;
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
  /** When the snapshot was taken (ISO instant). */
  takenAt: string;
}

/**
 * Product identity. Platform-wide. Identity and dates are denormalised from the current revision
 * for search, filters and sorting (S08); history lives in product_versions. Candidate key: category
 * + manufacturer + model + variant, trimmed and case-insensitive (BRD p6 "Revision"; S09). Records
 * used on jobs are retired, never deleted.
 */
export const products = table(
  'products',
  {
    id: pk(),
    /** Locked once the product is used on a job (S09). */
    category: text({ enum: EQUIPMENT_CATEGORIES }).notNull(),
    /** Stored exactly as entered: spelling, case, hyphens and leading zeros preserved (BRD p6). */
    manufacturer: text().notNull(),
    brand: text().notNull(),
    series: text(),
    model: text().notNull(),
    /** Empty string when the model has no variant (keeps the candidate key total). */
    variant: text().notNull().default(''),
    /** Normalised candidate key "category|manufacturer|model|variant" used for duplicate checks and import matching (S09, S10). */
    candidateKey: text()
      .notNull()
      .generatedAlwaysAs(sql`category || '|' || lower(btrim(manufacturer)) || '|' || lower(btrim(model)) || '|' || lower(btrim(variant))`),
    /** Product register listing ID; conflicts are resolved by it (BRD p6 "Revision"). Unique across products. */
    listingId: text(),
    status: text({ enum: PRODUCT_STATUSES }).notNull().default('draft'),
    /** Effective listing verification (latest product_verifications outcome or revision value); S08 "Unverified" / "Pending verification". */
    verificationStatus: text({ enum: PRODUCT_VERIFICATION_STATUSES }).notNull().default('unverified'),
    currentVersionId: uuid().references((): AnyPgColumn => productVersions.id),
    currentVersionNo: integer().notNull().default(0),
    /** Denormalised for search and filters (from the current version). */
    approvedOn: date(),
    expiresOn: date(),
    lastVerifiedOn: date(),
    retiredAt: tstz(),
    retiredBy: uuid(),
    retiredReason: text(),
    createdBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('products_candidate_key_uq').on(t.candidateKey),
    uniqueIndex('products_listing_uq').on(t.listingId).where(sql`${t.listingId} is not null`),
    index('products_search_idx').on(t.category, t.status),
    index('products_manufacturer_idx').on(sql`lower(${t.manufacturer})`),
    index('products_expires_idx').on(t.expiresOn),
    check('products_retired_ck', sql`${t.status} <> 'retired' or (${t.retiredAt} is not null and ${t.retiredReason} is not null)`),
  ],
);

/**
 * Immutable product revisions (S09 "every save creates a new immutable revision"; BRD p14
 * "Product → listing version"). Platform-wide. Jobs snapshot the revision they used, so later
 * catalogue changes never rewrite history. Technical values keep their unit in the column name.
 * Saving a revision marks the previous current one 'superseded' first (one current per product).
 */
export const productVersions = table(
  'product_versions',
  {
    id: pk(),
    productId: uuid()
      .notNull()
      .references(() => products.id),
    versionNo: integer().notNull(),
    status: text({ enum: PRODUCT_VERSION_STATUSES }).notNull().default('active'),
    /** Identity as revised (S09); the product row carries the current values. */
    category: text({ enum: EQUIPMENT_CATEGORIES }).notNull(),
    manufacturer: text().notNull(),
    brand: text().notNull(),
    series: text(),
    model: text().notNull(),
    variant: text().notNull().default(''),
    listingId: text(),
    source: text({ enum: PRODUCT_SOURCES }),
    approvedOn: date(),
    expiresOn: date(),
    /** Verification date carried by the form or CSV row (verified_on). */
    verifiedOn: date(),
    verificationStatus: text({ enum: PRODUCT_VERIFICATION_STATUSES }).notNull().default('unverified'),
    panelW: numeric({ precision: 10, scale: 2 }),
    nominalAcKw: numeric({ precision: 10, scale: 3 }),
    mpptCount: integer(),
    mpptInfo: text(),
    /**
     * Permitted DC loading as a ratio (S09 shows it as a percentage: 1.333 = 133.3 %). Entered only from
     * a verified source; loading warnings use it only then (BRD p7 "validated manufacturer limits").
     */
    maxDcLoadingRatio: numeric({ precision: 6, scale: 3 }),
    nominalKwh: numeric({ precision: 10, scale: 3 }),
    usableKwh: numeric({ precision: 10, scale: 3 }),
    moduleCount: integer(),
    supportedConfiguration: text(),
    /** What one serial identifies: panel, inverter, battery module or whole system. */
    serialUnit: text({ enum: SERIAL_UNITS }),
    /**
     * Advisory serial format (RE2-compatible regular expression) checked when a serial is scanned or
     * corrected; a mismatch raises a review warning and never blocks capture (BRD p8 "keep automated
     * checks advisory").
     */
    serialPattern: text(),
    /** Example serial shown with the pattern. */
    serialExample: text(),
    technical: jsonb().$type<ProductTechnicalValues>().notNull().default({}),
    /** Private object key of the revision's product image (S09, PNG/JPEG ≤ 5 MB). */
    imageKey: text(),
    /** SHA-256 (lower-case hex) of the stored image, for restore verification (T12). */
    imageSha256: text(),
    changeNote: text(),
    /** Columns that differ from the previous revision (S09 "View revisions" → Changed fields). */
    changedFields: text().array().notNull().default(sql`array[]::text[]`),
    /** Import batch and row that created this revision (S24 publication). */
    importId: uuid().references((): AnyPgColumn => catalogueImports.id),
    importRowId: uuid().references((): AnyPgColumn => catalogueImportRows.id),
    createdBy: uuid(),
    createdAt: createdAt(),
    supersededAt: tstz(),
  },
  (t) => [
    uniqueIndex('product_versions_no_uq').on(t.productId, t.versionNo),
    // Exactly one current (non-superseded) revision per product.
    uniqueIndex('product_versions_one_current_uq').on(t.productId).where(sql`${t.status} <> 'superseded'`),
    index('product_versions_import_idx').on(t.importId),
    check('product_versions_capacity_ck', sql`${t.usableKwh} is null or ${t.nominalKwh} is null or ${t.usableKwh} <= ${t.nominalKwh}`),
    check('product_versions_dates_ck', sql`${t.expiresOn} is null or ${t.approvedOn} is null or ${t.expiresOn} > ${t.approvedOn}`),
    check(
      'product_versions_positive_ck',
      sql`(${t.panelW} is null or ${t.panelW} > 0) and (${t.nominalAcKw} is null or ${t.nominalAcKw} > 0) and (${t.nominalKwh} is null or ${t.nominalKwh} > 0) and (${t.usableKwh} is null or ${t.usableKwh} > 0) and (${t.mpptCount} is null or ${t.mpptCount} >= 1) and (${t.moduleCount} is null or ${t.moduleCount} >= 1) and (${t.maxDcLoadingRatio} is null or ${t.maxDcLoadingRatio} > 0)`,
    ),
    // S09: listing ID, approval and expiry dates are required for an active listing.
    check(
      'product_versions_active_listing_ck',
      sql`${t.status} <> 'active' or (${t.listingId} is not null and ${t.approvedOn} is not null and ${t.expiresOn} is not null)`,
    ),
    check('product_versions_serial_pattern_ck', sql`${t.serialPattern} is null or char_length(${t.serialPattern}) <= 200`),
    check('product_versions_image_hash_ck', sql`(${t.imageSha256} is null or ${t.imageSha256} ~ '^[0-9a-f]{64}$') and (${t.imageKey} is not null or ${t.imageSha256} is null)`),
  ],
);

/**
 * Listing verification history (S09 "Mark verified": verified on + source reference; BRD p6 "Record
 * source outages as pending verification"). Platform-wide, append-only; products.verificationStatus
 * and products.lastVerifiedOn carry the latest outcome.
 */
export const productVerifications = table(
  'product_verifications',
  {
    id: pk(),
    productId: uuid()
      .notNull()
      .references(() => products.id),
    /** The revision that was checked against the source. */
    productVersionId: uuid()
      .notNull()
      .references(() => productVersions.id),
    outcome: text({ enum: PRODUCT_VERIFICATION_STATUSES }).notNull(),
    verifiedOn: date().notNull(),
    /** Register entry, datasheet revision or outage notice the outcome is based on. */
    sourceReference: text().notNull(),
    note: text(),
    recordedBy: uuid().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('product_verifications_product_idx').on(t.productId, t.createdAt)],
);

/**
 * Single-row catalogue revision counter. Platform-wide. Bumped by a trigger on every products /
 * product_versions write; an import records the value when validation finishes and publication fails
 * with 409 IMPORT_STALE when it has moved (S24 "Catalogue changed since validation").
 */
export const catalogueState = table(
  'catalogue_state',
  {
    id: smallint().primaryKey().default(1),
    revision: bigint({ mode: 'number' }).notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [check('catalogue_state_single_row_ck', sql`${t.id} = 1`)],
);

/**
 * Import batch lifecycle (S10, S24): uploaded → validating → mapping_required | blocked | validated
 * (ready to confirm, 0 blocked rows) | failed → committed (published to every company, once) or
 * cancelled. A corrected upload marks the batch it replaces 'superseded'.
 */
export const CATALOGUE_IMPORT_STATUSES = [
  'uploaded',
  'validating',
  'mapping_required',
  'blocked',
  'validated',
  'committed',
  'cancelled',
  'superseded',
  'failed',
] as const;
export type CatalogueImportStatus = (typeof CATALOGUE_IMPORT_STATUSES)[number];

/**
 * Catalogue columns a file column can map to: the Equipment_template.csv columns (S10) followed by
 * optional extension columns for fields the template does not carry yet.
 */
export const CATALOGUE_IMPORT_COLUMNS = [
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
  'module_count',
  'supported_configuration',
  'permitted_dc_loading_pct',
  'serial_pattern',
] as const;
export type CatalogueImportColumn = (typeof CATALOGUE_IMPORT_COLUMNS)[number];

/** File header → catalogue column, or 'ignore' (S10 "Match the columns"). */
export type CatalogueImportColumnMapping = Record<string, CatalogueImportColumn | 'ignore'>;

/** Batch of catalogue rows uploaded as CSV (BRD p6 "Import / export"; p15 "Unique source hash and version"). Platform-wide. */
export const catalogueImports = table(
  'catalogue_imports',
  {
    id: pk(),
    /** Human reference, e.g. EQ-104. */
    reference: text().notNull(),
    fileName: text().notNull(),
    /** Private object key of the original file (kept for audit, also when cancelled). */
    fileKey: text(),
    fileSizeBytes: integer(),
    /** SHA-256 (lower-case hex) of the uploaded bytes; a hash can be committed once (T02). */
    sourceHash: text().notNull(),
    status: text({ enum: CATALOGUE_IMPORT_STATUSES }).notNull().default('uploaded'),
    /** Header row in file order (S10 mapping table). */
    headerColumns: text().array().notNull().default(sql`array[]::text[]`),
    /** Headers that matched no template column and still need a mapping (S10 "{n} columns weren't recognised"). */
    unrecognisedColumns: text().array().notNull().default(sql`array[]::text[]`),
    columnMapping: jsonb().$type<CatalogueImportColumnMapping>().notNull().default({}),
    totalRows: integer().notNull().default(0),
    /** Distinct categories in the file (S10 "3 product types"). */
    productTypeCount: integer().notNull().default(0),
    insertCount: integer().notNull().default(0),
    revisionCount: integer().notNull().default(0),
    unchangedCount: integer().notNull().default(0),
    blockedCount: integer().notNull().default(0),
    /** catalogue_state.revision when validation finished; publication requires it unchanged (409 IMPORT_STALE). */
    catalogueRevisionAtValidation: bigint({ mode: 'number' }),
    validatedAt: tstz(),
    /** The earlier batch this corrected upload replaces (S10 "Upload corrected CSV"). */
    supersedesImportId: uuid().references((): AnyPgColumn => catalogueImports.id),
    supersededAt: tstz(),
    uploadedBy: uuid().notNull(),
    /** Publisher and time (S24 "Published by … at …"). */
    committedBy: uuid(),
    committedAt: tstz(),
    /** Idempotency-Key of the publish request (S24); a replay returns the committed batch. */
    commitIdempotencyKey: text(),
    cancelledBy: uuid(),
    cancelledAt: tstz(),
    cancelReason: text(),
    failedAt: tstz(),
    /** Unreadable file, size or row limit (S10 states). */
    failureReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('catalogue_imports_reference_uq').on(t.reference),
    // A source file can be committed once; replays cannot duplicate models (T02).
    uniqueIndex('catalogue_imports_committed_hash_uq').on(t.sourceHash).where(sql`${t.status} = 'committed'`),
    uniqueIndex('catalogue_imports_commit_key_uq').on(t.commitIdempotencyKey).where(sql`${t.commitIdempotencyKey} is not null`),
    // A batch is superseded by at most one corrected upload.
    uniqueIndex('catalogue_imports_supersedes_uq').on(t.supersedesImportId).where(sql`${t.supersedesImportId} is not null`),
    index('catalogue_imports_hash_idx').on(t.sourceHash),
    index('catalogue_imports_status_idx').on(t.status, t.createdAt),
    check('catalogue_imports_hash_ck', sql`${t.sourceHash} ~ '^[0-9a-f]{64}$'`),
    check(
      'catalogue_imports_counts_ck',
      sql`${t.totalRows} >= 0 and ${t.productTypeCount} >= 0 and ${t.insertCount} >= 0 and ${t.revisionCount} >= 0 and ${t.unchangedCount} >= 0 and ${t.blockedCount} >= 0`,
    ),
    // S24: publish only a validated batch with no blocked rows.
    check(
      'catalogue_imports_commit_ck',
      sql`${t.status} <> 'committed' or (${t.blockedCount} = 0 and ${t.committedAt} is not null and ${t.committedBy} is not null)`,
    ),
  ],
);

/** Outcome of one file row (S10): insert a new product, revise a matched one, leave it unchanged, or blocked. */
export const CATALOGUE_IMPORT_ROW_ACTIONS = ['insert', 'revise', 'unchanged', 'blocked'] as const;
export type CatalogueImportRowAction = (typeof CATALOGUE_IMPORT_ROW_ACTIONS)[number];

/** Machine codes of row findings (S10 row validation; errors.csv). */
export const CATALOGUE_IMPORT_ISSUE_CODES = [
  'missing_column',
  'missing_value',
  'invalid_number',
  'invalid_date',
  'invalid_option',
  'duplicate_in_file',
  'listing_conflict',
  'capacity_exceeds_nominal',
  'expiry_not_after_approval',
  'listing_expired',
  'stale_revision',
  'unverified_source',
] as const;
export type CatalogueImportIssueCode = (typeof CATALOGUE_IMPORT_ISSUE_CODES)[number];

/** One problem with a cell or a row (S10 "Rows needing attention"; errors.csv columns). */
export interface CatalogueImportIssue {
  /** CSV column, or null for a whole-row problem. */
  column: string | null;
  code: CatalogueImportIssueCode;
  /** Plain-language problem, e.g. "Duplicate entry". */
  problem: string;
  /** Suggested correction, e.g. "Keep one approved row". */
  correction: string;
  /** The value as it appeared in the file (text, leading zeros kept). */
  originalValue?: string | null;
}

/** Parsed rows of an import batch. Platform-wide. */
export const catalogueImportRows = table(
  'catalogue_import_rows',
  {
    id: pk(),
    importId: uuid()
      .notNull()
      .references(() => catalogueImports.id, { onDelete: 'cascade' }),
    rowNo: integer().notNull(),
    /** Cell values exactly as read (text; spelling and leading zeros preserved). */
    raw: jsonb().$type<Record<string, string>>().notNull(),
    /** Typed values after column mapping. */
    normalized: jsonb().$type<Record<string, unknown>>(),
    action: text({ enum: CATALOGUE_IMPORT_ROW_ACTIONS }).notNull(),
    /** Same normalisation as products.candidate_key (in-file duplicate detection and matching). */
    candidateKey: text(),
    listingId: text(),
    /** Product matched by listing ID, else by candidate key (revise / unchanged rows). */
    productId: uuid().references(() => products.id),
    /** CSV "version": the revision the row was edited from; a different current revision blocks the row. */
    baseVersionNo: integer(),
    /** Blocking problems; a row is blocked exactly when it has at least one. */
    errors: jsonb().$type<CatalogueImportIssue[]>().notNull().default([]),
    /** Non-blocking findings, e.g. a demo-only source imported as unverified. */
    warnings: jsonb().$type<CatalogueImportIssue[]>().notNull().default([]),
  },
  (t) => [
    uniqueIndex('catalogue_import_rows_no_uq').on(t.importId, t.rowNo),
    index('catalogue_import_rows_action_idx').on(t.importId, t.action, t.rowNo),
    index('catalogue_import_rows_candidate_idx').on(t.importId, t.candidateKey),
    check('catalogue_import_rows_blocked_ck', sql`(${t.action} = 'blocked') = (jsonb_array_length(${t.errors}) > 0)`),
  ],
);

export const CATALOGUE_IMPORT_CHANGE_KINDS = ['new_product', 'field_changed'] as const;
export type CatalogueImportChangeKind = (typeof CATALOGUE_IMPORT_CHANGE_KINDS)[number];

/**
 * Change log of a batch (S24 Product | Column | Previous | New): one row per changed field of a
 * revision and one listing-ID row per new product; unchanged rows contribute nothing. Platform-wide;
 * retained after publication (BRD p6 "retain the source hash and change log").
 */
export const catalogueImportChanges = table(
  'catalogue_import_changes',
  {
    id: pk(),
    importId: uuid()
      .notNull()
      .references(() => catalogueImports.id, { onDelete: 'cascade' }),
    rowId: uuid()
      .notNull()
      .references(() => catalogueImportRows.id, { onDelete: 'cascade' }),
    /** Existing product for revisions; null for new products. */
    productId: uuid().references(() => products.id),
    changeKind: text({ enum: CATALOGUE_IMPORT_CHANGE_KINDS }).notNull(),
    /** Display label, e.g. the model code "BC-5". */
    productLabel: text().notNull(),
    /** CSV column (usable_kwh) or field key (status, listing_id). */
    columnName: text().notNull(),
    /** Value currently published in the catalogue; null when the product or field is new. */
    previousValue: text(),
    newValue: text(),
    createdAt: createdAt(),
  },
  (t) => [
    // S24 sort: new products first, then by product and column.
    index('catalogue_import_changes_import_idx').on(t.importId, t.changeKind, t.productLabel, t.columnName),
    index('catalogue_import_changes_row_idx').on(t.rowId),
  ],
);

/** pending (recorded, not in force) → active → revoked; expiry is by date (expiresOn). */
export const PRODUCT_DATA_LICENCE_STATUSES = ['pending', 'active', 'revoked'] as const;
export type ProductDataLicenceStatus = (typeof PRODUCT_DATA_LICENCE_STATUSES)[number];

/**
 * Licence for the product data source (BRD p17 "update and usage rights for the product data source are
 * obtained before real product selection is enabled"; UI-12-A equipment data source). Real (non-demo)
 * product selection needs an active licence with usageRights covering today; imports of non-demo sources
 * need one with updateRights. Terms are frozen once active; a licence is revoked, never deleted
 * (trigger product_data_licences_guard). Readable by every session while active so company-side checks
 * can see whether selection is enabled; pending and revoked rows stay in platform scope.
 */
export const productDataLicences = table(
  'product_data_licences',
  {
    id: pk(),
    /** Data source name as shown on UI-12-A, e.g. "Approved product register" (≤ 120 characters). */
    sourceName: text().notNull(),
    /** Who grants the licence (≤ 160 characters). */
    licensor: text().notNull(),
    /** Licence holder (≤ 160 characters). */
    holder: text().notNull(),
    /** Contract or licence number (≤ 120 characters). */
    licenceReference: text().notNull(),
    /** What the licence covers (≤ 1,000 characters). */
    scope: text().notNull(),
    /** Use of the data for product selection on jobs. */
    usageRights: boolean().notNull().default(false),
    /** Loading updates from the source (imports and feeds). */
    updateRights: boolean().notNull().default(false),
    startsOn: date().notNull(),
    /** Last day covered (inclusive); null = no end date. */
    expiresOn: date(),
    /** Where the signed licence is evidenced (≤ 500 characters). */
    evidenceReference: text().notNull(),
    notes: text(),
    status: text({ enum: PRODUCT_DATA_LICENCE_STATUSES }).notNull().default('pending'),
    recordedBy: uuid()
      .notNull()
      .references(() => users.id),
    activatedBy: uuid().references(() => users.id),
    activatedAt: tstz(),
    revokedBy: uuid().references(() => users.id),
    revokedAt: tstz(),
    revokedReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('product_data_licences_status_idx').on(t.status, t.startsOn, t.expiresOn),
    uniqueIndex('product_data_licences_reference_uq').on(sql`lower(${t.licenceReference})`),
    check('product_data_licences_period_ck', sql`${t.expiresOn} is null or ${t.expiresOn} >= ${t.startsOn}`),
    check(
      'product_data_licences_text_ck',
      sql`char_length(${t.sourceName}) between 2 and 120 and char_length(${t.licensor}) between 2 and 160 and char_length(${t.holder}) between 2 and 160 and char_length(${t.licenceReference}) between 1 and 120 and char_length(${t.scope}) between 3 and 1000 and char_length(${t.evidenceReference}) between 3 and 500 and (${t.notes} is null or char_length(${t.notes}) <= 1000)`,
    ),
    check(
      'product_data_licences_state_ck',
      sql`(${t.status} = 'pending' or (${t.activatedBy} is not null and ${t.activatedAt} is not null)) and (${t.status} <> 'revoked' or (${t.revokedBy} is not null and ${t.revokedAt} is not null and ${t.revokedReason} is not null))`,
    ),
  ],
);

export const MODEL_REQUEST_KINDS = ['missing', 'correction'] as const;
export type ModelRequestKind = (typeof MODEL_REQUEST_KINDS)[number];

/** open → in_review → added (product created or corrected) | rejected (reason required; S08 "Decline"). */
export const MODEL_REQUEST_STATUSES = ['open', 'in_review', 'added', 'rejected'] as const;
export type ModelRequestStatus = (typeof MODEL_REQUEST_STATUSES)[number];

/**
 * Tenant-owned: a company asks the platform to add a missing model or correct a record. The model is
 * never typed into a live job as an approved item (BRD p6; UI-CA-05; S08 "Model requests").
 */
export const modelRequests = table(
  'model_requests',
  {
    id: pk(),
    /** Human reference, e.g. MR-0042 (label only; URLs carry the UUID). */
    reference: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    requestedBy: uuid()
      .notNull()
      .references(() => users.id),
    kind: text({ enum: MODEL_REQUEST_KINDS }).notNull().default('missing'),
    category: text({ enum: EQUIPMENT_CATEGORIES }).notNull(),
    manufacturer: text(),
    brand: text().notNull(),
    model: text().notNull(),
    variant: text(),
    listingId: text(),
    notes: text(),
    /** Related job of the requesting company. FK model_requests_job_fk is added in the security migration (avoids a master <-> work import cycle). */
    jobId: uuid(),
    /** Corrections: the catalogue record the company reports as wrong. */
    targetProductId: uuid().references(() => products.id),
    status: text({ enum: MODEL_REQUEST_STATUSES }).notNull().default('open'),
    /** Idempotency-Key of the create request (UI-CA-05). */
    idempotencyKey: text(),
    reviewStartedBy: uuid(),
    reviewStartedAt: tstz(),
    /** Outcome shown to the company; required when rejected. */
    resolutionNote: text(),
    /** Product created or corrected to resolve the request ("View product"). */
    productId: uuid().references(() => products.id),
    resolvedBy: uuid(),
    resolvedAt: tstz(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('model_requests_reference_uq').on(t.reference),
    index('model_requests_company_idx').on(t.companyId, t.status, t.createdAt),
    index('model_requests_status_idx').on(t.status, t.createdAt),
    uniqueIndex('model_requests_idempotency_uq').on(t.companyId, t.idempotencyKey).where(sql`${t.idempotencyKey} is not null`),
    // One open request per company and model (409 REQUEST_EXISTS).
    uniqueIndex('model_requests_open_uq')
      .on(t.companyId, t.category, sql`lower(btrim(${t.brand}))`, sql`lower(btrim(${t.model}))`, sql`lower(btrim(coalesce(${t.variant}, '')))`)
      .where(sql`${t.kind} = 'missing' and ${t.status} in ('open', 'in_review')`),
    check('model_requests_correction_ck', sql`${t.kind} <> 'correction' or ${t.targetProductId} is not null`),
    check('model_requests_added_ck', sql`${t.status} <> 'added' or ${t.productId} is not null`),
    check('model_requests_rejected_ck', sql`${t.status} <> 'rejected' or ${t.resolutionNote} is not null`),
    check(
      'model_requests_resolved_ck',
      sql`${t.status} not in ('added', 'rejected') or (${t.resolvedAt} is not null and ${t.resolvedBy} is not null)`,
    ),
  ],
);

// ------------------------------------------------------------------ task library (S11–S13, UI-08, UI-08-A, C07)
export const TASK_STAGES = [
  'arrival',
  'baseline',
  'equipment',
  'installation',
  'storage',
  'completion',
  'field_handoff',
  'correction',
  'signatures',
  'documents',
  'office_review',
  'export',
] as const;
export type TaskStage = (typeof TASK_STAGES)[number];

/**
 * Evidence captured for a requirement. S12 labels map as: location_check → location, barcode_photo →
 * serial_scan, document_upload → document, review_decision → review.
 */
export const EVIDENCE_TYPES = ['location', 'photo', 'selfie', 'serial_scan', 'label_photo', 'signature', 'document', 'review', 'checklist'] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

/**
 * How the required quantity is calculated at assignment (BRD p6 "Example of a quantity rule"; S12
 * "Quantity rule"): fixed = minCount (one per job when 1); per_unit = units on quantityCategory lines
 * (per panel, per battery system); per_model = distinct models of quantityCategory; per_installer;
 * per_inverter; per_system = battery systems; per_signatory; per_module = battery units × module
 * count; per_serial_unit = one per serial unit of the product revision (panel, inverter, module or
 * system); per_required_board = switchboards recorded on the job; per_component = the array plus
 * each inverter and battery system (END-01). Conditional rows use applicability, not a quantity rule.
 */
export const QUANTITY_RULES = [
  'fixed',
  'per_unit',
  'per_model',
  'per_installer',
  'per_inverter',
  'per_system',
  'per_signatory',
  'per_module',
  'per_serial_unit',
  'per_required_board',
  'per_component',
] as const;
export type QuantityRule = (typeof QUANTITY_RULES)[number];

/** Role types a requirement can be assigned to (S12 "Allowed role"); company roles map onto these types. */
export const TASK_ROLE_TYPES = [
  'assigned_field_user',
  'installer',
  'technician',
  'designer',
  'electrician',
  'field_lead',
  'reviewer',
  'company_user',
  'customer',
] as const;
export type TaskRoleType = (typeof TASK_ROLE_TYPES)[number];

export const TASK_APPLICABILITIES = ['required', 'conditional'] as const;
export type TaskApplicability = (typeof TASK_APPLICABILITIES)[number];

/** Gate the requirement must be satisfied before (S12 "Required before"). */
export const TASK_REQUIRED_BEFORE = ['field_submission', 'office_approval', 'final_export'] as const;
export type TaskRequiredBefore = (typeof TASK_REQUIRED_BEFORE)[number];

/**
 * What a returned item allows (BRD p9 "Resubmit" / "Missing historic proof"; S12 "Correction
 * policy"; field app M15/M16): retake_any_time; retake_current_stage (only while the stage is
 * underway); serial_correction (keep the original image and require a reason); escalate_historic (no
 * retake, compliance review); reissue (declarations after a material revision); replace_document
 * (keep previous versions); review_only (office decisions).
 */
export const CORRECTION_POLICIES = [
  'retake_any_time',
  'retake_current_stage',
  'serial_correction',
  'escalate_historic',
  'reissue',
  'replace_document',
  'review_only',
] as const;
export type CorrectionPolicy = (typeof CORRECTION_POLICIES)[number];

/** Row of the field handoff summary (M51); a group with no required captures is never shown as complete. */
export const TASK_HANDOFF_GROUPS = ['installation_stages', 'panel_serials', 'inverter_serials', 'battery_modules', 'other', 'none'] as const;
export type TaskHandoffGroup = (typeof TASK_HANDOFF_GROUPS)[number];

/** Section of the job evidence viewer (C14, C39, C41, C42). */
export const TASK_EVIDENCE_SECTIONS = ['equipment', 'attendance', 'none'] as const;
export type TaskEvidenceSection = (typeof TASK_EVIDENCE_SECTIONS)[number];

/** Camera opened first for a capture (field app; selfies use the front camera). */
export const CAMERA_DEFAULTS = ['front', 'rear'] as const;
export type CameraDefault = (typeof CAMERA_DEFAULTS)[number];

/** Automated checks a requirement can depend on (S12 "Check" dependencies). */
export const TASK_CHECK_CODES = ['serial_exact_match', 'serial_unique_in_model', 'label_readable'] as const;
export type TaskCheckCode = (typeof TASK_CHECK_CODES)[number];

export interface TaskCheckDependency {
  code: TaskCheckCode;
  /** Optional checks are shown but do not block (S12 "Required" / "Optional"). */
  required: boolean;
}

export const TASK_ASSIGNMENT_GROUP_KINDS = ['field', 'declaration'] as const;
export type TaskAssignmentGroupKind = (typeof TASK_ASSIGNMENT_GROUP_KINDS)[number];

export const TASK_TEMPLATE_STATUSES = ['active', 'archived'] as const;
export type TaskTemplateStatus = (typeof TASK_TEMPLATE_STATUSES)[number];

/**
 * Checklist version lifecycle (S11–S13, UI-08-A): draft → in_review (submitted with a nominated
 * approver) → scheduled (approved with an effective date) → published at 00:00 platform time →
 * superseded when the next version takes effect → archived (manual; jobs keep referencing it). A
 * returned version goes back to draft. Only drafts are editable (database trigger).
 */
export const TEMPLATE_VERSION_STATUSES = ['draft', 'in_review', 'scheduled', 'published', 'superseded', 'archived'] as const;
export type TemplateVersionStatus = (typeof TEMPLATE_VERSION_STATUSES)[number];

export const TEMPLATE_VALIDATION_STATUSES = ['not_run', 'passed', 'failed'] as const;
export type TemplateValidationStatus = (typeof TEMPLATE_VALIDATION_STATUSES)[number];

/** Problems that block publication (S13 "Checklist can't be published"). */
export const TEMPLATE_VALIDATION_CODES = [
  'dependency_cycle',
  'dependency_missing',
  'dependency_job_type',
  'impossible_count',
  'role_missing',
  'job_type_mismatch',
  'stage_job_type',
  'assignment_group_missing',
] as const;
export type TemplateValidationCode = (typeof TEMPLATE_VALIDATION_CODES)[number];

export interface ChecklistValidationProblem {
  /** Definition the problem belongs to; null for version-level problems. */
  definitionId: string | null;
  code: TemplateValidationCode;
  message: string;
}

/** Realistic sample for the S13 preview (BRD p6 "Preview PV and PVB with realistic quantities"). */
export interface ChecklistPreviewSample {
  panels: number;
  inverters: number;
  batteryModules: number;
  installers: number;
}

/** One line of a version comparison (UI-08-A "Changes from v{n}"; reviewed job migrations). */
export interface TemplateVersionDiffEntry {
  taskCode: string;
  change: 'added' | 'removed' | 'changed';
  /** Changed field; null for added or removed requirements. */
  field: string | null;
  previous: unknown;
  next: unknown;
}

/** Checklist template per job type, e.g. PV "PV installation", PVB "Solar and storage" (S11). Platform-wide. */
export const taskTemplates = table(
  'task_templates',
  {
    id: pk(),
    code: text().notNull(),
    name: text().notNull(),
    description: text(),
    /** Job type this template instantiates; one active template per job type, so every company gets the same version (T01). */
    jobType: text({ enum: JOB_TYPES }).notNull(),
    status: text({ enum: TASK_TEMPLATE_STATUSES }).notNull().default('active'),
    /** Version in effect for new assignments (maintained by the publication worker). */
    currentPublishedVersionId: uuid().references((): AnyPgColumn => templateVersions.id),
    archivedBy: uuid(),
    archivedAt: tstz(),
    createdBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('task_templates_code_uq').on(t.code),
    uniqueIndex('task_templates_job_type_uq').on(t.jobType).where(sql`${t.status} = 'active'`),
  ],
);

/**
 * Versioned checklist (BRD p6 "Template publication"). Platform-wide. Existing jobs keep the version
 * pinned at assignment (T01). Publishing records author, approver (never the author) and change note.
 * A status change frees a partial unique index before the next one claims it (old published →
 * superseded before scheduled → published).
 */
export const templateVersions = table(
  'template_versions',
  {
    id: pk(),
    templateId: uuid()
      .notNull()
      .references(() => taskTemplates.id),
    versionNo: integer().notNull(),
    status: text({ enum: TEMPLATE_VERSION_STATUSES }).notNull().default('draft'),
    /** Version this draft was copied from (copy-on-write; default diff baseline). */
    basedOnVersionId: uuid().references((): AnyPgColumn => templateVersions.id),
    changeNote: text(),
    authorId: uuid().references(() => users.id),
    /** Nominated at submission (UI-08-A) and recorded as the publisher; never the author. */
    approverId: uuid().references(() => users.id),
    /** Incremented on each submission; approval decisions belong to one round. */
    submissionNo: integer().notNull().default(0),
    submittedBy: uuid(),
    submittedAt: tstz(),
    approvedAt: tstz(),
    /** Instant the version takes effect: 00:00 platform time on the chosen date (S13). */
    effectiveFrom: tstz(),
    /** When the version actually became the published one. */
    publishedAt: tstz(),
    supersededAt: tstz(),
    archivedBy: uuid(),
    archivedAt: tstz(),
    archiveReason: text(),
    /** S13 sample quantities (defaults from platform setting checklistPreviewDefaults). */
    previewDefaults: jsonb().$type<ChecklistPreviewSample>(),
    validationStatus: text({ enum: TEMPLATE_VALIDATION_STATUSES }).notNull().default('not_run'),
    validationErrors: jsonb().$type<ChecklistValidationProblem[]>().notNull().default([]),
    validatedAt: tstz(),
    /** Idempotency-Key of the publish request (S13). */
    publishIdempotencyKey: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('template_versions_no_uq').on(t.templateId, t.versionNo),
    uniqueIndex('template_versions_one_published_uq').on(t.templateId).where(sql`${t.status} = 'published'`),
    // One open draft per template (409 DRAFT_EXISTS) and one scheduled version (409 already_scheduled).
    uniqueIndex('template_versions_one_open_uq').on(t.templateId).where(sql`${t.status} in ('draft', 'in_review')`),
    uniqueIndex('template_versions_one_scheduled_uq').on(t.templateId).where(sql`${t.status} = 'scheduled'`),
    uniqueIndex('template_versions_publish_key_uq').on(t.publishIdempotencyKey).where(sql`${t.publishIdempotencyKey} is not null`),
    // Publication worker: scheduled versions due at their effective instant.
    index('template_versions_status_idx').on(t.status, t.effectiveFrom),
    check('template_versions_independent_approval_ck', sql`${t.approverId} is null or ${t.approverId} <> ${t.authorId}`),
    check(
      'template_versions_publication_ck',
      sql`${t.status} not in ('scheduled', 'published', 'superseded') or (${t.effectiveFrom} is not null and ${t.changeNote} is not null)`,
    ),
    check('template_versions_archive_ck', sql`${t.status} <> 'archived' or ${t.archivedAt} is not null`),
  ],
);

/**
 * Stable identity of a requirement across checklist versions and templates (S12 "Task code": unique
 * across the library, immutable after first publication; BRD p14 "Template → task definition
 * version"). Platform-wide.
 */
export const taskLibraryItems = table(
  'task_library_items',
  {
    id: pk(),
    /** e.g. CHK-01, BAT-03, SYNC-01. */
    code: text().notNull(),
    firstPublishedAt: tstz(),
    firstPublishedVersionId: uuid().references(() => templateVersions.id),
    retiredBy: uuid(),
    retiredAt: tstz(),
    retiredReason: text(),
    createdBy: uuid(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('task_library_items_code_uq').on(t.code),
    // Target of task_definitions (library_item_id, code): a definition's code always matches its library item.
    // A table constraint (not an index) so it exists before the foreign keys are added.
    unique('task_library_items_id_code_uq').on(t.id, t.code),
    check('task_library_items_code_ck', sql`${t.code} ~ '^[A-Z]{2,4}-[0-9]{2}$'`),
    check('task_library_items_retired_ck', sql`${t.retiredAt} is null or ${t.retiredReason} is not null`),
  ],
);

/**
 * Assignment groups authored with the checklist version (C07 "Assign standard tasks", e.g. "Start, mid
 * and end selfies" → "Stage photos"). Platform-wide, versioned with the template version. Company
 * staff choose one assignee and due time per field group; declaration groups go to the holder of the
 * matching job role.
 */
export const taskAssignmentGroups = table(
  'task_assignment_groups',
  {
    id: pk(),
    templateVersionId: uuid()
      .notNull()
      .references(() => templateVersions.id, { onDelete: 'cascade' }),
    code: text().notNull(),
    label: text().notNull(),
    shortLabel: text().notNull(),
    kind: text({ enum: TASK_ASSIGNMENT_GROUP_KINDS }).notNull(),
    displayOrder: integer().notNull(),
    jobTypes: text({ enum: JOB_TYPES }).array().notNull(),
    /** Job role whose holder receives the group automatically (declaration groups). */
    fixedJobRole: text({ enum: JOB_ROLES }),
    /** Default due time, site local time on the installation date. */
    defaultDueTime: time(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    // Table constraint: target of task_definitions (template_version_id, assignment_group_code).
    unique('task_assignment_groups_code_uq').on(t.templateVersionId, t.code),
    check('task_assignment_groups_declaration_ck', sql`${t.kind} <> 'declaration' or ${t.fixedJobRole} is not null`),
    check('task_assignment_groups_job_types_ck', sql`cardinality(${t.jobTypes}) >= 1`),
  ],
);

/** Location rule of a requirement; absent values fall back to the platform settings (BRD p9 "configurable pilot values"). */
export interface LocationPolicyConfig {
  required: boolean;
  /** Block the capture (strict) instead of holding it for review when outside the radius or accuracy limit. */
  strict?: boolean;
  /** Site radius in metres (default setting defaultSiteRadiusM). */
  radiusMetres?: number;
  /** GPS accuracy limit in metres, never above the radius (default setting defaultGpsAccuracyLimitM). */
  maxAccuracyMetres?: number;
  /** Oldest acceptable fix in seconds (default setting defaultMaxFixAgeSeconds). */
  maxFixAgeSeconds?: number;
}

/**
 * A global evidence requirement inside one checklist version (Task_matrix.csv; S12). Platform-wide.
 * Copied into each new draft (copy-on-write); immutable once its version leaves draft. Companies cannot
 * add, rename, waive or reorder these (BRD p6 "Instantiation").
 */
export const taskDefinitions = table(
  'task_definitions',
  {
    id: pk(),
    templateVersionId: uuid()
      .notNull()
      .references(() => templateVersions.id, { onDelete: 'cascade' }),
    libraryItemId: uuid().notNull(),
    code: text().notNull(),
    label: text().notNull(),
    /** On-screen capture instruction (S12, ≤ 280 characters). */
    instructions: text().notNull().default(''),
    displayOrder: integer().notNull(),
    stage: text({ enum: TASK_STAGES }).notNull(),
    /** Field-facing stage label when it differs from the stage name, e.g. "Mid-installation" (M28). */
    stageLabel: text(),
    jobTypes: text({ enum: JOB_TYPES }).array().notNull(),
    applicability: text({ enum: TASK_APPLICABILITIES }).notNull().default('required'),
    /** Named condition evaluated against the job, e.g. meter_box_separate, coes_required. */
    conditionKey: text(),
    /** Reason shown with "Not required" when the condition is false (BRD p6), e.g. "Meter box is in the switchboard enclosure". */
    notRequiredReason: text(),
    evidenceType: text({ enum: EVIDENCE_TYPES }).notNull(),
    cameraDefault: text({ enum: CAMERA_DEFAULTS }),
    eligibleRoles: text({ enum: TASK_ROLE_TYPES }).array().notNull(),
    /** "Authorised installer or electrician" (Task_matrix): assignment checks the person's recorded accreditation. */
    requiresAccreditation: boolean().notNull().default(false),
    /** Credential types that satisfy the accreditation; empty = the platform default for the job role. */
    requiredCredentialTypes: text({ enum: CREDENTIAL_TYPES })
      .array()
      .notNull()
      .default(sql`array[]::text[]`),
    quantityRule: text({ enum: QUANTITY_RULES }).notNull().default('fixed'),
    quantityCategory: text({ enum: EQUIPMENT_CATEGORIES }),
    /** Count for 'fixed' (fixed minimum 1–50); minimum otherwise. */
    minCount: integer().notNull().default(1),
    /** Slot label pattern for per-unit slots, e.g. "Module {n}" (M10 "Module 01 … 06"). */
    slotLabel: text(),
    requiredBefore: text({ enum: TASK_REQUIRED_BEFORE }).notNull().default('field_submission'),
    locationPolicy: jsonb().$type<LocationPolicyConfig>().notNull().default({ required: false }),
    correctionPolicy: text({ enum: CORRECTION_POLICIES }).notNull().default('retake_current_stage'),
    /** Evidence tied to an installation stage that cannot be recreated later (BRD p8, p9). */
    timeSensitive: boolean().notNull().default(false),
    /** One photo of a shared enclosure may satisfy the requirement (BRD p8 "Site baseline"). */
    allowSharedEnclosure: boolean().notNull().default(false),
    acceptsBarcode: boolean().notNull().default(false),
    /** Automated checks this requirement depends on (S12 "Check" dependencies). */
    checks: jsonb().$type<TaskCheckDependency[]>().notNull().default([]),
    /** Field checklist grouping (M05, M34, M36 sections; C14 checklist group label). */
    checklistGroupCode: text(),
    checklistGroupLabel: text(),
    /** C07 assignment group of the same version (composite foreign key). */
    assignmentGroupCode: text(),
    handoffGroup: text({ enum: TASK_HANDOFF_GROUPS }).notNull().default('none'),
    evidenceSection: text({ enum: TASK_EVIDENCE_SECTIONS }).notNull().default('none'),
    /** Evidence viewer title and gallery caption (C14, C39, C41, C42). */
    viewerTitle: text(),
    galleryCaption: text(),
    /** S13 preview icon key and optional merge group, e.g. "Declarations". */
    previewIcon: text(),
    previewGroup: text(),
    /** Screens where the evidence is reviewed (Task_matrix "Review screens"). */
    reviewScreens: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('task_definitions_code_uq').on(t.templateVersionId, t.code),
    // Table constraint: target of composite foreign keys that keep dependencies inside one version.
    unique('task_definitions_version_id_uq').on(t.templateVersionId, t.id),
    index('task_definitions_library_idx').on(t.libraryItemId),
    foreignKey({
      name: 'task_definitions_library_item_fk',
      columns: [t.libraryItemId, t.code],
      foreignColumns: [taskLibraryItems.id, taskLibraryItems.code],
    }).onUpdate('cascade'),
    foreignKey({
      name: 'task_definitions_assignment_group_fk',
      columns: [t.templateVersionId, t.assignmentGroupCode],
      foreignColumns: [taskAssignmentGroups.templateVersionId, taskAssignmentGroups.code],
    }).onUpdate('cascade'),
    check('task_definitions_min_count_ck', sql`${t.minCount} >= 0`),
    check('task_definitions_display_order_ck', sql`${t.displayOrder} >= 1`),
    check('task_definitions_roles_ck', sql`cardinality(${t.eligibleRoles}) >= 1 and cardinality(${t.jobTypes}) >= 1`),
    check(
      'task_definitions_conditional_ck',
      sql`${t.applicability} = 'required' or (${t.conditionKey} is not null and ${t.notRequiredReason} is not null)`,
    ),
    check('task_definitions_quantity_category_ck', sql`${t.quantityRule} not in ('per_unit', 'per_model') or ${t.quantityCategory} is not null`),
    check(
      'task_definitions_location_policy_ck',
      sql`jsonb_typeof(${t.locationPolicy}) = 'object' and coalesce(jsonb_typeof(${t.locationPolicy} -> 'required') = 'boolean', false) and coalesce((${t.locationPolicy} ->> 'radiusMetres')::numeric > 0, true) and coalesce((${t.locationPolicy} ->> 'maxAccuracyMetres')::numeric > 0, true) and coalesce((${t.locationPolicy} ->> 'maxFixAgeSeconds')::numeric > 0, true) and coalesce((${t.locationPolicy} ->> 'maxAccuracyMetres')::numeric <= (${t.locationPolicy} ->> 'radiusMetres')::numeric, true)`,
    ),
    check('task_definitions_checks_ck', sql`jsonb_typeof(${t.checks}) = 'array'`),
  ],
);

/**
 * Task-to-task prerequisites inside one checklist version (S12 "Dependencies"); cycles are rejected.
 * Platform-wide. template_version_id is carried so composite foreign keys keep both ends in the same
 * version and the immutability trigger can read it.
 */
export const taskDependencies = table(
  'task_dependencies',
  {
    definitionId: uuid()
      .notNull()
      .references(() => taskDefinitions.id, { onDelete: 'cascade' }),
    dependsOnId: uuid()
      .notNull()
      .references(() => taskDefinitions.id, { onDelete: 'cascade' }),
    templateVersionId: uuid().notNull(),
    /** Optional prerequisites are shown but do not block (S12 "Required" / "Optional"). */
    required: boolean().notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.definitionId, t.dependsOnId] }),
    index('task_dependencies_version_idx').on(t.templateVersionId),
    index('task_dependencies_depends_on_idx').on(t.dependsOnId),
    foreignKey({
      name: 'task_dependencies_definition_version_fk',
      columns: [t.templateVersionId, t.definitionId],
      foreignColumns: [taskDefinitions.templateVersionId, taskDefinitions.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'task_dependencies_depends_on_version_fk',
      columns: [t.templateVersionId, t.dependsOnId],
      foreignColumns: [taskDefinitions.templateVersionId, taskDefinitions.id],
    }).onDelete('cascade'),
    check('task_dependencies_no_self_ck', sql`${t.definitionId} <> ${t.dependsOnId}`),
  ],
);

// ------------------------------------------------------------------ declarations (BRD p10; M17, M25, M36; Q13)

/** draft → in_review → published (approved by a second person) → superseded by the next version; retired when a role no longer signs. */
export const DECLARATION_TEMPLATE_STATUSES = ['draft', 'in_review', 'published', 'superseded', 'retired'] as const;
export type DeclarationTemplateStatus = (typeof DECLARATION_TEMPLATE_STATUSES)[number];

/**
 * Versioned declaration wording and consent text per signer role (BRD p10; field app "Wording {code}
 * v{n} • approved {date}"; Q13: owned by Super Admin). Platform-wide. Signature requests bind the
 * exact version and hashes; published versions are immutable (database trigger).
 */
export const declarationTemplates = table(
  'declaration_templates',
  {
    id: pk(),
    /** Stable wording code shown with the version number. */
    code: text().notNull(),
    role: text({ enum: SIGNER_ROLES }).notNull(),
    versionNo: integer().notNull(),
    title: text().notNull(),
    /** Declaration wording the signer confirms. */
    body: text().notNull(),
    consentText: text().notNull(),
    /** Version of the consent text; increments only when consentText changes (signatures.consent_version). */
    consentVersion: integer().notNull().default(1),
    /** SHA-256 (lower-case hex) of body and consent text, fixed at publication and bound into signed documents (BRD p10). */
    bodyHash: text(),
    consentTextHash: text(),
    /** Task codes that must be complete before this role can sign, e.g. {ARR-03} for the electrician (M36). */
    prerequisiteTaskCodes: text().array().notNull().default(sql`array[]::text[]`),
    basedOnVersionId: uuid().references((): AnyPgColumn => declarationTemplates.id),
    changeNote: text(),
    status: text({ enum: DECLARATION_TEMPLATE_STATUSES }).notNull().default('draft'),
    /** Author; can never approve this version. */
    createdBy: uuid(),
    submissionNo: integer().notNull().default(0),
    submittedBy: uuid(),
    submittedAt: tstz(),
    approvedBy: uuid(),
    approvedAt: tstz(),
    publishedAt: tstz(),
    supersededAt: tstz(),
    retiredBy: uuid(),
    retiredAt: tstz(),
    retiredReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('declaration_templates_no_uq').on(t.role, t.versionNo),
    uniqueIndex('declaration_templates_one_published_uq').on(t.role).where(sql`${t.status} = 'published'`),
    uniqueIndex('declaration_templates_code_no_uq').on(t.code, t.versionNo),
    uniqueIndex('declaration_templates_one_open_uq').on(t.role).where(sql`${t.status} in ('draft', 'in_review')`),
    check('declaration_templates_second_person_ck', sql`${t.approvedBy} is null or ${t.approvedBy} <> ${t.createdBy}`),
    check(
      'declaration_templates_publication_ck',
      sql`${t.status} not in ('published', 'superseded') or (${t.publishedAt} is not null and ${t.bodyHash} is not null and ${t.consentTextHash} is not null)`,
    ),
    check(
      'declaration_templates_hash_ck',
      sql`(${t.bodyHash} is null or ${t.bodyHash} ~ '^[0-9a-f]{64}$') and (${t.consentTextHash} is null or ${t.consentTextHash} ~ '^[0-9a-f]{64}$')`,
    ),
    check('declaration_templates_retired_ck', sql`${t.status} <> 'retired' or ${t.retiredReason} is not null`),
    check('declaration_templates_versions_ck', sql`${t.versionNo} >= 1 and ${t.consentVersion} >= 1`),
  ],
);

// ------------------------------------------------------------------ STC calculation rules (S07, C20; BRD p11)

/** Calculation shape implemented in versioned code and covered by fixtures; every value it uses is a parameter. */
export const STC_METHOD_CODES = ['pv_postcode_zone_deeming', 'battery_capacity_band_taper'] as const;
export type StcMethodCode = (typeof STC_METHOD_CODES)[number];

/**
 * Rule version lifecycle (S07): draft → in_review → scheduled (approved, future effective date) or
 * published (active) once distinct approvals reach the required count → superseded when a successor
 * takes over (still serves installations inside its own period) → retired (removed from use; estimates
 * that used it stay readable, T09). A return sends the version back to draft.
 */
export const STC_RULE_VERSION_STATUSES = ['draft', 'in_review', 'scheduled', 'published', 'superseded', 'retired'] as const;
export type StcRuleVersionStatus = (typeof STC_RULE_VERSION_STATUSES)[number];

/** S07 "Rounding": round down to whole STCs, round half up, round half to even (ceil kept for methods that need it). */
export const STC_ROUNDING_MODES = ['floor', 'half_up', 'half_even', 'ceil'] as const;
export type StcRoundingMode = (typeof STC_ROUNDING_MODES)[number];

export const STC_REVISION_REASONS = ['date_change', 'factor_change', 'boundary_change', 'correction', 'new_region', 'other'] as const;
export type StcRevisionReason = (typeof STC_REVISION_REASONS)[number];

/** Fixture result (S07 "Calculator fixtures": Matched / Mismatch / Not run). Any parameter edit resets results to not_run. */
export const STC_FIXTURE_STATUSES = ['not_run', 'matched', 'mismatch', 'error'] as const;
export type StcFixtureStatus = (typeof STC_FIXTURE_STATUSES)[number];

export const STC_TEST_RUN_STATUSES = ['passed', 'failed', 'error'] as const;
export type StcTestRunStatus = (typeof STC_TEST_RUN_STATUSES)[number];

/*
 * Typed rule parameters (S07 parameter tables). Decimal values are strings so they round-trip exactly
 * and the parameters hash stays stable; dates are ISO YYYY-MM-DD; postcodes are 4-character text
 * ("0800"). Values are entered from the reference source and are unverified until fixtures match.
 */

/** Battery usable-capacity band (S07 "Capacity bands"). */
export interface StcCapacityBand {
  ordinal: number;
  lowerKwh: string;
  lowerInclusive: boolean;
  upperKwh: string;
  /** Share of the full factor applied within the band, 0–1 (e.g. "0.6000"). */
  factorShare: string;
}

/** Factor by installation date (S07 "Date bands"; BRD p11 "date band"). */
export interface StcDateBand {
  ordinal: number;
  installedFrom: string;
  /** Inclusive; null = open-ended. */
  installedTo: string | null;
  factor: string;
  factorUnit: string;
}

/** PV postcode range → zone (S07 "Postcode zones"). */
export interface StcPostcodeZoneRange {
  postcodeFrom: string;
  postcodeTo: string;
  zone: number;
}

/** PV zone rating (S07 "Zone ratings"). */
export interface StcZoneRating {
  zone: number;
  rating: string;
  ratingUnit: string;
}

/** Maximum deeming period by installation date (S07 "Deeming period"); a job may specify fewer years (C20). */
export interface StcDeemingPeriod {
  ordinal: number;
  installedFrom: string;
  /** Inclusive; null = open-ended. */
  installedTo: string | null;
  years: number;
}

/** Parameter tables of a version; the method code decides which are required. */
export interface StcRuleParameters {
  postcodeZones?: StcPostcodeZoneRange[];
  zoneRatings?: StcZoneRating[];
  deemingPeriods?: StcDeemingPeriod[];
  capacityBands?: StcCapacityBand[];
  dateBands?: StcDateBand[];
}

/** Valid inputs published with the version; the C20 calculator renders its inputs from them. */
export interface StcValidInputs {
  /** PV: maximum eligible capacity in kW. */
  maxEligibleKw?: string;
  /** Battery: usable capacity bounds in kWh. */
  minUsableKwh?: string;
  maxUsableKwh?: string;
  /** Battery: accepted configuration codes. */
  configurations?: string[];
  /**
   * PV: system classes eligible under this version (BRD p11 "validate the system class before
   * estimating"), taken from the verified rule source; an estimate for another class is unavailable.
   */
  systemClasses?: string[];
  /** PV: panel count below which the job wizard warns (non-blocking; BRD p3 "warn when panels are below the minimum"). */
  minPanelCount?: number;
}

/** Fixture inputs (S07 "Add fixture"). */
export interface StcFixtureInputs {
  installationDate: string;
  postcode?: string;
  capacityKw?: string;
  usableKwh?: string;
  configuration?: string;
  deemingYears?: number;
  /** PV system class (validated against validInputs.systemClasses). */
  systemClass?: string;
}

/** Per-fixture outcome inside a test run. */
export interface StcTestRunResult {
  testCaseId: string;
  expectedStcs: number;
  actualStcs: number | null;
  status: Exclude<StcFixtureStatus, 'not_run'>;
  error?: string;
  /** Intermediate values (zone, rating, band shares, unrounded result) for review. */
  trace?: Record<string, unknown>;
}

/** Managed list of reference sources (S07 "Reference", e.g. "CER entitlements"). Platform-wide. */
export const stcReferenceSources = table(
  'stc_reference_sources',
  {
    id: pk(),
    name: text().notNull(),
    url: text(),
    notes: text(),
    active: boolean().notNull().default(true),
    createdBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [uniqueIndex('stc_reference_sources_name_uq').on(sql`lower(${t.name})`)],
);

/** Rule family per technology (S07 "Rule library": "PV • v6", "Battery • v4"); version numbers are unique per set. Platform-wide. */
export const stcRuleSets = table(
  'stc_rule_sets',
  {
    id: pk(),
    code: text().notNull(),
    name: text().notNull(),
    /** Technology (S07 "Technology": Solar PV, Solar battery); fixed after creation. */
    systemType: text({ enum: ['pv', 'battery'] }).notNull(),
    description: text(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('stc_rule_sets_code_uq').on(t.code)],
);

/**
 * Versioned calculation parameters. Platform-wide. Nothing regulatory is hard-coded: zone ratings,
 * deeming periods, battery factors, capacity bands and rounding live here and must reproduce reference
 * results before publication (BRD p11, T09). Effective periods of scheduled, published and superseded
 * versions may not overlap for the same rule set and region (database trigger, 409 OVERLAP).
 */
export const stcRuleVersions = table(
  'stc_rule_versions',
  {
    id: pk(),
    ruleSetId: uuid()
      .notNull()
      .references(() => stcRuleSets.id),
    versionNo: integer().notNull(),
    name: text().notNull(),
    status: text({ enum: STC_RULE_VERSION_STATUSES }).notNull().default('draft'),
    methodCode: text({ enum: STC_METHOD_CODES }).notNull(),
    /** First installation date covered. */
    effectiveFrom: date().notNull(),
    /**
     * Last installation date covered (inclusive; overlap triggers use '[]' ranges). A successor starting on
     * D closes its predecessor at D - 1 day; closedByVersionId records that successor so the period can be
     * reopened if the successor is retired before it ever took effect.
     */
    effectiveTo: date(),
    closedByVersionId: uuid().references((): AnyPgColumn => stcRuleVersions.id),
    /** State/territory codes; empty = all of Australia ("AU"). A state version takes precedence over a national one. */
    regions: text().array().notNull().default(sql`array[]::text[]`),
    parameters: jsonb().$type<StcRuleParameters>().notNull(),
    /** SHA-256 (lower-case hex) of the canonical parameters JSON; stored with every estimate (S07). */
    parametersHash: text(),
    validInputs: jsonb().$type<StcValidInputs>().notNull().default({}),
    roundingMode: text({ enum: STC_ROUNDING_MODES }).notNull().default('floor'),
    /** S07 "Rounding confirmed against the reference" (publication gate). */
    roundingConfirmed: boolean().notNull().default(false),
    roundingConfirmedBy: uuid(),
    roundingConfirmedAt: tstz(),
    revisionReason: text({ enum: STC_REVISION_REASONS }),
    /** Required when the reason is 'other'. */
    revisionNote: text(),
    referenceSourceId: uuid().references(() => stcReferenceSources.id),
    /** Citation within the source (document, calculator capture or page). */
    sourceReference: text().notNull(),
    sourceUrl: text(),
    changeNote: text(),
    /** True when the parameters are illustrative demo values (never for production). */
    isIllustrative: boolean().notNull().default(false),
    basedOnVersionId: uuid().references((): AnyPgColumn => stcRuleVersions.id),
    /** Author; can never approve this version. */
    createdBy: uuid(),
    submissionNo: integer().notNull().default(0),
    submittedBy: uuid(),
    submittedAt: tstz(),
    /** Distinct approvals needed, copied from setting stcRuleRequiredReviewers at submission. */
    requiredApprovals: integer(),
    /** Approval that completed the required count (fixtures matched, rounding confirmed). */
    verifiedBy: uuid(),
    verifiedAt: tstz(),
    publishedBy: uuid(),
    publishedAt: tstz(),
    supersededAt: tstz(),
    retiredBy: uuid(),
    retiredAt: tstz(),
    retiredReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('stc_rule_versions_no_uq').on(t.ruleSetId, t.versionNo),
    // Estimation resolves by rule set, status and installation date.
    index('stc_rule_versions_lookup_idx').on(t.ruleSetId, t.status, t.effectiveFrom),
    check('stc_rule_versions_period_ck', sql`${t.effectiveTo} is null or ${t.effectiveTo} >= ${t.effectiveFrom}`),
    check('stc_rule_versions_second_person_ck', sql`${t.verifiedBy} is null or ${t.verifiedBy} <> ${t.createdBy}`),
    check('stc_rule_versions_regions_ck', sql`${t.regions} <@ array['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT']::text[]`),
    check('stc_rule_versions_hash_ck', sql`${t.parametersHash} is null or ${t.parametersHash} ~ '^[0-9a-f]{64}$'`),
    check('stc_rule_versions_revision_note_ck', sql`${t.revisionReason} is distinct from 'other' or ${t.revisionNote} is not null`),
    // A Super Admin publishes only verified rules (BRD p11; S07 unlock conditions).
    check(
      'stc_rule_versions_publication_ck',
      sql`${t.status} not in ('scheduled', 'published', 'superseded') or (${t.roundingConfirmed} and ${t.parametersHash} is not null and ${t.referenceSourceId} is not null and ${t.verifiedAt} is not null)`,
    ),
    check('stc_rule_versions_retired_ck', sql`${t.status} <> 'retired' or ${t.retiredReason} is not null`),
    check('stc_rule_versions_required_approvals_ck', sql`${t.requiredApprovals} is null or ${t.requiredApprovals} >= 1`),
  ],
);

/**
 * One execution of every fixture against a version's parameters (S07 "Run tests"). Platform-wide;
 * rows are never updated. Publication requires a passing run for the current parameters hash.
 */
export const stcRuleTestRuns = table(
  'stc_rule_test_runs',
  {
    id: pk(),
    ruleVersionId: uuid()
      .notNull()
      .references(() => stcRuleVersions.id, { onDelete: 'cascade' }),
    parametersHash: text().notNull(),
    roundingMode: text({ enum: STC_ROUNDING_MODES }).notNull(),
    /** Version of the calculation code that ran the method. */
    engineVersion: text().notNull(),
    status: text({ enum: STC_TEST_RUN_STATUSES }).notNull(),
    totalCount: integer().notNull(),
    matchedCount: integer().notNull(),
    mismatchCount: integer().notNull(),
    errorCount: integer().notNull(),
    results: jsonb().$type<StcTestRunResult[]>().notNull().default([]),
    startedBy: uuid(),
    startedAt: tstz().notNull().defaultNow(),
    finishedAt: tstz(),
  },
  (t) => [
    index('stc_rule_test_runs_version_idx').on(t.ruleVersionId, t.startedAt),
    check('stc_rule_test_runs_counts_ck', sql`${t.matchedCount} + ${t.mismatchCount} + ${t.errorCount} = ${t.totalCount}`),
    check('stc_rule_test_runs_hash_ck', sql`${t.parametersHash} ~ '^[0-9a-f]{64}$'`),
  ],
);

/**
 * Reference results (e.g. from the CER calculator) every version must reproduce before publication,
 * at date and capacity boundaries (S07 "Calculator fixtures"; T09). Platform-wide.
 */
export const stcRuleTestCases = table(
  'stc_rule_test_cases',
  {
    id: pk(),
    ruleVersionId: uuid()
      .notNull()
      .references(() => stcRuleVersions.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    inputs: jsonb().$type<StcFixtureInputs>().notNull(),
    /** Whole STCs from the reference calculator. */
    expectedStcs: integer().notNull(),
    referenceSourceId: uuid().references(() => stcReferenceSources.id),
    /** Date the reference result was captured. */
    referenceCapturedOn: date(),
    /** Evidence note or citation for the expected result. */
    source: text(),
    lastResult: integer(),
    lastStatus: text({ enum: STC_FIXTURE_STATUSES }).notNull().default('not_run'),
    lastError: text(),
    lastRunId: uuid().references(() => stcRuleTestRuns.id, { onDelete: 'set null' }),
    lastRunAt: tstz(),
    createdBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('stc_rule_test_cases_version_idx').on(t.ruleVersionId),
    uniqueIndex('stc_rule_test_cases_name_uq').on(t.ruleVersionId, t.name),
    check('stc_rule_test_cases_expected_ck', sql`${t.expectedStcs} >= 0`),
    check('stc_rule_test_cases_inputs_ck', sql`jsonb_typeof(${t.inputs}) = 'object' and (${t.inputs} ->> 'installationDate') is not null`),
  ],
);

// ------------------------------------------------------------------ second-person approvals (BRD p6, p11; S07, S13, Q13)

export const APPROVAL_DECISIONS = ['approved', 'returned'] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

/**
 * Second-person decisions on master data versions: checklist versions (approver ≠ author, S13), STC
 * rule versions (distinct reviewers up to stcRuleRequiredReviewers, S07) and declaration wording
 * (Q13). Platform-wide, append-only. Exactly one subject per row; a database trigger rejects decisions
 * by the subject's author and decisions outside the subject's current review round. A return requires
 * a comment and sends the version back to draft.
 */
export const masterApprovals = table(
  'master_approvals',
  {
    id: pk(),
    templateVersionId: uuid().references(() => templateVersions.id),
    declarationTemplateId: uuid().references(() => declarationTemplates.id),
    stcRuleVersionId: uuid().references(() => stcRuleVersions.id),
    /** Submission round of the subject this decision belongs to. */
    submissionNo: integer().notNull(),
    reviewerId: uuid()
      .notNull()
      .references(() => users.id),
    decision: text({ enum: APPROVAL_DECISIONS }).notNull(),
    /** Required for a return (S07 "comment required"; UI-08-A "reason required"). */
    comment: text(),
    decidedAt: tstz().notNull().defaultNow(),
  },
  (t) => [
    // One decision per reviewer per round; also the lookup index for each subject.
    uniqueIndex('master_approvals_template_uq').on(t.templateVersionId, t.submissionNo, t.reviewerId).where(sql`${t.templateVersionId} is not null`),
    uniqueIndex('master_approvals_declaration_uq')
      .on(t.declarationTemplateId, t.submissionNo, t.reviewerId)
      .where(sql`${t.declarationTemplateId} is not null`),
    uniqueIndex('master_approvals_rule_uq').on(t.stcRuleVersionId, t.submissionNo, t.reviewerId).where(sql`${t.stcRuleVersionId} is not null`),
    check('master_approvals_one_subject_ck', sql`num_nonnulls(${t.templateVersionId}, ${t.declarationTemplateId}, ${t.stcRuleVersionId}) = 1`),
    check('master_approvals_return_comment_ck', sql`${t.decision} <> 'returned' or ${t.comment} is not null`),
    check('master_approvals_round_ck', sql`${t.submissionNo} >= 1`),
  ],
);
