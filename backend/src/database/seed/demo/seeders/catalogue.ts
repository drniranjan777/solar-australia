/**
 * Equipment catalogue (S08, S09): products with immutable revisions and verification history. A product
 * whose current revision is N gets revisions 1 … N-1 as superseded history (e.g. AX-500 "record v3").
 * Products are matched by their candidate key (category, manufacturer, model, variant).
 */
import { and, eq, sql } from 'drizzle-orm';
import { productVerifications, productVersions, products } from '../../../schema/master';
import type { DemoSeedContext } from '../context';
import { DEMO_PRODUCTS, type DemoProduct } from '../catalogue-data';

const HISTORY_NOTES = ['Initial listing from the manufacturer datasheet.', 'Datasheet values confirmed against the product register.'];

function versionValues(p: DemoProduct, productId: string, versionNo: number, current: boolean, createdBy: string) {
  const status = !current ? 'superseded' : p.status === 'draft' ? 'draft' : p.status === 'retired' ? 'retired' : 'active';
  return {
    productId,
    versionNo,
    status: status as 'draft' | 'active' | 'superseded' | 'retired',
    category: p.category,
    manufacturer: p.manufacturer,
    brand: p.brand,
    series: p.series,
    model: p.model,
    variant: p.variant,
    // The listing id was recorded with the current revision (S24 change "Listing ID — → DEMO-AX-500").
    listingId: current ? p.listingId : null,
    source: p.source,
    approvedOn: p.approvedOn,
    expiresOn: p.expiresOn,
    verifiedOn: current ? p.verifiedOn : null,
    verificationStatus: current ? p.verificationStatus : ('pending_verification' as const),
    panelW: p.panelW ?? null,
    nominalAcKw: p.nominalAcKw ?? null,
    mpptCount: p.mpptCount ?? null,
    nominalKwh: p.nominalKwh ?? null,
    usableKwh: p.usableKwh ?? null,
    serialUnit: p.serialUnit,
    serialPattern: p.serialPattern ?? null,
    serialExample: p.serialExample ?? null,
    changeNote: current ? (versionNo === 1 ? 'Initial listing.' : `Listing ID recorded: ${p.listingId ?? '—'}.`) : HISTORY_NOTES[Math.min(versionNo - 1, HISTORY_NOTES.length - 1)],
    changedFields: current && versionNo > 1 ? ['listing_id', 'verified_on'] : [],
    createdBy,
    supersededAt: current ? null : new Date(`${p.approvedOn ?? '2025-01-01'}T12:00:00+10:00`),
  };
}

export async function seedCatalogue(ctx: DemoSeedContext): Promise<void> {
  const { tx } = ctx;
  const avaId = await ctx.userId('ava@example.test');
  let created = 0;
  for (const p of DEMO_PRODUCTS) {
    const [existing] = await tx
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          eq(products.category, p.category),
          sql`lower(btrim(${products.manufacturer})) = lower(${p.manufacturer})`,
          sql`lower(btrim(${products.model})) = lower(${p.model})`,
          sql`lower(btrim(${products.variant})) = lower(${p.variant})`,
        ),
      )
      .limit(1);
    if (existing) continue;
    const [product] = await tx
      .insert(products)
      .values({
        category: p.category,
        manufacturer: p.manufacturer,
        brand: p.brand,
        series: p.series,
        model: p.model,
        variant: p.variant,
        listingId: p.listingId,
        status: p.status,
        verificationStatus: p.verificationStatus,
        approvedOn: p.approvedOn,
        expiresOn: p.expiresOn,
        lastVerifiedOn: p.verifiedOn,
        retiredAt: p.status === 'retired' ? new Date(`${p.expiresOn}T09:00:00+10:00`) : null,
        retiredBy: p.status === 'retired' ? avaId : null,
        retiredReason: p.status === 'retired' ? (p.retiredReason ?? 'Retired.') : null,
        createdBy: avaId,
      })
      .returning({ id: products.id });
    let currentId = '';
    for (let n = 1; n <= p.versionNo; n++) {
      const [v] = await tx
        .insert(productVersions)
        .values(versionValues(p, product.id, n, n === p.versionNo, avaId))
        .returning({ id: productVersions.id });
      currentId = v.id;
    }
    await tx.update(products).set({ currentVersionId: currentId, currentVersionNo: p.versionNo }).where(eq(products.id, product.id));
    if (p.verifiedOn && p.verificationStatus === 'verified') {
      await tx.insert(productVerifications).values({
        productId: product.id,
        productVersionId: currentId,
        outcome: 'verified',
        verifiedOn: p.verifiedOn,
        sourceReference: `Product register (demo) ${p.listingId ?? ''}`.trim(),
        note: 'Illustrative demo record.',
        recordedBy: avaId,
      });
    }
    created++;
  }
  ctx.log(`  catalogue: ${DEMO_PRODUCTS.length} products (${created} new)`);
}
