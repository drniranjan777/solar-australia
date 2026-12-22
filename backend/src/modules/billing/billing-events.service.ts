import { Injectable, Logger } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { can } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ServiceUnavailableError, ValidationFailedError } from '../../common/errors/app-errors';
import { RequestContext } from '../../common/context/request-context';
import { config } from '../../config/env';
import { AuditService } from '../../core/audit/audit.service';
import { OutboxService } from '../../core/outbox/outbox.service';
import { ReferenceService } from '../../core/references/reference.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { billingEvents, companySubscriptions, creditReservations, feeQuotes, payments } from '../../database/schema';
import { LedgerService } from '../ledger/ledger.service';
import { CheckoutService } from '../payments/checkout.service';
import { GatewayService } from '../payments/gateway.service';
import { nextTransactionReference } from '../payments/references';
import { SettlementService } from '../payments/settlement.service';
import { readSetting } from '../plans/plan-settings';
import { BillingGateService, SETTLED_STATUSES } from './billing-gate.service';
import { checkoutAmounts, quoteFigures } from './billing-math';
import {
  billableEstimate,
  creditsAllocation,
  gatewayAvailable,
  includedUnitsAllocation,
  includedUnitsHeld,
  jobChangedReason,
  liveSubscription,
  loadJob,
  lockIncludedRemaining,
  planContext,
  rateBlockers,
  TAX_POLICY_LABELS,
  taxSetting,
  type Blocker,
} from './billing-context';
import type { CheckoutDto } from './dto/billing.dto';
import type { BillingEventView, CheckoutResult, QuoteView } from './dto/billing.response';

/** Outbox topic: issue the receipt of a settled payment or covered export (system scope). */
export const INVOICE_ISSUE_TOPIC = 'billing.invoice.issue';

type EventRow = typeof billingEvents.$inferSelect;
type QuoteRow = typeof feeQuotes.$inferSelect;

const QUOTE_COUNTER = 'fee_quote';

/**
 * C22 Review payment (BRD p12 Quote / Reserve / Pending; p15 "checkout snapshots the rules and locks the
 * billing event"): fee quotes snapshot units, rates, allowance, credits and tax; checkout re-validates
 * everything, reserves credits atomically through the ledger and opens a provider-hosted session for the
 * shortfall only. Credits or included units that cover the whole fee settle without a provider.
 */
