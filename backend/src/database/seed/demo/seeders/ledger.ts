/**
 * Prepaid credit balances, a few ledger entries and the two credit adjustments of S14/S14-A/S25
 * (CS-1799 approved by Rory Bell, CS-1834 awaiting his review). Ledger entries are append-only; each is
 * posted once (idempotency key "demo:<reference>") and moves the balance row in the same transaction.
 * Bayline Solar ends with 80 available credits (60 opening + 20 from CS-1799), as in C21/C22.
 */
import { and, eq } from 'drizzle-orm';
import { companyCreditBalances, creditAdjustments, creditLedgerEntries } from '../../../schema/commercial';
import type { DemoSeedContext } from '../context';
import { DEMO_COMPANIES, DEMO_CREDIT_ADJUSTMENTS, DEMO_LEDGER_ENTRIES } from '../data';

export async function seedLedger(ctx: DemoSeedContext): Promise<void> {
  const { tx } = ctx;
  for (const c of DEMO_COMPANIES) {
    const companyId = await ctx.companyId(c.code);
    await tx.insert(companyCreditBalances).values({ companyId }).onConflictDoNothing({ target: companyCreditBalances.companyId });
  }

  for (const a of DEMO_CREDIT_ADJUSTMENTS) {
    const [existing] = await tx.select({ id: creditAdjustments.id }).from(creditAdjustments).where(eq(creditAdjustments.reference, a.reference)).limit(1);
    if (existing) continue;
    await tx.insert(creditAdjustments).values({
      reference: a.reference,
      companyId: await ctx.companyId(a.companyCode),
      units: a.units,
      reasonCode: a.reasonCode,
      reason: a.reason,
      status: 'pending',
      requestedBy: await ctx.userId(a.requestedBy),
      requestedAt: new Date(a.requestedAt),
      secondReviewerId: await ctx.userId(a.secondReviewer),
    });
  }

  let posted = 0;
  for (const e of DEMO_LEDGER_ENTRIES) {
    const companyId = await ctx.companyId(e.companyCode);
    const idempotencyKey = `demo:${e.reference}`;
    const [existing] = await tx
      .select({ id: creditLedgerEntries.id })
      .from(creditLedgerEntries)
      .where(and(eq(creditLedgerEntries.companyId, companyId), eq(creditLedgerEntries.idempotencyKey, idempotencyKey)))
      .limit(1);
    if (existing) continue;
    const [balance] = await tx.select().from(companyCreditBalances).where(eq(companyCreditBalances.companyId, companyId));
    const availableAfter = balance.availableUnits + e.units;
    const adjustment = e.adjustmentReference
      ? (await tx.select().from(creditAdjustments).where(eq(creditAdjustments.reference, e.adjustmentReference)).limit(1))[0]
      : undefined;
    const createdBy = await ctx.userId(e.createdBy);
    const approvedBy = e.approvedBy ? await ctx.userId(e.approvedBy) : null;
    const [entry] = await tx
      .insert(creditLedgerEntries)
      .values({
        reference: e.reference,
        companyId,
        entryType: e.entryType,
        units: e.units,
        availableDelta: e.units,
        availableAfter,
        reservedAfter: balance.reservedUnits,
        adjustmentId: adjustment?.id ?? null,
        idempotencyKey,
        description: e.description,
        reason: e.reason ?? null,
        createdBy,
        approvedBy,
        createdAt: new Date(e.createdAt),
      })
      .returning({ id: creditLedgerEntries.id });
    await tx
      .update(companyCreditBalances)
      .set({ availableUnits: availableAfter, rowVersion: balance.rowVersion + 1 })
      .where(eq(companyCreditBalances.companyId, companyId));
    if (adjustment && adjustment.status === 'pending') {
      const decision = DEMO_CREDIT_ADJUSTMENTS.find((a) => a.reference === adjustment.reference)?.decision;
      await tx
        .update(creditAdjustments)
        .set({
          status: 'approved',
          decidedBy: adjustment.secondReviewerId,
          decidedAt: decision ? new Date(decision.at) : new Date(e.createdAt),
          decisionNote: decision?.note ?? null,
          availableBefore: balance.availableUnits,
          availableAfter,
          ledgerEntryId: entry.id,
        })
        .where(eq(creditAdjustments.id, adjustment.id));
    }
    posted++;
  }
  ctx.log(`  credit ledger: ${DEMO_LEDGER_ENTRIES.length} entries (${posted} posted), ${DEMO_CREDIT_ADJUSTMENTS.length} adjustments`);
}
