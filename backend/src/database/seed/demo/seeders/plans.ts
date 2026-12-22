/**
 * Plans and rate versions (S05, S06; super-admin-1 "Plans"). Rates are integer cents per STC: Starter 50¢,
 * Growth 45¢ (v2, archived) → 40¢ (v3, active) → 40¢ (v4, scheduled for 2027), Scale 35¢, Trial draft
 * ("To be confirmed"). Published versions are read-only (plan_versions_lock), so existing versions are never
 * updated; missing ones are created.
 */
import { and, eq } from 'drizzle-orm';
import { planVersions, plans } from '../../../schema/commercial';
import type { DemoSeedContext } from '../context';
import { DEMO_PLANS } from '../data';

export async function seedPlans(ctx: DemoSeedContext): Promise<void> {
  const { tx } = ctx;
  let created = 0;
  for (const plan of DEMO_PLANS) {
    const ownerId = await ctx.userId(plan.versions[0].author);
    let [row] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.code, plan.code)).limit(1);
    if (!row) {
      [row] = await tx
        .insert(plans)
        .values({ code: plan.code, name: plan.name, description: plan.description, status: 'active', sortOrder: plan.sortOrder, createdBy: ownerId, updatedBy: ownerId })
        .returning({ id: plans.id });
    }
    for (const v of plan.versions) {
      const [existing] = await tx
        .select({ id: planVersions.id })
        .from(planVersions)
        .where(and(eq(planVersions.planId, row.id), eq(planVersions.versionNo, v.versionNo)))
        .limit(1);
      if (existing) continue;
      const authorId = await ctx.userId(v.author);
      const published = v.status !== 'draft';
      const startedAt = v.effectiveFrom ? new Date(`${v.effectiveFrom}T00:00:00+10:00`) : null;
      await tx.insert(planVersions).values({
        planId: row.id,
        versionNo: v.versionNo,
        status: v.status,
        name: plan.name,
        billingCycle: v.billingCycle,
        validityMonths: 12,
        userLimit: v.userLimit,
        includedUnits: 0,
        overageAllowed: true,
        billingTrigger: 'first_approved_export',
        priceCents: 0,
        pvRateCents: v.pvRateCents,
        batteryRateCents: v.batteryRateCents,
        enteredUnit: 'cents',
        creditUnitPriceCents: v.creditUnitPriceCents,
        eligibleJobTypes: v.eligibleJobTypes,
        effectiveFrom: v.effectiveFrom,
        effectiveTo: v.effectiveTo,
        changeNote: v.changeNote,
        createdBy: authorId,
        updatedBy: authorId,
        publishedBy: published ? authorId : null,
        publishedAt: published ? startedAt : null,
        activatedAt: v.status === 'active' || v.status === 'archived' ? startedAt : null,
        archivedAt: v.status === 'archived' && v.effectiveTo ? new Date(`${v.effectiveTo}T23:59:59+10:00`) : null,
      });
      created++;
    }
  }
  ctx.log(`  plans: ${DEMO_PLANS.length} (${created} new versions)`);
}

/** Plan version in force on a date (falls back to the active version). */
export async function planVersionOn(ctx: DemoSeedContext, planCode: string, date: string): Promise<{ planId: string; planVersionId: string | null; userLimit: number | null }> {
  const plan = DEMO_PLANS.find((p) => p.code === planCode);
  if (!plan) throw new Error(`Unknown demo plan ${planCode}`);
  const [row] = await ctx.tx.select({ id: plans.id }).from(plans).where(eq(plans.code, planCode)).limit(1);
  const versions = await ctx.tx.select().from(planVersions).where(eq(planVersions.planId, row.id));
  const live = versions.filter((v) => v.status !== 'draft' && v.status !== 'cancelled');
  const match =
    live.find((v) => v.effectiveFrom !== null && v.effectiveFrom <= date && (v.effectiveTo === null || v.effectiveTo >= date)) ?? live.find((v) => v.status === 'active') ?? null;
  return { planId: row.id, planVersionId: match?.id ?? null, userLimit: match?.userLimit ?? null };
}