@Injectable()
export class BillingEventsService {
  private readonly logger = new Logger(BillingEventsService.name);

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly refs: ReferenceService,
    private readonly outbox: OutboxService,
    private readonly ledger: LedgerService,
    private readonly gate: BillingGateService,
    private readonly checkout: CheckoutService,
    private readonly gateway: GatewayService,
    private readonly settlement: SettlementService,
  ) {}

  // ------------------------------------------------------------------ C22 view

  async view(actor: Actor, billingEventId: string): Promise<BillingEventView> {
    return this.db.tx((tx) => this.buildView(tx, actor, billingEventId));
  }

  private async buildView(tx: Tx, actor: Actor, billingEventId: string): Promise<BillingEventView> {
    const companyId = actor.companyId!;
    const event = await this.loadEvent(tx, companyId, billingEventId);
    const job = await loadJob(tx, companyId, event.jobId);
    if (!job) throw new NotFoundError('billing_event', 'Billing event not found.');
    const ctx = await planContext(tx, companyId);
    const blockers: Blocker[] = [];
    const settled = (SETTLED_STATUSES as readonly string[]).includes(event.status);
    const pendingPaymentId = settled ? null : await this.gate.openPayment(tx, event.id);
    const paidPaymentId = settled ? (event.paidPaymentId ?? (await this.gate.settlingPayment(tx, event.id))) : null;

    if (!settled) {
      if (ctx.restricted) blockers.push({ code: 'company_restricted', message: 'Your subscription is restricted. Contact the platform operator.' });
      if (['cancelled', 'superseded'].includes(event.status)) blockers.push({ code: 'job_changed', message: 'This job was reopened for review. A new quote is created after approval.' });
      else {
        const changed = jobChangedReason(job, event.jobVersion);
        if (changed) blockers.push({ code: 'job_changed', message: changed });
      }
      if (event.kind === 'delta' && event.creditUnits > 0 && !event.agreedAt) {
        blockers.push({ code: 'agreement_required', message: 'This changed job has fewer units than you paid for. Agree the credit to settle it.' });
      }
      if (!blockers.some((b) => b.code === 'job_changed') && event.totalUnits > 0) {
        const { reason } = await billableEstimate(tx, job, event.jobVersion);
        if (reason) blockers.push({ code: 'estimate_unavailable', message: reason });
      }
      blockers.push(...rateBlockers(ctx, event.jobType));
      const tax = await taxSetting(tx);
      if (!tax.configured) blockers.push({ code: 'tax_not_configured', message: 'The platform has not configured the tax rate for its tax policy. Charging is blocked until it does.' });
    }

    const [quoteRow] = event.currentQuoteId ? await tx.select().from(feeQuotes).where(eq(feeQuotes.id, event.currentQuoteId)) : [];
    const now = new Date();
    if (!settled && quoteRow && quoteRow.status === 'active' && quoteRow.expiresAt <= now) {
      blockers.push({ code: 'quote_expired', message: 'Quantities or prices may have changed. Refresh the quote to continue.' });
    }
    const balance = await this.ledger.balance(companyId);
    const tax = await taxSetting(tx);
    let applicableUnits = 0;
    let applicableValueCents = 0;
    let payableWithCreditsCents: number | null = null;
    let taxWithCreditsCents: number | null = null;
    if (quoteRow && tax.configured) {
      const pay = checkoutAmounts(quoteRow, 'credits', { policy: quoteRow.taxPolicy, rateBp: quoteRow.taxRateBp });
      applicableUnits = pay.creditsUnits;
      applicableValueCents = pay.creditsValueCents;
      payableWithCreditsCents = pay.totalCents;
      taxWithCreditsCents = pay.taxCents;
    }
    const gatewayUp = await gatewayAvailable(tx);
    if (!settled && !gatewayUp) blockers.push({ code: 'gateway_unavailable', message: 'Payment service unavailable. Try again shortly.' });

    const report = firstRow<{ id: string; version_no: number; status: string }>(
      await tx.execute(sql`select id, version_no, status from report_exports
        where billing_event_id = ${event.id} and kind = 'evidence_pack' and status <> 'superseded' order by version_no desc limit 1`),
    );
    const company = ctx.company;
    return {
      event: {
        id: event.id,
        kind: event.kind,
        status: event.status,
        triggerLabel: event.kind === 'delta' ? 'Changed job export' : 'First approved export',
        jobVersion: event.jobVersion,
        pvUnits: event.pvUnits,
        batteryUnits: event.batteryUnits,
        totalUnits: event.totalUnits,
        priorPaidUnits: event.priorPaidUnits,
        creditUnits: event.creditUnits,
        creditValueCents: event.creditValueCents,
        agreedAt: event.agreedAt?.toISOString() ?? null,
        settlement: event.settlement ?? null,
        paidAt: event.paidAt?.toISOString() ?? null,
        rowVersion: event.rowVersion,
      },
      job: { id: job.id, number: job.jobNumber, name: job.name, status: job.status },
      reportVersion: report ? { id: report.id, version: Number(report.version_no), status: report.status } : null,
      quote: quoteRow ? toQuoteView(quoteRow, now) : null,
      credits: {
        available: balance.availableUnits,
        reserved: balance.reservedUnits,
        applicableUnits,
        applicableValueCents,
        payableWithCreditsCents,
        taxWithCreditsCents,
      },
      defaults: { billingName: company.billingName ?? company.legalName, receiptEmail: company.billingEmail ?? actor.email ?? null },
      pendingPaymentId,
      paidPaymentId,
      gatewayAvailable: gatewayUp,
      canCheckout: can(actor, 'billing.checkout'),
      taxPolicy: quoteRow?.taxPolicy ?? tax.policy,
      taxPolicyLabel: TAX_POLICY_LABELS[quoteRow?.taxPolicy ?? tax.policy],
      timezone: ctx.timezone,
      blockers,
    };
  }

  // ------------------------------------------------------------------ quotes

  /** Creates or refreshes the fee quote of an unpaid billing event (supersedes the active one). */
  async createQuote(actor: Actor, billingEventId: string): Promise<BillingEventView> {
    const companyId = actor.companyId!;
    await this.db.tx(async (tx) => {
      const event = await this.lockEvent(tx, companyId, billingEventId);
      await this.assertPayable(tx, event);
      await this.newQuote(tx, actor, event);
    });
    return this.view(actor, billingEventId);
  }

  private async newQuote(tx: Tx, actor: Actor, event: EventRow): Promise<QuoteRow> {
    const companyId = event.companyId;
    const job = (await loadJob(tx, companyId, event.jobId))!;
    const { estimate, reason } = await billableEstimate(tx, job, event.jobVersion);
    if (!estimate) throw new BusinessRuleError('ESTIMATE_UNAVAILABLE', reason ?? 'No verified STC estimate.');
    const ctx = await planContext(tx, companyId);
    const blocked = rateBlockers(ctx, event.jobType);
    if (blocked.length) throw new BusinessRuleError(blocked[0].code.toUpperCase(), blocked[0].message);
    const version = ctx.version!;
    const sub = liveSubscription(ctx)!;
    const tax = await taxSetting(tx);
    if (!tax.configured) throw new BusinessRuleError('TAX_NOT_CONFIGURED', 'The platform has not configured the tax rate for its tax policy. Charging is blocked until it does.');

    // An export bills the revision's verified units; a delta keeps the increase fixed when it was created.
    let pvUnits = event.pvUnits;
    let batteryUnits = event.batteryUnits;
    if (event.kind === 'export' && (estimate.pvStcs !== event.pvUnits || estimate.batteryStcs !== event.batteryUnits)) {
      pvUnits = estimate.pvStcs;
      batteryUnits = estimate.batteryStcs;
    }
    if (pvUnits + batteryUnits === 0) throw new BusinessRuleError('NOTHING_TO_CHARGE', 'There are no billable units on this export.');

    const balance = await this.ledger.balance(companyId);
    // Units promised to other open checkouts are not free (they move to "used" only when verified).
    const heldElsewhere = sub.unitsAllowance > 0 ? await includedUnitsHeld(tx, sub.id, event.id) : 0;
    const figures = quoteFigures({
      pvUnits,
      batteryUnits,
      pvRateCents: version.pvRateCents!,
      batteryRateCents: version.batteryRateCents!,
      includedRemaining: Math.max(0, sub.unitsAllowance - sub.includedUnitsUsed - heldElsewhere),
      includedAllocation: await includedUnitsAllocation(tx),
      availableCredits: balance.availableUnits,
      creditsAllocation: await creditsAllocation(tx),
      tax: { policy: tax.policy, rateBp: tax.rateBp },
    });
    const now = new Date();
    const minutes = Number(await readSetting<number>(tx, 'billing.quoteValidityMinutes')) || 30;
    await tx
      .update(feeQuotes)
      .set({ status: 'superseded', supersededAt: now })
      .where(and(eq(feeQuotes.billingEventId, event.id), eq(feeQuotes.status, 'active')));
    const number = await this.refs.next(QUOTE_COUNTER, 'Q', { pad: 4, start: 1000 }, tx);
    const [quote] = await tx
      .insert(feeQuotes)
      .values({
        number,
        companyId,
        billingEventId: event.id,
        jobId: event.jobId,
        jobVersion: event.jobVersion,
        estimateId: estimate.id,
        pvRuleVersionId: estimate.pvRuleVersionId,
        batteryRuleVersionId: estimate.batteryRuleVersionId,
        planVersionId: version.id,
        subscriptionId: sub.id,
        ...figures,
        status: 'active',
        expiresAt: new Date(now.getTime() + minutes * 60_000),
        createdBy: actor.userId,
      })
      .returning();
    await tx
      .update(billingEvents)
      .set({
        status: 'quoted',
        currentQuoteId: quote.id,
        planVersionId: version.id,
        pvUnits,
        batteryUnits,
        totalUnits: pvUnits + batteryUnits,
        updatedAt: now,
        rowVersion: sql`${billingEvents.rowVersion} + 1`,
      })
      .where(eq(billingEvents.id, event.id));
    await this.audit.record(
      {
        action: 'billing.quote.created',
        entityType: 'fee_quote',
        entityId: quote.id,
        companyId,
        jobId: event.jobId,
        module: 'billing',
        referenceDisplay: number,
        summary: `Quote ${number} for ${job.jobNumber}: ${figures.totalUnits.toLocaleString('en-AU')} units, fee ${aud(figures.feeCents)}.`,
        after: { ...figures, planVersionId: version.id, estimateId: estimate.id },
      },
      tx,
    );
    return quote;
  }

  // ------------------------------------------------------------------ checkout

  async startCheckout(actor: Actor, billingEventId: string, dto: CheckoutDto, idempotencyKey: string | undefined): Promise<CheckoutResult> {
    const companyId = actor.companyId!;
    // The active gateway is platform configuration: read it in system scope before the company transaction.
    const gateway = await this.db.systemTx(() => this.gateway.active());

    const prepared = await this.db.tx(async (tx) => {
      const event = await this.lockEvent(tx, companyId, billingEventId);
      await this.assertPayable(tx, event);
      const [quote] = await tx.select().from(feeQuotes).where(eq(feeQuotes.id, dto.quoteId)).for('update');
      const now = new Date();
      if (!quote || quote.billingEventId !== event.id || quote.status !== 'active' || event.currentQuoteId !== quote.id || quote.expiresAt <= now) {
        throw new ConflictError('QUOTE_EXPIRED', 'This quote has expired or was replaced. Refresh the quote to continue.');
      }
      const job = (await loadJob(tx, companyId, event.jobId))!;
      const { estimate } = await billableEstimate(tx, job, event.jobVersion);
      const ctx = await planContext(tx, companyId);
      const tax = await taxSetting(tx);
      if (!estimate || estimate.id !== quote.estimateId || ctx.version?.id !== quote.planVersionId || tax.policy !== quote.taxPolicy || tax.rateBp !== quote.taxRateBp) {
        throw new ConflictError('QUOTE_EXPIRED', 'Quantities, prices or tax changed since this quote. Refresh the quote to continue.');
      }
      const sub = liveSubscription(ctx);
      if (!sub || (quote.allowanceUnits > 0 && quote.subscriptionId !== sub.id)) {
        throw new ConflictError('CREDITS_CHANGED', 'Your included units changed. Refresh the quote to continue.');
      }
      if (quote.allowanceUnits > 0) {
        // Lock the subscription so two checkouts cannot both draw the same included units: this
        // checkout's units are held from here (pending_payment) until the payment settles or closes.
        const included = await lockIncludedRemaining(tx, sub.id, event.id);
        if (included.remaining < quote.allowanceUnits) {
          throw new ConflictError('CREDITS_CHANGED', 'Your included units changed. Refresh the quote to continue.', { includedRemaining: included.remaining });
        }
      }
      const balance = await this.ledger.balance(companyId);
      if (dto.method === 'credits') {
        if (balance.availableUnits === 0) throw ValidationFailedError.field('method', 'You have no prepaid credits. Choose hosted checkout.');
        const chargeable = quote.chargeablePvUnits + quote.chargeableBatteryUnits;
        if (balance.availableUnits < quote.creditsApplied || (quote.creditsApplied < chargeable && balance.availableUnits > quote.creditBalanceUnits)) {
          throw new ConflictError('CREDITS_CHANGED', 'Your credit balance changed. Refresh the quote to continue.');
        }
      }
      const amounts = checkoutAmounts(quote, dto.method, { policy: quote.taxPolicy, rateBp: quote.taxRateBp });
      const version = ctx.version!;
      if (!version.overageAllowed && amounts.totalCents > 0) {
        throw new BusinessRuleError('CREDITS_REQUIRED', `The ${version.name} plan settles export fees with included units or prepaid credits only. Buy credits to continue.`);
      }
      // A stale hold of an abandoned attempt never blocks a new one.
      await this.releaseOrphanHolds(tx, event.id, actor.userId);

      const base = { event, quote, job, sub, amounts, now };
      if (amounts.totalCents === 0) return { kind: 'settled' as const, ...(await this.settleWithoutProvider(tx, actor, base, dto, idempotencyKey)) };
      if (!gateway) {
        throw new ServiceUnavailableError('Payment service unavailable. Try again shortly.', RequestContext.requestId() ?? randomUUID(), 'GATEWAY_UNAVAILABLE');
      }
      const reference = await nextTransactionReference(this.refs, tx);
      const method = amounts.creditsUnits > 0 ? 'credits_and_hosted' : 'hosted';
      const [payment] = await tx
        .insert(payments)
        .values({
          reference,
          companyId,
          purpose: 'export_fee',
          billingEventId: event.id,
          quoteId: quote.id,
          jobId: event.jobId,
          planVersionId: quote.planVersionId,
          method,
          units: amounts.chargeableUnits,
          creditsAppliedUnits: amounts.creditsUnits,
          provider: gateway.provider.key as 'sandbox' | 'stripe',
          mode: gateway.mode,
          amountCents: amounts.totalCents,
          status: 'created',
          billingName: dto.billingName.trim(),
          receiptEmail: dto.receiptEmail.trim(),
          idempotencyKey: `checkout:${idempotencyKey ?? randomUUID()}`,
          createdBy: actor.userId,
        })
        .returning();
      if (amounts.creditsUnits > 0) {
        const minutes = Number(await readSetting<number>(tx, 'billing.providerSessionMinutes')) || 30;
        await this.ledger.reserve({
          companyId,
          billingEventId: event.id,
          units: amounts.creditsUnits,
          quoteId: quote.id,
          paymentId: payment.id,
          jobId: event.jobId,
          expiresAt: new Date(now.getTime() + (minutes + 30) * 60_000),
          createdBy: actor.userId,
        });
        await this.auditCreditsReserved(tx, event, quote, amounts.creditsUnits, reference);
      }
      await tx
        .update(billingEvents)
        .set({
          status: 'pending_payment',
          includedUnitsApplied: quote.allowanceUnits,
          planVersionId: quote.planVersionId,
          updatedAt: now,
          rowVersion: sql`${billingEvents.rowVersion} + 1`,
        })
        .where(eq(billingEvents.id, event.id));
      await this.audit.record(
        {
          action: 'billing.checkout.started',
          entityType: 'payment',
          entityId: payment.id,
          companyId,
          jobId: event.jobId,
          module: 'billing',
          referenceDisplay: reference,
          summary: `Checkout ${reference} for ${job.jobNumber}: ${aud(amounts.totalCents)} by hosted checkout${amounts.creditsUnits ? ` after ${amounts.creditsUnits} credits` : ''} (quote ${quote.number}).`,
          after: { method, amountCents: amounts.totalCents, creditsUnits: amounts.creditsUnits, quoteId: quote.id },
        },
        tx,
      );
      return { kind: 'hosted' as const, paymentId: payment.id, providerKey: gateway.provider.key, jobNumber: job.jobNumber, receiptEmail: payment.receiptEmail };
    });

    if (prepared.kind === 'settled') return prepared.result;
    return this.openHosted(prepared.paymentId, prepared.providerKey, `STC export fee ${prepared.jobNumber}`, prepared.receiptEmail);
  }

  /**
   * Opens the provider-hosted page (system scope: gateway credentials never enter company scope). If the
   * provider cannot open a session the attempt fails at once and any held credits are released.
   */
  async openHosted(paymentId: string, providerKey: string, description: string, customerEmail: string | null): Promise<CheckoutResult> {
    const returnUrl = `${config().COMPANY_ADMIN_URL.replace(/\/+$/, '')}/billing/payments/${paymentId}`;
    try {
      const session = await this.db.systemTx(() => this.checkout.openSession(paymentId, { successUrl: returnUrl, cancelUrl: returnUrl, description, customerEmail }));
      return { paymentId, status: 'pending', redirectUrl: session.checkoutUrl, billingEventId: null };
    } catch (error) {
      this.logger.warn(`Checkout session for ${paymentId} could not be opened: ${(error as Error).message}`);
      await this.db.systemTx(() =>
        this.settlement.applyFailure(paymentId, { state: 'failed', providerKey, failureCode: 'processing_error', failureMessage: 'The payment provider could not open a checkout session.' }),
      );
      throw new ServiceUnavailableError('Payment service unavailable. Try again shortly.', RequestContext.requestId() ?? paymentId, 'GATEWAY_UNAVAILABLE');
    }
  }

  /**
   * Credits and/or included units cover the whole fee: nothing goes to the provider (C22 "If credits cover
   * the full amount"). Credits are reserved and consumed in this transaction; the A$0.00 receipt is issued
   * by the outbox; the export is unlocked through the settled hooks.
   */
  private async settleWithoutProvider(
    tx: Tx,
    actor: Actor,
    base: { event: EventRow; quote: QuoteRow; job: { jobNumber: string }; sub: typeof companySubscriptions.$inferSelect; amounts: ReturnType<typeof checkoutAmounts>; now: Date },
    dto: CheckoutDto,
    idempotencyKey: string | undefined,
  ): Promise<{ result: CheckoutResult }> {
    const { event, quote, job, sub, amounts, now } = base;
    const companyId = event.companyId;
    let paymentId: string | null = null;
    let settlement: 'prepaid_credits' | 'included_units' | 'no_charge' = quote.allowanceUnits > 0 ? 'included_units' : 'no_charge';
    if (amounts.creditsUnits > 0) {
      settlement = 'prepaid_credits';
      const mode = await this.paymentMode(tx);
      const reference = await nextTransactionReference(this.refs, tx);
      const [payment] = await tx
        .insert(payments)
        .values({
          reference,
          companyId,
          purpose: 'export_fee',
          billingEventId: event.id,
          quoteId: quote.id,
          jobId: event.jobId,
          planVersionId: quote.planVersionId,
          method: 'credits',
          units: amounts.chargeableUnits,
          creditsAppliedUnits: amounts.creditsUnits,
          provider: null,
          mode,
          amountCents: 0,
          status: 'succeeded',
          verifiedVia: 'credits_only',
          confirmedAt: now,
          billingName: dto.billingName.trim(),
          receiptEmail: dto.receiptEmail.trim(),
          idempotencyKey: `checkout:${idempotencyKey ?? randomUUID()}`,
          createdBy: actor.userId,
        })
        .returning();
      paymentId = payment.id;
      const held = await this.ledger.reserve({
        companyId,
        billingEventId: event.id,
        units: amounts.creditsUnits,
        quoteId: quote.id,
        paymentId: payment.id,
        jobId: event.jobId,
        createdBy: actor.userId,
      });
      await this.auditCreditsReserved(tx, event, quote, amounts.creditsUnits, reference);
      await this.ledger.consume(held.reservation.id, { paymentId: payment.id, jobId: event.jobId });
    }
    await tx
      .update(billingEvents)
      .set({
        status: 'covered',
        settlement,
        includedUnitsApplied: quote.allowanceUnits,
        creditsAppliedUnits: amounts.creditsUnits,
        paidUnits: amounts.chargeableUnits,
        feeCents: quote.feeCents,
        planVersionId: quote.planVersionId,
        paidAt: now,
        updatedAt: now,
        rowVersion: sql`${billingEvents.rowVersion} + 1`,
      })
      .where(eq(billingEvents.id, event.id));
    await tx.update(feeQuotes).set({ status: 'accepted', acceptedAt: now, acceptedBy: actor.userId }).where(eq(feeQuotes.id, quote.id));
    if (quote.allowanceUnits > 0) {
      await tx
        .update(companySubscriptions)
        .set({ includedUnitsUsed: sql`${companySubscriptions.includedUnitsUsed} + ${quote.allowanceUnits}`, updatedAt: now })
        .where(eq(companySubscriptions.id, sub.id));
    }
    await this.outbox.enqueue(
      INVOICE_ISSUE_TOPIC,
      { billingEventId: event.id, paymentId },
      { companyId, dedupeKey: `invoice:event:${event.id}`, maxAttempts: 12 },
      tx,
    );
    await this.audit.record(
      {
        action: 'billing.export.covered',
        entityType: 'billing_event',
        entityId: event.id,
        companyId,
        jobId: event.jobId,
        module: 'billing',
        referenceDisplay: quote.number,
        summary:
          settlement === 'prepaid_credits'
            ? `${job.jobNumber} export covered by ${amounts.creditsUnits.toLocaleString('en-AU')} prepaid credits${quote.allowanceUnits ? ` and ${quote.allowanceUnits} included units` : ''}.`
            : settlement === 'included_units'
              ? `${job.jobNumber} export covered by ${quote.allowanceUnits.toLocaleString('en-AU')} included units.`
              : `${job.jobNumber} export settled at no charge (the published rate is A$0.00).`,
        after: { settlement, creditsUnits: amounts.creditsUnits, includedUnits: quote.allowanceUnits, paymentId },
      },
      tx,
    );
    await this.gate.emitSettled({ companyId, billingEventId: event.id, jobId: event.jobId, jobVersion: event.jobVersion, paymentId, settlement, tx });
    return { result: { paymentId, status: 'succeeded', redirectUrl: null, billingEventId: event.id } };
  }

  // ------------------------------------------------------------------ helpers

  private async auditCreditsReserved(tx: Tx, event: EventRow, quote: QuoteRow, units: number, reference: string): Promise<void> {
    await this.audit.record(
      {
        action: 'billing.credits.reserved',
        entityType: 'billing_event',
        entityId: event.id,
        companyId: event.companyId,
        jobId: event.jobId,
        module: 'billing',
        referenceDisplay: reference,
        summary: `${units.toLocaleString('en-AU')} prepaid credits reserved for quote ${quote.number}.`,
        after: { units, quoteId: quote.id },
      },
      tx,
    );
  }

  private async releaseOrphanHolds(tx: Tx, billingEventId: string, userId: string): Promise<void> {
    const held = await tx
      .select({ id: creditReservations.id, paymentId: creditReservations.paymentId })
      .from(creditReservations)
      .where(and(eq(creditReservations.billingEventId, billingEventId), eq(creditReservations.status, 'held')));
    for (const h of held) await this.ledger.release(h.id, 'manual', userId);
  }

  /** Mode recorded on credits-only payments: the environment of the active gateway (sandbox when none). */
  private async paymentMode(tx: Tx): Promise<'sandbox' | 'live'> {
    const rows = rowsOf<{ kind: string; mode: string }>(await tx.execute(sql`select kind, mode from company_integration_status()`));
    return rows.find((r) => r.kind === 'payments')?.mode === 'live' ? 'live' : 'sandbox';
  }

  async loadEvent(tx: Tx, companyId: string, id: string): Promise<EventRow> {
    const [event] = await tx.select().from(billingEvents).where(and(eq(billingEvents.id, id), eq(billingEvents.companyId, companyId)));
    if (!event) throw new NotFoundError('billing_event', 'Billing event not found.');
    return event;
  }

  private async lockEvent(tx: Tx, companyId: string, id: string): Promise<EventRow> {
    const [event] = await tx
      .select()
      .from(billingEvents)
      .where(and(eq(billingEvents.id, id), eq(billingEvents.companyId, companyId)))
      .for('update');
    if (!event) throw new NotFoundError('billing_event', 'Billing event not found.');
    return event;
  }

  /** Conflicts that stop quoting and checkout (C22 409 codes). */
  private async assertPayable(tx: Tx, event: EventRow): Promise<void> {
    if ((SETTLED_STATUSES as readonly string[]).includes(event.status)) {
      const paidPaymentId = event.paidPaymentId ?? (await this.gate.settlingPayment(tx, event.id));
      throw new ConflictError('ALREADY_PAID', 'This export is already paid. Re-downloading the same version is free.', { paymentId: paidPaymentId });
    }
    if (['cancelled', 'superseded'].includes(event.status)) throw new ConflictError('JOB_CHANGED', 'This job was reopened for review. A new quote is created after approval.');
    const job = await loadJob(tx, event.companyId, event.jobId);
    const changed = job ? jobChangedReason(job, event.jobVersion) : 'Job not found.';
    if (changed) throw new ConflictError('JOB_CHANGED', changed);
    const open = await this.gate.openPayment(tx, event.id);
    if (open) throw new ConflictError('PAYMENT_PENDING', 'A payment for this export is waiting for the provider. Check its status before paying again.', { paymentId: open });
    if (event.kind === 'delta' && event.creditUnits > 0) throw new ConflictError('AGREEMENT_REQUIRED', 'This changed job has fewer units than you paid for. Agree the credit instead.');
  }
}

