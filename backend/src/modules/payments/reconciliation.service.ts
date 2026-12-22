import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { localIsoDate } from '../../common/utils/dates';
import { AuditService } from '../../core/audit/audit.service';
import { ReferenceService } from '../../core/references/reference.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { billingEvents, companies, feeQuotes, integrationSettings, paymentWebhookEvents, payments, reconciliationItems, reconciliationRuns } from '../../database/schema';
import { platformTimezone, readSetting, userNames } from '../plans/plan-settings';
import type { ResolveItemDto } from './dto/payments.dto';
import type { BillingEventCandidate, ReconciliationItemDetail } from './dto/payments.response';
import { GatewayService } from './gateway.service';
import { aud, RECONCILIATION_REASON_LABELS, RESOLUTION_LABELS } from './payment-labels';
import type { PaymentMode, ProviderTransaction } from './providers/payment-provider';
import { ReconciliationItems } from './reconciliation-items';
import { nextTransactionReference, UUID } from './references';
import { SettlementService } from './settlement.service';

type ItemRow = typeof reconciliationItems.$inferSelect;
type Resolution = ResolveItemDto['resolution'];

/** Billing event statuses that can still be paid (and so matched to a captured provider payment). */
const MATCHABLE_EVENT_STATUSES = ['open', 'quoted', 'reserved', 'pending_payment', 'failed'] as const;

/** Resolutions each reason allows (UI-05 "Resolve payment event"; BRD p12 reconciliation). */
export function allowedResolutions(reason: string, hasCapturedPayment: boolean): Resolution[] {
  switch (reason) {
    case 'unmatched':
    case 'missing_locally':
      return ['matched_to_billing_event', 'marked_for_refund', 'duplicate_no_action', 'investigated_no_action'];
    case 'duplicate':
    case 'late_success':
      return ['marked_for_refund', 'duplicate_no_action', 'investigated_no_action'];
    case 'amount_mismatch':
      return hasCapturedPayment ? ['marked_for_refund', 'investigated_no_action'] : ['marked_for_refund', 'investigated_no_action'];
    default:
      return ['investigated_no_action'];
  }
}

export interface DailyRunResult {
  provider: string;
  mode: PaymentMode;
  runDate: string;
  status: 'matched' | 'differences_found' | 'failed' | 'skipped';
  differenceCount: number;
}

/**
 * Manual resolution of reconciliation items (UI-05 resolve modal) and the daily provider reconciliation
 * (BRD p12: compare provider captures and refunds with local records; differences go to the queue).
 * "Match to billing event" re-verifies company, currency and amount server-side and settles through
 * SettlementService (verifiedVia manual_reconciliation), never by trusting the browser.
 */
