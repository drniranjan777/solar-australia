/**
 * Fixtures for the platform-companies and support-access suites: plans with an effective version,
 * company subscriptions and small read helpers over company_status_history.
 */
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { rowsOf } from '../../src/database/rows';
import { companies, companySubscriptions, planVersions, plans } from '../../src/database/schema';
import type { TestApp } from './test-app';

export interface TestPlan {
  planId: string;
  versionId: string;
  name: string;
  userLimit: number | null;
}

let seq = 0;

/** An active plan with one active version effective from 2020-01-01 (open-ended). */
export async function createTestPlan(t: TestApp, options: { name?: string; userLimit?: number; pvRateCents?: number; batteryRateCents?: number } = {}): Promise<TestPlan> {
  seq += 1;
  const planId = randomUUID();
  const versionId = randomUUID();
  const name = options.name ?? `Plan ${Date.now().toString(36)}${seq}`;
  const userLimit = options.userLimit ?? 25;
  await t.db.systemTx(async (tx) => {
    await tx.insert(plans).values({ id: planId, code: `P${Date.now().toString(36).toUpperCase()}${seq}`, name, status: 'active', sortOrder: seq });
    await tx.insert(planVersions).values({
      id: versionId,
      planId,
      versionNo: 1,
      status: 'active',
      name,
      billingCycle: 'annual',
      validityMonths: 12,
      userLimit,
      includedUnits: 0,
      billingTrigger: 'first_approved_export',
      pvRateCents: options.pvRateCents ?? 70,
      batteryRateCents: options.batteryRateCents ?? 50,
      effectiveFrom: '2020-01-01',
      effectiveTo: null,
      changeNote: 'Test plan version',
      activatedAt: new Date('2020-01-01T00:00:00Z'),
    });
  });
  return { planId, versionId, name, userLimit };
}

/** Gives a company an active subscription and period (companies.startsOn/endsOn). */
export async function subscribe(t: TestApp, companyId: string, plan: TestPlan, period: { startsOn: string; endsOn: string }): Promise<void> {
  await t.db.systemTx(async (tx) => {
    await tx.insert(companySubscriptions).values({
      companyId,
      planId: plan.planId,
      planVersionId: plan.versionId,
      status: period.endsOn < new Date().toISOString().slice(0, 10) ? 'expired' : 'active',
      startsOn: period.startsOn,
      endsOn: period.endsOn,
      seatLimit: plan.userLimit,
      changeReasonCode: 'new_company',
    });
    await tx.update(companies).set({ startsOn: period.startsOn, endsOn: period.endsOn }).where(eq(companies.id, companyId));
  });
}

export async function statusHistory(t: TestApp, companyId: string): Promise<Array<{ from_status: string | null; to_status: string; reason_code: string | null; reason: string; internal_note: string | null }>> {
  return t.db.systemTx(async (tx) =>
    rowsOf(await tx.execute(sql`select from_status, to_status, reason_code, reason, internal_note from company_status_history where company_id = ${companyId} order by created_at, effective_at`)),
  );
}

export async function companyRow(t: TestApp, companyId: string): Promise<typeof companies.$inferSelect> {
  const [row] = await t.db.systemTx((tx) => tx.select().from(companies).where(eq(companies.id, companyId)));
  return row;
}

/** ISO date offset from today (UTC calendar; tests keep a margin of several days). */
export function isoDaysFromToday(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** A valid ABN with the ATO checksum, built from a running number. */
export function testAbn(n: number): string {
  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const body = String(100000000 + ((n * 7919 + attempt) % 899999999)).padStart(9, '0');
    for (let lead = 10; lead <= 99; lead += 1) {
      const digits = `${lead}${body}`.split('').map(Number);
      digits[0] -= 1;
      if (digits.reduce((s, d, i) => s + d * weights[i], 0) % 89 === 0) return `${lead}${body}`;
    }
  }
  throw new Error('Could not build a test ABN');
}
