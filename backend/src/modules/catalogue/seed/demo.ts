/**
 * Demo model requests (S08 "Model requests", UI-CA-05 "Your requests"): Bayline Solar (AU-042) asked for
 * the Kindred Power KP8 (open) and earlier for the KP6, which the platform added; Westhaven (AU-041) asked
 * for a Baycell BC-7 battery (in review). References come from the live MR counter. Idempotent: a request
 * already present for the same company, brand and model is left alone.
 */
import { and, eq, sql } from 'drizzle-orm';
import { modelRequests, productDataLicences, products } from '../../../database/schema';
import { rowsOf } from '../../../database/rows';
import type { DemoSeeder } from '../../../database/seed/demo';

interface DemoRequest {
  companyCode: string;
  requestedBy: string;
  category: 'panel' | 'inverter' | 'battery';
  brand: string;
  model: string;
  variant: string | null;
  notes: string;
  status: 'open' | 'in_review' | 'added';
  createdAt: string;
  /** For "added": the listing id of the product that resolved it. */
  resolvedWithListing?: string;
}

const REQUESTS: DemoRequest[] = [
  {
    companyCode: 'AU-042',
    requestedBy: 'nina@example.test',
    category: 'inverter',
    brand: 'Kindred Power',
    model: 'KP6',
    variant: 'KP',
    notes: 'Needed for a 6 kW hybrid replacement.',
    status: 'added',
    createdAt: '2026-11-28T10:15:00+11:00',
    resolvedWithListing: 'DEMO-KP6',
  },
  {
    companyCode: 'AU-042',
    requestedBy: 'nina@example.test',
    category: 'inverter',
    brand: 'Kindred Power',
    model: 'KP8',
    variant: null,
    notes: 'Customer quote specifies the 8 kW hybrid model.',
    status: 'open',
    createdAt: '2026-12-16T14:40:00+11:00',
  },
  {
    companyCode: 'AU-041',
    requestedBy: 'priya@example.test',
    category: 'battery',
    brand: 'Baycell',
    model: 'BC-7',
    variant: null,
    notes: 'Seven kilowatt-hour stack requested by two customers.',
    status: 'in_review',
    createdAt: '2026-12-17T09:05:00+08:00',
  },
];

/**
 * Demo product data licence (UI-12-A), so demo products can be selected on jobs (C05) without a manual
 * licence step. BRD p17-12 gates real product selection on an active licence with usage rights; this
 * record is clearly a development placeholder, not a real agreement, and the demo seed never runs in
 * production. Update rights are not granted, so catalogue imports of non-demo data stay gated.
 */
const DEMO_LICENCE_REFERENCE = 'DEMO-LICENCE-0001';

export const demoSeeders: DemoSeeder[] = [
  {
    name: 'catalogue.demo_data_licence',
    order: 1050,
    run: async (ctx) => {
      const [existing] = await ctx.tx.select({ id: productDataLicences.id }).from(productDataLicences).where(eq(productDataLicences.licenceReference, DEMO_LICENCE_REFERENCE)).limit(1);
      if (existing) {
        ctx.log('  catalogue: demo product data licence (0 new)');
        return;
      }
      const recorder = await ctx.userId('ava@example.test');
      const activator = await ctx.userId('morgan@example.test');
      await ctx.tx.insert(productDataLicences).values({
        sourceName: 'Demo product register',
        licensor: 'Solara demo data (development only)',
        holder: 'Solara demo environment',
        licenceReference: DEMO_LICENCE_REFERENCE,
        scope: 'Development and demonstration only: selecting the illustrative demo products on demo jobs. Not a real licence; replace before production.',
        usageRights: true,
        updateRights: false,
        startsOn: '2026-01-01',
        expiresOn: '2027-12-31',
        evidenceReference: 'Demo seed record (no signed agreement exists).',
        notes: 'Created by the demo seed so C05 can select demo products.',
        status: 'active',
        recordedBy: recorder,
        activatedBy: activator,
        activatedAt: new Date('2026-12-01T09:00:00+11:00'),
      });
      ctx.log('  catalogue: demo product data licence (1 new)');
    },
  },
  {
    name: 'catalogue.model_requests',
    order: 1060,
    run: async (ctx) => {
      const reviewer = await ctx.userId('ava@example.test');
      let created = 0;
      for (const r of REQUESTS) {
        const companyId = await ctx.companyId(r.companyCode);
        const [existing] = await ctx.tx
          .select({ id: modelRequests.id })
          .from(modelRequests)
          .where(and(eq(modelRequests.companyId, companyId), eq(modelRequests.brand, r.brand), eq(modelRequests.model, r.model)))
          .limit(1);
        if (existing) continue;
        let productId: string | null = null;
        if (r.resolvedWithListing) {
          const [p] = await ctx.tx.select({ id: products.id }).from(products).where(eq(products.listingId, r.resolvedWithListing)).limit(1);
          if (!p) {
            ctx.log(`  catalogue: product ${r.resolvedWithListing} missing, request ${r.brand} ${r.model} skipped`);
            continue;
          }
          productId = p.id;
        }
        const [{ value }] = rowsOf<{ value: number | string }>(await ctx.tx.execute(sql`select next_reference('catalogue.model_request', 'MR', 1::integer) as value`));
        const reference = `MR-${String(value).padStart(4, '0')}`;
        const createdAt = new Date(r.createdAt);
        const resolvedAt = new Date(createdAt.getTime() + 2 * 86_400_000);
        await ctx.tx.insert(modelRequests).values({
          reference,
          companyId,
          requestedBy: await ctx.userId(r.requestedBy),
          kind: 'missing',
          category: r.category,
          manufacturer: r.brand,
          brand: r.brand,
          model: r.model,
          variant: r.variant,
          notes: r.notes,
          status: r.status,
          reviewStartedBy: r.status === 'open' ? null : reviewer,
          reviewStartedAt: r.status === 'open' ? null : new Date(createdAt.getTime() + 86_400_000),
          productId,
          resolutionNote: r.status === 'added' ? `Added to the catalogue as ${r.brand} ${r.model}.` : null,
          resolvedBy: r.status === 'added' ? reviewer : null,
          resolvedAt: r.status === 'added' ? resolvedAt : null,
          createdAt,
          updatedAt: r.status === 'added' ? resolvedAt : createdAt,
        });
        created += 1;
      }
      ctx.log(`  catalogue: ${REQUESTS.length} model requests (${created} new)`);
    },
  },
];
