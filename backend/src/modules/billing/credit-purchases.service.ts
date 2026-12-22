import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Actor } from '../../common/context/request-context';
import { RequestContext } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ServiceUnavailableError, ValidationFailedError } from '../../common/errors/app-errors';
import { localIsoDate } from '../../common/utils/dates';
import { AuditService } from '../../core/audit/audit.service';
import { ReferenceService } from '../../core/references/reference.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { creditPurchases, payments } from '../../database/schema';
import { LedgerService } from '../ledger/ledger.service';
import { GatewayService } from '../payments/gateway.service';
import { nextTransactionReference } from '../payments/references';
import { BillingEventsService, aud } from './billing-events.service';
import { addMonthsIso, computeTax, creditPurchaseAmount } from './billing-math';
import { creditPurchaseLimits, liveSubscription, planContext, TAX_POLICY_LABELS, taxSetting } from './billing-context';
import { creditPurchaseBlockers } from './billing-summary.service';
import type { CreditPurchaseCreated, CreditPurchasePreview } from './dto/billing.response';

const PURCHASE_COUNTER = 'credit_purchase';

/**
 * C46 Buy STC credits (BRD p12: prepaid credits are bought through hosted checkout; the ledger posts them
 * only after a verified payment). The unit price, expiry, limits and tax come from the plan version and
 * platform settings; nothing is priced client-side.
 */
@Injectable()
export class CreditPurchasesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly refs: ReferenceService,
    private readonly ledger: LedgerService,
    private readonly gateway: GatewayService,
    private readonly events: BillingEventsService,
  ) {}

  async preview(actor: Actor, units: number): Promise<CreditPurchasePreview> {
    return this.db.tx((tx) => this.price(tx, actor.companyId!, units));
  }

  async create(actor: Actor, units: number, idempotencyKey: string | undefined): Promise<CreditPurchaseCreated> {
    const companyId = actor.companyId!;
    const gateway = await this.db.systemTx(() => this.gateway.active());
    const created = await this.db.tx(async (tx) => {
      // One pending purchase per company: wait for its provider outcome; a stuck one whose attempt ended is cancelled.
      const [pending] = await tx
        .select()
        .from(creditPurchases)
        .where(and(eq(creditPurchases.companyId, companyId), eq(creditPurchases.status, 'pending')))
        .for('update');
      if (pending) {
        const [open] = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(and(eq(payments.creditPurchaseId, pending.id), inArray(payments.status, ['created', 'pending'])))
          .limit(1);
        if (open) throw new ConflictError('PURCHASE_PENDING', `${pending.number} is awaiting confirmation. Wait for the provider before buying again.`, { paymentId: open.id });
        await tx
          .update(creditPurchases)
          .set({ status: 'cancelled', cancelledAt: new Date(), updatedAt: new Date(), rowVersion: sql`${creditPurchases.rowVersion} + 1` })
          .where(eq(creditPurchases.id, pending.id));
      }
      const preview = await this.price(tx, companyId, units);
      if (!gateway) throw new ServiceUnavailableError('Payment service unavailable. Try again shortly.', RequestContext.requestId() ?? randomUUID(), 'GATEWAY_UNAVAILABLE');
      const ctx = await planContext(tx, companyId);
      const sub = liveSubscription(ctx)!;
      const number = await this.refs.next(PURCHASE_COUNTER, 'CR', { pad: 3, start: 100 }, tx);
      const [purchase] = await tx
        .insert(creditPurchases)
        .values({
          number,
          companyId,
          planVersionId: ctx.version!.id,
          subscriptionId: sub.id,
          units,
          unitPriceCents: preview.unitPriceCents,
          amountCents: preview.amountCents,
          taxPolicy: preview.taxPolicy,
          taxRateBp: (await taxSetting(tx)).rateBp,
          taxCents: preview.taxCents,
          totalCents: preview.totalCents,
          status: 'pending',
          expiresOn: preview.expiresOn,
          createdBy: actor.userId,
        })
        .returning();
      const reference = await nextTransactionReference(this.refs, tx);
      const receiptEmail = ctx.company.billingEmail ?? actor.email ?? null;
      const [payment] = await tx
        .insert(payments)
        .values({
          reference,
          companyId,
          purpose: 'credit_purchase',
          creditPurchaseId: purchase.id,
          planVersionId: ctx.version!.id,
          method: 'hosted',
          units,
          provider: gateway.provider.key as 'sandbox' | 'stripe',
          mode: gateway.mode,
          amountCents: preview.totalCents,
          status: 'created',
          billingName: ctx.company.billingName ?? ctx.company.legalName,
          receiptEmail,
          idempotencyKey: `credit-purchase:${idempotencyKey ?? randomUUID()}`,
          createdBy: actor.userId,
        })
        .returning();
      await this.audit.record(
        {
          action: 'credits.purchase.started',
          entityType: 'credit_purchase',
          entityId: purchase.id,
          companyId,
          module: 'billing',
          referenceDisplay: number,
          summary: `${number}: ${units.toLocaleString('en-AU')} credits for ${aud(preview.totalCents)} (checkout ${reference}).`,
          after: { units, unitPriceCents: preview.unitPriceCents, totalCents: preview.totalCents, paymentId: payment.id },
        },
        tx,
      );
      return { purchaseId: purchase.id, number, paymentId: payment.id, providerKey: gateway.provider.key, receiptEmail };
    });
    const session = await this.events.openHosted(created.paymentId, created.providerKey, `Prepaid STC credits ${created.number}`, created.receiptEmail);
    return { creditPurchaseId: created.purchaseId, number: created.number, paymentId: created.paymentId, redirectUrl: session.redirectUrl! };
  }

  /** Price, tax and balances of a purchase; throws when buying is blocked or the quantity is out of bounds. */
  private async price(tx: Tx, companyId: string, units: number): Promise<CreditPurchasePreview> {
    const ctx = await planContext(tx, companyId);
    const tax = await taxSetting(tx);
    const blockers = creditPurchaseBlockers(ctx, tax.configured, true).filter((b) => b.code !== 'gateway_unavailable');
    if (blockers.length) throw new BusinessRuleError(blockers[0].code.toUpperCase(), blockers[0].message);
    const limits = await creditPurchaseLimits(tx);
    if (units < limits.minUnits || units > limits.maxUnits) {
      throw ValidationFailedError.field('units', `Enter between ${limits.minUnits.toLocaleString('en-AU')} and ${limits.maxUnits.toLocaleString('en-AU')} units`);
    }
    const version = ctx.version!;
    const unitPriceCents = version.creditUnitPriceCents!;
    const amountCents = creditPurchaseAmount(units, unitPriceCents);
    if (limits.minimumChargeCents !== null && amountCents < limits.minimumChargeCents) {
      throw ValidationFailedError.field('units', `The minimum purchase is ${aud(limits.minimumChargeCents)}.`);
    }
    const taxed = computeTax({ policy: tax.policy, rateBp: tax.rateBp }, amountCents);
    const balance = await this.ledger.balance(companyId);
    const today = localIsoDate(new Date(), ctx.timezone);
    return {
      units,
      unitPriceCents,
      amountCents,
      taxCents: taxed.taxCents,
      totalCents: taxed.totalCents,
      balanceBefore: balance.availableUnits,
      balanceAfter: balance.availableUnits + units,
      expiresOn: version.creditExpiryMonths ? addMonthsIso(today, version.creditExpiryMonths) : null,
      taxPolicy: tax.policy,
      taxPolicyLabel: TAX_POLICY_LABELS[tax.policy],
    };
  }
}
