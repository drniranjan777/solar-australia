/*
 * The only code that writes products and product_versions (form saves, image replacement and import
 * publication all go through here). Revisions are immutable: a change supersedes the current revision and
 * inserts the next one, then refreshes the denormalised identity on the product row (BRD p6 "Revision";
 * trigger product_versions_immutable allows only status/superseded_at on old rows).
 */
import { and, eq, sql } from 'drizzle-orm';
import { assertUpdated } from '../../common/http/concurrency';
import type { Tx } from '../../database/db.types';
import { productVersions, products } from '../../database/schema';
import type { ProductTechnicalValues, ProductVerificationStatus } from '../../database/schema/master';
import type { ProductValues } from './product-values';

export interface RevisionExtras {
  verificationStatus: ProductVerificationStatus;
  createdBy: string;
  changeNote?: string | null;
  changedFields?: string[];
  serialExample?: string | null;
  mpptInfo?: string | null;
  technical?: ProductTechnicalValues;
  imageKey?: string | null;
  imageSha256?: string | null;
  importId?: string | null;
  importRowId?: string | null;
  /** Retirement reason when values.status is retired (products_retired_ck). */
  retiredReason?: string | null;
  /** Sets products.last_verified_on (imports carrying verified_on from a verified source). */
  lastVerifiedOn?: string | null;
}

type ProductRow = typeof products.$inferSelect;
type VersionRow = typeof productVersions.$inferSelect;

function versionColumns(values: ProductValues) {
  return {
    category: values.category,
    manufacturer: values.manufacturer,
    brand: values.brand,
    series: values.series,
    model: values.model,
    variant: values.variant,
    listingId: values.listingId,
    source: values.source,
    approvedOn: values.approvedOn,
    expiresOn: values.expiresOn,
    verifiedOn: values.verifiedOn,
    panelW: values.panelW,
    nominalAcKw: values.nominalAcKw,
    mpptCount: values.mpptCount,
    maxDcLoadingRatio: values.maxDcLoadingRatio,
    nominalKwh: values.nominalKwh,
    usableKwh: values.usableKwh,
    moduleCount: values.moduleCount,
    supportedConfiguration: values.supportedConfiguration,
    serialUnit: values.serialUnit,
    serialPattern: values.serialPattern,
  };
}

function productColumns(values: ProductValues, extras: RevisionExtras, now: Date) {
  return {
    category: values.category,
    manufacturer: values.manufacturer,
    brand: values.brand,
    series: values.series,
    model: values.model,
    variant: values.variant,
    listingId: values.listingId,
    status: values.status,
    verificationStatus: extras.verificationStatus,
    approvedOn: values.approvedOn,
    expiresOn: values.expiresOn,
    ...(extras.lastVerifiedOn !== undefined ? { lastVerifiedOn: extras.lastVerifiedOn } : {}),
    retiredAt: values.status === 'retired' ? now : null,
    retiredBy: values.status === 'retired' ? extras.createdBy : null,
    retiredReason: values.status === 'retired' ? (extras.retiredReason ?? 'Retired.') : null,
    updatedAt: now,
  };
}

/** Inserts a new product with revision 1. */
export async function createProductRecord(tx: Tx, values: ProductValues, extras: RevisionExtras): Promise<{ productId: string; versionId: string }> {
  const now = new Date();
  const [product] = await tx
    .insert(products)
    .values({ ...productColumns(values, extras, now), createdBy: extras.createdBy })
    .returning({ id: products.id });
  const [version] = await tx
    .insert(productVersions)
    .values({
      productId: product.id,
      versionNo: 1,
      status: values.status,
      ...versionColumns(values),
      verificationStatus: extras.verificationStatus,
      serialExample: extras.serialExample ?? null,
      mpptInfo: extras.mpptInfo ?? null,
      technical: extras.technical ?? {},
      imageKey: extras.imageKey ?? null,
      imageSha256: extras.imageSha256 ?? null,
      changeNote: extras.changeNote ?? null,
      changedFields: extras.changedFields ?? [],
      importId: extras.importId ?? null,
      importRowId: extras.importRowId ?? null,
      createdBy: extras.createdBy,
    })
    .returning({ id: productVersions.id });
  await tx.update(products).set({ currentVersionId: version.id, currentVersionNo: 1 }).where(eq(products.id, product.id));
  return { productId: product.id, versionId: version.id };
}

/**
 * Supersedes the current revision and inserts the next one. `expectedRowVersion` guards against a
 * concurrent save (409 STALE_VERSION). Returns the new revision.
 */
export async function appendRevision(
  tx: Tx,
  product: ProductRow,
  current: VersionRow,
  values: ProductValues,
  extras: RevisionExtras,
  expectedRowVersion: number = product.rowVersion,
): Promise<{ versionId: string; versionNo: number }> {
  const now = new Date();
  // Claim the product first so two saves cannot both supersede the same revision.
  const claimed = await tx
    .update(products)
    .set({ rowVersion: sql`${products.rowVersion} + 1`, updatedAt: now })
    .where(and(eq(products.id, product.id), eq(products.rowVersion, expectedRowVersion)))
    .returning({ id: products.id });
  assertUpdated(claimed);
  await tx.update(productVersions).set({ status: 'superseded', supersededAt: now }).where(eq(productVersions.id, current.id));
  const versionNo = current.versionNo + 1;
  const [version] = await tx
    .insert(productVersions)
    .values({
      productId: product.id,
      versionNo,
      status: values.status,
      ...versionColumns(values),
      verificationStatus: extras.verificationStatus,
      serialExample: extras.serialExample !== undefined ? extras.serialExample : current.serialExample,
      mpptInfo: extras.mpptInfo !== undefined ? extras.mpptInfo : current.mpptInfo,
      technical: extras.technical ?? current.technical,
      imageKey: extras.imageKey !== undefined ? extras.imageKey : current.imageKey,
      imageSha256: extras.imageSha256 !== undefined ? extras.imageSha256 : current.imageSha256,
      changeNote: extras.changeNote ?? null,
      changedFields: extras.changedFields ?? [],
      importId: extras.importId ?? null,
      importRowId: extras.importRowId ?? null,
      createdBy: extras.createdBy,
    })
    .returning({ id: productVersions.id });
  await tx
    .update(products)
    .set({ ...productColumns(values, extras, now), currentVersionId: version.id, currentVersionNo: versionNo })
    .where(eq(products.id, product.id));
  return { versionId: version.id, versionNo };
}

/** Loads a product and its current revision (FOR UPDATE inside write transactions). */
export async function loadProductForUpdate(tx: Tx, productId: string): Promise<{ product: ProductRow; current: VersionRow } | null> {
  const [product] = await tx.select().from(products).where(eq(products.id, productId)).for('update').limit(1);
  if (!product || !product.currentVersionId) return null;
  const [current] = await tx.select().from(productVersions).where(eq(productVersions.id, product.currentVersionId)).limit(1);
  return current ? { product, current } : null;
}
