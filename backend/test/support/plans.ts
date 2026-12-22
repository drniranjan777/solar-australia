/**
 * Plan helpers for e2e suites: feature flags, plans with a published version and company subscriptions,
 * inserted in system scope (the plans API itself is exercised by test/plans.e2e-spec.ts).
 */
import { randomUUID } from 'node:crypto';
import { localIsoDate } from '../../src/common/utils/dates';
import { companySubscriptions, featureFlags, planVersions, plans } from '../../src/database/schema';
import type { TestApp } from './test-app';

/** Today in the platform time zone (the seeded default, Australia/Melbourne). */
export function platformToday(now = new Date()): string {
  return localIsoDate(now, 'Australia/Melbourne');
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * 86_400_000).toISOString().slice(0, 10);
}

export async function seedFeatureFlags(t: TestApp, codes: string[]): Promise<void> {
  await t.db.systemTx((tx) =>
    tx
      .insert(featureFlags)
      .values(codes.map((code, i) => ({ code, label: `Flag ${code}`, sortOrder: i })))
      .onConflictDoNothing({ target: featureFlags.code }),
  );
}

export interface TestPlan {
  planId: string;
  versionId: string;
  name: string;
}

/** A plan with an active version (rates in cents) that started `startedDaysAgo` days ago. */
export async function createActivePlan(
  t: TestApp,
  options: { name?: string; pvRateCents?: number; batteryRateCents?: number; userLimit?: number; startedDaysAgo?: number } = {},
): Promise<TestPlan> {
  const planId = randomUUID();
  const versionId = randomUUID();
  const name = options.name ?? `Plan ${planId.slice(0, 8)}`;
  const from = addDays(platformToday(), -(options.startedDaysAgo ?? 30));
  await t.db.systemTx(async (tx) => {
    await tx.insert(plans).values({ id: planId, code: `p_${planId.slice(0, 8)}`, name, status: 'active', sortOrder: 500 });
    await tx.insert(planVersions).values({
      id: versionId,
      planId,
      versionNo: 1,
      status: 'active',
      name,
      userLimit: options.userLimit ?? 25,
      pvRateCents: options.pvRateCents ?? 40,
      batteryRateCents: options.batteryRateCents ?? 40,
      effectiveFrom: from,
      changeNote: 'Test pricing.',
      publishedAt: new Date(),
      activatedAt: new Date(),
    });
  });
  return { planId, versionId, name };
}

/** An active subscription of a company on a plan. */
export async function subscribe(t: TestApp, companyId: string, plan: TestPlan, options: { startsOn?: string; endsOn?: string; seatLimit?: number | null } = {}): Promise<string> {
  const id = randomUUID();
  const today = platformToday();
  await t.db.systemTx((tx) =>
    tx.insert(companySubscriptions).values({
      id,
      companyId,
      planId: plan.planId,
      planVersionId: plan.versionId,
      status: 'active',
      startsOn: options.startsOn ?? addDays(today, -30),
      endsOn: options.endsOn ?? addDays(today, 335),
      seatLimit: options.seatLimit ?? null,
      changeReasonCode: 'new_company',
    }),
  );
  return id;
}
