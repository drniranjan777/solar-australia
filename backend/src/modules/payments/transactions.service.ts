import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import { can } from '../../common/auth/decorators';
import { RequestContext } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { exportCsv } from '../../common/http/csv';
import { likePattern, offsetOf, paged } from '../../common/http/pagination';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { companies, payments, refunds } from '../../database/schema';
import { resolvePeriod, type Period } from '../ledger/ledger-period';
import { platformTimezone, platformToday, readSetting, userNames } from '../plans/plan-settings';
import type {
  AttentionItem,
  AttentionPage,
  RefundRequestView,
  TimelineItem,
  TransactionDetail,
  TransactionItem,
  TransactionPage,
  TransactionTotals,
} from './dto/payments.response';
import { ProviderRegistry } from './provider-registry';
import {
  FAILURE_CATEGORY_LABELS,
  RECONCILIATION_REASON_LABELS,
  REFUND_REASON_LABELS,
  REFUND_STATUS_LABELS,
  TRANSACTION_STATUS_LABELS,
  TRANSACTION_TYPE_LABELS,
  aud,
  paymentDisplayStatus,
  paymentEventLabel,
  refundDisplayStatus,
  type TransactionStatus,
  type TransactionType,
} from './payment-labels';
import { UUID } from './references';
import { RefundsService } from './refunds.service';

type PaymentRow = typeof payments.$inferSelect;
type RefundRow = typeof refunds.$inferSelect;

