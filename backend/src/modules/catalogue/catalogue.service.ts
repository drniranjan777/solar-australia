/*
 * Catalogue facade for other modules (MODULES.md: "CatalogueService.getRevision(id) / snapshot" → jobs).
 * Job equipment lines store a dated snapshot of one revision; new revisions never change existing jobs
 * (BRD p6). Reads run in the caller's scope: companies see published products only.
 */
import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { NotFoundError } from '../../common/errors/app-errors';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { productVersions, products } from '../../database/schema';
import type { ProductSnapshot, ProductStatus } from '../../database/schema/master';
import { activeLicence, readCatalogueSettings } from './catalogue-settings';
import { selectabilityOf } from './company-catalogue.service';
import type { ProductSelectability } from './dto/company-catalogue.response';

type VersionRow = typeof productVersions.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CatalogueRevision {
  version: VersionRow;
  productStatus: ProductStatus;
  /** The revision is the product's current one. */
  isCurrent: boolean;
  currentVersionId: string | null;
}

@Injectable()
export class CatalogueService {
  constructor(private readonly db: DbService) {}

  /** A revision with its product state; 404 when not visible in the caller's scope. */
  async getRevision(productVersionId: string, tx?: Tx): Promise<CatalogueRevision> {
    if (!UUID.test(productVersionId)) throw new NotFoundError('Product revision', 'We can’t find this catalogue revision.');
    const run = async (t: Tx): Promise<CatalogueRevision> => {
      const [row] = await t
        .select({ v: productVersions, status: products.status, currentVersionId: products.currentVersionId })
        .from(productVersions)
        .innerJoin(products, eq(products.id, productVersions.productId))
        .where(eq(productVersions.id, productVersionId))
        .limit(1);
      if (!row) throw new NotFoundError('Product revision', 'We can’t find this catalogue revision.');
      return { version: row.v, productStatus: row.status, isCurrent: row.currentVersionId === row.v.id, currentVersionId: row.currentVersionId };
    };
    return tx ? run(tx) : this.db.tx(run);
  }

  /** The current revision of a product. */
  async currentRevision(productId: string, tx?: Tx): Promise<CatalogueRevision> {
    if (!UUID.test(productId)) throw new NotFoundError('Product', 'We can’t find this product.');
    const run = async (t: Tx): Promise<CatalogueRevision> => {
      const [p] = await t.select({ currentVersionId: products.currentVersionId }).from(products).where(eq(products.id, productId)).limit(1);
      if (!p?.currentVersionId) throw new NotFoundError('Product', 'We can’t find this product.');
      return this.getRevision(p.currentVersionId, t);
    };
    return tx ? run(tx) : this.db.tx(run);
  }

  /** Dated copy of a revision for a job equipment line. */
  async snapshot(productVersionId: string, tx?: Tx, takenAt = new Date()): Promise<ProductSnapshot> {
    const { version: v } = await this.getRevision(productVersionId, tx);
    return toSnapshot(v, takenAt);
  }

  /** Whether the product may be selected on a date (installation date), with the reason when not. */
  async selectability(productId: string, on: string | undefined, tx?: Tx): Promise<ProductSelectability & { productVersionId: string }> {
    const run = async (t: Tx) => {
      const [p] = await t.select().from(products).where(eq(products.id, productId)).limit(1);
      if (!p || p.status === 'draft' || !p.currentVersionId) throw new NotFoundError('Product', 'We can’t find this product.');
      const [v] = await t.select({ source: productVersions.source }).from(productVersions).where(eq(productVersions.id, p.currentVersionId)).limit(1);
      const settings = await readCatalogueSettings(t);
      const licensed = !!(await activeLicence(t, settings.today, 'usage'));
      return { ...selectabilityOf(p, v?.source ?? null, on ?? settings.today, settings.expiringDays, licensed), productVersionId: p.currentVersionId };
    };
    return tx ? run(tx) : this.db.tx(run);
  }
}

export function toSnapshot(v: VersionRow, takenAt: Date): ProductSnapshot {
  return {
    productId: v.productId,
    productVersionId: v.id,
    versionNo: v.versionNo,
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
    maxDcLoadingRatio: v.maxDcLoadingRatio,
    nominalKwh: v.nominalKwh,
    usableKwh: v.usableKwh,
    moduleCount: v.moduleCount,
    supportedConfiguration: v.supportedConfiguration,
    serialUnit: v.serialUnit,
    serialPattern: v.serialPattern,
    takenAt: takenAt.toISOString(),
  };
}
