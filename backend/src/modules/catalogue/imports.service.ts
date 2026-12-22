/*
 * Catalogue import batches (S10 upload, mapping, row validation, errors export; S24 confirm and publish).
 * Validation is synchronous: a batch is capped at catalogue.importMaxRows (5,000) rows, which validates in
 * well under a request timeout, so a batch never sits in "validating" between requests. The original file
 * is kept privately (StorageService) and re-read for re-mapping and revalidation.
 *
 * Publication (POST …/commit) happens once per batch and once per source file (T02): one transaction
 * inserts new products at revision 1 and appends a revision for each changed product; existing job
 * snapshots are untouched. It is refused when the catalogue changed after validation (409 IMPORT_STALE)
 * and, for non-illustrative data, while no product data licence with update rights is active
 * (BRD-p17-12, 422 PRODUCT_DATA_LICENCE_REQUIRED).
 */
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { assertUpdated } from '../../common/http/concurrency';
import { offsetOf, paged } from '../../common/http/pagination';
import { sha256Hex } from '../../common/utils/crypto';
import { AuditService } from '../../core/audit/audit.service';
import { ReferenceService } from '../../core/references/reference.service';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { catalogueImportChanges, catalogueImportRows, catalogueImports, catalogueState, productVersions, products, users } from '../../database/schema';
import {
  CATALOGUE_IMPORT_COLUMNS,
  type CatalogueImportColumnMapping,
  type CatalogueImportIssue,
  type CatalogueImportStatus,
  type ProductVerificationStatus,
} from '../../database/schema/master';
import { activeLicence, readCatalogueSettings } from './catalogue-settings';
import { appendRevision, createProductRecord, loadProductForUpdate } from './catalogue-writer';
import { COLUMN_LABELS, candidateKeyOf } from './catalogue.constants';
import type { ImportIssueQueryDto, ImportListQueryDto, ImportMappingDto } from './dto/import.dto';
import type { ImportChangePage, ImportCommitResult, ImportDetail, ImportIssueItem, ImportIssuePage, ImportListItem, ImportPage, ImportRef } from './dto/import.response';
import type { PersonRef } from './dto/product.response';
import { autoMapping, mappingProblems, type ParsedFile, parseCatalogueFile, sampleValues } from './import/import-file';
import { type ExistingProduct, validateRows, type ValidatedRow } from './import/validate-rows';
import { type ProductValues, valuesOfVersion } from './product-values';

type ImportRow = typeof catalogueImports.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REPLACEABLE: CatalogueImportStatus[] = ['uploaded', 'validating', 'mapping_required', 'blocked', 'validated', 'failed'];
const INSERT_CHUNK = 250;

/** What import rows keep in catalogue_import_rows.normalized. */
interface NormalizedRow {
  label: string;
  values: ProductValues | null;
  verificationStatus: ProductVerificationStatus;
  changedColumns: string[];
}

export interface UploadedCsv {
  buffer: Buffer;
  originalname: string;
  size: number;
}

function personName(first: string | null | undefined, last: string | null | undefined): string {
  return [first, last].filter(Boolean).join(' ').trim() || 'Unknown user';
}

function safeFileName(name: string): string {
  const base = (name || 'catalogue.csv').replace(/[\\/]/g, '_').replace(/[\u0000-\u001f]/g, '').trim();
  return base.slice(0, 200) || 'catalogue.csv';
}

function isLiveRow(values: ProductValues | null): boolean {
  return !!values && values.source !== 'demo_only';
}

