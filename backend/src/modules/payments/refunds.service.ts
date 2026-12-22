import { Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { OutboxService } from '../../core/outbox/outbox.service';
import { ReferenceService } from '../../core/references/reference.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { billingEvents, creditPurchases, payments, refunds, OPEN_REFUND_STATUSES } from '../../database/schema';
import { LedgerService } from '../ledger/ledger.service';
import { movements } from '../ledger/ledger-math';
import { readSetting } from '../plans/plan-settings';
import type { DecideRefundDto, RefundRequestDto } from './dto/payments.dto';
import type { RefundApproverOption, CreatedRefundRequest } from './dto/payments.response';
import { GatewayService } from './gateway.service';
import { aud, REFUND_REASON_LABELS } from './payment-labels';
import { ProviderError } from './providers/payment-provider';
import { ReconciliationItems } from './reconciliation-items';
import { nextTransactionReference, UUID } from './references';
import { SettlementService } from './settlement.service';

type PaymentRow = typeof payments.$inferSelect;
type RefundRow = typeof refunds.$inferSelect;

/** Outbox topic: submit an approved refund to the provider (retried on transient failures). */
export const REFUND_SUBMIT_TOPIC = 'payments.refund.submit';

/** Permission an approver must hold (the same as the requester's; approval needs a second person). */
export const REFUND_PERMISSION = 'platform.payments.refund';

export interface RefundEntitlement {
  /** Captured minus confirmed and open refunds (cents). */
  maxCents: number;
  /** Units not yet refunded or requested. */
  maxUnits: number;
  /** Credit purchases: unused units that can still be reversed. */
  unusedCreditUnits: number | null;
  refundable: boolean;
  reason: string | null;
}

/**
 * S16 refunds (BRD p12 "Refund": approved, linked to the original transaction, reverses only the
 * entitlement concerned, original records retained). Request → named second approver (step-up) →
 * provider refund (idempotency key = refund id) → confirmation by signed webhook or look-up → new TX
 * reference, payment/billing totals and a ledger reversal, all in one transaction.
 */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly outbox: OutboxService,
    private readonly refs: ReferenceService,
    private readonly ledger: LedgerService,
    private readonly gateway: GatewayService,
    private readonly settlement: SettlementService,
    private readonly items: ReconciliationItems,
  ) {}

  /** Active platform users who may approve a refund requested by the current user. */
  async approvers(): Promise<RefundApproverOption[]> {
    const actor = RequestContext.requireActor();
    return this.db.tx((tx) => this.eligibleApprovers(tx, actor.userId));
  }

  /** What is still refundable on a payment (S16 "Max refundable"). */
  async entitlement(tx: Tx, payment: PaymentRow): Promise<RefundEntitlement> {
    const [open] = rowsOf<{ cents: number; units: number }>(
      await tx.execute(
        sql`select coalesce(sum(amount_cents), 0)::int as cents, coalesce(sum(units_concerned), 0)::int as units from refunds where payment_id = ${payment.id} and status in ('pending_approval', 'approved', 'processing')`,
      ),
    );
    const maxCents = Math.max(0, payment.amountCents - payment.refundedCents - Number(open?.cents ?? 0));
    const maxUnits = Math.max(0, payment.units - payment.refundedUnits - Number(open?.units ?? 0));
    let unusedCreditUnits: number | null = null;
    let reason: string | null = null;
    if (!['succeeded', 'partially_refunded'].includes(payment.status)) reason = 'Only a paid transaction can be refunded.';
    else if (payment.method === 'credits') reason = 'Credit-only settlements have no card payment to refund. Use a credit adjustment.';
    else if (maxCents === 0) reason = 'The full amount has already been refunded or requested.';
    if (payment.purpose === 'credit_purchase' && payment.creditPurchaseId) {
      const policy = await readSetting<string>(tx, 'billing.creditPurchaseRefundPolicy');
      const [purchase] = await tx.select().from(creditPurchases).where(eq(creditPurchases.id, payment.creditPurchaseId));
      unusedCreditUnits = Math.max(0, Math.min(purchase?.unitsRemaining ?? 0, maxUnits));
      if (!reason && policy === 'not_refundable') reason = 'Credit purchases are not refundable under the current platform policy.';
      else if (!reason && unusedCreditUnits === 0) reason = 'All credits from this purchase have been used or expired.';
    }
    return { maxCents, maxUnits, unusedCreditUnits, refundable: !reason, reason };
  }

  async request(paymentId: string, dto: RefundRequestDto): Promise<CreatedRefundRequest> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const payment = await this.requirePayment(tx, paymentId, true);
      const entitlement = await this.entitlement(tx, payment);
      const [open] = await tx.select({ id: refunds.id, reference: refunds.reference }).from(refunds).where(and(eq(refunds.paymentId, payment.id), inArray(refunds.status, [...OPEN_REFUND_STATUSES])));
      if (open) throw new ConflictError('REFUND_REQUEST_OPEN', `Refund ${open.reference} is already open for this transaction.`, { refundId: open.id });
      if (!entitlement.refundable) throw new BusinessRuleError('NOT_REFUNDABLE', entitlement.reason ?? 'This transaction cannot be refunded.');

      const errors: Record<string, string[]> = {};
      if (dto.amountCents > entitlement.maxCents) errors.amountCents = [`Cannot exceed ${aud(entitlement.maxCents)}.`];
      const units = dto.unitsConcerned ?? 0;
      const unitLimit = entitlement.unusedCreditUnits ?? entitlement.maxUnits;
      if (units > unitLimit) {
        errors.unitsConcerned = [payment.purpose === 'credit_purchase' ? `Only ${unitLimit.toLocaleString('en-AU')} unused credits can be reversed.` : `Enter at most ${unitLimit.toLocaleString('en-AU')} units.`];
      }
      if (payment.purpose === 'credit_purchase' && units === 0) errors.unitsConcerned = ['Enter the unused credits this refund reverses.'];
      if (dto.reasonCode === 'other' && !dto.reason?.trim()) errors.reason = ['Explain the refund when the reason is Other.'];
      if (dto.approverId === actor.userId) errors.approverId = ['Choose a different person. You cannot approve your own refund.'];
      if (Object.keys(errors).length) throw new ValidationFailedError(errors);
      const approvers = await this.eligibleApprovers(tx, actor.userId);
      const approver = approvers.find((a) => a.id === dto.approverId);
      if (!approver) throw ValidationFailedError.field('approverId', 'Choose an active Super Admin who can approve refunds.');

      // Split the units between PV and battery in the order they were billed.
      let pvUnits = 0;
      let batteryUnits = 0;
      if (payment.billingEventId && units > 0) {
        const [event] = await tx.select().from(billingEvents).where(eq(billingEvents.id, payment.billingEventId));
        pvUnits = Math.min(units, event?.pvUnits ?? 0);
        batteryUnits = Math.min(units - pvUnits, event?.batteryUnits ?? 0);
      }
      const reference = dto.reference;
      const [taken] = await tx.select({ id: refunds.id }).from(refunds).where(eq(refunds.reference, reference)).limit(1);
      if (taken) throw new ConflictError('REFERENCE_IN_USE', `${reference} is already used by another refund request.`, { field: 'reference' });
      const [row] = await tx
        .insert(refunds)
        .values({
          reference,
          paymentId: payment.id,
          companyId: payment.companyId,
          amountCents: dto.amountCents,
          unitsConcerned: units,
          pvUnits,
          batteryUnits,
          reasonCode: dto.reasonCode,
          reason: dto.reason?.trim() || null,
          status: 'pending_approval',
          requestedBy: actor.userId,
          approverId: approver.id,
        })
        .returning();
      await this.audit.record(
        {
          action: 'payments.refund_requested',
          entityType: 'refund',
          entityId: row.id,
          companyId: payment.companyId,
          jobId: payment.jobId,
          summary: `Requested refund ${reference} of ${aud(dto.amountCents)} on ${payment.reference} (${REFUND_REASON_LABELS[dto.reasonCode]}); approver ${approver.name}.`,
          after: { amountCents: dto.amountCents, unitsConcerned: units, reasonCode: dto.reasonCode, approverId: approver.id },
          reason: dto.reason ?? null,
        },
        tx,
      );
      await this.notifier.notify(
        {
          userIds: [approver.id],
          companyId: null,
          type: 'payments.refund_approval',
          title: `Refund ${reference} needs your approval`,
          body: `${actor.name} requested ${aud(dto.amountCents)} back on ${payment.reference}.`,
          severity: 'warning',
          link: `/transactions/${payment.id}`,
          entityType: 'refund',
          entityId: row.id,
          requiresAction: 'approval',
        },
        tx,
      );
      return { id: row.id, reference, status: 'awaiting_approval', approver: { id: approver.id, name: approver.name } };
    });
  }

  /** The named approver approves (step-up enforced by the route); the provider refund is queued. */
  async approve(refundId: string, dto: DecideRefundDto): Promise<RefundRow> {
    const actor = RequestContext.requireActor();
    const row = await this.db.tx(async (tx) => {
      const refund = await this.requireRefund(tx, refundId, true);
      this.assertDecidable(refund, actor.userId, dto.rowVersion);
      const payment = await this.requirePayment(tx, refund.paymentId, true);
      if (!payment.providerPaymentId) throw new BusinessRuleError('PROVIDER_PAYMENT_MISSING', 'The provider payment ID is missing. Reconcile the payment before refunding.');
      const now = new Date();
      const [updated] = await tx
        .update(refunds)
        .set({ status: 'approved', approvedBy: actor.userId, decidedAt: now, decisionNote: dto.note?.trim() || null, updatedAt: now, rowVersion: sql`${refunds.rowVersion} + 1` })
        .where(eq(refunds.id, refund.id))
        .returning();
      await this.outbox.enqueue(REFUND_SUBMIT_TOPIC, { refundId: refund.id }, { companyId: null, dedupeKey: `refund-submit:${refund.id}` }, tx);
      await this.audit.record(
        {
          action: 'payments.refund_approved',
          entityType: 'refund',
          entityId: refund.id,
          companyId: refund.companyId,
          jobId: payment.jobId,
          summary: `Approved refund ${refund.reference} of ${aud(refund.amountCents)} on ${payment.reference}.`,
          before: { status: refund.status },
          after: { status: 'approved' },
          reason: dto.note ?? null,
        },
        tx,
      );
      await this.notifier.notify(
        { userIds: [refund.requestedBy], companyId: null, type: 'payments.refund_approved', title: `Refund ${refund.reference} approved`, body: `${actor.name} approved ${aud(refund.amountCents)}. The provider is processing it.`, severity: 'info', link: `/transactions/${payment.id}`, entityType: 'refund', entityId: refund.id },
        tx,
      );
      return updated;
    });
    // Submit straight away; the outbox retries if the provider is unavailable.
    await this.submit(row.id).catch((error: Error) => this.logger.warn(`Refund ${row.reference} will be retried: ${error.message}`));
    return this.db.tx((tx) => this.requireRefund(tx, row.id));
  }

  async reject(refundId: string, dto: DecideRefundDto): Promise<string> {
    const actor = RequestContext.requireActor();
    if (!dto.note?.trim()) throw ValidationFailedError.field('note', 'Enter a reason for rejecting the refund.');
    return this.db.tx(async (tx) => {
      const refund = await this.requireRefund(tx, refundId, true);
      this.assertDecidable(refund, actor.userId, dto.rowVersion);
      const now = new Date();
      await tx
        .update(refunds)
        .set({ status: 'rejected', decidedAt: now, decisionNote: dto.note!.trim(), updatedAt: now, rowVersion: sql`${refunds.rowVersion} + 1` })
        .where(eq(refunds.id, refund.id));
      await this.audit.record(
        { action: 'payments.refund_rejected', entityType: 'refund', entityId: refund.id, companyId: refund.companyId, summary: `Rejected refund ${refund.reference}.`, before: { status: refund.status }, after: { status: 'rejected' }, reason: dto.note },
        tx,
      );
      await this.notifier.notify(
        { userIds: [refund.requestedBy], companyId: null, type: 'payments.refund_rejected', title: `Refund ${refund.reference} rejected`, body: dto.note!.trim().slice(0, 200), severity: 'warning', link: `/transactions/${refund.paymentId}`, entityType: 'refund', entityId: refund.id },
        tx,
      );
      return refund.paymentId;
    });
  }

  async withdraw(refundId: string, dto: DecideRefundDto): Promise<string> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const refund = await this.requireRefund(tx, refundId, true);
      if (refund.requestedBy !== actor.userId) throw new ForbiddenError('Only the person who requested the refund can withdraw it.', 'NOT_REQUESTER');
      if (refund.status !== 'pending_approval') throw new ConflictError('REFUND_NOT_PENDING', 'Only a refund awaiting approval can be withdrawn.');
      if (dto.rowVersion !== undefined && dto.rowVersion !== refund.rowVersion) throw ConflictError.stale('refund request');
      const now = new Date();
      await tx.update(refunds).set({ status: 'withdrawn', withdrawnAt: now, updatedAt: now, rowVersion: sql`${refunds.rowVersion} + 1` }).where(eq(refunds.id, refund.id));
      await this.audit.record(
        { action: 'payments.refund_withdrawn', entityType: 'refund', entityId: refund.id, companyId: refund.companyId, summary: `Withdrew refund ${refund.reference}.`, before: { status: refund.status }, after: { status: 'withdrawn' }, reason: dto.note ?? null },
        tx,
      );
      return refund.paymentId;
    });
  }

  /** Sends an approved refund to the provider (outbox handler and approve()). Idempotent. */
  async submit(refundId: string): Promise<void> {
    const loaded = await this.db.tx(async (tx) => {
      const refund = await this.requireRefund(tx, refundId);
      const payment = await this.requirePayment(tx, refund.paymentId);
      return { refund, payment };
    });
    const { refund, payment } = loaded;
    if (refund.status !== 'approved' && !(refund.status === 'processing' && !refund.providerRefundId)) return;
    const gateway = payment.provider ? await this.gateway.forPayment(payment.provider, payment.mode) : null;
    if (!gateway) {
      await this.markFailed(refund.id, 'The payment gateway that took this payment is no longer configured.');
      return;
    }
    let result;
    try {
      result = await gateway.provider.refund(
        { refundId: refund.id, providerPaymentId: payment.providerPaymentId!, amountCents: refund.amountCents, currency: 'AUD', reasonCode: refund.reasonCode },
        gateway.credentials,
      );
    } catch (error) {
      if (error instanceof ProviderError && !error.transient) {
        await this.markFailed(refund.id, error.message);
        return;
      }
      throw error;
    }
    await this.db.tx(async (tx) => {
      const now = new Date();
      await tx
        .update(refunds)
        .set({ status: 'processing', providerRefundId: result.providerRefundId, processingStartedAt: now, updatedAt: now, rowVersion: sql`${refunds.rowVersion} + 1` })
        .where(and(eq(refunds.id, refund.id), inArray(refunds.status, ['approved', 'processing'])));
    });
    if (result.state === 'succeeded') await this.confirm(refund.id, { providerRefundId: result.providerRefundId });
    else if (result.state === 'failed') await this.markFailed(refund.id, result.failureMessage ?? 'The provider declined the refund.');
  }

  /**
   * Provider confirmed the refund: new TX reference, payment and billing totals, ledger reversal and
   * listeners, all at once. Returns false when it had already been confirmed.
   */
  async confirm(refundId: string, input: { providerRefundId?: string | null; occurredAt?: Date | null }): Promise<boolean> {
    return this.db.tx(async (tx) => {
      const refund = await this.requireRefund(tx, refundId, true);
      if (refund.status === 'succeeded') return false;
      if (!['approved', 'processing', 'failed'].includes(refund.status)) {
        throw new ConflictError('REFUND_NOT_APPROVED', `Refund ${refund.reference} is ${refund.status} and cannot be confirmed.`);
      }
      const payment = await this.requirePayment(tx, refund.paymentId, true);
      const confirmedAt = input.occurredAt ?? new Date();
      const now = new Date();
      const transactionReference = await nextTransactionReference(this.refs, tx);
      await tx
        .update(refunds)
        .set({
          status: 'succeeded',
          providerRefundId: refund.providerRefundId ?? input.providerRefundId ?? null,
          transactionReference,
          confirmedAt,
          failedAt: null,
          failureMessage: null,
          updatedAt: now,
          rowVersion: sql`${refunds.rowVersion} + 1`,
        })
        .where(eq(refunds.id, refund.id));
      const refundedCents = payment.refundedCents + refund.amountCents;
      const refundedUnits = Math.min(payment.units, payment.refundedUnits + refund.unitsConcerned);
      await tx
        .update(payments)
        .set({
          refundedCents,
          refundedUnits,
          status: refundedCents >= payment.amountCents ? 'refunded' : 'partially_refunded',
          updatedAt: now,
          rowVersion: sql`${payments.rowVersion} + 1`,
        })
        .where(eq(payments.id, payment.id));

      if (payment.purpose === 'export_fee' && payment.billingEventId) {
        const [event] = await tx.select().from(billingEvents).where(eq(billingEvents.id, payment.billingEventId)).for('update');
        if (event && event.paidPaymentId === payment.id) {
          const eventCents = event.refundedCents + refund.amountCents;
          const eventUnits = Math.min(event.paidUnits, event.reversedUnits + refund.unitsConcerned);
          await tx
            .update(billingEvents)
            .set({
              refundedCents: eventCents,
              reversedUnits: eventUnits,
              status: eventCents >= payment.amountCents ? 'refunded' : 'partially_refunded',
              updatedAt: now,
              rowVersion: sql`${billingEvents.rowVersion} + 1`,
            })
            .where(eq(billingEvents.id, event.id));
        }
        if (refund.unitsConcerned > 0) {
          await this.ledger.post({
            companyId: payment.companyId,
            entryType: 'reversal',
            units: refund.unitsConcerned,
            deltas: movements.none(),
            amountCents: -refund.amountCents,
            jobId: payment.jobId,
            billingEventId: payment.billingEventId,
            paymentId: payment.id,
            refundId: refund.id,
            planVersionId: payment.planVersionId,
            idempotencyKey: `refund:${refund.id}:reversal`,
            description: `Refund ${transactionReference} of ${payment.reference}`,
            reason: REFUND_REASON_LABELS[refund.reasonCode],
            createdBy: refund.requestedBy,
            approvedBy: refund.approvedBy,
          });
        }
      } else if (payment.purpose === 'credit_purchase' && payment.creditPurchaseId && refund.unitsConcerned > 0) {
        const [purchase] = await tx.select().from(creditPurchases).where(eq(creditPurchases.id, payment.creditPurchaseId)).for('update');
        const units = Math.min(refund.unitsConcerned, purchase.unitsRemaining);
        if (units > 0) {
          await this.ledger.post({
            companyId: payment.companyId,
            entryType: 'reversal',
            units,
            deltas: movements.debit(units),
            amountCents: -refund.amountCents,
            creditPurchaseId: purchase.id,
            paymentId: payment.id,
            refundId: refund.id,
            planVersionId: purchase.planVersionId,
            idempotencyKey: `refund:${refund.id}:reversal`,
            description: `Refund ${transactionReference} of credit purchase ${purchase.number}`,
            reason: REFUND_REASON_LABELS[refund.reasonCode],
            createdBy: refund.requestedBy,
            approvedBy: refund.approvedBy,
          });
          await tx
            .update(creditPurchases)
            .set({ unitsRemaining: purchase.unitsRemaining - units, updatedAt: now, rowVersion: sql`${creditPurchases.rowVersion} + 1` })
            .where(eq(creditPurchases.id, purchase.id));
        }
      }
      await this.settlement.notifyRefundConfirmed(refund.id, payment.id, tx);
      await this.audit.record(
        {
          action: 'payments.refund_confirmed',
          entityType: 'refund',
          entityId: refund.id,
          companyId: refund.companyId,
          jobId: payment.jobId,
          summary: `Refund ${refund.reference} confirmed by the provider as ${transactionReference}: ${aud(refund.amountCents)} back on ${payment.reference}.`,
          before: { status: refund.status },
          after: { status: 'succeeded', transactionReference },
          actorType: 'provider',
          actorLabel: 'Payment service',
        },
        tx,
      );
      await this.notifier.notify(
        {
          userIds: [...new Set([refund.requestedBy, refund.approvedBy].filter((x): x is string => !!x))],
          companyId: null,
          type: 'payments.refund_confirmed',
          title: `Refund ${refund.reference} completed`,
          body: `${aud(refund.amountCents)} was returned on ${payment.reference} (${transactionReference}).`,
          severity: 'success',
          link: `/transactions/${payment.id}`,
          entityType: 'refund',
          entityId: refund.id,
        },
        tx,
      );
      return true;
    });
  }

  /** Provider declined or failed the refund: reconciliation item and notification. */
  async markFailed(refundId: string, message: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const refund = await this.requireRefund(tx, refundId, true);
      if (!['approved', 'processing'].includes(refund.status)) return;
      const payment = await this.requirePayment(tx, refund.paymentId);
      const now = new Date();
      const safe = message.slice(0, 300);
      await tx.update(refunds).set({ status: 'failed', failedAt: now, failureMessage: safe, updatedAt: now, rowVersion: sql`${refunds.rowVersion} + 1` }).where(eq(refunds.id, refund.id));
      await this.items.open(
        {
          provider: payment.provider ?? 'sandbox',
          mode: payment.mode,
          providerReference: refund.providerRefundId ?? refund.reference,
          reason: 'refund_failed',
          companyId: refund.companyId,
          paymentId: payment.id,
          refundId: refund.id,
          billingEventId: payment.billingEventId,
          amountCents: refund.amountCents,
          details: { localStatus: 'failed', note: safe },
        },
        tx,
      );
      await this.audit.record(
        { action: 'payments.refund_failed', entityType: 'refund', entityId: refund.id, companyId: refund.companyId, summary: `Refund ${refund.reference} failed: ${safe}`, before: { status: refund.status }, after: { status: 'failed' }, actorType: 'provider', actorLabel: 'Payment service' },
        tx,
      );
      await this.notifier.notify(
        { userIds: [...new Set([refund.requestedBy, refund.approvedBy].filter((x): x is string => !!x))], companyId: null, type: 'payments.refund_failed', title: `Refund ${refund.reference} failed`, body: safe, severity: 'critical', link: `/transactions/${payment.id}`, entityType: 'refund', entityId: refund.id },
        tx,
      );
    });
  }

  // ------------------------------------------------------------------ helpers

  private assertDecidable(refund: RefundRow, userId: string, rowVersion?: number): void {
    if (refund.status !== 'pending_approval') throw new ConflictError('REFUND_NOT_PENDING', `Refund ${refund.reference} is no longer awaiting approval.`);
    if (refund.requestedBy === userId) throw new ForbiddenError('You cannot approve or reject your own refund request.', 'SELF_APPROVAL_NOT_ALLOWED');
    if (refund.approverId !== userId) throw new ForbiddenError('Only the named approver can decide this refund.', 'NOT_NAMED_APPROVER');
    if (rowVersion !== undefined && rowVersion !== refund.rowVersion) throw ConflictError.stale('refund request');
  }

  private async eligibleApprovers(tx: Tx, excludeUserId: string): Promise<RefundApproverOption[]> {
    const rows = rowsOf<{ id: string; first_name: string; last_name: string; title: string | null }>(
      await tx.execute(sql`select distinct on (u.id) u.id, u.first_name, u.last_name, pm.title
        from platform_memberships pm
        join users u on u.id = pm.user_id
        join role_permissions rp on rp.role_id = pm.role_id
        where pm.status = 'active' and u.status = 'active' and rp.permission = ${REFUND_PERMISSION} and u.id <> ${excludeUserId}
        order by u.id`),
    );
    return rows.map((r) => ({ id: r.id, name: `${r.first_name} ${r.last_name}`.trim(), title: r.title })).sort((a, b) => a.name.localeCompare(b.name, 'en-AU'));
  }

  private async requirePayment(tx: Tx, id: string, lock = false): Promise<PaymentRow> {
    if (!UUID.test(id)) throw new NotFoundError('Transaction', "We can't find this transaction.");
    const q = tx.select().from(payments).where(eq(payments.id, id)).limit(1);
    const [row] = lock ? await q.for('update') : await q;
    if (!row) throw new NotFoundError('Transaction', "We can't find this transaction.");
    return row;
  }

  private async requireRefund(tx: Tx, id: string, lock = false): Promise<RefundRow> {
    if (!UUID.test(id)) throw new NotFoundError('Refund', "We can't find this refund request.");
    const q = tx.select().from(refunds).where(eq(refunds.id, id)).limit(1);
    const [row] = lock ? await q.for('update') : await q;
    if (!row) throw new NotFoundError('Refund', "We can't find this refund request.");
    return row;
  }
}