@Injectable()
export class ReconciliationService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly refs: ReferenceService,
    private readonly gateway: GatewayService,
    private readonly settlement: SettlementService,
    private readonly items: ReconciliationItems,
  ) {}

  // ------------------------------------------------------------------ manual resolution

  async detail(itemId: string): Promise<ReconciliationItemDetail> {
    if (!UUID.test(itemId)) throw new NotFoundError('ReconciliationItem', "We can't find this payment event.");
    return this.db.tx(async (tx) => {
      const [item] = await tx.select().from(reconciliationItems).where(eq(reconciliationItems.id, itemId)).limit(1);
      if (!item) throw new NotFoundError('ReconciliationItem', "We can't find this payment event.");
      return this.toDetail(tx, item);
    });
  }

  /** Billing events a captured provider payment could belong to (unpaid, AUD, current quote). */
  async candidates(itemId: string, query: { companyId?: string; q?: string }): Promise<BillingEventCandidate[]> {
    if (!UUID.test(itemId)) throw new NotFoundError('ReconciliationItem', "We can't find this payment event.");
    return this.db.tx(async (tx) => {
      const [item] = await tx.select().from(reconciliationItems).where(eq(reconciliationItems.id, itemId)).limit(1);
      if (!item) throw new NotFoundError('ReconciliationItem', "We can't find this payment event.");
      const companyId = item.companyId ?? query.companyId ?? null;
      const q = query.q?.trim() || null;
      const rows = rowsOf<{
        id: string;
        company_id: string;
        code: string;
        trading_name: string;
        job_number: string | null;
        status: string;
        total_units: number;
        quote_number: string | null;
        quote_total: number | null;
      }>(
        await tx.execute(sql`select be.id, be.company_id, c.code, c.trading_name, j.job_number, be.status, be.total_units,
            q.number as quote_number, q.total_cents as quote_total
          from billing_events be
          join companies c on c.id = be.company_id
          left join jobs j on j.id = be.job_id
          left join fee_quotes q on q.id = be.current_quote_id
          where be.status in (${sql.join(MATCHABLE_EVENT_STATUSES.map((s) => sql`${s}`), sql`, `)})
            and (${companyId}::uuid is null or be.company_id = ${companyId}::uuid)
            and (${q}::text is null or j.job_number ilike ${`%${q ?? ''}%`} or q.number ilike ${`%${q ?? ''}%`} or c.trading_name ilike ${`%${q ?? ''}%`})
          order by (q.total_cents = ${item.amountCents ?? -1}) desc nulls last, be.created_at desc
          limit 25`),
      );
      return rows.map((r) => ({
        id: r.id,
        company: { id: r.company_id, code: r.code, tradingName: r.trading_name },
        jobNumber: r.job_number,
        status: r.status,
        totalUnits: Number(r.total_units),
        quoteNumber: r.quote_number,
        quoteTotalCents: r.quote_total === null ? null : Number(r.quote_total),
        amountMatches: r.quote_total !== null && item.amountCents !== null && Number(r.quote_total) === item.amountCents,
      }));
    });
  }

  async resolve(itemId: string, dto: ResolveItemDto): Promise<ReconciliationItemDetail> {
    if (!UUID.test(itemId)) throw new NotFoundError('ReconciliationItem', "We can't find this payment event.");
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const [item] = await tx.select().from(reconciliationItems).where(eq(reconciliationItems.id, itemId)).for('update');
      if (!item) throw new NotFoundError('ReconciliationItem', "We can't find this payment event.");
      if (item.status !== 'open') throw new ConflictError('ITEM_ALREADY_RESOLVED', `${item.reference} was already resolved.`);
      if (item.rowVersion !== dto.rowVersion) throw ConflictError.stale('ReconciliationItem');
      const captured = await this.capturedPayment(tx, item);
      if (!allowedResolutions(item.reason, !!captured).includes(dto.resolution)) {
        throw ValidationFailedError.field('resolution', `${RESOLUTION_LABELS[dto.resolution]} isn't available for "${RECONCILIATION_REASON_LABELS[item.reason]}".`);
      }

      let matchedPaymentId: string | null = null;
      if (dto.resolution === 'matched_to_billing_event') {
        if (!dto.billingEventId) throw ValidationFailedError.field('billingEventId', 'Choose the billing event this payment belongs to.');
        matchedPaymentId = await this.match(tx, item, dto.billingEventId);
      }

      let matchedCompanyId: string | null = null;
      if (matchedPaymentId && !item.companyId) {
        const [paid] = await tx.select({ companyId: payments.companyId }).from(payments).where(eq(payments.id, matchedPaymentId));
        matchedCompanyId = paid?.companyId ?? null;
      }

      const now = new Date();
      await tx
        .update(reconciliationItems)
        .set({
          // Recorded once when the item is matched (company_id_set_once trigger); never changed afterwards.
          ...(matchedCompanyId ? { companyId: matchedCompanyId } : {}),
          status: 'resolved',
          resolution: dto.resolution,
          resolvedBy: actor.userId,
          resolvedAt: now,
          resolutionNote: dto.reason,
          paymentId: item.paymentId ?? matchedPaymentId,
          billingEventId: dto.billingEventId ?? item.billingEventId,
          updatedAt: now,
          rowVersion: sql`${reconciliationItems.rowVersion} + 1`,
        })
        .where(eq(reconciliationItems.id, item.id));
      await this.audit.record(
        {
          action: 'payments.reconciliation_resolved',
          entityType: 'reconciliation_item',
          entityId: item.id,
          companyId: item.companyId ?? matchedCompanyId,
          summary: `${item.reference} resolved: ${RESOLUTION_LABELS[dto.resolution]}.`,
          before: { status: 'open', reason: item.reason },
          after: { status: 'resolved', resolution: dto.resolution, billingEventId: dto.billingEventId ?? null, paymentId: matchedPaymentId },
          reason: dto.reason,
        },
        tx,
      );
      const [updated] = await tx.select().from(reconciliationItems).where(eq(reconciliationItems.id, item.id));
      return this.toDetail(tx, updated);
    });
  }

  /**
   * Settles a captured provider payment against an unpaid billing event. The provider amount must equal
   * the current quote total in AUD, and the quote must not rely on prepaid credits (those need a hold).
   */
  private async match(tx: Tx, item: ItemRow, billingEventId: string): Promise<string> {
    const [event] = await tx.select().from(billingEvents).where(eq(billingEvents.id, billingEventId)).for('update');
    if (!event) throw ValidationFailedError.field('billingEventId', "We can't find this billing event.");
    if (item.companyId && event.companyId !== item.companyId) {
      throw ValidationFailedError.field('billingEventId', 'This billing event belongs to a different company from the payment.');
    }
    if (!(MATCHABLE_EVENT_STATUSES as readonly string[]).includes(event.status)) {
      throw new BusinessRuleError('BILLING_EVENT_NOT_PAYABLE', 'This billing event is already paid, covered or closed.');
    }
    if ((item.currency ?? 'AUD') !== 'AUD') throw new BusinessRuleError('CURRENCY_MISMATCH', 'Only AUD payments can be matched.');
    const [quote] = event.currentQuoteId ? await tx.select().from(feeQuotes).where(eq(feeQuotes.id, event.currentQuoteId)) : [];
    if (!quote) throw new BusinessRuleError('NO_QUOTE', 'This billing event has no fee quote to match against.');
    if (item.amountCents === null || quote.totalCents !== item.amountCents) {
      throw new BusinessRuleError(
        'AMOUNT_MISMATCH',
        `The provider amount (${item.amountCents === null ? 'unknown' : aud(item.amountCents)}) doesn't equal quote ${quote.number} (${aud(quote.totalCents)}).`,
      );
    }
    if (quote.creditsApplied > 0) {
      throw new BusinessRuleError('QUOTE_USES_CREDITS', `Quote ${quote.number} applies prepaid credits, so it can't be settled by a provider payment alone.`);
    }
    const [webhook] = item.webhookEventId ? await tx.select().from(paymentWebhookEvents).where(eq(paymentWebhookEvents.id, item.webhookEventId)) : [];
    const mode = (item.mode ?? webhook?.mode ?? 'sandbox') as PaymentMode;
    // The provider event must come from the merchant account configured for its environment.
    const merchant = item.details?.merchantId ?? webhook?.merchantId ?? null;
    if (merchant) {
      const [config] = await tx
        .select({ config: integrationSettings.config })
        .from(integrationSettings)
        .where(and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.mode, mode), eq(integrationSettings.provider, item.provider)));
      const configured = (config?.config as { merchantId?: string } | undefined)?.merchantId ?? null;
      if (configured && configured !== merchant) throw new BusinessRuleError('MERCHANT_MISMATCH', 'The provider event came from a different merchant account.');
    }
    const providerPaymentId = webhook?.providerPaymentId ?? item.providerReference;
    const [taken] = await tx
      .select({ id: payments.id, reference: payments.reference })
      .from(payments)
      .where(and(eq(payments.provider, item.provider as 'sandbox' | 'stripe'), eq(payments.providerPaymentId, providerPaymentId)));
    if (taken) throw new ConflictError('PROVIDER_PAYMENT_LINKED', `This provider payment is already linked to ${taken.reference}.`);

    const actor = RequestContext.requireActor();
    const units = quote.chargeablePvUnits + quote.chargeableBatteryUnits;
    const [open] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.billingEventId, event.id), sql`${payments.status} in ('created', 'pending')`))
      .for('update');
    let paymentId: string;
    if (open) {
      if (open.amountCents !== item.amountCents || open.method !== 'hosted') {
        throw new BusinessRuleError('OPEN_ATTEMPT_DIFFERS', `${open.reference} is open for this billing event with a different amount or method; check it with the provider first.`);
      }
      await tx.update(payments).set({ providerPaymentId, provider: item.provider as 'sandbox' | 'stripe', updatedAt: new Date() }).where(eq(payments.id, open.id));
      paymentId = open.id;
    } else {
      const reference = await nextTransactionReference(this.refs, tx);
      const [created] = await tx
        .insert(payments)
        .values({
          reference,
          companyId: event.companyId,
          purpose: 'export_fee',
          billingEventId: event.id,
          quoteId: quote.id,
          jobId: event.jobId,
          planVersionId: quote.planVersionId,
          method: 'hosted',
          units,
          provider: item.provider as 'sandbox' | 'stripe',
          mode,
          providerPaymentId,
          amountCents: item.amountCents,
          currency: 'AUD',
          status: 'pending',
          idempotencyKey: `reconciliation:${item.id}`,
          createdBy: actor.userId,
        })
        .returning({ id: payments.id });
      paymentId = created.id;
    }
    const outcome = await this.settlement.applySuccess(paymentId, {
      verifiedVia: 'manual_reconciliation',
      providerPaymentId,
      occurredAt: webhook?.providerCreatedAt ?? item.createdAt,
    });
    if (outcome !== 'applied') throw new BusinessRuleError('MATCH_NOT_APPLIED', 'The billing event could not be settled by this payment.');
    if (webhook) {
      await tx
        .update(paymentWebhookEvents)
        // An unmatched event records its company once matched (company_id_set_once trigger).
        .set({ status: 'processed', paymentId, processedAt: new Date(), ...(webhook.companyId ? {} : { companyId: event.companyId }) })
        .where(eq(paymentWebhookEvents.id, webhook.id));
    }
    return paymentId;
  }

  private async capturedPayment(tx: Tx, item: ItemRow) {
    if (!item.paymentId) return null;
    const [p] = await tx.select().from(payments).where(eq(payments.id, item.paymentId));
    return p && ['succeeded', 'refunded', 'partially_refunded'].includes(p.status) ? p : null;
  }

  private async toDetail(tx: Tx, item: ItemRow): Promise<ReconciliationItemDetail> {
    const [company] = item.companyId
      ? await tx.select({ id: companies.id, code: companies.code, tradingName: companies.tradingName }).from(companies).where(eq(companies.id, item.companyId))
      : [];
    const [payment] = item.paymentId ? await tx.select({ id: payments.id, reference: payments.reference }).from(payments).where(eq(payments.id, item.paymentId)) : [];
    const [webhook] = item.webhookEventId
      ? await tx
          .select({ eventType: paymentWebhookEvents.eventType, signatureValid: paymentWebhookEvents.signatureValid, receivedAt: paymentWebhookEvents.receivedAt })
          .from(paymentWebhookEvents)
          .where(eq(paymentWebhookEvents.id, item.webhookEventId))
      : [];
    const names = await userNames(tx, [item.resolvedBy]);
    const captured = await this.capturedPayment(tx, item);
    return {
      id: item.id,
      reference: item.reference,
      reason: item.reason,
      reasonLabel: RECONCILIATION_REASON_LABELS[item.reason] ?? item.reason,
      status: item.status,
      provider: item.provider,
      mode: item.mode,
      providerReference: item.providerReference,
      amountCents: item.amountCents,
      expectedAmountCents: item.details?.expectedAmountCents ?? null,
      currency: item.currency ?? 'AUD',
      receivedAt: (webhook?.receivedAt ?? item.createdAt).toISOString(),
      signature: webhook?.signatureValid ? 'verified' : null,
      providerEventType: webhook?.eventType ?? null,
      company: company ?? null,
      payment: payment ?? null,
      note: item.details?.note ?? null,
      allowedResolutions: item.status === 'open' ? allowedResolutions(item.reason, !!captured) : [],
      resolution: item.resolution,
      resolutionLabel: item.resolution ? RESOLUTION_LABELS[item.resolution] : null,
      resolvedBy: item.resolvedBy ? { id: item.resolvedBy, name: names.get(item.resolvedBy) ?? 'Former user' } : null,
      resolvedAt: item.resolvedAt?.toISOString() ?? null,
      resolutionNote: item.resolutionNote,
      rowVersion: item.rowVersion,
    };
  }

  // ------------------------------------------------------------------ daily reconciliation

  /** Runs yesterday's reconciliation once the configured time (billing.reconciliationRunTime) has passed. */
  async runDue(now = new Date()): Promise<DailyRunResult[]> {
    const { tz, runTime } = await this.db.systemTx(async (tx) => ({
      tz: await platformTimezone(tx),
      runTime: String((await readSetting<string>(tx, 'billing.reconciliationRunTime')) ?? '02:00'),
    }));
    const localTime = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    if (localTime < runTime) return [];
    const today = localIsoDate(now, tz);
    const yesterday = new Date(`${today}T00:00:00Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    return this.runForDate(yesterday.toISOString().slice(0, 10));
  }

  /** Reconciles one platform-local day for every configured gateway (idempotent per provider, mode and day). */
  async runForDate(runDate: string, options: { rerunFailed?: boolean } = {}): Promise<DailyRunResult[]> {
    const configs = await this.db.systemTx((tx) =>
      tx
        .select({ provider: integrationSettings.provider, mode: integrationSettings.mode })
        .from(integrationSettings)
        .where(and(eq(integrationSettings.kind, 'payments'), sql`${integrationSettings.status} in ('connected', 'untested', 'error')`)),
    );
    const results: DailyRunResult[] = [];
    for (const c of configs) results.push(await this.runOne(c.provider, c.mode as PaymentMode, runDate, options.rerunFailed ?? true));
    return results;
  }

  private async runOne(provider: string, mode: PaymentMode, runDate: string, rerunFailed: boolean): Promise<DailyRunResult> {
    const skipped: DailyRunResult = { provider, mode, runDate, status: 'skipped', differenceCount: 0 };
    const runId = await this.db.systemTx(async (tx) => {
      const [created] = await tx.insert(reconciliationRuns).values({ provider, mode, runDate, status: 'running' }).onConflictDoNothing().returning({ id: reconciliationRuns.id });
      if (created) return created.id;
      if (!rerunFailed) return null;
      const [retried] = await tx
        .update(reconciliationRuns)
        .set({ status: 'running', error: null, startedAt: new Date(), finishedAt: null })
        .where(and(eq(reconciliationRuns.provider, provider), eq(reconciliationRuns.mode, mode), eq(reconciliationRuns.runDate, runDate), eq(reconciliationRuns.status, 'failed')))
        .returning({ id: reconciliationRuns.id });
      return retried?.id ?? null;
    });
    if (!runId) return skipped;

    try {
      const gateway = await this.gateway.forPayment(provider, mode);
      if (!gateway) throw new Error(`No ${mode} configuration for ${provider}.`);
      const { lo, hi } = await this.db.systemTx(async (tx) => {
        const tz = await platformTimezone(tx);
        const [b] = rowsOf<{ lo: Date; hi: Date }>(
          await tx.execute(sql`select ((${runDate}::date)::timestamp at time zone ${tz}) as lo, (((${runDate}::date) + 1)::timestamp at time zone ${tz}) as hi`),
        );
        return { lo: new Date(b.lo), hi: new Date(b.hi) };
      });
      const remote = await gateway.provider.listTransactions(lo, hi, gateway.credentials);
      const result = await this.db.systemTx((tx) => this.compare(tx, runId, provider, mode, runDate, lo, hi, remote));
      return { provider, mode, runDate, ...result };
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 500) : 'Reconciliation failed.';
      await this.db.systemTx(async (tx) => {
        await tx.update(reconciliationRuns).set({ status: 'failed', error: message, finishedAt: new Date() }).where(eq(reconciliationRuns.id, runId));
        await this.audit.record(
          {
            action: 'payments.reconciliation_failed',
            entityType: 'reconciliation_run',
            entityId: runId,
            summary: `Reconciliation for ${runDate} (${provider} ${mode}) failed: ${message}`,
            actorType: 'system',
            actorLabel: 'Daily reconciliation',
          },
          tx,
        );
      });
      return { provider, mode, runDate, status: 'failed', differenceCount: 0 };
    }
  }

  private async compare(
    tx: Tx,
    runId: string,
    provider: string,
    mode: PaymentMode,
    runDate: string,
    lo: Date,
    hi: Date,
    remote: ProviderTransaction[],
  ): Promise<{ status: 'matched' | 'differences_found'; differenceCount: number }> {
    const localPayments = rowsOf<{ id: string; company_id: string; reference: string; provider_payment_id: string | null; amount_cents: number }>(
      await tx.execute(sql`select id, company_id, reference, provider_payment_id, amount_cents from payments
        where provider = ${provider} and mode = ${mode} and status in ('succeeded', 'refunded', 'partially_refunded')
          and verified_via <> 'credits_only' and confirmed_at >= ${lo} and confirmed_at < ${hi}`),
    );
    const localRefunds = rowsOf<{ id: string; company_id: string; payment_id: string; provider_refund_id: string | null; amount_cents: number }>(
      await tx.execute(sql`select r.id, r.company_id, r.payment_id, r.provider_refund_id, r.amount_cents from refunds r join payments p on p.id = r.payment_id
        where p.provider = ${provider} and p.mode = ${mode} and r.status = 'succeeded' and r.confirmed_at >= ${lo} and r.confirmed_at < ${hi}`),
    );
    const remotePayments = remote.filter((t) => t.kind === 'payment');
    const remoteRefunds = remote.filter((t) => t.kind === 'refund');
    let differences = 0;

    const localByProviderId = new Map(localPayments.filter((p) => p.provider_payment_id).map((p) => [p.provider_payment_id!, p]));
    for (const r of remotePayments) {
      const local = localByProviderId.get(r.providerReference);
      if (local) {
        if (local.amount_cents !== r.amountCents) {
          differences++;
          await this.items.open(
            {
              provider,
              mode,
              providerReference: r.providerReference,
              reason: 'amount_mismatch',
              companyId: local.company_id,
              paymentId: local.id,
              runId,
              amountCents: r.amountCents,
              details: { expectedAmountCents: local.amount_cents, providerAmountCents: r.amountCents, note: `Daily reconciliation ${runDate}.` },
            },
            tx,
          );
        }
        continue;
      }
      // Captured at the provider: recorded locally on another day, or not at all.
      const [known] = await tx.select({ id: payments.id }).from(payments).where(and(eq(payments.provider, provider as 'sandbox' | 'stripe'), eq(payments.providerPaymentId, r.providerReference)));
      if (known) continue;
      const [openItem] = await tx
        .select({ id: reconciliationItems.id })
        .from(reconciliationItems)
        .where(and(eq(reconciliationItems.providerReference, r.providerReference), eq(reconciliationItems.status, 'open')));
      differences++;
      if (openItem) continue;
      await this.items.open(
        { provider, mode, providerReference: r.providerReference, reason: 'missing_locally', runId, amountCents: r.amountCents, details: { note: `Daily reconciliation ${runDate}.` } },
        tx,
      );
    }
    const remoteIds = new Set(remotePayments.map((r) => r.providerReference));
    for (const local of localPayments) {
      if (local.provider_payment_id && remoteIds.has(local.provider_payment_id)) continue;
      differences++;
      await this.items.open(
        {
          provider,
          mode,
          providerReference: local.provider_payment_id ?? local.reference,
          reason: 'missing_at_provider',
          companyId: local.company_id,
          paymentId: local.id,
          runId,
          amountCents: local.amount_cents,
          details: { note: `Daily reconciliation ${runDate}.` },
        },
        tx,
      );
    }

    const sum = (xs: Array<{ amountCents?: number; amount_cents?: number }>) => xs.reduce((s, x) => s + Number(x.amountCents ?? x.amount_cents ?? 0), 0);
    const providerCaptured = sum(remotePayments);
    const localCaptured = sum(localPayments);
    const providerRefunded = sum(remoteRefunds);
    const localRefunded = sum(localRefunds);
    if (differences === 0 && (providerCaptured !== localCaptured || providerRefunded !== localRefunded || remoteRefunds.length !== localRefunds.length)) {
      differences++;
      await this.items.open(
        {
          provider,
          mode,
          providerReference: `daily:${runDate}`,
          reason: 'daily_difference',
          runId,
          amountCents: providerCaptured - providerRefunded - (localCaptured - localRefunded),
          details: {
            expectedAmountCents: localCaptured - localRefunded,
            providerAmountCents: providerCaptured - providerRefunded,
            note: `Refunds: provider ${aud(providerRefunded)} (${remoteRefunds.length}), local ${aud(localRefunded)} (${localRefunds.length}).`,
          },
        },
        tx,
      );
    }
    const status = differences > 0 ? 'differences_found' : 'matched';
    await tx
      .update(reconciliationRuns)
      .set({
        status,
        providerCapturedCents: providerCaptured,
        localCapturedCents: localCaptured,
        providerRefundedCents: providerRefunded,
        localRefundedCents: localRefunded,
        providerPaymentCount: remotePayments.length,
        localPaymentCount: localPayments.length,
        providerRefundCount: remoteRefunds.length,
        localRefundCount: localRefunds.length,
        differenceCount: differences,
        finishedAt: new Date(),
      })
      .where(eq(reconciliationRuns.id, runId));
    await this.audit.record(
      {
        action: 'payments.reconciliation_run',
        entityType: 'reconciliation_run',
        entityId: runId,
        summary:
          status === 'matched'
            ? `Reconciliation for ${runDate} (${provider} ${mode}) matched: ${aud(localCaptured)} captured, ${aud(localRefunded)} refunded.`
            : `Reconciliation for ${runDate} (${provider} ${mode}) found ${differences} difference${differences === 1 ? '' : 's'}.`,
        after: { providerCaptured, localCaptured, providerRefunded, localRefunded, differences },
        actorType: 'system',
        actorLabel: 'Daily reconciliation',
      },
      tx,
    );
    return { status, differenceCount: differences };
  }
}