@Injectable()
export class ImportsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly references: ReferenceService,
  ) {}

  // ------------------------------------------------------------------ queries

  async list(query: ImportListQueryDto): Promise<ImportPage> {
    const where = query.status ? eq(catalogueImports.status, query.status) : undefined;
    const { limit, offset } = offsetOf(query);
    return this.db.tx(async (tx) => {
      const rows = await tx
        .select({ i: catalogueImports, firstName: users.firstName, lastName: users.lastName })
        .from(catalogueImports)
        .leftJoin(users, eq(users.id, catalogueImports.uploadedBy))
        .where(where)
        .orderBy(desc(catalogueImports.createdAt), desc(catalogueImports.id))
        .limit(limit)
        .offset(offset);
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(catalogueImports).where(where);
      const items: ImportListItem[] = rows.map(({ i, firstName, lastName }) => ({
        id: i.id,
        reference: i.reference,
        fileName: i.fileName,
        status: i.status,
        totalRows: i.totalRows,
        counts: { new: i.insertCount, revisions: i.revisionCount, unchanged: i.unchangedCount, blocked: i.blockedCount },
        uploadedBy: { id: i.uploadedBy, name: personName(firstName, lastName) },
        createdAt: i.createdAt.toISOString(),
        committedAt: i.committedAt ? i.committedAt.toISOString() : null,
      }));
      return paged(items, Number(total), query);
    });
  }

  async get(importId: string): Promise<ImportDetail> {
    return this.db.tx((tx) => this.detail(tx, importId));
  }

  async issues(importId: string, query: ImportIssueQueryDto): Promise<ImportIssuePage> {
    return this.db.tx(async (tx) => {
      await this.requireImport(tx, importId);
      const { limit, offset } = offsetOf(query);
      const severity = query.severity ?? 'all';
      const [{ total }] = rowsOf<{ total: number }>(await tx.execute(sql`select count(*)::int as total from (${this.issueSql(importId, severity)}) x`));
      const items = await this.issueRows(tx, importId, severity, limit, offset);
      return paged(items, Number(total), query);
    });
  }

  /** Every finding of the batch (errors.csv), errors first. */
  async allIssues(importId: string): Promise<{ reference: string; items: ImportIssueItem[] }> {
    return this.db.tx(async (tx) => {
      const batch = await this.requireImport(tx, importId);
      return { reference: batch.reference, items: await this.issueRows(tx, importId, 'all', 100_000, 0) };
    });
  }

  async changes(importId: string, query: ImportListQueryDto): Promise<ImportChangePage> {
    return this.db.tx(async (tx) => {
      await this.requireImport(tx, importId);
      const { limit, offset } = offsetOf(query);
      const where = eq(catalogueImportChanges.importId, importId);
      const rows = await tx
        .select()
        .from(catalogueImportChanges)
        .where(where)
        .orderBy(
          sql`case ${catalogueImportChanges.changeKind} when 'new_product' then 0 else 1 end`,
          asc(catalogueImportChanges.productLabel),
          asc(catalogueImportChanges.columnName),
          asc(catalogueImportChanges.id),
        )
        .limit(limit)
        .offset(offset);
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(catalogueImportChanges).where(where);
      return paged(
        rows.map((c) => ({
          id: c.id,
          changeKind: c.changeKind,
          productLabel: c.productLabel,
          productId: c.productId,
          columnName: c.columnName,
          columnLabel: (COLUMN_LABELS as Record<string, string>)[c.columnName] ?? c.columnName,
          previousValue: c.previousValue,
          newValue: c.newValue,
        })),
        Number(total),
        query,
      );
    });
  }

  // ------------------------------------------------------------------ upload, mapping, revalidation, cancel

  async upload(actor: Actor, file: UploadedCsv | undefined, supersedesImportId?: string): Promise<ImportDetail> {
    if (!file?.buffer) throw ValidationFailedError.field('file', 'Choose a CSV file to upload.');
    const settings = await this.db.tx((tx) => readCatalogueSettings(tx));
    if (file.buffer.length > settings.importMaxBytes) {
      throw new BusinessRuleError('FILE_TOO_LARGE', `The file is larger than ${(settings.importMaxBytes / 1024 / 1024).toLocaleString('en-AU', { maximumFractionDigits: 1 })} MB. Split it into smaller files.`, {
        maxBytes: settings.importMaxBytes,
      });
    }
    const sourceHash = sha256Hex(file.buffer);
    const fileName = safeFileName(file.originalname);
    const id = randomUUID();
    const fileKey = StorageService.platformKey('catalogue', 'imports', id, 'source.csv');

    // Cheap checks before the object is stored.
    await this.db.tx(async (tx) => {
      const published = await this.publishedWithHash(tx, sourceHash);
      if (published) {
        throw new ConflictError('DUPLICATE_SOURCE', `This file was already published as ${published.reference}.`, {
          importId: published.id,
          reference: published.reference,
          committedAt: published.committedAt,
        });
      }
      if (supersedesImportId) await this.requireReplaceable(tx, supersedesImportId);
    });

    await this.storage.put(fileKey, file.buffer, { contentType: 'text/csv', metadata: { sha256: sourceHash } });
    const parsed = parseCatalogueFile(file.buffer, settings.importMaxRows);

    return this.db.tx(async (tx) => {
      const reference = await this.references.next('catalogue.import', 'EQ', { pad: 3, start: 101 }, tx);
      let previous: ImportRow | null = null;
      if (supersedesImportId) {
        previous = await this.requireReplaceable(tx, supersedesImportId);
        const marked = await tx
          .update(catalogueImports)
          .set({ status: 'superseded', supersededAt: new Date(), updatedAt: new Date(), rowVersion: sql`${catalogueImports.rowVersion} + 1` })
          .where(and(eq(catalogueImports.id, previous.id), eq(catalogueImports.rowVersion, previous.rowVersion)))
          .returning({ id: catalogueImports.id });
        assertUpdated(marked);
      }
      await tx.insert(catalogueImports).values({
        id,
        reference,
        fileName,
        fileKey,
        fileSizeBytes: file.buffer.length,
        sourceHash,
        status: 'uploaded',
        uploadedBy: actor.userId,
        supersedesImportId: previous?.id ?? null,
      });
      if (!parsed.ok) {
        await tx
          .update(catalogueImports)
          .set({ status: 'failed', failedAt: new Date(), failureReason: parsed.message, updatedAt: new Date() })
          .where(eq(catalogueImports.id, id));
      } else {
        const { mapping, unrecognised } = autoMapping(parsed.file.headers);
        await tx
          .update(catalogueImports)
          .set({ headerColumns: parsed.file.headers, unrecognisedColumns: unrecognised, columnMapping: mapping, totalRows: parsed.file.rows.length })
          .where(eq(catalogueImports.id, id));
        if (unrecognised.length) {
          await tx.update(catalogueImports).set({ status: 'mapping_required', updatedAt: new Date() }).where(eq(catalogueImports.id, id));
        } else {
          await this.runValidation(tx, id, parsed.file, mapping, settings.today);
        }
      }
      const [saved] = await tx.select().from(catalogueImports).where(eq(catalogueImports.id, id));
      await this.audit.record({
        action: 'catalogue.import.uploaded',
        entityType: 'catalogue_import',
        entityId: id,
        companyId: null,
        summary: `Uploaded ${fileName} as ${reference}${previous ? ` (corrects ${previous.reference})` : ''}: ${saved.totalRows.toLocaleString('en-AU')} rows, ${saved.blockedCount} blocked`,
        after: {
          reference,
          fileName,
          sourceHash,
          status: saved.status,
          rows: saved.totalRows,
          new: saved.insertCount,
          revisions: saved.revisionCount,
          unchanged: saved.unchangedCount,
          blocked: saved.blockedCount,
          supersedes: previous?.reference ?? null,
        },
      });
      return this.detail(tx, id);
    });
  }

  async applyMapping(actor: Actor, importId: string, dto: ImportMappingDto): Promise<ImportDetail> {
    const batch = await this.db.tx((tx) => this.requireImport(tx, importId));
    if (!['mapping_required', 'blocked', 'validated'].includes(batch.status)) {
      throw new BusinessRuleError('IMPORT_NOT_EDITABLE', 'The columns of this batch can no longer be changed.');
    }
    if (batch.rowVersion !== dto.rowVersion) throw ConflictError.stale('import');
    const mapping: CatalogueImportColumnMapping = {};
    const allowed = new Set<string>([...CATALOGUE_IMPORT_COLUMNS, 'ignore']);
    const invalid: Record<string, string[]> = {};
    for (const [header, target] of Object.entries(dto.columns ?? {})) {
      if (typeof target !== 'string' || !allowed.has(target)) invalid[`columns.${header}`] = ['Choose a catalogue field or Ignore.'];
      else mapping[header] = target as CatalogueImportColumnMapping[string];
    }
    const problems = { ...mappingProblems(batch.headerColumns, mapping), ...invalid };
    if (Object.keys(problems).length) throw new ValidationFailedError(problems, 'Check the column matches.');
    const file = await this.readFile(batch);
    return this.db.tx(async (tx) => {
      const settings = await readCatalogueSettings(tx);
      const current = await this.lockImport(tx, importId, dto.rowVersion);
      await tx.update(catalogueImports).set({ columnMapping: mapping, unrecognisedColumns: [] }).where(eq(catalogueImports.id, current.id));
      await this.runValidation(tx, current.id, file, mapping, settings.today);
      await this.audit.record({
        action: 'catalogue.import.mapped',
        entityType: 'catalogue_import',
        entityId: importId,
        companyId: null,
        summary: `Matched the columns of ${batch.reference}`,
        before: { columnMapping: batch.columnMapping },
        after: { columnMapping: mapping },
      });
      return this.detail(tx, importId);
    });
  }

  /** S24 "Validate again": re-checks the rows against the current catalogue. */
  async revalidate(actor: Actor, importId: string, rowVersion: number): Promise<ImportDetail> {
    const batch = await this.db.tx((tx) => this.requireImport(tx, importId));
    if (!['blocked', 'validated'].includes(batch.status)) {
      throw new BusinessRuleError('IMPORT_NOT_EDITABLE', 'Only a checked batch that has not been published can be validated again.');
    }
    if (batch.rowVersion !== rowVersion) throw ConflictError.stale('import');
    const file = await this.readFile(batch);
    return this.db.tx(async (tx) => {
      const settings = await readCatalogueSettings(tx);
      await this.lockImport(tx, importId, rowVersion);
      await this.runValidation(tx, importId, file, batch.columnMapping, settings.today);
      const [saved] = await tx.select().from(catalogueImports).where(eq(catalogueImports.id, importId));
      await this.audit.record({
        action: 'catalogue.import.revalidated',
        entityType: 'catalogue_import',
        entityId: importId,
        companyId: null,
        summary: `Validated ${batch.reference} again: ${saved.blockedCount} blocked`,
        before: { new: batch.insertCount, revisions: batch.revisionCount, unchanged: batch.unchangedCount, blocked: batch.blockedCount },
        after: { new: saved.insertCount, revisions: saved.revisionCount, unchanged: saved.unchangedCount, blocked: saved.blockedCount },
      });
      return this.detail(tx, importId);
    });
  }

  async cancel(actor: Actor, importId: string, reason?: string): Promise<ImportDetail> {
    return this.db.tx(async (tx) => {
      const batch = await this.requireImport(tx, importId, true);
      if (!REPLACEABLE.includes(batch.status)) {
        throw new BusinessRuleError('IMPORT_NOT_CANCELLABLE', batch.status === 'committed' ? 'A published batch cannot be cancelled.' : 'This batch is already closed.');
      }
      const now = new Date();
      await tx
        .update(catalogueImports)
        .set({ status: 'cancelled', cancelledBy: actor.userId, cancelledAt: now, cancelReason: reason?.trim() || null, updatedAt: now, rowVersion: sql`${catalogueImports.rowVersion} + 1` })
        .where(eq(catalogueImports.id, importId));
      await this.audit.record({
        action: 'catalogue.import.cancelled',
        entityType: 'catalogue_import',
        entityId: importId,
        companyId: null,
        summary: `Cancelled ${batch.reference} (${batch.fileName})`,
        reason: reason?.trim() || null,
        before: { status: batch.status },
        after: { status: 'cancelled' },
      });
      return this.detail(tx, importId);
    });
  }

  // ------------------------------------------------------------------ S24 publish

  async commit(actor: Actor, importId: string, rowVersion: number, idempotencyKey?: string): Promise<ImportCommitResult> {
    return this.db.tx(async (tx) => {
      const batch = await this.requireImport(tx, importId, true);
      if (batch.status === 'committed') {
        if (idempotencyKey && batch.commitIdempotencyKey === idempotencyKey) return this.commitResult(batch);
        throw new BusinessRuleError('IMPORT_ALREADY_PUBLISHED', `${batch.reference} was already published.`, {
          committedAt: batch.committedAt?.toISOString() ?? null,
        });
      }
      if (batch.status !== 'validated') {
        if (batch.status === 'blocked') {
          throw new BusinessRuleError('IMPORT_BLOCKED', `${batch.blockedCount} ${batch.blockedCount === 1 ? 'row is' : 'rows are'} blocked. Resolve them before publishing.`, {
            blocked: batch.blockedCount,
          });
        }
        throw new BusinessRuleError('IMPORT_NOT_READY', 'Only a validated batch can be published.', { status: batch.status });
      }
      if (batch.rowVersion !== rowVersion) throw ConflictError.stale('import');
      const published = await this.publishedWithHash(tx, batch.sourceHash, batch.id);
      if (published) {
        throw new BusinessRuleError('IMPORT_ALREADY_PUBLISHED', `This file was already published as ${published.reference}.`, {
          importId: published.id,
          reference: published.reference,
          committedAt: published.committedAt,
        });
      }
      // Serialise publications and detect catalogue changes since validation (409 IMPORT_STALE).
      const [state] = rowsOf<{ revision: string | number }>(await tx.execute(sql`select revision from catalogue_state where id = 1 for update`));
      const currentRevision = Number(state?.revision ?? 0);
      if (batch.catalogueRevisionAtValidation === null || Number(batch.catalogueRevisionAtValidation) !== currentRevision) {
        throw new ConflictError('IMPORT_STALE', 'The catalogue changed after this file was checked. Validate it again.');
      }
      const rows = await tx
        .select()
        .from(catalogueImportRows)
        .where(and(eq(catalogueImportRows.importId, importId), inArray(catalogueImportRows.action, ['insert', 'revise'])))
        .orderBy(asc(catalogueImportRows.rowNo));
      const settings = await readCatalogueSettings(tx);
      const needsLicence = rows.some((r) => isLiveRow((r.normalized as unknown as NormalizedRow | null)?.values ?? null));
      if (needsLicence && !(await activeLicence(tx, settings.today, 'update'))) {
        throw new BusinessRuleError(
          'PRODUCT_DATA_LICENCE_REQUIRED',
          'Live product data can be published only under an active product data licence with update rights. Record the licence first, or import Demo only data.',
        );
      }

      let newProducts = 0;
      let revisions = 0;
      for (const row of rows) {
        const normalized = row.normalized as unknown as NormalizedRow;
        const values = normalized.values;
        if (!values) continue;
        // Never 'verified' from a file (batches validated before this rule included): the committer saved the
        // revision, so another administrator must verify it in S09 (VERIFIER_NOT_INDEPENDENT).
        const verificationStatus = normalized.verificationStatus === 'verified' ? 'pending_verification' : normalized.verificationStatus;
        const claimed = verificationStatus === 'pending_verification' && values.verifiedOn ? ` The file states verified on ${values.verifiedOn}; awaiting independent verification.` : '';
        const extras = {
          verificationStatus,
          createdBy: actor.userId,
          changeNote: `Imported from ${batch.reference} (row ${row.rowNo}).${claimed}`,
          changedFields: normalized.changedColumns,
          importId: batch.id,
          importRowId: row.id,
          retiredReason: values.status === 'retired' ? `Retired by import ${batch.reference}.` : null,
        };
        let productId: string;
        let versionId: string;
        if (row.action === 'insert') {
          const created = await createProductRecord(tx, values, extras);
          productId = created.productId;
          versionId = created.versionId;
          newProducts += 1;
        } else {
          const loaded = row.productId ? await loadProductForUpdate(tx, row.productId) : null;
          if (!loaded) throw new ConflictError('IMPORT_STALE', 'The catalogue changed after this file was checked. Validate it again.');
          const appended = await appendRevision(tx, loaded.product, loaded.current, values, extras);
          productId = loaded.product.id;
          versionId = appended.versionId;
          revisions += 1;
        }
        if (row.action === 'insert') {
          await tx.update(catalogueImportRows).set({ productId }).where(eq(catalogueImportRows.id, row.id));
          await tx.update(catalogueImportChanges).set({ productId }).where(eq(catalogueImportChanges.rowId, row.id));
        }
      }
      const now = new Date();
      const updated = await tx
        .update(catalogueImports)
        .set({
          status: 'committed',
          committedBy: actor.userId,
          committedAt: now,
          commitIdempotencyKey: idempotencyKey ?? null,
          updatedAt: now,
          rowVersion: sql`${catalogueImports.rowVersion} + 1`,
        })
        .where(and(eq(catalogueImports.id, importId), eq(catalogueImports.rowVersion, rowVersion)))
        .returning();
      assertUpdated(updated);
      await this.audit.record({
        action: 'catalogue.import.committed',
        entityType: 'catalogue_import',
        entityId: importId,
        companyId: null,
        summary: `Published ${batch.reference}: ${newProducts} new ${newProducts === 1 ? 'product' : 'products'} and ${revisions} ${revisions === 1 ? 'revision' : 'revisions'}`,
        before: { status: 'validated' },
        after: { status: 'committed', sourceHash: batch.sourceHash, newProducts, revisions, unchanged: batch.unchangedCount },
      });
      return this.commitResult(updated[0]);
    });
  }

  // ------------------------------------------------------------------ internals

  private commitResult(batch: ImportRow): ImportCommitResult {
    return {
      importId: batch.id,
      reference: batch.reference,
      publishedAt: (batch.committedAt ?? new Date()).toISOString(),
      newProducts: batch.insertCount,
      revisions: batch.revisionCount,
    };
  }

  private async requireImport(tx: Tx, importId: string, forUpdate = false): Promise<ImportRow> {
    if (!UUID.test(importId)) throw new NotFoundError('Import', 'We can’t find this import.');
    const q = tx.select().from(catalogueImports).where(eq(catalogueImports.id, importId)).limit(1);
    const [row] = forUpdate ? await q.for('update') : await q;
    if (!row) throw new NotFoundError('Import', 'We can’t find this import.');
    return row;
  }

  private async lockImport(tx: Tx, importId: string, rowVersion: number): Promise<ImportRow> {
    const row = await this.requireImport(tx, importId, true);
    if (row.rowVersion !== rowVersion) throw ConflictError.stale('import');
    return row;
  }

  private async requireReplaceable(tx: Tx, importId: string): Promise<ImportRow> {
    if (!UUID.test(importId)) throw ValidationFailedError.field('supersedesImportId', 'Choose the batch this file corrects.');
    const [row] = await tx.select().from(catalogueImports).where(eq(catalogueImports.id, importId)).for('update').limit(1);
    if (!row) throw ValidationFailedError.field('supersedesImportId', 'Choose the batch this file corrects.');
    if (!REPLACEABLE.includes(row.status)) {
      throw new BusinessRuleError('IMPORT_NOT_REPLACEABLE', `${row.reference} is ${row.status === 'committed' ? 'already published' : 'closed'} and cannot be corrected. Upload the file as a new import.`);
    }
    return row;
  }

  private async publishedWithHash(tx: Tx, sourceHash: string, excludeId?: string): Promise<{ id: string; reference: string; committedAt: string | null } | null> {
    const [row] = await tx
      .select({ id: catalogueImports.id, reference: catalogueImports.reference, committedAt: catalogueImports.committedAt })
      .from(catalogueImports)
      .where(and(eq(catalogueImports.sourceHash, sourceHash), eq(catalogueImports.status, 'committed'), ...(excludeId ? [ne(catalogueImports.id, excludeId)] : [])))
      .limit(1);
    return row ? { id: row.id, reference: row.reference, committedAt: row.committedAt ? row.committedAt.toISOString() : null } : null;
  }

  private async readFile(batch: ImportRow): Promise<ParsedFile> {
    if (!batch.fileKey) throw new BusinessRuleError('IMPORT_FILE_MISSING', 'The original file of this batch is not available. Upload it again.');
    const buffer = await this.storage.getBuffer(batch.fileKey);
    const parsed = parseCatalogueFile(buffer, Number.MAX_SAFE_INTEGER);
    if (!parsed.ok) throw new BusinessRuleError('IMPORT_FILE_UNREADABLE', parsed.message);
    return parsed.file;
  }

  /** Products with their current revision, indexed for row matching. */
  private async lookup(tx: Tx): Promise<{ byListingId: (id: string) => ExistingProduct | undefined; byCandidateKey: (key: string) => ExistingProduct | undefined }> {
    const rows = await tx
      .select({ p: products, v: productVersions })
      .from(products)
      .innerJoin(productVersions, eq(productVersions.id, products.currentVersionId));
    const byListing = new Map<string, ExistingProduct>();
    const byKey = new Map<string, ExistingProduct>();
    for (const { p, v } of rows) {
      const existing: ExistingProduct = {
        productId: p.id,
        candidateKey: candidateKeyOf(p.category, p.manufacturer, p.model, p.variant),
        listingId: p.listingId,
        currentVersionNo: p.currentVersionNo,
        values: valuesOfVersion(v, p.status),
      };
      byKey.set(existing.candidateKey, existing);
      if (p.listingId) byListing.set(p.listingId.trim().toLowerCase(), existing);
    }
    return {
      byListingId: (id) => byListing.get(id.trim().toLowerCase()),
      byCandidateKey: (key) => byKey.get(key),
    };
  }

  /** Validates every row, replaces the stored rows and change log, and sets counts and status. */
  private async runValidation(tx: Tx, importId: string, file: ParsedFile, mapping: CatalogueImportColumnMapping, today: string): Promise<void> {
    const lookup = await this.lookup(tx);
    const summary = validateRows(file, mapping, lookup, today);
    await tx.delete(catalogueImportRows).where(eq(catalogueImportRows.importId, importId));
    const rowIds = new Map<number, string>();
    for (let i = 0; i < summary.rows.length; i += INSERT_CHUNK) {
      const chunk = summary.rows.slice(i, i + INSERT_CHUNK);
      const values = chunk.map((r: ValidatedRow) => {
        const id = randomUUID();
        rowIds.set(r.rowNo, id);
        const normalized: NormalizedRow = { label: r.label, values: r.values, verificationStatus: r.verificationStatus, changedColumns: r.changes.map((c) => c.column) };
        return {
          id,
          importId,
          rowNo: r.rowNo,
          raw: r.raw,
          normalized: normalized as unknown as Record<string, unknown>,
          action: r.action,
          candidateKey: r.candidateKey,
          listingId: r.listingId,
          productId: r.productId,
          baseVersionNo: r.baseVersionNo,
          errors: r.errors,
          warnings: r.warnings,
        };
      });
      if (values.length) await tx.insert(catalogueImportRows).values(values);
    }
    const changes = summary.rows
      .filter((r) => r.action !== 'blocked' && r.changeKind)
      .flatMap((r) =>
        r.changes.map((c) => ({
          importId,
          rowId: rowIds.get(r.rowNo)!,
          productId: r.productId,
          changeKind: r.changeKind!,
          productLabel: r.label,
          columnName: c.column,
          previousValue: c.previous,
          newValue: c.next,
        })),
      );
    for (let i = 0; i < changes.length; i += INSERT_CHUNK) {
      await tx.insert(catalogueImportChanges).values(changes.slice(i, i + INSERT_CHUNK));
    }
    const [state] = await tx.select({ revision: catalogueState.revision }).from(catalogueState).where(eq(catalogueState.id, 1));
    const now = new Date();
    await tx
      .update(catalogueImports)
      .set({
        status: summary.blockedCount > 0 ? 'blocked' : 'validated',
        totalRows: summary.rows.length,
        productTypeCount: summary.productTypeCount,
        insertCount: summary.insertCount,
        revisionCount: summary.revisionCount,
        unchangedCount: summary.unchangedCount,
        blockedCount: summary.blockedCount,
        catalogueRevisionAtValidation: state?.revision ?? 0,
        validatedAt: now,
        updatedAt: now,
        rowVersion: sql`${catalogueImports.rowVersion} + 1`,
      })
      .where(eq(catalogueImports.id, importId));
  }

  private issueSql(importId: string, severity: 'all' | 'errors' | 'warnings') {
    const errors = sql`
      select r.row_no, coalesce(r.normalized->>'label', '') as model, e.value as issue, 'error' as severity, e.ordinality as ord
      from catalogue_import_rows r cross join lateral jsonb_array_elements(r.errors) with ordinality e
      where r.import_id = ${importId}`;
    const warnings = sql`
      select r.row_no, coalesce(r.normalized->>'label', '') as model, w.value as issue, 'warning' as severity, w.ordinality as ord
      from catalogue_import_rows r cross join lateral jsonb_array_elements(r.warnings) with ordinality w
      where r.import_id = ${importId}`;
    if (severity === 'errors') return errors;
    if (severity === 'warnings') return warnings;
    return sql`${errors} union all ${warnings}`;
  }

  private async issueRows(tx: Tx, importId: string, severity: 'all' | 'errors' | 'warnings', limit: number, offset: number): Promise<ImportIssueItem[]> {
    const rows = rowsOf<{ row_no: number; model: string; issue: CatalogueImportIssue | string; severity: 'error' | 'warning' }>(
      await tx.execute(sql`
        select row_no, model, issue, severity from (${this.issueSql(importId, severity)}) x
        order by case severity when 'error' then 0 else 1 end, row_no, ord
        limit ${limit} offset ${offset}`),
    );
    return rows.map((r) => {
      const issue = (typeof r.issue === 'string' ? JSON.parse(r.issue) : r.issue) as CatalogueImportIssue;
      return {
        rowNo: Number(r.row_no),
        model: r.model,
        column: issue.column,
        code: issue.code,
        problem: issue.problem,
        correction: issue.correction,
        originalValue: issue.originalValue ?? null,
        severity: r.severity,
      };
    });
  }

  private async people(tx: Tx, ids: Array<string | null>): Promise<Map<string, PersonRef>> {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unique.length) return new Map();
    const rows = await tx.select({ id: users.id, firstName: users.firstName, lastName: users.lastName }).from(users).where(inArray(users.id, unique));
    return new Map(rows.map((r) => [r.id, { id: r.id, name: personName(r.firstName, r.lastName) }]));
  }

  private async ref(tx: Tx, where: ReturnType<typeof eq>): Promise<ImportRef | null> {
    const [row] = await tx.select({ id: catalogueImports.id, reference: catalogueImports.reference, committedAt: catalogueImports.committedAt }).from(catalogueImports).where(where).limit(1);
    return row ? { id: row.id, reference: row.reference, committedAt: row.committedAt ? row.committedAt.toISOString() : null } : null;
  }

  private async samples(tx: Tx, batch: ImportRow): Promise<Record<string, string | null>> {
    const rows = await tx
      .select({ raw: catalogueImportRows.raw })
      .from(catalogueImportRows)
      .where(eq(catalogueImportRows.importId, batch.id))
      .orderBy(asc(catalogueImportRows.rowNo))
      .limit(50);
    if (rows.length) {
      const out: Record<string, string | null> = {};
      for (const header of batch.headerColumns) {
        const hit = rows.find((r) => (r.raw[header] ?? '').trim() !== '');
        out[header] = hit ? hit.raw[header] : null;
      }
      return out;
    }
    if (batch.status !== 'mapping_required' || !batch.fileKey) return {};
    try {
      return sampleValues(await this.readFile(batch));
    } catch {
      return {};
    }
  }

  private async detail(tx: Tx, importId: string): Promise<ImportDetail> {
    const batch = await this.requireImport(tx, importId);
    const people = await this.people(tx, [batch.uploadedBy, batch.committedBy]);
    const samples = await this.samples(tx, batch);
    const auto = autoMapping(batch.headerColumns).mapping;
    const mapping = batch.headerColumns.map((header) => ({
      header,
      sample: samples[header] ?? null,
      field: batch.columnMapping[header] ?? null,
      recognised: !!auto[header],
    }));
    const [state] = await tx.select({ revision: catalogueState.revision }).from(catalogueState).where(eq(catalogueState.id, 1));
    const checked = batch.status === 'validated' || batch.status === 'blocked';
    const stale = checked && batch.catalogueRevisionAtValidation !== null && Number(batch.catalogueRevisionAtValidation) !== Number(state?.revision ?? 0);
    const duplicate = batch.status === 'committed' ? null : await this.publishedWithHash(tx, batch.sourceHash, batch.id);
    const settings = await readCatalogueSettings(tx);
    const licenceRows = rowsOf<{ n: number }>(
      await tx.execute(sql`
        select count(*)::int as n from catalogue_import_rows
        where import_id = ${batch.id} and action in ('insert', 'revise')
          and coalesce(normalized->'values'->>'source', '') <> 'demo_only'`),
    );
    const licence = await activeLicence(tx, settings.today, 'update');
    return {
      id: batch.id,
      reference: batch.reference,
      fileName: batch.fileName,
      fileSizeBytes: batch.fileSizeBytes,
      sourceHash: batch.sourceHash,
      status: batch.status,
      totalRows: batch.totalRows,
      productTypeCount: batch.productTypeCount,
      counts: { new: batch.insertCount, revisions: batch.revisionCount, unchanged: batch.unchangedCount, blocked: batch.blockedCount },
      columnsMatched: batch.headerColumns.length > 0 && batch.headerColumns.every((h) => !!batch.columnMapping[h]),
      mapping,
      unrecognisedColumns: batch.unrecognisedColumns,
      failureReason: batch.failureReason,
      validatedAt: batch.validatedAt ? batch.validatedAt.toISOString() : null,
      stale,
      duplicateOf: duplicate,
      supersedes: batch.supersedesImportId ? await this.ref(tx, eq(catalogueImports.id, batch.supersedesImportId)) : null,
      supersededBy: await this.ref(tx, eq(catalogueImports.supersedesImportId, batch.id)),
      licence: {
        required: Number(licenceRows[0]?.n ?? 0) > 0,
        active: !!licence,
        sourceName: licence?.sourceName ?? null,
        expiresOn: licence?.expiresOn ?? null,
      },
      uploadedBy: people.get(batch.uploadedBy) ?? null,
      createdAt: batch.createdAt.toISOString(),
      committedBy: batch.committedBy ? (people.get(batch.committedBy) ?? null) : null,
      committedAt: batch.committedAt ? batch.committedAt.toISOString() : null,
      cancelledAt: batch.cancelledAt ? batch.cancelledAt.toISOString() : null,
      rowVersion: batch.rowVersion,
    };
  }
}
