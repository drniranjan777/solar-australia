/*
 * Platform catalogue records (S08 list, filters, counts and export; S09 detail, create, revise, retire,
 * verify, image). Every save creates a new immutable revision; jobs keep the revision they snapshotted
 * (BRD p6). Listing verification is a second-person check: whoever saved the current revision cannot
 * mark it verified.
 */
import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, ilike, inArray, lte, lt, or, sql, type SQL } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError, type FieldErrors } from '../../common/errors/app-errors';
import { assertUpdated } from '../../common/http/concurrency';
import { likePattern, offsetOf, orderByFrom, paged } from '../../common/http/pagination';
import { sha256Hex } from '../../common/utils/crypto';
import { AuditService } from '../../core/audit/audit.service';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { catalogueImports, jobEquipment, modelRequests, productVerifications, productVersions, products, users } from '../../database/schema';
import type { ProductVerificationStatus } from '../../database/schema/master';
import { addIsoDays, displayStatusOf, displayStatusSql } from './catalogue-status';
import { appendRevision, createProductRecord, loadProductForUpdate } from './catalogue-writer';
import { readCatalogueSettings, type CatalogueSettings } from './catalogue-settings';
import { candidateKeyOf, CATEGORY_LABELS, LISTING_FIELDS, percentToRatio, ratioToPercent, type DisplayStatus } from './catalogue.constants';
import type { CreateProductDto, ProductFieldsDto, ProductListQueryDto, RetireProductDto, ReviseProductDto, VerifyProductDto } from './dto/product.dto';
import type {
  ManufacturerList,
  PersonRef,
  ProductDetail,
  ProductListItem,
  ProductPage,
  ProductRevision,
  ProductRevisionList,
  ProductVerificationEntry,
  ProductVerificationList,
  SignedLink,
} from './dto/product.response';
import { ModelRequestsService } from './model-requests.service';
import { changedColumns, type ProductValues, valuesOfVersion } from './product-values';

type ProductRow = typeof products.$inferSelect;
type VersionRow = typeof productVersions.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export interface UploadedImage {
  buffer: Buffer;
  mimetype: string;
  size: number;
  originalname: string;
}

/** Row of the catalogue CSV export: the product and its current revision. */
export interface ExportRow {
  values: ProductValues;
  revisionNo: number;
}

function personName(first: string | null | undefined, last: string | null | undefined): string {
  return [first, last].filter(Boolean).join(' ').trim() || 'Unknown user';
}

function imageKind(buffer: Buffer): 'png' | 'jpeg' | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  return null;
}

