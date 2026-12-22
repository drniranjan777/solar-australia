/**
 * Fixtures for the company-settings suite (C28, UI-14, BRD-p18-06): subscriptions, integration
 * health rows, partners, images and direct reads of the rows the API writes.
 */
import { and, eq } from 'drizzle-orm';
import { companies, companyPartners, integrationSettings, notificationPolicies, type IntegrationKind } from '../../src/database/schema';
import { createTestPlan, subscribe } from './platform-companies';
import type { TestApp } from './test-app';

/** A minimal valid PNG (1×1, transparent). */
export const PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex',
);

/** Bytes that are not an image (a GIF header is refused: PNG or JPEG only). */
export const NOT_AN_IMAGE = Buffer.from('GIF89a-not-allowed');

export async function companyRow(t: TestApp, companyId: string): Promise<typeof companies.$inferSelect> {
  const [row] = await t.db.systemTx((tx) => tx.select().from(companies).where(eq(companies.id, companyId)));
  return row;
}

export async function policyRow(t: TestApp, companyId: string, eventKey: string): Promise<typeof notificationPolicies.$inferSelect | undefined> {
  const [row] = await t.db.systemTx((tx) =>
    tx.select().from(notificationPolicies).where(and(eq(notificationPolicies.companyId, companyId), eq(notificationPolicies.eventKey, eventKey))),
  );
  return row;
}

export async function partnerRows(t: TestApp, companyId: string): Promise<Array<typeof companyPartners.$inferSelect>> {
  return t.db.systemTx((tx) => tx.select().from(companyPartners).where(eq(companyPartners.companyId, companyId)));
}

/** An active plan and subscription for the company (C28 "Subscription"); reuses the platform fixtures. */
export async function giveSubscription(t: TestApp, companyId: string, input: { planName: string; pvRateCents: number; batteryRateCents?: number; endsOn: string }): Promise<void> {
  const plan = await createTestPlan(t, { name: input.planName, pvRateCents: input.pvRateCents, batteryRateCents: input.batteryRateCents ?? input.pvRateCents });
  await subscribe(t, companyId, plan, { startsOn: '2026-01-01', endsOn: input.endsOn });
}

/** The active environment of an integration with the given health (UI-14 rows). */
export async function setIntegration(
  t: TestApp,
  kind: IntegrationKind,
  input: { status: 'not_configured' | 'untested' | 'connected' | 'error' | 'disabled'; health: 'unknown' | 'healthy' | 'degraded' | 'outage'; checkedAt?: Date },
): Promise<void> {
  await t.db.systemTx(async (tx) => {
    await tx.delete(integrationSettings).where(eq(integrationSettings.kind, kind));
    await tx.insert(integrationSettings).values({
      kind,
      mode: 'sandbox',
      provider: 'sandbox',
      enabled: true,
      isActive: true,
      status: input.status,
      healthStatus: input.health,
      lastCheckAt: input.checkedAt ?? new Date(),
    });
  });
}
