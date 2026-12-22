/*
 * Demo billing for Bayline Solar (AU-042), so C21 shows a credit purchase, its receipt and the billing
 * settings a charge needs:
 *
 * - Demo-environment billing configuration (platform settings): the invoice issuer and a tax policy.
 *   Tax policy is an open Finance decision (DEVELOPMENT_PROGRESS D2); the demo uses GST exclusive at
 *   10% (1000 bp) only so the checkout and receipts can be exercised. Production keeps the reference
 *   defaults ("to be confirmed", no issuer) until Finance configures S21, which blocks charging.
 *   Settings already changed from their defaults are left alone.
 * - One paid credit purchase (CR-###, 100 credits at the Growth plan credit price) with its verified
 *   sandbox payment and ledger "purchase" entry, posted the way SettlementService.settlePurchase does.
 *   The receipt itself (INV-### and its PDF) is issued by the billing worker from the outbox
 *   (billing.invoice.issue), exactly as after a webhook, the first time the API runs its workers.
 *
 * Idempotent: the purchase is identified by its idempotency key.
 */
import { and, eq, sql } from 'drizzle-orm';
import { firstRow, rowsOf } from '../../../database/rows';
import { companyCreditBalances, companySubscriptions, creditLedgerEntries, creditPurchases, outboxEvents, payments, planVersions, platformSettings } from '../../../database/schema';
import type { DemoSeedContext, DemoSeeder } from '../../../database/seed/demo';
import { syntheticAbn } from '../../../database/seed/demo/data';
import { TRANSACTION_COUNTER, TRANSACTION_PREFIX } from '../../payments/references';
import { INVOICE_ISSUE_TOPIC } from '../billing-events.service';

const COMPANY = 'AU-042';
const NINA = 'nina@example.test';
const PURCHASE_KEY = 'demo-credit-purchase:bayline:1';
const UNITS = 100;
const PAID_AT = new Date('2026-12-10T10:42:00+11:00');

/** Demo-only issuer details: a fictitious name and a checksum-valid synthetic ABN. */
export const DEMO_INVOICE_ISSUER = {
  name: 'Solara Platform (demo)',
  abn: syntheticAbn('042'),
  address: 'Level 1, 100 Example Street, Melbourne VIC 3000',
  email: 'billing@example.test',
  phone: '+61 3 9000 0000',
  footer: 'Demo environment: illustrative receipt, not a tax invoice.',
};

const DEMO_SETTINGS: Array<{ key: string; value: unknown; unlessNot: unknown }> = [
  { key: 'billing.invoiceIssuer', value: DEMO_INVOICE_ISSUER, unlessNot: null },
  { key: 'billing.taxPolicy', value: 'gst_exclusive', unlessNot: 'to_be_confirmed' },
  { key: 'billing.taxPolicyEffectiveFrom', value: '2026-07-01', unlessNot: null },
  { key: 'billing.taxRateBp', value: 1000, unlessNot: null },
];

async function next(ctx: DemoSeedContext, name: string, prefix: string, pad: number, start: number): Promise<string> {
  const row = rowsOf<{ value: number | string }>(await ctx.tx.execute(sql`select next_reference(${name}, ${prefix}, ${start}::integer) as value`))[0];
  return `${prefix}-${String(Number(row.value)).padStart(pad, '0')}`;
}

export async function seedDemoBillingSettings(ctx: DemoSeedContext): Promise<void> {
  const { tx } = ctx;
  const ava = await ctx.userId('ava@example.test');
  let changed = 0;
  for (const s of DEMO_SETTINGS) {
    const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, s.key));
    if (!row || JSON.stringify(row.value) !== JSON.stringify(s.unlessNot)) continue;
    await tx.update(platformSettings).set({ value: s.value, updatedBy: ava, updatedAt: new Date() }).where(eq(platformSettings.key, s.key));
    changed++;
  }
  ctx.log(`  billing settings (demo issuer and tax): ${changed} set`);
}

