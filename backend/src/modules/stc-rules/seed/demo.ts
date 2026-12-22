/**
 * Demo data for S07 (development and staging only): a battery DRAFT based on the illustrative battery v1,
 * so the editor shows a draft with "Publication locked" and fixtures that have not been run yet
 * (super-admin-1 "Seed data worth reproducing": a battery draft with revision reason "Date change").
 *
 * Every value is ILLUSTRATIVE (isIllustrative = true, cites the demo-only reference source): it is not
 * a verified regulatory value and is never used for real estimates.
 */
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { DemoSeeder } from '../../../database/seed/demo';
import { stcRuleSets, stcRuleTestCases, stcRuleVersions, type StcRuleParameters } from '../../../database/schema';
import { hashCanonical } from '../../../database/seed/support';

const AUTHOR = 'ava@example.test';
const EFFECTIVE_FROM = '2027-07-01';

/** Illustrative draft parameters: same bands as v1, a different factor from 1 July 2027. */
const DRAFT_PARAMETERS: StcRuleParameters = {
  capacityBands: [
    { ordinal: 1, lowerKwh: '0', lowerInclusive: true, upperKwh: '14', factorShare: '1.0000' },
    { ordinal: 2, lowerKwh: '14', lowerInclusive: false, upperKwh: '28', factorShare: '0.6000' },
    { ordinal: 3, lowerKwh: '28', lowerInclusive: false, upperKwh: '50', factorShare: '0.1500' },
  ],
  dateBands: [{ ordinal: 1, installedFrom: EFFECTIVE_FROM, installedTo: null, factor: '6.2000', factorUnit: 'STCs per kWh' }],
};

/** Illustrative fixtures at each band boundary (expected values follow the illustrative draft parameters). */
const DRAFT_FIXTURES = [
  { name: 'Usable 14.00 kWh • installed 01/07/2027', usableKwh: '14', expectedStcs: 86 },
  { name: 'Usable 28.00 kWh • installed 01/07/2027', usableKwh: '28', expectedStcs: 138 },
  { name: 'Usable 50.00 kWh • installed 01/07/2027', usableKwh: '50', expectedStcs: 159 },
];

export const demoSeeders: DemoSeeder[] = [
  {
    name: 'stc-rules.battery-draft',
    order: 1050,
    run: async (ctx) => {
      const { tx } = ctx;
      const [set] = await tx.select({ id: stcRuleSets.id }).from(stcRuleSets).where(eq(stcRuleSets.code, 'BATTERY')).limit(1);
      if (!set) return;
      const [base] = await tx
        .select()
        .from(stcRuleVersions)
        .where(and(eq(stcRuleVersions.ruleSetId, set.id), eq(stcRuleVersions.versionNo, 1)))
        .limit(1);
      if (!base) return;
      const [existing] = await tx
        .select({ id: stcRuleVersions.id })
        .from(stcRuleVersions)
        .where(and(eq(stcRuleVersions.ruleSetId, set.id), eq(stcRuleVersions.versionNo, 2)))
        .limit(1);
      if (existing) {
        ctx.log('  STC rules: battery v2 draft already present');
        return;
      }
      const authorId = await ctx.userId(AUTHOR);
      const id = randomUUID();
      await tx.insert(stcRuleVersions).values({
        id,
        ruleSetId: set.id,
        versionNo: 2,
        name: 'Capacity bands (illustrative)',
        status: 'draft',
        methodCode: 'battery_capacity_band_taper',
        effectiveFrom: EFFECTIVE_FROM,
        regions: [],
        parameters: DRAFT_PARAMETERS,
        parametersHash: hashCanonical(DRAFT_PARAMETERS),
        validInputs: base.validInputs,
        roundingMode: 'floor',
        roundingConfirmed: false,
        revisionReason: 'date_change',
        referenceSourceId: base.referenceSourceId,
        sourceReference: base.sourceReference,
        sourceUrl: base.sourceUrl,
        changeNote: 'Illustrative draft for the S07 demo: new date band from 1 July 2027. Not verified.',
        isIllustrative: true,
        basedOnVersionId: base.id,
        createdBy: authorId,
      });
      await tx.insert(stcRuleTestCases).values(
        DRAFT_FIXTURES.map((f) => ({
          ruleVersionId: id,
          name: f.name,
          inputs: { installationDate: EFFECTIVE_FROM, usableKwh: f.usableKwh, configuration: 'ac_coupled' },
          expectedStcs: f.expectedStcs,
          referenceSourceId: base.referenceSourceId,
          source: 'Illustrative expected value for the demo draft (not from the CER calculator)',
          createdBy: authorId,
        })),
      );
      ctx.log('  STC rules: battery v2 draft (illustrative) with 3 fixtures');
    },
  },
];
