import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { AppError, NotFoundError } from '../../common/errors/app-errors';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow } from '../../database/rows';
import { billingEvents, creditPurchases, feeQuotes, invoices, payments } from '../../database/schema';
import { LedgerService } from '../ledger/ledger.service';
import { CheckoutService } from '../payments/checkout.service';
import { readSetting } from '../plans/plan-settings';
import { toQuoteView } from './billing-events.service';
import { loadJob, planContext } from './billing-context';
import type { PaymentStatusView } from './dto/billing.response';
import { deliveryOf } from './invoices.service';

/**
 * C23 / C36 / C47 / C49 payment status (one route, rendered by purpose and status). The status shown is
 * the stored one, changed only by a signed webhook or an authenticated provider look-up (refresh), never
 * by the browser return.
 */
@Injectable()
export class PaymentStatusService {
  constructor(
    private readonly db: DbService,
    private readonly ledger: LedgerService,
    private readonly checkout: CheckoutService,
  ) {}

  async view(actor: Actor, paymentId: string): Promise<PaymentStatusView> {
    return this.db.tx((tx) => this.build(tx, actor.companyId!, paymentId));
  }

  /** C47 "Check status": authenticated provider look-up, at most once per billing.paymentLookupCooldownSeconds. */
  async refresh(actor: Actor, paymentId: string): Promise<PaymentStatusView> {
    const companyId = actor.companyId!;
    const payment = await this.db.tx(async (tx) => {
      const [row] = await tx.select().from(payments).where(and(eq(payments.id, paymentId), eq(payments.companyId, companyId)));
      if (!row) throw new NotFoundError('payment', 'Payment not found.');
      return row;
    });
    if (['created', 'pending'].includes(payment.status) && payment.provider && (payment.providerSessionId || payment.providerPaymentId)) {
      try {
        // Gateway credentials and settlement live in system scope; the company only learns the outcome.
        await this.db.systemTx(() => this.checkout.verify(payment.id, { enforceCooldown: true }));
      } catch (error) {
        // A payment that moved on meanwhile is simply shown as it is now.
        if (!(error instanceof AppError && error.code === 'PAYMENT_NOT_PENDING')) throw error;
      }
    }
    return this.view(actor, paymentId);
  }

  private async build(tx: Tx, companyId: string, paymentId: string): Promise<PaymentStatusView> {
    const [p] = await tx.select().from(payments).where(and(eq(payments.id, paymentId), eq(payments.companyId, companyId)));
    if (!p) throw new NotFoundError('payment', 'Payment not found.');
    const ctx = await planContext(tx, companyId);
    const now = new Date();
    const [quote] = p.quoteId ? await tx.select().from(feeQuotes).where(eq(feeQuotes.id, p.quoteId)) : [];
    const [event] = p.billingEventId ? await tx.select().from(billingEvents).where(eq(billingEvents.id, p.billingEventId)) : [];
    const [purchase] = p.creditPurchaseId ? await tx.select().from(creditPurchases).where(eq(creditPurchases.id, p.creditPurchaseId)) : [];
    const job = p.jobId ? await loadJob(tx, companyId, p.jobId) : null;
    const [invoice] = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.paymentId, p.id), sql`${invoices.kind} <> 'credit_note'`, sql`${invoices.status} <> 'void'`))
      .limit(1);
    const report = event
      ? firstRow<{ id: string; version_no: number; status: string; cover: Record<string, unknown> | null }>(
          await tx.execute(sql`select id, version_no, status, cover from report_exports
            where billing_event_id = ${event.id} and kind = 'evidence_pack' and status <> 'superseded' order by version_no desc limit 1`),
        )
      : null;
    const cooldown = Number(await readSetting<number>(tx, 'billing.paymentLookupCooldownSeconds')) || 30;
    const warningMinutes = Number(await readSetting<number>(tx, 'billing.pendingWarningMinutes')) || 15;
    const open = ['created', 'pending'].includes(p.status);
    const balance = await this.ledger.balance(companyId);
    const verified = ['succeeded', 'refunded', 'partially_refunded'].includes(p.status);
    return {
      payment: {
        id: p.id,
        reference: p.reference,
        purpose: p.purpose,
        method: p.method,
        status: p.status,
        amountCents: p.amountCents,
        currency: p.currency,
        units: p.units,
        creditsAppliedUnits: p.creditsAppliedUnits,
        failureCategory: p.failureCategory ?? null,
        failureMessage: p.failureMessage ?? null,
        verifiedVia: p.verifiedVia ?? null,
        verifiedAt: p.confirmedAt?.toISOString() ?? null,
        createdAt: p.createdAt.toISOString(),
        closedAt: (p.failedAt ?? p.expiredAt ?? p.cancelledAt)?.toISOString() ?? null,
        refundedCents: p.refundedCents,
        sessionExpiresAt: p.sessionExpiresAt?.toISOString() ?? null,
        refreshAvailableAt: open && p.lastProviderLookupAt ? new Date(p.lastProviderLookupAt.getTime() + cooldown * 1000).toISOString() : null,
        checkoutUrl: open && p.checkoutUrl && (!p.sessionExpiresAt || p.sessionExpiresAt > now) ? p.checkoutUrl : null,
        billingName: p.billingName ?? null,
        receiptEmail: p.receiptEmail ?? null,
        mode: p.mode,
      },
      quote: quote ? toQuoteView(quote, now) : null,
      billingEvent: event
        ? { id: event.id, status: event.status, kind: event.kind, jobVersion: event.jobVersion, totalUnits: event.totalUnits, paidUnits: event.paidUnits, feeCents: event.feeCents }
        : null,
      job: job ? { id: job.id, number: job.jobNumber, name: job.name, status: job.status } : null,
      invoice: invoice
        ? { id: invoice.id, number: invoice.number, status: invoice.status, pdfStatus: invoice.pdfStatus, delivery: await deliveryOf(tx, invoice) }
        : null,
      report: report ? { id: report.id, version: Number(report.version_no), status: report.status, cover: report.cover ?? null } : null,
      creditPurchase: purchase
        ? {
            id: purchase.id,
            number: purchase.number,
            units: purchase.units,
            unitPriceCents: purchase.unitPriceCents,
            status: purchase.status,
            openingBalance: purchase.openingBalance ?? null,
            closingBalance: purchase.closingBalance ?? null,
            expiresOn: purchase.expiresOn ?? null,
          }
        : null,
      company: { tradingName: ctx.company.tradingName },
      plan: ctx.planName ? { name: ctx.planName } : null,
      steps: {
        checkoutStarted: p.status !== 'created' || !!p.providerSessionId || p.method === 'credits',
        providerResponded: !!p.providerRespondedAt || p.method === 'credits',
        verified,
      },
      creditsAvailable: balance.availableUnits,
      pendingWarning: open && now.getTime() - p.createdAt.getTime() > warningMinutes * 60_000,
      timezone: ctx.timezone,
    };
  }
}
