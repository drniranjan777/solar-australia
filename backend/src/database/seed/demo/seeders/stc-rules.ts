/**
 * Illustrative STC rule sets and versions (S07). Each version goes through the real lifecycle so every
 * database guard applies: draft (parameters, rounding confirmation, hash and fixtures are written while
 * editable) → in_review (submission 1) → independent approval by a second person → published. Versions
 * are flagged isIllustrative and cite a demo-only reference source.
 */
import { and, eq, sql } from 'drizzle-orm';
import { masterApprovals, stcReferenceSources, stcRuleSets, stcRuleTestCases, stcRuleVersions } from '../../../schema/master';
import type { DemoSeedContext } from '../context';
import { hashCanonical } from '../../support';
import { DEMO_RULE_VERSIONS, ILLUSTRATIVE_SOURCE } from '../stc-data';

const AUTHOR = 'ava@example.test';
const VERIFIER = 'morgan@example.test';

export async function seedStcRules(ctx: DemoSeedContext): Promise<void> {
  const { tx } = ctx;
  const authorId = await ctx.userId(AUTHOR);
  const verifierId = await ctx.userId(VERIFIER);

  let [source] = await tx
    .select({ id: stcReferenceSources.id })
    .from(stcReferenceSources)
    .where(sql`lower(${stcReferenceSources.name}) = lower(${ILLUSTRATIVE_SOURCE.name})`)
    .limit(1);
  if (!source) {
    [source] = await tx
      .insert(stcReferenceSources)
      .values({ name: ILLUSTRATIVE_SOURCE.name, url: ILLUSTRATIVE_SOURCE.url, notes: ILLUSTRATIVE_SOURCE.notes, createdBy: authorId })
      .returning({ id: stcReferenceSources.id });
  }

  let created = 0;
  for (const v of DEMO_RULE_VERSIONS) {
    let [ruleSet] = await tx.select({ id: stcRuleSets.id }).from(stcRuleSets).where(eq(stcRuleSets.code, v.ruleSetCode)).limit(1);
    if (!ruleSet) {
      [ruleSet] = await tx
        .insert(stcRuleSets)
        .values({ code: v.ruleSetCode, name: v.ruleSetName, systemType: v.systemType, description: v.description })
        .returning({ id: stcRuleSets.id });
    }
    const [existing] = await tx
      .select({ id: stcRuleVersions.id })
      .from(stcRuleVersions)
      .where(and(eq(stcRuleVersions.ruleSetId, ruleSet.id), eq(stcRuleVersions.versionNo, v.versionNo)))
      .limit(1);
    if (existing) continue;

    const draftedAt = new Date(`${v.effectiveFrom}T09:00:00+10:00`);
    const [version] = await tx
      .insert(stcRuleVersions)
      .values({
        ruleSetId: ruleSet.id,
        versionNo: v.versionNo,
        name: v.name,
        status: 'draft',
        methodCode: v.methodCode,
        effectiveFrom: v.effectiveFrom,
        regions: [],
        parameters: v.parameters,
        parametersHash: hashCanonical(v.parameters),
        validInputs: v.validInputs,
        roundingMode: 'floor',
        roundingConfirmed: true,
        roundingConfirmedBy: authorId,
        roundingConfirmedAt: draftedAt,
        referenceSourceId: source.id,
        sourceReference: v.sourceReference,
        sourceUrl: ILLUSTRATIVE_SOURCE.url,
        changeNote: v.changeNote,
        isIllustrative: true,
        createdBy: authorId,
      })
      .returning({ id: stcRuleVersions.id });

    await tx.insert(stcRuleTestCases).values(
      v.fixtures.map((f) => ({ ruleVersionId: version.id, name: f.name, inputs: f.inputs, expectedStcs: f.expectedStcs, source: f.source, referenceSourceId: source.id, createdBy: authorId })),
    );

    await tx
      .update(stcRuleVersions)
      .set({ status: 'in_review', submissionNo: 1, submittedBy: authorId, submittedAt: draftedAt, requiredApprovals: 1 })
      .where(eq(stcRuleVersions.id, version.id));
    await tx.insert(masterApprovals).values({
      stcRuleVersionId: version.id,
      submissionNo: 1,
      reviewerId: verifierId,
      decision: 'approved',
      comment: 'Illustrative values for development; not verified against the CER calculator.',
      decidedAt: draftedAt,
    });
    await tx
      .update(stcRuleVersions)
      .set({ status: 'published', verifiedBy: verifierId, verifiedAt: draftedAt, publishedBy: verifierId, publishedAt: draftedAt })
      .where(eq(stcRuleVersions.id, version.id));
    created++;
  }
  ctx.log(`  STC rule versions (illustrative): ${DEMO_RULE_VERSIONS.length} (${created} new)`);
}
