import { Injectable, Logger } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { billingEvents, creditPurchases, creditReservations, feeQuotes, payments, PAYMENT_FAILURE_CATEGORIES } from '../../database/schema';
import { LedgerService } from '../ledger/ledger.service';
import { aud } from './payment-labels';
import { stripeFailureCategory } from './providers/stripe.provider';

type PaymentRow = typeof payments.$inferSelect;
type FailureCategory = (typeof PAYMENT_FAILURE_CATEGORIES)[number];

export type VerificationSource = 'webhook' | 'provider_lookup' | 'manual_reconciliation';

export interface SuccessInput {
  verifiedVia: VerificationSource;
  providerPaymentId?: string | null;
  /** Provider time of the outcome; the transaction date of cash reports. */
  occurredAt?: Date | null;
}

/**
 * Outcome of applying a verified success:
 * - applied: the payment, its billing event or credit purchase and the ledger were settled;
 * - already: this payment was already settled (repeat delivery of the same outcome);
 * - duplicate: money was captured but the billing event or purchase was already paid by another
 *   payment, so it must be refunded (reconciliation "duplicate");
 * - orphaned: captured after the attempt closed and can no longer be applied as quoted: the billing event
 *   was cancelled or superseded, or (after a failure or expiry released them) the prepaid credits or
 *   included units the amount was reduced by are no longer available (reconciliation "late_success").
 *   An export is never marked paid with credits or included units it did not actually draw.
 */
export type SuccessOutcome = 'applied' | 'already' | 'duplicate' | 'orphaned';

export interface FailureInput {
  state: 'failed' | 'expired' | 'cancelled';
  providerKey: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  occurredAt?: Date | null;
}

export type FailureOutcome = 'applied' | 'out_of_order' | 'ignored';

/**
 * Hooks for modules that act on settlement in the same transaction (billing issues receipts and credit
 * notes, C23/C35). Register from onModuleInit: settlement.registerListener({ paymentSucceeded: ... }).
 */
export interface SettlementListener {
  /**
   * Runs before a verified success is applied (payment row locked). Return a reason to refuse applying it
   * (the capture is recorded and sent to reconciliation as "orphaned"), or null. Must not write.
   */
  canApplySuccess?(event: { paymentId: string; tx: Tx }): Promise<string | null>;
  paymentSucceeded?(event: { paymentId: string; tx: Tx }): Promise<void>;
  refundConfirmed?(event: { refundId: string; paymentId: string; tx: Tx }): Promise<void>;
  paymentFailed?(event: { paymentId: string; tx: Tx }): Promise<void>;
}

/** C36 failure category of a provider decline code. */
export function failureCategoryOf(providerKey: string | null, state: FailureInput['state'], code: string | null | undefined): FailureCategory {
  if (state === 'expired') return 'session_expired';
  if (state === 'cancelled') return 'cancelled_by_user';
  if (code && (PAYMENT_FAILURE_CATEGORIES as readonly string[]).includes(code)) return code as FailureCategory;
  return (providerKey === 'stripe' ? stripeFailureCategory(code ?? null) : 'processing_error') as FailureCategory;
}

/**
 * Applies verified provider outcomes (BRD p12 "Success": verify the payment, consume the reservation, mark
 * the billing event paid, post the ledger; "Failure or cancellation": release reserved credits). Only
 * called after a signed webhook, an authenticated provider look-up or a manual reconciliation. Always
 * runs inside the caller's system/platform transaction.
 */
@Injectable()
export class SettlementService {
  private readonly logger = new Logger(SettlementService.name);
  private readonly listeners: SettlementListener[] = [];