export interface TransactionFilters {
  q?: string;
  companyId?: string;
  type?: string;
  status?: string;
  environment?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

interface TxRow {
  kind: 'payment' | 'refund';
  id: string;
  payment_id: string;
  reference: string;
  occurred_at: Date | string;
  company_id: string;
  company_code: string;
  company_name: string;
  type: TransactionType;
  subject: string | null;
  units: number;
  amount_cents: number | string;
  status: TransactionStatus;
  mode: string;
  provider_reference: string | null;
}

/** Payment statuses that mean money was captured. */
const CAPTURED = sql`('succeeded', 'refunded', 'partially_refunded')`;
/** Billing event statuses after which a failed attempt no longer needs anyone (paid by a retry, or cancelled). */
const EVENT_CLOSED = sql`('paid', 'covered', 'refunded', 'partially_refunded', 'cancelled', 'superseded')`;

/**
 * Read side of UI-05 and S16: payment attempts and confirmed refunds in one list (TX-#### share one
 * sequence), KPIs on a cash basis by transaction date (BRD p5 "What the reports count"), the "Needs
 * attention" queue (open reconciliation items, failed attempts nobody has retried, refunds awaiting
 * approval), the CSV export (provider references only, never card data) and the transaction detail with
 * its provider/export timeline.
 */
@Injectable()
export class TransactionsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly registry: ProviderRegistry,
    private readonly refundsService: RefundsService,
  ) {}

  async list(filters: TransactionFilters): Promise<TransactionPage> {
    return this.db.tx(async (tx) => {
      const { period, tz } = await this.period(tx, filters);
      const { limit, offset } = offsetOf(filters);
      const base = this.filtered(period, tz, filters);
      const [{ total }] = rowsOf<{ total: number }>(await tx.execute(sql`${base} select count(*)::int as total from f`));
      const rows = rowsOf<TxRow>(await tx.execute(sql`${base} select * from f order by f.occurred_at desc, f.reference desc limit ${limit} offset ${offset}`));
      return {
        ...paged(rows.map(toItem), Number(total), filters),
        totals: await this.totals(tx, period, tz, filters),
        from: period.from,
        to: period.to,
      };
    });
  }

  async attention(filters: { companyId?: string; from?: string; to?: string; page?: number; pageSize?: number }): Promise<AttentionPage> {
    return this.db.tx(async (tx) => {
      const { period, tz } = await this.period(tx, filters);
      const { limit, offset } = offsetOf(filters);
      const base = this.attentionSql(period, tz, filters.companyId ?? null);
      const [{ total }] = rowsOf<{ total: number }>(await tx.execute(sql`${base} select count(*)::int as total from a`));
      const rows = rowsOf<{
        kind: AttentionItem['kind'];
        id: string;
        received_at: Date | string;
        source_label: string;
        company_id: string | null;
        company_code: string | null;
        company_name: string | null;
        amount_cents: number | string | null;
        reason: string;
        payment_id: string | null;
        reference: string | null;
      }>(await tx.execute(sql`${base} select * from a order by a.received_at desc, a.id limit ${limit} offset ${offset}`));
      return paged(
        rows.map((r) => ({
          kind: r.kind,
          id: r.id,
          receivedAt: new Date(r.received_at).toISOString(),
          sourceLabel: r.source_label,
          company: r.company_id ? { id: r.company_id, code: r.company_code ?? '', tradingName: r.company_name ?? '' } : null,
          amountCents: r.amount_cents === null ? null : Number(r.amount_cents),
          reason: r.reason,
          reasonLabel: attentionReasonLabel(r.kind, r.reason),
          paymentId: r.payment_id,
          reference: r.reference,
        })),
        Number(total),
        filters,
      );
    });
  }

  /** UI-05 "Export CSV" (audited as transactions.exported). */
  async export(res: Response, filters: TransactionFilters): Promise<void> {
    const { rows, tz, period } = await this.db.tx(async (tx) => {
      const { period, tz } = await this.period(tx, filters);
      const rows = rowsOf<TxRow>(await tx.execute(sql`${this.filtered(period, tz, filters)} select * from f order by f.occurred_at desc, f.reference desc limit 50001`));
      return { rows, tz, period };
    });
    await exportCsv<TxRow>(res, this.audit, {
      entity: 'transactions',
      entityType: 'payment',
      filename: `solara-transactions_${period.from}_${period.to}`,
      timeZone: tz,
      companyId: null,
      filters: { ...filters, from: period.from, to: period.to, page: undefined, pageSize: undefined },
      rows,
      columns: [
        { header: 'reference', value: (r) => r.reference },
        { header: 'occurred_at_local', value: (r) => new Date(r.occurred_at), format: 'datetime' },
        { header: 'occurred_at_utc', value: (r) => new Date(r.occurred_at).toISOString() },
        { header: 'company_code', value: (r) => r.company_code },
        { header: 'company_name', value: (r) => r.company_name },
        { header: 'type', value: (r) => TRANSACTION_TYPE_LABELS[r.type] ?? r.type },
        { header: 'job_or_purchase', value: (r) => r.subject },
        { header: 'units', value: (r) => Number(r.units), format: 'integer' },
        { header: 'amount_aud', value: (r) => Number(r.amount_cents), format: 'aud' },
        { header: 'currency', value: () => 'AUD' },
        { header: 'status', value: (r) => TRANSACTION_STATUS_LABELS[r.status] ?? r.status },
        { header: 'environment', value: (r) => r.mode },
        { header: 'provider_reference', value: (r) => r.provider_reference },
      ],
    });
  }

  /** S16 detail of a payment or a confirmed refund (reversal). */
  async detail(transactionId: string): Promise<TransactionDetail> {
    if (!UUID.test(transactionId)) throw new NotFoundError('Transaction', "We can't find this transaction.");
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const [payment] = await tx.select().from(payments).where(eq(payments.id, transactionId)).limit(1);
      if (payment) return this.paymentDetail(tx, payment, actor);
      const [refund] = await tx.select().from(refunds).where(and(eq(refunds.id, transactionId), eq(refunds.status, 'succeeded'))).limit(1);
      if (!refund) throw new NotFoundError('Transaction', "We can't find this transaction.");
      const [original] = await tx.select().from(payments).where(eq(payments.id, refund.paymentId)).limit(1);
      return this.refundDetail(tx, refund, original);
    });
  }

  // ------------------------------------------------------------------ detail builders

  private async paymentDetail(tx: Tx, p: PaymentRow, actor: ReturnType<typeof RequestContext.requireActor>): Promise<TransactionDetail> {
    const company = await this.company(tx, p.companyId);
    const [ctx] = rowsOf<{ job_number: string | null; quote_number: string | null; pv_rate: number | null; battery_rate: number | null; purchase_number: string | null; unit_price: number | null }>(
      await tx.execute(sql`select j.job_number, q.number as quote_number, coalesce(q.pv_rate_cents, pv.pv_rate_cents) as pv_rate,
          coalesce(q.battery_rate_cents, pv.battery_rate_cents) as battery_rate, cp.number as purchase_number, cp.unit_price_cents as unit_price
        from payments p
        left join jobs j on j.id = p.job_id
        left join fee_quotes q on q.id = p.quote_id
        left join plan_versions pv on pv.id = p.plan_version_id
        left join credit_purchases cp on cp.id = p.credit_purchase_id
        where p.id = ${p.id}`),
    );
    const refundRows = await tx.select().from(refunds).where(eq(refunds.paymentId, p.id)).orderBy(refunds.createdAt);
    const views = await this.refundViews(tx, refundRows);
    const open = views.find((r) => ['pending_approval', 'approved', 'processing'].includes(r.status)) ?? null;
    const entitlement = await this.refundsService.entitlement(tx, p);
    const status = paymentDisplayStatus(p.status);
    const lookupCooldown = Number(await readSetting<number>(tx, 'billing.paymentLookupCooldownSeconds')) || 30;
    const nextLookupAt = p.lastProviderLookupAt ? new Date(p.lastProviderLookupAt.getTime() + lookupCooldown * 1000) : null;
    const timeline = await this.timeline(tx, p, refundRows);
    const pvRate = p.purpose === 'credit_purchase' ? (ctx?.unit_price ?? null) : (ctx?.pv_rate ?? null);
    const batteryRate = p.purpose === 'credit_purchase' ? (ctx?.unit_price ?? null) : (ctx?.battery_rate ?? null);
    return {
      id: p.id,
      kind: 'payment',
      paymentId: p.id,
      reference: p.reference,
      eventLabel: paymentEventLabel(p.purpose, p.status),
      type: p.purpose === 'credit_purchase' ? 'credit_purchase' : 'export_payment',
      typeLabel: TRANSACTION_TYPE_LABELS[p.purpose === 'credit_purchase' ? 'credit_purchase' : 'export_payment'],
      company,
      status,
      statusLabel: TRANSACTION_STATUS_LABELS[status],
      mode: p.mode,
      provider: p.provider,
      providerLabel: p.provider ? (this.registry.get(p.provider)?.label ?? p.provider) : null,
      providerPaymentId: p.providerPaymentId,
      method: p.method,
      units: p.units,
      creditsAppliedUnits: p.creditsAppliedUnits,
      pvRateCents: pvRate === null ? null : Number(pvRate),
      batteryRateCents: batteryRate === null ? null : Number(batteryRate),
      amountCents: p.amountCents,
      refundedCents: p.refundedCents,
      refundedUnits: p.refundedUnits,
      createdAt: p.createdAt.toISOString(),
      confirmedAt: p.confirmedAt?.toISOString() ?? null,
      verifiedVia: p.verifiedVia,
      failureCategory: p.failureCategory,
      failureLabel: p.failureCategory ? (FAILURE_CATEGORY_LABELS[p.failureCategory] ?? p.failureCategory) : null,
      failureMessage: p.failureMessage,
      job: p.jobId && ctx?.job_number ? { id: p.jobId, reference: ctx.job_number } : null,
      quote: p.quoteId && ctx?.quote_number ? { id: p.quoteId, reference: ctx.quote_number } : null,
      creditPurchase: p.creditPurchaseId && ctx?.purchase_number ? { id: p.creditPurchaseId, reference: ctx.purchase_number } : null,
      original: null,
      timeline,
      refundable: {
        maximumCents: entitlement.maxCents,
        unitsRemaining: entitlement.maxUnits,
        unusedCreditUnits: entitlement.unusedCreditUnits,
        refundable: entitlement.refundable && !open,
        reason: open ? `Refund ${open.reference} is already open for this transaction.` : entitlement.reason,
      },
      openRefund: open,
      refunds: views,
      nextLookupAt: nextLookupAt?.toISOString() ?? null,
      viewer: {
        canRequestRefund: can(actor, 'platform.payments.refund') && entitlement.refundable && !open,
        canDecide: !!open && open.status === 'pending_approval' && open.approver.id === actor.userId && can(actor, 'platform.payments.refund'),
        canWithdraw: !!open && open.status === 'pending_approval' && open.requestedBy.id === actor.userId,
        canVerify:
          ['created', 'pending'].includes(p.status) &&
          !!p.provider &&
          !!(p.providerSessionId || p.providerPaymentId) &&
          (can(actor, 'platform.payments.manage') || can(actor, 'platform.payments.reconcile')),
      },
      rowVersion: p.rowVersion,
    };
  }

  private async refundDetail(tx: Tx, r: RefundRow, original: PaymentRow): Promise<TransactionDetail> {
    const company = await this.company(tx, r.companyId);
    const [view] = await this.refundViews(tx, [r]);
    const [job] = original.jobId ? rowsOf<{ job_number: string }>(await tx.execute(sql`select job_number from jobs where id = ${original.jobId}`)) : [];
    return {
      id: r.id,
      kind: 'refund',
      paymentId: original.id,
      reference: r.transactionReference ?? r.reference,
      eventLabel: 'Reversal',
      type: 'refund',
      typeLabel: TRANSACTION_TYPE_LABELS.refund,
      company,
      status: 'refunded',
      statusLabel: TRANSACTION_STATUS_LABELS.refunded,
      mode: original.mode,
      provider: original.provider,
      providerLabel: original.provider ? (this.registry.get(original.provider)?.label ?? original.provider) : null,
      providerPaymentId: r.providerRefundId,
      method: original.method,
      units: r.unitsConcerned,
      creditsAppliedUnits: 0,
      pvRateCents: null,
      batteryRateCents: null,
      amountCents: r.amountCents,
      refundedCents: r.amountCents,
      refundedUnits: r.unitsConcerned,
      createdAt: r.createdAt.toISOString(),
      confirmedAt: r.confirmedAt?.toISOString() ?? null,
      verifiedVia: null,
      failureCategory: null,
      failureLabel: null,
      failureMessage: null,
      job: original.jobId && job ? { id: original.jobId, reference: job.job_number } : null,
      quote: null,
      creditPurchase: null,
      original: { id: original.id, reference: original.reference },
      timeline: await this.timeline(tx, original, [r], true),
      refundable: { maximumCents: 0, unitsRemaining: 0, unusedCreditUnits: null, refundable: false, reason: `This is a reversal of ${original.reference}.` },
      openRefund: null,
      refunds: [view],
      nextLookupAt: null,
      viewer: { canRequestRefund: false, canDecide: false, canWithdraw: false, canVerify: false },
      rowVersion: r.rowVersion,
    };
  }

  private async refundViews(tx: Tx, rows: RefundRow[]): Promise<RefundRequestView[]> {
    const names = await userNames(tx, rows.flatMap((r) => [r.requestedBy, r.approverId]));
    return rows.map((r) => {
      const display = refundDisplayStatus(r.status);
      return {
        id: r.id,
        reference: r.reference,
        amountCents: r.amountCents,
        unitsConcerned: r.unitsConcerned,
        pvUnits: r.pvUnits,
        batteryUnits: r.batteryUnits,
        reasonCode: r.reasonCode,
        reasonLabel: REFUND_REASON_LABELS[r.reasonCode] ?? r.reasonCode,
        reason: r.reason,
        status: r.status,
        displayStatus: display,
        statusLabel: REFUND_STATUS_LABELS[display] ?? display,
        requestedBy: { id: r.requestedBy, name: names.get(r.requestedBy) ?? 'Former user' },
        requestedAt: r.createdAt.toISOString(),
        approver: { id: r.approverId, name: names.get(r.approverId) ?? 'Former user' },
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        transactionReference: r.transactionReference,
        confirmedAt: r.confirmedAt?.toISOString() ?? null,
        failureMessage: r.failureMessage,
        rowVersion: r.rowVersion,
      };
    });
  }

  /** S16 "Event timeline", oldest first. Refund-only timelines skip the payment's own events. */
  private async timeline(tx: Tx, p: PaymentRow, refundRows: RefundRow[], refundOnly = false): Promise<TimelineItem[]> {
    const items: Omit<TimelineItem, 'auditEventId'>[] = [];
    const add = (id: string, kind: string, title: string, at: Date | string | null | undefined, reference: string | null, status: string, statusLabel: string, tone: string) => {
      if (at) items.push({ id, kind, title, occurredAt: new Date(at).toISOString(), reference, status, statusLabel, tone });
    };
    const entityIds = [p.id, ...refundRows.map((r) => r.id)];

    if (!refundOnly) {
      if (p.method !== 'credits') {
        const [quote] = p.quoteId ? rowsOf<{ number: string }>(await tx.execute(sql`select number from fee_quotes where id = ${p.quoteId}`)) : [];
        add(`${p.id}:checkout`, 'checkout_started', 'Checkout started', p.createdAt, quote?.number ?? p.reference, 'pending', 'Pending', 'b');
      }
      const reservations = rowsOf<{ id: string; reference: string; units: number; created_at: Date; consumed_at: Date | null; released_at: Date | null; status: string }>(
        await tx.execute(sql`select id, reference, units, created_at, consumed_at, released_at, status from credit_reservations where payment_id = ${p.id} order by created_at`),
      );
      for (const r of reservations) {
        add(`${r.id}:hold`, 'credits_reserved', 'Credits reserved', r.created_at, `${r.reference} • ${Number(r.units).toLocaleString('en-AU')} units`, 'reserved', 'Reserved', 'b');
        add(`${r.id}:used`, 'credits_used', 'Credits used', r.consumed_at, r.reference, 'used', 'Used', 'g');
        add(`${r.id}:released`, 'reservation_released', 'Reservation released', r.released_at, r.reference, 'released', 'Released', 'n');
      }
      const events = rowsOf<{ id: string; provider_event_id: string; event_type: string; status: string; provider_created_at: Date | null; received_at: Date }>(
        await tx.execute(sql`select id, provider_event_id, event_type, status, provider_created_at, received_at from payment_webhook_events
          where payment_id = ${p.id} and refund_id is null order by received_at`),
      );
      let sawSuccess = false;
      let sawFailure = false;
      for (const e of events) {
        const ref = `event ${shortId(e.provider_event_id)}`;
        const type = e.event_type.toLowerCase();
        if (e.status === 'duplicate' || e.status === 'out_of_order') {
          add(e.id, 'provider_event', e.status === 'duplicate' ? 'Duplicate provider event' : 'Late provider event', e.received_at, ref, e.status, e.status === 'duplicate' ? 'Duplicate' : 'Out of order', 'n');
        } else if (e.status === 'unmatched') {
          add(e.id, 'provider_event', 'Provider event not matched', e.received_at, ref, 'unmatched', 'Unmatched', 'r');
        } else if (/(completed|succeeded)/.test(type) && e.status === 'processed') {
          sawSuccess = true;
          add(e.id, 'payment_verified', 'Payment verified', e.received_at, ref, 'paid', 'Paid', 'g');
        } else if (/(failed)/.test(type) && e.status === 'processed') {
          sawFailure = true;
          add(e.id, 'payment_declined', 'Payment declined', e.received_at, ref, 'failed', 'Failed', 'r');
        } else if (/(expired)/.test(type) && e.status === 'processed') {
          sawFailure = true;
          add(e.id, 'checkout_expired', 'Checkout expired', e.received_at, ref, 'expired', 'Expired', 'n');
        } else if (/(cancel)/.test(type) && e.status === 'processed') {
          sawFailure = true;
          add(e.id, 'checkout_cancelled', 'Checkout cancelled', e.received_at, ref, 'cancelled', 'Cancelled', 'n');
        }
      }
      if (p.confirmedAt && !sawSuccess) {
        const via = p.verifiedVia === 'provider_lookup' ? 'provider look-up' : p.verifiedVia === 'manual_reconciliation' ? 'manual reconciliation' : p.verifiedVia === 'credits_only' ? 'prepaid credits' : 'webhook';
        add(`${p.id}:verified`, 'payment_verified', p.verifiedVia === 'credits_only' ? 'Settled with credits' : 'Payment verified', p.confirmedAt, via, 'paid', 'Paid', 'g');
      }
      if (!sawFailure && ['failed', 'expired', 'cancelled'].includes(p.status)) {
        const at = p.failedAt ?? p.expiredAt ?? p.cancelledAt ?? p.updatedAt;
        const label = p.failureCategory ? (FAILURE_CATEGORY_LABELS[p.failureCategory] ?? p.failureCategory) : null;
        const title = p.status === 'failed' ? 'Payment declined' : p.status === 'expired' ? 'Checkout expired' : 'Checkout cancelled';
        add(`${p.id}:failed`, `payment_${p.status}`, title, at, label, p.status, TRANSACTION_STATUS_LABELS[p.status as TransactionStatus], p.status === 'failed' ? 'r' : 'n');
      }
      const invoices = rowsOf<{ id: string; number: string; issued_at: Date; delivery: string | null }>(
        await tx.execute(sql`select i.id, i.number, i.issued_at,
            (select md.status from message_deliveries md where md.related_entity_type = 'invoice' and md.related_entity_id = i.id order by md.queued_at desc limit 1) as delivery
          from invoices i where i.payment_id = ${p.id} and i.kind <> 'credit_note' order by i.issued_at`),
      );
      for (const i of invoices) {
        const d = i.delivery;
        const [status, label, tone] =
          d === 'failed' || d === 'bounced'
            ? ['failed', 'Failed', 'r']
            : d === 'sent' || d === 'delivered'
              ? ['sent', 'Sent', 'g']
              : d
                ? ['retry', 'Retry', 'y']
                : ['issued', 'Issued', 'g'];
        add(i.id, 'receipt_generated', 'Receipt generated', i.issued_at, i.number, status, label, tone);
      }
      // Export releases (report_exports) are tenant-private (customer content): platform scope sees the
      // billing event's paid state instead, so the timeline ends at the receipt.
    }

    for (const r of refundRows) {
      add(`${r.id}:requested`, 'refund_requested', 'Refund requested', r.createdAt, `${r.reference} • ${aud(r.amountCents)}`, 'awaiting_approval', 'Awaiting approval', 'y');
      if (r.status === 'rejected') add(`${r.id}:rejected`, 'refund_rejected', 'Refund rejected', r.decidedAt, r.reference, 'rejected', 'Rejected', 'r');
      if (r.status === 'withdrawn') add(`${r.id}:withdrawn`, 'refund_withdrawn', 'Refund withdrawn', r.withdrawnAt, r.reference, 'withdrawn', 'Withdrawn', 'n');
      if (r.approvedBy && r.decidedAt) add(`${r.id}:approved`, 'refund_approved', 'Refund approved', r.decidedAt, r.reference, 'processing', 'Processing', 'b');
      if (r.status === 'succeeded') add(`${r.id}:confirmed`, 'refund_confirmed', 'Refund confirmed', r.confirmedAt, `${r.transactionReference} • −${aud(r.amountCents)}`, 'refunded', 'Refunded', 'b');
      if (r.status === 'failed') add(`${r.id}:failed`, 'refund_failed', 'Refund failed', r.failedAt, r.reference, 'failed', 'Failed', 'r');
    }

    // Link each item to the activity event recorded for it (S18-A), when one exists.
    const audits = rowsOf<{ id: string; entity_id: string; action: string }>(
      await tx.execute(sql`select distinct on (entity_id, action) id, entity_id, action from audit_logs
        where entity_id in (${sql.join(entityIds.map((id) => sql`${id}`), sql`, `)}) order by entity_id, action, created_at desc`),
    );
    const auditFor = (item: Omit<TimelineItem, 'auditEventId'>): string | null => {
      const action = TIMELINE_AUDIT_ACTIONS[item.kind];
      if (!action) return null;
      const entityId = item.kind.startsWith('refund_') ? item.id.split(':')[0] : p.id;
      return audits.find((a) => a.entity_id === entityId && a.action === action)?.id ?? null;
    };
    return items
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
      .map((item) => ({ ...item, auditEventId: auditFor(item) }));
  }

  // ------------------------------------------------------------------ SQL

  private async period(tx: Tx, filters: { from?: string; to?: string }): Promise<{ period: Period; tz: string }> {
    const tz = await platformTimezone(tx);
    return { period: resolvePeriod(filters.from, filters.to, await platformToday(tx)), tz };
  }

  /** CTE "f": payments and confirmed refunds as UI-05 rows, filtered. */
  private filtered(period: Period, tz: string, filters: TransactionFilters): SQL {
    const [lo, hi] = bounds(period, tz);
    const cid = filters.companyId ?? null;
    const type = filters.type ?? null;
    const status = filters.status ?? null;
    const env = filters.environment ?? null;
    const q = filters.q?.trim();
    const pattern = q && q.length >= 2 ? likePattern(q) : null;
    return sql`with subj as (
        select p.id as payment_id,
          case when p.purpose = 'credit_purchase' then cp.number
               when j.job_number is not null then j.job_number || coalesce(' • v' || be.job_version::text, '')
               else null end as subject,
          j.job_number
        from payments p
        left join jobs j on j.id = p.job_id
        left join billing_events be on be.id = p.billing_event_id
        left join credit_purchases cp on cp.id = p.credit_purchase_id
      ),
      u as (
        select 'payment'::text as kind, p.id, p.id as payment_id, p.reference,
          coalesce(p.confirmed_at, p.failed_at, p.cancelled_at, p.expired_at, p.created_at) as occurred_at, p.company_id,
          case when p.purpose = 'credit_purchase' then 'credit_purchase' else 'export_payment' end as type,
          p.units, p.amount_cents::bigint as amount_cents,
          case p.status when 'succeeded' then 'paid' when 'created' then 'pending' else p.status end as status,
          p.mode, p.provider_payment_id as provider_reference
        from payments p
        union all
        select 'refund', r.id, r.payment_id, r.transaction_reference, r.confirmed_at, r.company_id, 'refund',
          -r.units_concerned, -r.amount_cents::bigint, 'refunded', rp.mode, r.provider_refund_id
        from refunds r join payments rp on rp.id = r.payment_id
        where r.status = 'succeeded'
      ),
      f as (
        select u.*, c.code as company_code, c.trading_name as company_name, s.subject
        from u
        join companies c on c.id = u.company_id
        left join subj s on s.payment_id = u.payment_id
        where u.occurred_at >= ${lo} and u.occurred_at < ${hi}
          and (${cid}::uuid is null or u.company_id = ${cid}::uuid)
          and (${type}::text is null or u.type = ${type}::text)
          and (${status}::text is null or u.status = ${status}::text)
          and (${env}::text is null or u.mode = ${env}::text)
          and (${pattern}::text is null or u.reference ilike ${pattern} or c.trading_name ilike ${pattern} or c.code ilike ${pattern}
            or u.provider_reference ilike ${pattern} or s.job_number ilike ${pattern} or s.subject ilike ${pattern})
      )`;
  }

  /** UI-05 KPIs (company and environment filters apply; status and search do not). */
  private async totals(tx: Tx, period: Period, tz: string, filters: TransactionFilters): Promise<TransactionTotals> {
    const [lo, hi] = bounds(period, tz);
    const cid = filters.companyId ?? null;
    const env = filters.environment ?? null;
    const type = filters.type ?? null;
    const [row] = rowsOf<Record<string, number | string>>(
      await tx.execute(sql`select
        (select coalesce(sum(p.amount_cents), 0)::bigint from payments p
          where p.status in ${CAPTURED} and p.confirmed_at >= ${lo} and p.confirmed_at < ${hi}
            and (${cid}::uuid is null or p.company_id = ${cid}::uuid) and (${env}::text is null or p.mode = ${env}::text)
            and (${type}::text is null or ${type}::text = case when p.purpose = 'credit_purchase' then 'credit_purchase' else 'export_payment' end)) as captured,
        (select count(*)::int from payments p
          where p.status in ${CAPTURED} and p.amount_cents > 0 and p.confirmed_at >= ${lo} and p.confirmed_at < ${hi}
            and (${cid}::uuid is null or p.company_id = ${cid}::uuid) and (${env}::text is null or p.mode = ${env}::text)
            and (${type}::text is null or ${type}::text = case when p.purpose = 'credit_purchase' then 'credit_purchase' else 'export_payment' end)) as captured_count,
        (select coalesce(sum(r.amount_cents), 0)::bigint from refunds r join payments rp on rp.id = r.payment_id
          where r.status = 'succeeded' and r.confirmed_at >= ${lo} and r.confirmed_at < ${hi}
            and (${cid}::uuid is null or r.company_id = ${cid}::uuid) and (${env}::text is null or rp.mode = ${env}::text)
            and (${type}::text is null or ${type}::text in ('refund', case when rp.purpose = 'credit_purchase' then 'credit_purchase' else 'export_payment' end))) as refunded,
        (select count(*)::int from refunds r join payments rp on rp.id = r.payment_id
          where r.status = 'succeeded' and r.confirmed_at >= ${lo} and r.confirmed_at < ${hi}
            and (${cid}::uuid is null or r.company_id = ${cid}::uuid) and (${env}::text is null or rp.mode = ${env}::text)
            and (${type}::text is null or ${type}::text in ('refund', case when rp.purpose = 'credit_purchase' then 'credit_purchase' else 'export_payment' end))) as refund_count`),
    );
    const [counts] = rowsOf<{ kind: string; n: number }>(
      await tx.execute(sql`${this.attentionSql(period, tz, cid)}
        select count(*) filter (where kind = 'failed_payment')::int as failed, count(*) filter (where kind = 'reconciliation')::int as unmatched,
          count(*) filter (where kind = 'refund_approval')::int as approvals, count(*)::int as total from a`),
    ) as unknown as Array<{ failed: number; unmatched: number; approvals: number; total: number }>;
    const captured = Number(row.captured);
    const refunded = Number(row.refunded);
    return {
      capturedCents: captured,
      capturedCount: Number(row.captured_count),
      refundedCents: refunded,
      refundCount: Number(row.refund_count),
      netCents: captured - refunded,
      needsAttention: Number(counts.total),
      failedCount: Number(counts.failed),
      unmatchedCount: Number(counts.unmatched),
      refundApprovals: Number(counts.approvals),
    };
  }

  /**
   * CTE "a": the "Needs attention" queue. Open reconciliation items and refunds awaiting approval are not
   * range-bound (they stay until someone acts); failed attempts in the range count while their billing
   * event or credit purchase is still unpaid.
   */
  private attentionSql(period: Period, tz: string, companyId: string | null): SQL {
    const [lo, hi] = bounds(period, tz);
    return sql`with a as (
        select 'reconciliation'::text as kind, ri.id, ri.created_at as received_at,
          case when p.reference is not null then 'Payment ' || p.reference
               when ri.refund_id is not null then 'Refund ' || coalesce(rf.reference, '')
               else 'Provider event ' || case when length(ri.provider_reference) > 12 then left(ri.provider_reference, 4) || '…' || right(ri.provider_reference, 4) else ri.provider_reference end
          end as source_label,
          c.id as company_id, c.code as company_code, c.trading_name as company_name, ri.amount_cents::bigint as amount_cents, ri.reason,
          ri.payment_id, ri.reference
        from reconciliation_items ri
        left join payments p on p.id = ri.payment_id
        left join refunds rf on rf.id = ri.refund_id
        left join companies c on c.id = ri.company_id
        where ri.status = 'open' and (${companyId}::uuid is null or ri.company_id = ${companyId}::uuid)
        union all
        select 'failed_payment', p.id, coalesce(p.failed_at, p.updated_at), 'Failed payment ' || p.reference,
          c.id, c.code, c.trading_name, p.amount_cents::bigint, coalesce(p.failure_category, 'processing_error'), p.id, p.reference
        from payments p
        join companies c on c.id = p.company_id
        left join billing_events be on be.id = p.billing_event_id
        left join credit_purchases cp on cp.id = p.credit_purchase_id
        where p.status = 'failed' and coalesce(p.failed_at, p.updated_at) >= ${lo} and coalesce(p.failed_at, p.updated_at) < ${hi}
          and (${companyId}::uuid is null or p.company_id = ${companyId}::uuid)
          and not exists (select 1 from reconciliation_items x where x.payment_id = p.id and x.status = 'open')
          and ((be.id is not null and be.status not in ${EVENT_CLOSED}) or (cp.id is not null and cp.status <> 'paid'))
        union all
        select 'refund_approval', r.id, r.created_at, 'Refund ' || r.reference || ' on ' || p.reference,
          c.id, c.code, c.trading_name, r.amount_cents::bigint, 'refund_awaiting_approval', r.payment_id, r.reference
        from refunds r
        join payments p on p.id = r.payment_id
        join companies c on c.id = r.company_id
        where r.status = 'pending_approval' and (${companyId}::uuid is null or r.company_id = ${companyId}::uuid)
      )`;
  }

  private async company(tx: Tx, companyId: string) {
    const [c] = await tx.select({ id: companies.id, code: companies.code, tradingName: companies.tradingName }).from(companies).where(eq(companies.id, companyId)).limit(1);
    return c ?? { id: companyId, code: '', tradingName: 'Unknown company' };
  }

  /** Refunds awaiting approval named to this user (S16 approver view; used by notifications deep links). */
  async pendingApprovalsFor(userId: string): Promise<number> {
    return this.db.tx(async (tx) => {
      const rows = await tx.select({ id: refunds.id }).from(refunds).where(and(eq(refunds.approverId, userId), inArray(refunds.status, ['pending_approval'])));
      return rows.length;
    });
  }
}

