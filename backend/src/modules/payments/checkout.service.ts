import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { BusinessRuleError, ConflictError, NotFoundError, ServiceUnavailableError, TooManyRequestsError } from '../../common/errors/app-errors';
import { randomToken } from '../../common/utils/crypto';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import { companies, payments, reconciliationItems } from '../../database/schema';
import { readSetting } from '../plans/plan-settings';
import { GatewayService } from './gateway.service';
import { aud } from './payment-labels';
import { ProviderError, type CheckoutSession } from './providers/payment-provider';
import { ReconciliationItems } from './reconciliation-items';
import { UUID } from './references';
import { SettlementService } from './settlement.service';

type PaymentRow = typeof payments.$inferSelect;

export interface OpenSessionInput {
  /** Where the hosted page returns after payment (the browser return never marks a payment paid). */
  successUrl: string;
  cancelUrl: string;
  description: string;
  customerEmail?: string | null;
}

export type LookupOutcome = 'paid' | 'failed' | 'expired' | 'cancelled' | 'pending' | 'unchanged';

/**
 * Provider-hosted checkout sessions and authenticated status look-ups (BRD p12 "Pending": a browser
 * return never marks a payment paid; only a signed webhook or an authenticated provider look-up does).
 * Billing (wave 3c) creates the payment row (TX-#### from nextTransactionReference) and calls
 * openSession(); S16 "Check with provider" and C47 "Check status" call verify().
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly gateway: GatewayService,
    private readonly settlement: SettlementService,
    private readonly items: ReconciliationItems,
  ) {}

  /** Opens the hosted session of a created payment on the active gateway and marks it pending. */
  async openSession(paymentId: string, input: OpenSessionInput): Promise<CheckoutSession> {
    const payment = await this.load(paymentId);
    if (payment.status !== 'created') throw new ConflictError('PAYMENT_NOT_OPEN', `${payment.reference} already has a checkout session.`);
    if (!payment.provider) throw new BusinessRuleError('NO_PROVIDER_PAYMENT', 'This payment is settled with prepaid credits only.');
    const gateway = await this.gateway.active();
    if (!gateway) throw new BusinessRuleError('GATEWAY_NOT_CONFIGURED', 'Payments are unavailable: no tested payment gateway is active.');
    if (gateway.provider.key !== payment.provider || gateway.mode !== payment.mode) {
      throw new ConflictError('GATEWAY_CHANGED', 'The active payment gateway changed. Start the checkout again.');
    }
    const minutes = Number(await this.db.tx((tx) => readSetting<number>(tx, 'billing.providerSessionMinutes'))) || 30;
    const expiresAt = new Date(Date.now() + minutes * 60_000);
    let session: CheckoutSession;
    try {
      session = await gateway.provider.createCheckout(
        {
          paymentId: payment.id,
          reference: payment.reference,
          amountCents: payment.amountCents,
          currency: 'AUD',
          description: input.description,
          successUrl: input.successUrl,
          cancelUrl: input.cancelUrl,
          expiresAt,
          customerEmail: input.customerEmail ?? null,
        },
        gateway.credentials,
      );
    } catch (error) {
      throw this.providerFailure(error);
    }
    await this.db.tx(async (tx) => {
      const now = new Date();
      const [updated] = await tx
        .update(payments)
        .set({
          status: 'pending',
          providerSessionId: session.sessionId,
          providerPaymentId: session.providerPaymentId,
          checkoutUrl: session.checkoutUrl,
          sessionExpiresAt: session.expiresAt,
          updatedAt: now,
          rowVersion: sql`${payments.rowVersion} + 1`,
        })
        .where(sql`${payments.id} = ${payment.id} and ${payments.status} = 'created'`)
        .returning({ id: payments.id });
      if (!updated) throw new ConflictError('PAYMENT_NOT_OPEN', `${payment.reference} already has a checkout session.`);
      await this.audit.record(
        {
          action: 'payments.checkout_started',
          entityType: 'payment',
          entityId: payment.id,
          companyId: payment.companyId,
          jobId: payment.jobId,
          summary: `Checkout started for ${payment.reference} (${aud(payment.amountCents)}).`,
          after: { status: 'pending', provider: payment.provider, mode: payment.mode },
        },
        tx,
      );
    });
    return session;
  }

  /**
   * Authenticated provider look-up of a pending payment (S16 "Check with provider", C47). Applies a
   * verified success or failure; a cooldown (billing.paymentLookupCooldownSeconds) protects the provider.
   */
  async verify(paymentId: string, options: { enforceCooldown?: boolean } = {}): Promise<LookupOutcome> {
    const payment = await this.load(paymentId);
    if (!['created', 'pending'].includes(payment.status)) {
      throw new ConflictError('PAYMENT_NOT_PENDING', `${payment.reference} is no longer waiting for the provider.`);
    }
    if (!payment.provider || (!payment.providerSessionId && !payment.providerPaymentId)) {
      throw new BusinessRuleError('NO_PROVIDER_SESSION', 'No provider session was opened for this payment, so there is nothing to check.');
    }
    const cooldown = Number(await this.db.tx((tx) => readSetting<number>(tx, 'billing.paymentLookupCooldownSeconds'))) || 30;
    if (options.enforceCooldown !== false && payment.lastProviderLookupAt && Date.now() - payment.lastProviderLookupAt.getTime() < cooldown * 1000) {
      throw new TooManyRequestsError(`Wait ${cooldown} seconds between checks with the provider.`);
    }
    const gateway = await this.gateway.forPayment(payment.provider, payment.mode);
    if (!gateway) throw new BusinessRuleError('GATEWAY_NOT_CONFIGURED', 'The gateway that took this payment is no longer configured.');
    await this.db.tx((tx) => tx.update(payments).set({ lastProviderLookupAt: new Date() }).where(eq(payments.id, payment.id)));
    let status;
    try {
      status = await gateway.provider.lookup({ sessionId: payment.providerSessionId, providerPaymentId: payment.providerPaymentId }, gateway.credentials);
    } catch (error) {
      throw this.providerFailure(error);
    }
    // Match before applying: the provider must echo this payment and amount (BRD p12).
    const echoed = status.paymentId && UUID.test(status.paymentId) ? status.paymentId : null;
    const mismatch: string | null =
      echoed && echoed !== payment.id
        ? 'payment'
        : status.currency && status.currency.toUpperCase() !== payment.currency
          ? 'currency'
          : status.state === 'succeeded' && (status.amountCents === null || status.amountCents !== payment.amountCents)
            ? 'amount'
            : null;
    if (mismatch) {
      // Never applied: the discrepancy goes to the reconciliation queue (UI-05 "Needs attention") and the audit trail.
      const reference = await this.db.tx(async (tx) => {
        const itemId = await this.items.open(
          {
            provider: payment.provider!,
            mode: payment.mode,
            providerReference: status.providerPaymentId ?? payment.providerPaymentId ?? payment.providerSessionId ?? payment.reference,
            reason: mismatch === 'payment' ? 'unmatched' : 'amount_mismatch',
            companyId: payment.companyId,
            paymentId: payment.id,
            amountCents: status.amountCents,
            details: {
              expectedAmountCents: payment.amountCents,
              providerAmountCents: status.amountCents ?? undefined,
              localStatus: payment.status,
              providerStatus: status.state,
              note: `Provider check reported a different ${mismatch}${status.currency ? ` (${status.currency.toUpperCase()})` : ''}.`,
            },
          },
          tx,
        );
        const [item] = itemId
          ? await tx.select({ reference: reconciliationItems.reference }).from(reconciliationItems).where(eq(reconciliationItems.id, itemId)).limit(1)
          : await tx
              .select({ reference: reconciliationItems.reference })
              .from(reconciliationItems)
              .where(and(eq(reconciliationItems.paymentId, payment.id), eq(reconciliationItems.status, 'open')))
              .limit(1);
        await this.audit.record(
          {
            action: 'payments.provider_mismatch',
            entityType: 'payment',
            entityId: payment.id,
            companyId: payment.companyId,
            jobId: payment.jobId,
            summary: `Provider check for ${payment.reference} reported a different ${mismatch}; sent to reconciliation${item ? ` as ${item.reference}` : ''}.`,
            after: { expectedAmountCents: payment.amountCents, providerAmountCents: status.amountCents, providerState: status.state, reconciliationReference: item?.reference ?? null },
            module: 'payments',
            result: 'failed',
            referenceDisplay: payment.reference,
          },
          tx,
        );
        return item?.reference ?? null;
      });
      throw new BusinessRuleError(
        'PROVIDER_MISMATCH',
        `The provider reported a different payment or amount. The payment was sent to reconciliation${reference ? ` (${reference})` : ''}.`,
        reference ? { reconciliationReference: reference } : undefined,
      );
    }
    switch (status.state) {
      case 'succeeded': {
        const outcome = await this.settlement.applySuccess(payment.id, { verifiedVia: 'provider_lookup', providerPaymentId: status.providerPaymentId, occurredAt: status.occurredAt });
        if (outcome === 'duplicate' || outcome === 'orphaned') {
          // Captured but not applied: same queue item as the webhook path opens (UI-05 "Needs attention").
          await this.db.tx((tx) =>
            this.items.open(
              {
                provider: payment.provider!,
                mode: payment.mode,
                providerReference: status.providerPaymentId ?? payment.providerPaymentId ?? payment.reference,
                reason: outcome === 'duplicate' ? 'duplicate' : 'late_success',
                companyId: payment.companyId,
                paymentId: payment.id,
                billingEventId: payment.billingEventId,
                amountCents: payment.amountCents,
                details: { expectedAmountCents: payment.amountCents, providerAmountCents: status.amountCents ?? undefined, localStatus: payment.status, providerStatus: status.state },
              },
              tx,
            ),
          );
        }
        return outcome === 'already' ? 'unchanged' : 'paid';
      }
      case 'failed':
      case 'expired':
      case 'cancelled': {
        const outcome = await this.settlement.applyFailure(payment.id, {
          state: status.state,
          providerKey: payment.provider,
          failureCode: status.failureCode,
          failureMessage: status.failureMessage,
          occurredAt: status.occurredAt,
        });
        return outcome === 'applied' ? status.state : 'unchanged';
      }
      default:
        return 'pending';
    }
  }

  /** Sandbox simulator page (public, by unguessable session id; sandbox-mode payments only). */
  async sandboxSession(sessionId: string): Promise<SandboxSessionView | null> {
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(sessionId)) return null;
    return this.db.tx(async (tx) => {
      const [row] = await tx
        .select({ reference: payments.reference, amountCents: payments.amountCents, status: payments.status, mode: payments.mode, companyName: companies.tradingName })
        .from(payments)
        .innerJoin(companies, eq(companies.id, payments.companyId))
        .where(and(eq(payments.provider, 'sandbox'), eq(payments.providerSessionId, sessionId)))
        .limit(1);
      if (!row || row.mode !== 'sandbox') return null;
      return { reference: row.reference, amountCents: row.amountCents, status: row.status, companyName: row.companyName };
    });
  }

  private async load(paymentId: string): Promise<PaymentRow> {
    if (!UUID.test(paymentId)) throw new NotFoundError('Transaction', "We can't find this transaction.");
    const [row] = await this.db.tx((tx) => tx.select().from(payments).where(eq(payments.id, paymentId)).limit(1));
    if (!row) throw new NotFoundError('Transaction', "We can't find this transaction.");
    return row;
  }

  private providerFailure(error: unknown): Error {
    if (error instanceof ProviderError) {
      if (error.transient) return new ServiceUnavailableError('The payment provider is temporarily unavailable. Try again shortly.', `PAY-${randomToken(4).toUpperCase()}`);
      return new BusinessRuleError(error.code, error.message);
    }
    return error as Error;
  }
}

/** What the sandbox simulator page shows (never card data: the simulator takes none). */
export interface SandboxSessionView {
  reference: string;
  amountCents: number;
  status: string;
  companyName: string;
}