  constructor(
    private readonly db: DbService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  registerListener(listener: SettlementListener): void {
    this.listeners.push(listener);
  }

  /** Listeners for confirmed refunds (called by RefundsService). */
  async notifyRefundConfirmed(refundId: string, paymentId: string, tx: Tx): Promise<void> {
    for (const l of this.listeners) if (l.refundConfirmed) await l.refundConfirmed({ refundId, paymentId, tx });
  }

  async lockPayment(tx: Tx, paymentId: string): Promise<PaymentRow | null> {
    const [row] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update');
    return row ?? null;
  }

  async applySuccess(paymentId: string, input: SuccessInput): Promise<SuccessOutcome> {
    return this.db.tx(async (tx) => {
      const payment = await this.lockPayment(tx, paymentId);
      if (!payment) throw new Error(`Payment ${paymentId} not found`);
      if (['succeeded', 'refunded', 'partially_refunded'].includes(payment.status)) return 'already';
      const occurredAt = input.occurredAt ?? new Date();
      const now = new Date();

      let outcome: SuccessOutcome = 'applied';
      if (payment.purpose === 'export_fee' && payment.billingEventId) {
        const [event] = await tx.select().from(billingEvents).where(eq(billingEvents.id, payment.billingEventId)).for('update');
        if (['paid', 'covered', 'refunded', 'partially_refunded'].includes(event.status) && event.paidPaymentId !== payment.id) outcome = 'duplicate';
        else if (['cancelled', 'superseded'].includes(event.status)) outcome = 'orphaned';
      } else if (payment.purpose === 'credit_purchase' && payment.creditPurchaseId) {
        const [purchase] = await tx.select().from(creditPurchases).where(eq(creditPurchases.id, payment.creditPurchaseId)).for('update');
        if (purchase.status === 'paid') outcome = 'duplicate';
      }
      let unappliedReason: string | null = null;
      if (outcome === 'applied') {
        for (const l of this.listeners) {
          if (!unappliedReason && l.canApplySuccess) unappliedReason = await l.canApplySuccess({ paymentId: payment.id, tx });
        }
        // A failure or expiry before this success released the credits the charge was reduced by: hold them
        // again (the ledger never goes negative) or leave the capture unapplied for reconciliation.
        if (!unappliedReason && payment.purpose === 'export_fee' && payment.creditsAppliedUnits > 0 && !(await this.ensureCreditsHeld(tx, payment))) {
          unappliedReason = `the ${payment.creditsAppliedUnits.toLocaleString('en-AU')} prepaid credits it was reduced by are no longer available`;
        }
        if (unappliedReason) outcome = 'orphaned';
      }

      // The money was captured whatever happens next: record it (the original record is retained, BRD p12).
      await tx
        .update(payments)
        .set({
          status: 'succeeded',
          verifiedVia: input.verifiedVia,
          confirmedAt: occurredAt,
          providerPaymentId: payment.providerPaymentId ?? input.providerPaymentId ?? null,
          providerRespondedAt: now,
          lastProviderEventAt: occurredAt,
          updatedAt: now,
          rowVersion: sql`${payments.rowVersion} + 1`,
        })
        .where(eq(payments.id, payment.id));

      if (outcome === 'applied') {
        if (payment.purpose === 'export_fee') await this.settleExport(tx, payment, occurredAt);
        else await this.settlePurchase(tx, payment, occurredAt);
        for (const l of this.listeners) if (l.paymentSucceeded) await l.paymentSucceeded({ paymentId: payment.id, tx });
      } else {
        // Still release any hold this attempt had, so credits are never stuck (BRD p12).
        await this.releaseHolds(tx, payment.id, 'manual');
      }

      await this.audit.record(
        {
          action: outcome === 'applied' ? 'payments.payment_succeeded' : 'payments.payment_captured_unapplied',
          entityType: 'payment',
          entityId: payment.id,
          companyId: payment.companyId,
          jobId: payment.jobId,
          summary:
            outcome === 'applied'
              ? `${payment.reference} paid: ${aud(payment.amountCents)} for ${payment.units.toLocaleString('en-AU')} units (verified by ${input.verifiedVia.replace('_', ' ')}).`
              : `${payment.reference} was captured (${aud(payment.amountCents)}) but ${outcome === 'duplicate' ? 'the charge was already paid' : (unappliedReason ?? 'the billing event was closed')}; sent to reconciliation.`,
          before: { status: payment.status },
          after: { status: 'succeeded', verifiedVia: input.verifiedVia, outcome, ...(unappliedReason ? { reason: unappliedReason } : {}) },
          actorType: input.verifiedVia === 'manual_reconciliation' ? undefined : 'provider',
          actorLabel: input.verifiedVia === 'manual_reconciliation' ? undefined : 'Payment service',
        },
        tx,
      );
      return outcome;
    });
  }

  async applyFailure(paymentId: string, input: FailureInput): Promise<FailureOutcome> {
    return this.db.tx(async (tx) => {
      const payment = await this.lockPayment(tx, paymentId);
      if (!payment) throw new Error(`Payment ${paymentId} not found`);
      if (!['created', 'pending'].includes(payment.status)) {
        return ['succeeded', 'refunded', 'partially_refunded'].includes(payment.status) ? 'out_of_order' : 'ignored';
      }
      if (input.occurredAt && payment.lastProviderEventAt && input.occurredAt < payment.lastProviderEventAt) return 'out_of_order';
      const now = new Date();
      const category = failureCategoryOf(input.providerKey, input.state, input.failureCode);
      await tx
        .update(payments)
        .set({
          status: input.state,
          failureCategory: category,
          failureCode: input.failureCode?.slice(0, 80) ?? null,
          failureMessage: input.failureMessage?.slice(0, 300) ?? null,
          failedAt: input.state === 'failed' ? now : payment.failedAt,
          expiredAt: input.state === 'expired' ? now : payment.expiredAt,
          cancelledAt: input.state === 'cancelled' ? now : payment.cancelledAt,
          providerRespondedAt: now,
          lastProviderEventAt: input.occurredAt ?? now,
          updatedAt: now,
          rowVersion: sql`${payments.rowVersion} + 1`,
        })
        .where(eq(payments.id, payment.id));
      await this.releaseHolds(tx, payment.id, input.state === 'failed' ? 'checkout_failed' : input.state === 'expired' ? 'checkout_expired' : 'checkout_cancelled');
      if (payment.purpose === 'export_fee' && payment.billingEventId && input.state === 'failed') {
        await tx
          .update(billingEvents)
          .set({ status: 'failed', failedAt: now, updatedAt: now, rowVersion: sql`${billingEvents.rowVersion} + 1` })
          .where(and(eq(billingEvents.id, payment.billingEventId), sql`${billingEvents.status} in ('quoted', 'reserved', 'pending_payment')`));
      }
      if (payment.purpose === 'credit_purchase' && payment.creditPurchaseId) {
        const stamp = input.state === 'failed' ? { failedAt: now } : input.state === 'expired' ? { expiredAt: now } : { cancelledAt: now };
        await tx
          .update(creditPurchases)
          .set({ status: input.state, ...stamp, updatedAt: now, rowVersion: sql`${creditPurchases.rowVersion} + 1` })
          .where(and(eq(creditPurchases.id, payment.creditPurchaseId), eq(creditPurchases.status, 'pending')));
      }
      for (const l of this.listeners) if (l.paymentFailed) await l.paymentFailed({ paymentId: payment.id, tx });
      await this.audit.record(
        {
          action: 'payments.payment_failed',
          entityType: 'payment',
          entityId: payment.id,
          companyId: payment.companyId,
          jobId: payment.jobId,
          summary: `${payment.reference} ${input.state === 'failed' ? 'failed' : input.state === 'expired' ? 'expired' : 'was cancelled'}${input.failureMessage ? `: ${input.failureMessage.slice(0, 120)}` : ''}.`,
          before: { status: payment.status },
          after: { status: input.state, failureCategory: category },
          actorType: 'provider',
          actorLabel: 'Payment service',
        },
        tx,
      );
      return 'applied';
    });
  }

  // ------------------------------------------------------------------ helpers

  /**
   * True when the payment's credits are (or could be again) held for it. A held reservation of this
   * payment is used as is; another attempt's hold on the same event, or too few available credits, means
   * the credits cannot be applied.
   */
  private async ensureCreditsHeld(tx: Tx, payment: PaymentRow): Promise<boolean> {
    const holds = await tx
      .select({ id: creditReservations.id, paymentId: creditReservations.paymentId })
      .from(creditReservations)
      .where(and(eq(creditReservations.billingEventId, payment.billingEventId!), eq(creditReservations.status, 'held')));
    if (holds.some((h) => h.paymentId === payment.id)) return true;
    if (holds.length > 0) return false;
    const balance = await this.ledger.balance(payment.companyId);
    if (balance.availableUnits < payment.creditsAppliedUnits) return false;
    await this.ledger.reserve({
      companyId: payment.companyId,
      billingEventId: payment.billingEventId!,
      units: payment.creditsAppliedUnits,
      quoteId: payment.quoteId,
      paymentId: payment.id,
      jobId: payment.jobId,
      createdBy: null,
    });
    return true;
  }

  private async settleExport(tx: Tx, payment: PaymentRow, paidAt: Date): Promise<void> {
    const [held] = await tx
      .select({ id: creditReservations.id })
      .from(creditReservations)
      .where(and(eq(creditReservations.paymentId, payment.id), eq(creditReservations.status, 'held')))
      .limit(1);
    if (held) await this.ledger.consume(held.id, { paymentId: payment.id, jobId: payment.jobId });
    const [event] = await tx.select().from(billingEvents).where(eq(billingEvents.id, payment.billingEventId!));
    const [quote] = payment.quoteId ? await tx.select().from(feeQuotes).where(eq(feeQuotes.id, payment.quoteId)) : [];
    const room = Math.max(0, event.totalUnits - event.includedUnitsApplied);
    const paidUnits = Math.min(payment.units, room);
    const creditsApplied = Math.min(payment.creditsAppliedUnits, paidUnits);
    await tx
      .update(billingEvents)
      .set({
        status: 'paid',
        settlement: creditsApplied > 0 ? 'mixed' : 'gateway',
        paidUnits,
        creditsAppliedUnits: creditsApplied,
        feeCents: quote?.feeCents ?? payment.amountCents,
        planVersionId: payment.planVersionId ?? event.planVersionId,
        paidPaymentId: payment.id,
        paidAt,
        updatedAt: new Date(),
        rowVersion: sql`${billingEvents.rowVersion} + 1`,
      })
      .where(eq(billingEvents.id, event.id));
    if (quote && quote.status === 'active') {
      await tx.update(feeQuotes).set({ status: 'accepted', acceptedAt: paidAt }).where(eq(feeQuotes.id, quote.id));
    }
    const cardUnits = paidUnits - creditsApplied;
    if (cardUnits > 0) {
      // Statement-only row for card-settled units (no balance change); refunds post their reversal against it.
      await this.ledger.post({
        companyId: payment.companyId,
        entryType: 'paid_usage',
        units: cardUnits,
        deltas: { availableDelta: 0, reservedDelta: 0, usedDelta: 0 },
        amountCents: payment.amountCents,
        planVersionId: payment.planVersionId,
        jobId: payment.jobId,
        billingEventId: event.id,
        paymentId: payment.id,
        idempotencyKey: `payment:${payment.id}:paid_usage`,
        description: `Paid export ${payment.reference}`,
        createdBy: null,
      });
    }
  }

  private async settlePurchase(tx: Tx, payment: PaymentRow, paidAt: Date): Promise<void> {
    const [purchase] = await tx.select().from(creditPurchases).where(eq(creditPurchases.id, payment.creditPurchaseId!));
    const posted = await this.ledger.credit({
      companyId: payment.companyId,
      entryType: 'purchase',
      units: purchase.units,
      amountCents: payment.amountCents,
      planVersionId: purchase.planVersionId,
      creditPurchaseId: purchase.id,
      paymentId: payment.id,
      idempotencyKey: `credit_purchase:${purchase.id}:paid`,
      description: `Credit purchase ${purchase.number}`,
      createdBy: null,
    });
    await tx
      .update(creditPurchases)
      .set({
        status: 'paid',
        paidAt,
        unitsRemaining: purchase.units,
        openingBalance: posted.balance.availableUnits - purchase.units,
        closingBalance: posted.balance.availableUnits,
        updatedAt: new Date(),
        rowVersion: sql`${creditPurchases.rowVersion} + 1`,
      })
      .where(eq(creditPurchases.id, purchase.id));
  }

  private async releaseHolds(tx: Tx, paymentId: string, reason: 'checkout_failed' | 'checkout_expired' | 'checkout_cancelled' | 'manual'): Promise<void> {
    const held = await tx
      .select({ id: creditReservations.id })
      .from(creditReservations)
      .where(and(eq(creditReservations.paymentId, paymentId), eq(creditReservations.status, 'held')));
    for (const h of held) {
      try {
        await this.ledger.release(h.id, reason, null);
      } catch (error) {
        this.logger.warn(`Could not release reservation ${h.id}: ${(error as Error).message}`);
        throw error;
      }
    }
  }
}