/** Activity actions behind timeline items (S16 item click → S18-A). */
const TIMELINE_AUDIT_ACTIONS: Record<string, string> = {
  checkout_started: 'payments.checkout_started',
  payment_verified: 'payments.payment_succeeded',
  payment_declined: 'payments.payment_failed',
  payment_failed: 'payments.payment_failed',
  payment_expired: 'payments.payment_failed',
  payment_cancelled: 'payments.payment_failed',
  checkout_expired: 'payments.payment_failed',
  checkout_cancelled: 'payments.payment_failed',
  refund_requested: 'payments.refund_requested',
  refund_approved: 'payments.refund_approved',
  refund_rejected: 'payments.refund_rejected',
  refund_withdrawn: 'payments.refund_withdrawn',
  refund_confirmed: 'payments.refund_confirmed',
  refund_failed: 'payments.refund_failed',
};

function attentionReasonLabel(kind: AttentionItem['kind'], reason: string): string {
  if (kind === 'refund_approval') return 'Refund awaiting approval';
  if (kind === 'failed_payment') return FAILURE_CATEGORY_LABELS[reason] ?? 'Payment failed';
  return RECONCILIATION_REASON_LABELS[reason] ?? reason;
}

/** "…9832": the last four characters of a provider id. */
function shortId(id: string): string {
  return id.length > 8 ? `…${id.slice(-4)}` : id;
}

/** [start, end) instants of an inclusive local-date period. */
function bounds(period: Period, tz: string): [SQL, SQL] {
  return [sql`((${period.from}::date)::timestamp at time zone ${tz})`, sql`(((${period.to}::date) + 1)::timestamp at time zone ${tz})`];
}

function toItem(r: TxRow): TransactionItem {
  return {
    id: r.id,
    kind: r.kind,
    paymentId: r.payment_id,
    reference: r.reference,
    occurredAt: new Date(r.occurred_at).toISOString(),
    company: { id: r.company_id, code: r.company_code, tradingName: r.company_name },
    type: r.type,
    typeLabel: TRANSACTION_TYPE_LABELS[r.type] ?? r.type,
    subjectLabel: r.subject,
    units: Number(r.units),
    amountCents: Number(r.amount_cents),
    status: r.status,
    statusLabel: TRANSACTION_STATUS_LABELS[r.status] ?? r.status,
    mode: r.mode,
    providerReference: r.provider_reference,
  };
}