export async function seedDemoCreditPurchase(ctx: DemoSeedContext): Promise<void> {
  const { tx } = ctx;
  const companyId = await ctx.companyId(COMPANY);
  const ninaId = await ctx.userId(NINA);
  const [existing] = await tx.select({ id: payments.id }).from(payments).where(and(eq(payments.companyId, companyId), eq(payments.idempotencyKey, PURCHASE_KEY))).limit(1);
  if (existing) {
    ctx.log('  credit purchase: 1 (0 new)');
    return;
  }
  const [sub] = await tx
    .select()
    .from(companySubscriptions)
    .where(and(eq(companySubscriptions.companyId, companyId), eq(companySubscriptions.status, 'active')))
    .orderBy(sql`${companySubscriptions.startsOn} desc`)
    .limit(1);
  if (!sub) throw new Error('Demo billing: Bayline Solar has no active subscription (run demo.companies first).');
  const [version] = await tx.select().from(planVersions).where(and(eq(planVersions.planId, sub.planId), eq(planVersions.status, 'active'))).limit(1);
  if (!version?.creditUnitPriceCents) {
    ctx.log('  credit purchase: skipped (the plan has no credit price)');
    return;
  }
  const taxRateBp = 1000;
  const amountCents = UNITS * version.creditUnitPriceCents;
  const taxCents = Math.round((amountCents * taxRateBp) / 10000);
  const [balance] = await tx.select().from(companyCreditBalances).where(eq(companyCreditBalances.companyId, companyId));
  const opening = balance?.availableUnits ?? 0;
  const closing = opening + UNITS;

  const number = await next(ctx, 'credit_purchase', 'CR', 3, 100);
  const [purchase] = await tx
    .insert(creditPurchases)
    .values({
      number,
      companyId,
      planVersionId: version.id,
      subscriptionId: sub.id,
      units: UNITS,
      unitPriceCents: version.creditUnitPriceCents,
      amountCents,
      taxPolicy: 'gst_exclusive',
      taxRateBp,
      taxCents,
      totalCents: amountCents + taxCents,
      status: 'paid',
      openingBalance: opening,
      closingBalance: closing,
      unitsRemaining: UNITS,
      paidAt: PAID_AT,
      createdBy: ninaId,
      createdAt: new Date(PAID_AT.getTime() - 3 * 60_000),
      updatedAt: PAID_AT,
    })
    .returning();
  const reference = await next(ctx, TRANSACTION_COUNTER, TRANSACTION_PREFIX, 4, 1000);
  const [payment] = await tx
    .insert(payments)
    .values({
      reference,
      companyId,
      purpose: 'credit_purchase',
      creditPurchaseId: purchase.id,
      planVersionId: version.id,
      method: 'hosted',
      units: UNITS,
      provider: 'sandbox',
      mode: 'sandbox',
      providerSessionId: `demo_cs_${purchase.id.slice(0, 8)}`,
      providerPaymentId: `demo_pi_${purchase.id.slice(0, 8)}`,
      providerRespondedAt: PAID_AT,
      lastProviderEventAt: PAID_AT,
      amountCents: amountCents + taxCents,
      status: 'succeeded',
      verifiedVia: 'webhook',
      confirmedAt: PAID_AT,
      billingName: 'Bayline Solar Pty Ltd',
      receiptEmail: NINA,
      idempotencyKey: PURCHASE_KEY,
      createdBy: ninaId,
      createdAt: new Date(PAID_AT.getTime() - 3 * 60_000),
      updatedAt: PAID_AT,
    })
    .returning();
  const ledgerRef = await next(ctx, 'credit_ledger_entry', 'LE', 6, 1);
  await tx.insert(creditLedgerEntries).values({
    reference: ledgerRef,
    companyId,
    entryType: 'purchase',
    units: UNITS,
    availableDelta: UNITS,
    availableAfter: closing,
    reservedAfter: balance?.reservedUnits ?? 0,
    amountCents: payment.amountCents,
    planVersionId: version.id,
    subscriptionId: sub.id,
    paymentId: payment.id,
    creditPurchaseId: purchase.id,
    idempotencyKey: `credit_purchase:${purchase.id}:paid`,
    description: `Credit purchase ${number}`,
    createdAt: PAID_AT,
  });
  await tx
    .update(companyCreditBalances)
    .set({ availableUnits: closing, rowVersion: (balance?.rowVersion ?? 0) + 1 })
    .where(eq(companyCreditBalances.companyId, companyId));
  // The receipt (INV-### + PDF) is issued by the billing worker, as after a verified webhook.
  await tx.insert(outboxEvents).values({ topic: INVOICE_ISSUE_TOPIC, payload: { paymentId: payment.id }, companyId, dedupeKey: `invoice:payment:${payment.id}`, maxAttempts: 12, availableAt: new Date() }).onConflictDoNothing();
  const queued = firstRow<{ n: number }>(await tx.execute(sql`select count(*)::int as n from outbox_events where topic = ${INVOICE_ISSUE_TOPIC}`));
  ctx.log(`  credit purchase: ${number} (${UNITS} credits, ${reference}); receipts queued: ${queued?.n ?? 0}`);
}

export const demoSeeders: DemoSeeder[] = [
  { name: 'demo.billing.settings', order: 1090, run: seedDemoBillingSettings },
  { name: 'demo.billing.credit-purchase', order: 1100, run: seedDemoCreditPurchase },
];