export function toQuoteView(q: QuoteRow, now = new Date()): QuoteView {
  return {
    id: q.id,
    number: q.number,
    status: q.status === 'active' && q.expiresAt <= now ? 'expired' : q.status,
    expiresAt: q.expiresAt.toISOString(),
    planVersionId: q.planVersionId,
    pvUnits: q.pvUnits,
    batteryUnits: q.batteryUnits,
    totalUnits: q.totalUnits,
    pvRateCents: q.pvRateCents,
    batteryRateCents: q.batteryRateCents,
    pvAmountCents: q.pvAmountCents,
    batteryAmountCents: q.batteryAmountCents,
    includedUnitsApplied: q.allowanceUnits,
    includedValueCents: q.includedValueCents,
    chargeablePvUnits: q.chargeablePvUnits,
    chargeableBatteryUnits: q.chargeableBatteryUnits,
    feeCents: q.feeCents,
    creditBalanceUnits: q.creditBalanceUnits,
    creditsApplied: q.creditsApplied,
    creditsValueCents: q.creditsValueCents,
    taxPolicy: q.taxPolicy,
    taxRateBp: q.taxRateBp,
    taxCents: q.taxCents,
    totalCents: q.totalCents,
    currency: 'AUD',
  };
}

export function aud(cents: number): string {
  const sign = cents < 0 ? '−' : '';
  const abs = Math.abs(cents);
  return `${sign}A$${Math.floor(abs / 100).toLocaleString('en-AU')}.${String(abs % 100).padStart(2, '0')}`;
}