function isValidPattern(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly requests: ModelRequestsService,
  ) {}

  // ------------------------------------------------------------------ S08 list, counts, export

  /** Conditions of the S08 search and filters except the category tab. */
  private filters(query: ProductListQueryDto, settings: CatalogueSettings): SQL[] {
    const out: SQL[] = [];
    if (query.q?.trim()) {
      const p = likePattern(query.q);
      out.push(or(ilike(products.manufacturer, p), ilike(products.brand, p), ilike(products.model, p), ilike(products.series, p), ilike(products.listingId, p), ilike(products.variant, p))!);
    }
    if (query.manufacturer?.length) {
      out.push(inArray(sql`lower(${products.manufacturer})`, query.manufacturer.map((m) => m.trim().toLowerCase())));
    }
    if (query.listingStatus?.length) {
      out.push(inArray(displayStatusSql(settings.today, settings.expiringDays), query.listingStatus));
    }
    switch (query.expiry) {
      case 'expired':
        out.push(lt(products.expiresOn, settings.today));
        break;
      case 'within_30':
      case 'within_90':
        out.push(gte(products.expiresOn, settings.today), lte(products.expiresOn, addIsoDays(settings.today, query.expiry === 'within_30' ? 30 : 90)));
        break;
      case 'custom':
        if (!query.expiryFrom && !query.expiryTo) throw ValidationFailedError.field('expiryFrom', 'Choose the first or last expiry date.');
        if (query.expiryFrom) out.push(gte(products.expiresOn, query.expiryFrom));
        if (query.expiryTo) out.push(lte(products.expiresOn, query.expiryTo));
        break;
      default:
        break;
    }
    return out;
  }

  private order(query: ProductListQueryDto): SQL[] {
    const primary = orderByFrom(
      query.sort,
      {
        manufacturer: sql`lower(${products.manufacturer})`,
        model: sql`lower(${products.model})`,
        category: products.category,
        approvedOn: products.approvedOn,
        expiresOn: products.expiresOn,
        updatedAt: products.updatedAt,
      },
      asc(sql`lower(${products.manufacturer})`),
    );
    return [primary, asc(sql`lower(${products.model})`), asc(products.variant), asc(products.id)];
  }

  async list(query: ProductListQueryDto): Promise<ProductPage> {
    return this.db.tx(async (tx) => {
      const settings = await readCatalogueSettings(tx);
      const base = this.filters(query, settings);
      const where = and(...base, ...(query.category ? [eq(products.category, query.category)] : []));
      const status = displayStatusSql(settings.today, settings.expiringDays);
      const { limit, offset } = offsetOf(query);
      const rows = await tx
        .select({
          p: products,
          displayStatus: status,
          panelW: productVersions.panelW,
          nominalAcKw: productVersions.nominalAcKw,
          nominalKwh: productVersions.nominalKwh,
          usableKwh: productVersions.usableKwh,
        })
        .from(products)
        .leftJoin(productVersions, eq(productVersions.id, products.currentVersionId))
        .where(where)
        .orderBy(...this.order(query))
        .limit(limit)
        .offset(offset);
      const countRows = await tx
        .select({ category: products.category, n: sql<number>`count(*)::int` })
        .from(products)
        .where(base.length ? and(...base) : undefined)
        .groupBy(products.category);
      const counts = { all: 0, panel: 0, inverter: 0, battery: 0 };
      for (const r of countRows) {
        counts[r.category] = Number(r.n);
        counts.all += Number(r.n);
      }
      const [{ open }] = await tx
        .select({ open: sql<number>`count(*)::int` })
        .from(modelRequests)
        .where(inArray(modelRequests.status, ['open', 'in_review']));
      const items: ProductListItem[] = rows.map(({ p, displayStatus, panelW, nominalAcKw, nominalKwh, usableKwh }) => ({
        id: p.id,
        category: p.category,
        manufacturer: p.manufacturer,
        brand: p.brand,
        series: p.series,
        model: p.model,
        variant: p.variant,
        listingId: p.listingId,
        panelW: panelW ?? null,
        nominalAcKw: nominalAcKw ?? null,
        nominalKwh: nominalKwh ?? null,
        usableKwh: usableKwh ?? null,
        approvedOn: p.approvedOn,
        expiresOn: p.expiresOn,
        status: p.status,
        verificationStatus: p.verificationStatus,
        displayStatus,
        revisionNo: p.currentVersionNo,
        updatedAt: p.updatedAt.toISOString(),
      }));
      const total = query.category ? counts[query.category] : counts.all;
      return { ...paged(items, total, query), counts, openModelRequests: Number(open) };
    });
  }

  /** Current revision values of every product matching the S08 filters (CSV export). */
  async listForExport(query: ProductListQueryDto, limit: number): Promise<ExportRow[]> {
    return this.db.tx(async (tx) => {
      const settings = await readCatalogueSettings(tx);
      const where = and(...this.filters(query, settings), ...(query.category ? [eq(products.category, query.category)] : []));
      const rows = await tx
        .select({ p: products, v: productVersions })
        .from(products)
        .innerJoin(productVersions, eq(productVersions.id, products.currentVersionId))
        .where(where)
        .orderBy(...this.order(query))
        .limit(limit);
      return rows.map(({ p, v }) => ({ values: valuesOfVersion(v, p.status), revisionNo: p.currentVersionNo }));
    });
  }

  /** Manufacturer filter options (S08). */
  async manufacturers(category?: string): Promise<ManufacturerList> {
    return this.db.tx(async (tx) => {
      const rows = await tx
        .select({ name: sql<string>`min(${products.manufacturer})`, n: sql<number>`count(*)::int` })
        .from(products)
        .where(category ? eq(products.category, category as ProductRow['category']) : undefined)
        .groupBy(sql`lower(${products.manufacturer})`)
        .orderBy(sql`lower(${products.manufacturer})`);
      return { items: rows.map((r) => ({ name: r.name, productCount: Number(r.n) })) };
    });
  }

  // ------------------------------------------------------------------ S09 detail

  async get(actor: Actor, productId: string): Promise<ProductDetail> {
    return this.db.tx((tx) => this.detail(tx, actor, productId));
  }

  async revisions(productId: string): Promise<ProductRevisionList> {
    return this.db.tx(async (tx) => {
      await this.requireProduct(tx, productId);
      const rows = await tx.select().from(productVersions).where(eq(productVersions.productId, productId)).orderBy(desc(productVersions.versionNo));
      return { items: await this.toRevisions(tx, rows) };
    });
  }

  async verifications(productId: string): Promise<ProductVerificationList> {
    return this.db.tx(async (tx) => {
      await this.requireProduct(tx, productId);
      return { items: await this.verificationEntries(tx, productId, 50) };
    });
  }

  // ------------------------------------------------------------------ S09 create / revise / retire / verify

  async create(actor: Actor, dto: CreateProductDto): Promise<ProductDetail> {
    return this.db.tx(async (tx) => {
      const settings = await readCatalogueSettings(tx);
      const values = this.valuesFromDto(dto);
      this.assertValid(dto, values, settings, null);
      await this.assertUnique(tx, values, null);
      const verificationStatus: ProductVerificationStatus = values.source === 'demo_only' ? 'unverified' : 'pending_verification';
      const { productId } = await createProductRecord(tx, values, {
        verificationStatus,
        createdBy: actor.userId,
        changeNote: dto.changeNote?.trim() || 'Initial listing.',
        serialExample: dto.serialExample?.trim() || null,
      });
      await this.audit.record({
        action: 'catalogue.product.created',
        entityType: 'product',
        entityId: productId,
        companyId: null,
        summary: `Added ${CATEGORY_LABELS[values.category].toLowerCase()} ${values.manufacturer} ${values.model} (revision 1)`,
        after: { ...values },
      });
      if (dto.modelRequestId) {
        if (values.status !== 'active') {
          throw ValidationFailedError.field('publication', 'Publish the product as Active to resolve the model request.');
        }
        await this.requests.resolveWithProduct(tx, actor, dto.modelRequestId, productId, null);
      }
      return this.detail(tx, actor, productId);
    });
  }

  async revise(actor: Actor, productId: string, dto: ReviseProductDto): Promise<ProductDetail> {
    return this.db.tx(async (tx) => {
      const loaded = await this.lockProduct(tx, productId);
      if (loaded.product.rowVersion !== dto.rowVersion) throw ConflictError.stale('product');
      const settings = await readCatalogueSettings(tx);
      const values = this.valuesFromDto(dto);
      const usedOnJobs = await this.usedOnJobs(tx, productId);
      if (usedOnJobs > 0 && values.category !== loaded.product.category) {
        throw ValidationFailedError.field('category', `The product type is locked: used on ${usedOnJobs.toLocaleString('en-AU')} ${usedOnJobs === 1 ? 'job' : 'jobs'}.`);
      }
      this.assertValid(dto, values, settings, loaded.product);
      await this.assertUnique(tx, values, productId);
      const previous = valuesOfVersion(loaded.current, loaded.product.status);
      const changed: string[] = changedColumns(previous, values);
      const serialExample = dto.serialExample?.trim() || null;
      if ((loaded.current.serialExample ?? null) !== serialExample) changed.push('serial_example');
      if (!changed.length) throw new BusinessRuleError('NO_CHANGES', 'Nothing has changed since revision ' + loaded.current.versionNo + '.');
      const verificationStatus = this.nextVerificationStatus(values, changed, loaded.product.verificationStatus);
      const { versionNo } = await appendRevision(
        tx,
        loaded.product,
        loaded.current,
        values,
        { verificationStatus, createdBy: actor.userId, changeNote: dto.changeNote?.trim() || null, changedFields: changed, serialExample },
        dto.rowVersion,
      );
      await this.audit.recordChange(
        {
          action: 'catalogue.product.revised',
          entityType: 'product',
          entityId: productId,
          companyId: null,
          summary: `Saved ${values.manufacturer} ${values.model} as revision ${versionNo} (${changed.join(', ')})`,
        },
        { ...previous, revisionNo: loaded.current.versionNo },
        { ...values, revisionNo: versionNo },
      );
      return this.detail(tx, actor, productId);
    });
  }

  async retire(actor: Actor, productId: string, dto: RetireProductDto): Promise<ProductDetail> {
    return this.db.tx(async (tx) => {
      const loaded = await this.lockProduct(tx, productId);
      if (loaded.product.status === 'retired') throw new BusinessRuleError('ALREADY_RETIRED', 'This product is already retired.');
      const reason = dto.reason.trim();
      const now = new Date();
      const updated = await tx
        .update(products)
        .set({ status: 'retired', retiredAt: now, retiredBy: actor.userId, retiredReason: reason, updatedAt: now, rowVersion: sql`${products.rowVersion} + 1` })
        .where(and(eq(products.id, productId), eq(products.rowVersion, dto.rowVersion)))
        .returning({ id: products.id });
      assertUpdated(updated);
      await tx.update(productVersions).set({ status: 'retired' }).where(eq(productVersions.id, loaded.current.id));
      await this.audit.record({
        action: 'catalogue.product.retired',
        entityType: 'product',
        entityId: productId,
        companyId: null,
        summary: `Retired ${loaded.product.manufacturer} ${loaded.product.model}`,
        reason,
        before: { status: loaded.product.status },
        after: { status: 'retired' },
      });
      return this.detail(tx, actor, productId);
    });
  }

  async verify(actor: Actor, productId: string, dto: VerifyProductDto): Promise<ProductDetail> {
    return this.db.tx(async (tx) => {
      const loaded = await this.lockProduct(tx, productId);
      if (loaded.product.rowVersion !== dto.rowVersion) throw ConflictError.stale('product');
      if (loaded.product.status === 'retired') throw new BusinessRuleError('PRODUCT_RETIRED', 'A retired product cannot be verified.');
      const outcome = dto.outcome ?? 'verified';
      const settings = await readCatalogueSettings(tx);
      if (dto.verifiedOn > settings.today) throw ValidationFailedError.field('verifiedOn', 'The verification date cannot be in the future.');
      if (outcome === 'verified') {
        if (loaded.current.createdBy === actor.userId) {
          throw new ForbiddenError('You saved this revision. Another administrator must verify it.', 'VERIFIER_NOT_INDEPENDENT');
        }
        if (loaded.current.source === 'demo_only') {
          throw new BusinessRuleError('DEMO_SOURCE', 'Demo-only listings stay unverified. Record a product register or datasheet source first.');
        }
        if (!loaded.current.listingId) throw new BusinessRuleError('LISTING_ID_REQUIRED', 'Record the listing ID before verifying the listing.');
      }
      const sourceReference = dto.sourceReference.trim();
      await tx.insert(productVerifications).values({
        productId,
        productVersionId: loaded.current.id,
        outcome,
        verifiedOn: dto.verifiedOn,
        sourceReference,
        note: dto.note?.trim() || null,
        recordedBy: actor.userId,
      });
      const updated = await tx
        .update(products)
        .set({
          verificationStatus: outcome,
          ...(outcome === 'verified' ? { lastVerifiedOn: dto.verifiedOn } : {}),
          updatedAt: new Date(),
          rowVersion: sql`${products.rowVersion} + 1`,
        })
        .where(and(eq(products.id, productId), eq(products.rowVersion, dto.rowVersion)))
        .returning({ id: products.id });
      assertUpdated(updated);
      await this.audit.record({
        action: outcome === 'verified' ? 'catalogue.product.verified' : 'catalogue.product.verification_pending',
        entityType: 'product',
        entityId: productId,
        companyId: null,
        summary:
          outcome === 'verified'
            ? `Verified ${loaded.product.manufacturer} ${loaded.product.model} revision ${loaded.current.versionNo} against ${sourceReference}`
            : `Recorded a source outage for ${loaded.product.manufacturer} ${loaded.product.model}: pending verification`,
        before: { verificationStatus: loaded.product.verificationStatus, lastVerifiedOn: loaded.product.lastVerifiedOn },
        after: { verificationStatus: outcome, verifiedOn: dto.verifiedOn, sourceReference },
      });
      return this.detail(tx, actor, productId);
    });
  }

  /** S09 "Replace image": stores the PNG/JPEG privately and saves it as a new revision. */
  async replaceImage(actor: Actor, productId: string, rowVersion: number, file: UploadedImage | undefined): Promise<ProductDetail> {
    if (!file?.buffer?.length) throw ValidationFailedError.field('file', 'Choose a PNG or JPEG image.');
    if (file.size > IMAGE_MAX_BYTES || file.buffer.length > IMAGE_MAX_BYTES) throw ValidationFailedError.field('file', 'The image must be 5 MB or smaller.');
    const kind = imageKind(file.buffer);
    if (!kind) throw ValidationFailedError.field('file', 'Choose a PNG or JPEG image.');
    if (!UUID.test(productId)) throw new NotFoundError('Product', 'We can’t find this product.');
    const sha = sha256Hex(file.buffer);
    const key = StorageService.platformKey('catalogue', 'products', productId, `${sha}.${kind === 'png' ? 'png' : 'jpg'}`);
    // Content-addressed: a retry stores the same object; the revision below commits atomically.
    await this.storage.put(key, file.buffer, { contentType: kind === 'png' ? 'image/png' : 'image/jpeg', metadata: { sha256: sha } });
    return this.db.tx(async (tx) => {
      const loaded = await this.lockProduct(tx, productId);
      if (loaded.product.rowVersion !== rowVersion) throw ConflictError.stale('product');
      if (loaded.current.imageSha256 === sha) throw new BusinessRuleError('NO_CHANGES', 'This image is already on the current revision.');
      const values = valuesOfVersion(loaded.current, loaded.product.status);
      const { versionNo } = await appendRevision(
        tx,
        loaded.product,
        loaded.current,
        values,
        {
          verificationStatus: loaded.product.verificationStatus,
          createdBy: actor.userId,
          changeNote: 'Product image replaced.',
          changedFields: ['image'],
          imageKey: key,
          imageSha256: sha,
        },
        rowVersion,
      );
      await this.audit.record({
        action: 'catalogue.product.image_replaced',
        entityType: 'product',
        entityId: productId,
        companyId: null,
        summary: `Replaced the image of ${loaded.product.manufacturer} ${loaded.product.model} (revision ${versionNo})`,
        after: { imageSha256: sha, fileName: file.originalname.slice(0, 200), sizeBytes: file.buffer.length },
      });
      return this.detail(tx, actor, productId);
    });
  }

  /** Signed link to a revision's image (current revision unless revisionId is given). */
  async imageLink(productId: string, revisionId?: string): Promise<SignedLink> {
    const key = await this.db.tx(async (tx) => {
      const product = await this.requireProduct(tx, productId);
      const versionId = revisionId ?? product.currentVersionId;
      if (!versionId || !UUID.test(versionId)) throw new NotFoundError('Image', 'This revision has no product image.');
      const [v] = await tx
        .select({ imageKey: productVersions.imageKey })
        .from(productVersions)
        .where(and(eq(productVersions.id, versionId), eq(productVersions.productId, productId)))
        .limit(1);
      if (!v?.imageKey) throw new NotFoundError('Image', 'This revision has no product image.');
      return v.imageKey;
    });
    const link = await this.storage.signedDownloadUrl(key, { disposition: 'inline', expiresInSeconds: 300 });
    return { url: link.url, expiresAt: link.expiresAt.toISOString() };
  }

  // ------------------------------------------------------------------ helpers

  private async requireProduct(tx: Tx, productId: string): Promise<ProductRow> {
    if (!UUID.test(productId)) throw new NotFoundError('Product', 'We can’t find this product.');
    const [row] = await tx.select().from(products).where(eq(products.id, productId)).limit(1);
    if (!row) throw new NotFoundError('Product', 'We can’t find this product.');
    return row;
  }

  private async lockProduct(tx: Tx, productId: string): Promise<{ product: ProductRow; current: VersionRow }> {
    if (!UUID.test(productId)) throw new NotFoundError('Product', 'We can’t find this product.');
    const loaded = await loadProductForUpdate(tx, productId);
    if (!loaded) throw new NotFoundError('Product', 'We can’t find this product.');
    return loaded;
  }

  async usedOnJobs(tx: Tx, productId: string): Promise<number> {
    const [{ n }] = await tx.select({ n: sql<number>`count(distinct ${jobEquipment.jobId})::int` }).from(jobEquipment).where(eq(jobEquipment.productId, productId));
    return Number(n);
  }

  /** DTO → revision values; fields that do not apply to the category are dropped. */
  private valuesFromDto(dto: ProductFieldsDto): ProductValues {
    const c = dto.category;
    const text = (v: string | null | undefined) => (v === null || v === undefined || v.trim() === '' ? null : v.trim());
    const num = (v: number | null | undefined) => (v === null || v === undefined ? null : String(v));
    return {
      category: c,
      manufacturer: dto.manufacturer.trim(),
      brand: dto.brand.trim(),
      series: text(dto.series),
      model: dto.model.trim(),
      variant: text(dto.variant) ?? '',
      listingId: text(dto.listingId),
      source: dto.source,
      approvedOn: dto.approvedOn ?? null,
      expiresOn: dto.expiresOn ?? null,
      verifiedOn: null,
      panelW: c === 'panel' ? num(dto.panelW) : null,
      nominalAcKw: c === 'inverter' ? num(dto.nominalAcKw) : null,
      mpptCount: c === 'inverter' ? (dto.mpptCount ?? null) : null,
      maxDcLoadingRatio: c === 'inverter' ? percentToRatio(dto.permittedDcLoadingPct ?? null) : null,
      nominalKwh: c === 'battery' ? num(dto.nominalKwh) : null,
      usableKwh: c === 'battery' ? num(dto.usableKwh) : null,
      moduleCount: c === 'battery' ? (dto.moduleCount ?? null) : null,
      supportedConfiguration: c === 'battery' ? text(dto.supportedConfiguration) : null,
      serialUnit: c === 'panel' ? 'panel' : c === 'inverter' ? 'inverter' : (dto.serialUnit ?? null),
      serialPattern: text(dto.serialPattern),
      status: dto.publication,
    };
  }

  /** Cross-field rules of S09 (field errors for the form). */
  private assertValid(dto: ProductFieldsDto, values: ProductValues, settings: CatalogueSettings, existing: ProductRow | null): void {
    const errors: FieldErrors = {};
    const add = (field: string, message: string) => (errors[field] = [...(errors[field] ?? []), message]);
    if (values.category === 'panel' && values.panelW === null) add('panelW', 'Enter the panel output.');
    if (values.category === 'inverter' && values.nominalAcKw === null) add('nominalAcKw', 'Enter the nominal AC output.');
    if (values.category === 'battery') {
      if (values.usableKwh === null) add('usableKwh', 'Enter the usable capacity.');
      if (values.serialUnit !== 'module' && values.serialUnit !== 'system') add('serialUnit', 'Choose Module or System.');
      if (values.usableKwh !== null && values.nominalKwh !== null && Number(values.usableKwh) > Number(values.nominalKwh)) {
        add('usableKwh', 'Usable capacity can’t exceed nominal capacity.');
      }
    }
    if (values.maxDcLoadingRatio !== null && values.source !== 'product_register' && values.source !== 'manufacturer_datasheet') {
      add('permittedDcLoadingPct', 'Enter permitted DC loading only from the product register or a manufacturer datasheet.');
    }
    if (values.serialPattern && !isValidPattern(values.serialPattern)) add('serialPattern', 'Enter a valid serial format, e.g. ^AX5[0-9]{9}$.');
    if (values.approvedOn && values.expiresOn && values.expiresOn <= values.approvedOn) add('expiresOn', 'The expiry date must be after the approval date.');
    if (values.status === 'active') {
      if (!values.listingId) add('listingId', 'Enter the listing ID to publish this product.');
      if (!values.approvedOn) add('approvedOn', 'Enter the approval date to publish this product.');
      if (!values.expiresOn) add('expiresOn', 'Enter the expiry date to publish this product.');
      else if (values.expiresOn < settings.today) add('expiresOn', 'This listing has expired. Retire it or update the expiry date.');
    }
    if (existing?.status === 'retired' && dto.publication === 'draft') add('publication', 'A retired product can be published again as Active, not returned to Draft.');
    if (Object.keys(errors).length) throw new ValidationFailedError(errors);
  }

  /** Candidate key and listing ID are unique across products (S09). */
  private async assertUnique(tx: Tx, values: ProductValues, excludeId: string | null): Promise<void> {
    const key = candidateKeyOf(values.category, values.manufacturer, values.model, values.variant);
    const notSelf = excludeId ? [sql`${products.id} <> ${excludeId}`] : [];
    const [dup] = await tx
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.candidateKey, key), ...notSelf))
      .limit(1);
    if (dup) {
      throw new ConflictError('CANDIDATE_KEY_EXISTS', `A ${CATEGORY_LABELS[values.category].toLowerCase()} with this manufacturer, model and variant already exists.`, {
        productId: dup.id,
        field: 'model',
      });
    }
    if (values.listingId) {
      const [owner] = await tx
        .select({ id: products.id, manufacturer: products.manufacturer, model: products.model })
        .from(products)
        .where(and(sql`lower(${products.listingId}) = lower(${values.listingId})`, ...notSelf))
        .limit(1);
      if (owner) {
        throw new ConflictError('LISTING_ID_IN_USE', `Listing ID ${values.listingId} is already used by ${owner.manufacturer} ${owner.model}.`, {
          productId: owner.id,
          field: 'listingId',
        });
      }
    }
  }

  /** Demo-only data is never verified; listing changes need a second-person check again (BRD p6). */
  private nextVerificationStatus(values: ProductValues, changed: string[], current: ProductVerificationStatus): ProductVerificationStatus {
    if (values.source === 'demo_only') return 'unverified';
    if (changed.some((c) => LISTING_FIELDS.has(c))) return 'pending_verification';
    return current === 'unverified' ? 'pending_verification' : current;
  }

  private async people(tx: Tx, ids: Array<string | null | undefined>): Promise<Map<string, PersonRef>> {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unique.length) return new Map();
    const rows = await tx.select({ id: users.id, firstName: users.firstName, lastName: users.lastName }).from(users).where(inArray(users.id, unique));
    return new Map(rows.map((r) => [r.id, { id: r.id, name: personName(r.firstName, r.lastName) }]));
  }

  private async toRevisions(tx: Tx, rows: VersionRow[]): Promise<ProductRevision[]> {
    const people = await this.people(
      tx,
      rows.map((r) => r.createdBy),
    );
    const importIds = [...new Set(rows.map((r) => r.importId).filter((x): x is string => !!x))];
    const imports = importIds.length
      ? new Map((await tx.select({ id: catalogueImports.id, reference: catalogueImports.reference }).from(catalogueImports).where(inArray(catalogueImports.id, importIds))).map((r) => [r.id, r.reference]))
      : new Map<string, string>();
    return rows.map((v) => ({
      id: v.id,
      revisionNo: v.versionNo,
      status: v.status,
      category: v.category,
      manufacturer: v.manufacturer,
      brand: v.brand,
      series: v.series,
      model: v.model,
      variant: v.variant,
      listingId: v.listingId,
      source: v.source,
      approvedOn: v.approvedOn,
      expiresOn: v.expiresOn,
      verifiedOn: v.verifiedOn,
      verificationStatus: v.verificationStatus,
      panelW: v.panelW,
      nominalAcKw: v.nominalAcKw,
      mpptCount: v.mpptCount,
      permittedDcLoadingPct: ratioToPercent(v.maxDcLoadingRatio),
      nominalKwh: v.nominalKwh,
      usableKwh: v.usableKwh,
      moduleCount: v.moduleCount,
      supportedConfiguration: v.supportedConfiguration,
      serialUnit: v.serialUnit,
      serialPattern: v.serialPattern,
      serialExample: v.serialExample,
      hasImage: !!v.imageKey,
      changeNote: v.changeNote,
      changedFields: v.changedFields,
      createdBy: v.createdBy ? (people.get(v.createdBy) ?? null) : null,
      createdAt: v.createdAt.toISOString(),
      importId: v.importId,
      importReference: v.importId ? (imports.get(v.importId) ?? null) : null,
    }));
  }

  private async verificationEntries(tx: Tx, productId: string, limit: number): Promise<ProductVerificationEntry[]> {
    const rows = await tx
      .select({ e: productVerifications, revisionNo: productVersions.versionNo })
      .from(productVerifications)
      .innerJoin(productVersions, eq(productVersions.id, productVerifications.productVersionId))
      .where(eq(productVerifications.productId, productId))
      .orderBy(desc(productVerifications.createdAt), desc(productVerifications.id))
      .limit(limit);
    const people = await this.people(
      tx,
      rows.map((r) => r.e.recordedBy),
    );
    return rows.map(({ e, revisionNo }) => ({
      outcome: e.outcome,
      verifiedOn: e.verifiedOn,
      sourceReference: e.sourceReference,
      note: e.note,
      revisionNo,
      recordedBy: people.get(e.recordedBy) ?? null,
      createdAt: e.createdAt.toISOString(),
    }));
  }

  private async detail(tx: Tx, actor: Actor, productId: string): Promise<ProductDetail> {
    const product = await this.requireProduct(tx, productId);
    if (!product.currentVersionId) throw new NotFoundError('Product', 'We can’t find this product.');
    const [current] = await tx.select().from(productVersions).where(eq(productVersions.id, product.currentVersionId)).limit(1);
    const settings = await readCatalogueSettings(tx);
    const [revision] = await this.toRevisions(tx, [current]);
    const [lastVerification] = await this.verificationEntries(tx, productId, 1);
    const people = await this.people(tx, [product.retiredBy]);
    let verificationBlockedReason: string | null = null;
    if (product.status === 'retired') verificationBlockedReason = 'Retired products are not verified.';
    else if (current.source === 'demo_only') verificationBlockedReason = 'Demo-only listings stay unverified.';
    else if (!current.listingId) verificationBlockedReason = 'Record the listing ID before verifying the listing.';
    else if (current.createdBy === actor.userId) verificationBlockedReason = 'You saved this revision. Another administrator must verify it.';
    const displayStatus: DisplayStatus = displayStatusOf(product, settings.today, settings.expiringDays);
    return {
      id: product.id,
      category: product.category,
      manufacturer: product.manufacturer,
      model: product.model,
      status: product.status,
      verificationStatus: product.verificationStatus,
      displayStatus,
      lastVerifiedOn: product.lastVerifiedOn,
      retiredAt: product.retiredAt ? product.retiredAt.toISOString() : null,
      retiredReason: product.retiredReason,
      retiredBy: product.retiredBy ? (people.get(product.retiredBy) ?? null) : null,
      usedOnJobs: await this.usedOnJobs(tx, productId),
      currentRevision: revision,
      lastVerification: lastVerification ?? null,
      verificationBlockedReason,
      rowVersion: product.rowVersion,
      createdAt: product.createdAt.toISOString(),
      updatedAt: product.updatedAt.toISOString(),
    };
  }
}
