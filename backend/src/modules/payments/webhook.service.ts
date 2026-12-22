import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { and, eq, or, sql } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';
import { TooManyRequestsError, UnauthenticatedError } from '../../common/errors/app-errors';
import { sha256Hex } from '../../common/utils/crypto';
import { AuditService } from '../../core/audit/audit.service';
import { OutboxService } from '../../core/outbox/outbox.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { integrationSettings, paymentWebhookEvents, payments, refunds, WEBHOOK_EVENT_STATUSES, type PaymentGatewayConfig } from '../../database/schema';
import { GatewayService } from './gateway.service';
import { type NormalisedWebhookEvent, type PaymentMode, type PaymentProvider, type PaymentProviderKey, WebhookSignatureError } from './providers/payment-provider';
import { SANDBOX_DELIVER_TOPIC, ProviderRegistry } from './provider-registry';
import { sandboxEvent, type SandboxEventBody } from './providers/sandbox.provider';
import { signPayload } from './providers/signature';
import { ReconciliationItems } from './reconciliation-items';
import { REFUND_SUBMIT_TOPIC, RefundsService } from './refunds.service';
import { UUID } from './references';
import { SettlementService } from './settlement.service';

type WebhookStatus = (typeof WEBHOOK_EVENT_STATUSES)[number];
type EventRow = typeof paymentWebhookEvents.$inferSelect;

/** Outbox topic: process a stored, verified webhook event (retried with back-off on failure). */
/** Rejected (unsigned or badly signed) deliveries accepted per sender address per window before answering 429 without writing. */
export const REJECTED_WEBHOOK_LIMIT = 20;
export const REJECTED_WEBHOOK_WINDOW_MS = 10 * 60_000;
/** Rejected deliveries within FAILING_WINDOW_MS needed before S15 shows the webhook signature as failing. */
export const SIGNATURE_FAILING_THRESHOLD = 3;
const FAILING_WINDOW_MS = 15 * 60_000;

export const WEBHOOK_PROCESS_TOPIC = 'payments.webhook.process';

/** Normalised event without the payload (outbox payload for retries). */
type StoredEvent = Omit<NormalisedWebhookEvent, 'redactedPayload' | 'providerCreatedAt'> & { providerCreatedAt: string | null };

export interface WebhookReceipt {
  received: true;
  status: WebhookStatus;
  eventId: string;
}

/**
 * POST /webhooks/payment (BRD p12 "Pending … mark it successful only after a signed provider webhook";
 * S15 webhook signature health). Every delivery is verified against the raw body, persisted before it is
 * acknowledged, de-duplicated by provider event id and applied once:
 *
 * - invalid signature → stored as `rejected`, signature health set to failing, audited, 401;
 * - events for the other environment (a test event while live is active) → `ignored`;
 * - no matching payment, a different merchant, currency or amount → `unmatched` + reconciliation item;
 * - a success for a payment already settled → `duplicate`; an older failure after success → `out_of_order`.
 */
@Injectable()
export class WebhookService implements OnModuleInit {
  private readonly logger = new Logger(WebhookService.name);

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly registry: ProviderRegistry,
    private readonly gateway: GatewayService,
    private readonly settlement: SettlementService,
    private readonly refundsService: RefundsService,
    private readonly items: ReconciliationItems,
  ) {}

  /** Per-address count of rejected deliveries (the endpoint is public and skips the global throttle for verified traffic). */
  private readonly rejectedBySender = new Map<string, { count: number; resetAt: number }>();

  /** Throws 429 once a sender exceeds REJECTED_WEBHOOK_LIMIT rejected deliveries in the window; nothing is written. */
  private throttleRejected(): void {
    const sender = RequestContext.current()?.ip ?? 'internal';
    const now = Date.now();
    if (this.rejectedBySender.size > 10_000) {
      for (const [k, v] of this.rejectedBySender) if (v.resetAt <= now) this.rejectedBySender.delete(k);
    }
    const entry = this.rejectedBySender.get(sender);
    if (!entry || entry.resetAt <= now) {
      this.rejectedBySender.set(sender, { count: 1, resetAt: now + REJECTED_WEBHOOK_WINDOW_MS });
      return;
    }
    entry.count += 1;
    if (entry.count > REJECTED_WEBHOOK_LIMIT) throw new TooManyRequestsError('Too many rejected webhook deliveries. Try again later.');
  }

  onModuleInit(): void {
    this.outbox.register<{ eventRowId: string; event: StoredEvent }>(WEBHOOK_PROCESS_TOPIC, async ({ payload }) => {
      await this.process(payload.eventRowId, payload.event);
    });
    this.outbox.register<{ event: SandboxEventBody }>(SANDBOX_DELIVER_TOPIC, async ({ payload }) => {
      await this.deliverSandbox(payload.event);
    });
    this.outbox.register<{ refundId: string }>(REFUND_SUBMIT_TOPIC, async ({ payload }) => {
      await this.refundsService.submit(payload.refundId);
    });
  }

  /** Verifies, stores and (best effort, immediately) applies one delivery. */
  async receive(rawBody: Buffer | undefined, headers: Record<string, string | string[] | undefined>): Promise<WebhookReceipt> {
    const body = rawBody ?? Buffer.alloc(0);
    const provider = this.registry.forHeaders(headers);
    const sha = sha256Hex(body);
    if (!provider) {
      this.throttleRejected();
      await this.db.tx((tx) =>
        this.audit.record(
          { action: 'payments.webhook_rejected', entityType: 'payment_webhook_event', companyId: null, summary: 'Rejected a payment webhook with no recognised signature header.', after: { payloadSha256: sha }, actorType: 'provider', actorLabel: 'Unknown sender' },
          tx,
        ),
      );
      throw new UnauthenticatedError('The webhook signature is missing.', 'WEBHOOK_SIGNATURE_INVALID');
    }

    let event: NormalisedWebhookEvent | null = null;
    let lastError = 'No webhook signing key is configured.';
    for (const candidate of await this.gateway.webhookCandidates(provider.key)) {
      let verified: NormalisedWebhookEvent;
      try {
        verified = provider.verifyWebhook(body, headers, candidate.key);
      } catch (error) {
        lastError = error instanceof WebhookSignatureError ? error.message : 'The webhook could not be verified.';
        continue;
      }
      // A signing key authenticates only its own environment: a sandbox/test key can never vouch for a live event
      // (the mode comes from the signed body, which the key holder controls).
      const binding = webhookBindingProblem(verified, candidate);
      if (binding) {
        lastError = binding;
        continue;
      }
      event = verified;
      break;
    }
    if (!event) {
      this.throttleRejected();
      await this.recordRejected(provider, sha, lastError);
      throw new UnauthenticatedError('The webhook signature is invalid.', 'WEBHOOK_SIGNATURE_INVALID');
    }

    const verified = event;
    const stored = await this.db.tx(async (tx) => {
      const now = new Date();
      const [inserted] = await tx
        .insert(paymentWebhookEvents)
        .values({
          provider: provider.key,
          mode: verified.mode,
          providerEventId: verified.providerEventId,
          eventType: verified.eventType,
          signatureValid: true,
          providerCreatedAt: verified.providerCreatedAt,
          payloadSha256: sha,
          payload: verified.redactedPayload,
          providerPaymentId: verified.providerPaymentId,
          providerSessionId: verified.providerSessionId,
          providerRefundId: verified.providerRefundId,
          merchantId: verified.merchantId,
          amountCents: verified.amountCents,
          currency: verified.currency,
          status: 'received',
          lastDeliveredAt: now,
        })
        .onConflictDoNothing()
        .returning();
      await this.gateway.recordSignature(provider.key, verified.mode, true, tx);
      if (!inserted) {
        const [existing] = await tx
          .update(paymentWebhookEvents)
          .set({ deliveryCount: sql`${paymentWebhookEvents.deliveryCount} + 1`, lastDeliveredAt: now })
          .where(and(eq(paymentWebhookEvents.provider, provider.key), eq(paymentWebhookEvents.providerEventId, verified.providerEventId)))
          .returning();
        return { row: existing, isNew: false };
      }
      await this.outbox.enqueue(WEBHOOK_PROCESS_TOPIC, { eventRowId: inserted.id, event: toStored(verified) }, { companyId: null, dedupeKey: `webhook:${inserted.id}` }, tx);
      return { row: inserted, isNew: true };
    });

    if (!stored.isNew) return { received: true, status: stored.row.status === 'received' ? 'received' : 'duplicate', eventId: stored.row.id };
    try {
      const status = await this.process(stored.row.id, toStored(verified));
      return { received: true, status, eventId: stored.row.id };
    } catch (error) {
      // Stored and queued: the outbox retries, the provider gets a 2xx so it stops re-sending.
      this.logger.warn(`Webhook ${verified.providerEventId} queued for retry: ${(error as Error).message}`);
      return { received: true, status: 'received', eventId: stored.row.id };
    }
  }

  /** Applies a stored event once (status received or failed). Returns the final status. */
  async process(eventRowId: string, event: StoredEvent): Promise<WebhookStatus> {
    try {
      return await this.db.tx(async (tx) => {
        const [row] = await tx.select().from(paymentWebhookEvents).where(eq(paymentWebhookEvents.id, eventRowId)).for('update');
        if (!row) return 'ignored';
        if (row.status !== 'received' && row.status !== 'failed') return row.status;
        const outcome = await this.apply(tx, row, event);
        await tx
          .update(paymentWebhookEvents)
          .set({
            status: outcome.status,
            // company_id is fixed at insert (database trigger: events never move between companies); the
            // payment link carries the tenant.
            paymentId: outcome.paymentId ?? row.paymentId,
            refundId: outcome.refundId ?? row.refundId,
            attempts: row.attempts + 1,
            error: outcome.note ?? null,
            processedAt: new Date(),
          })
          .where(eq(paymentWebhookEvents.id, row.id));
        return outcome.status;
      });
    } catch (error) {
      const message = (error as Error).message.slice(0, 500);
      await this.db.tx((tx) =>
        tx
          .update(paymentWebhookEvents)
          .set({ status: 'failed', attempts: sql`${paymentWebhookEvents.attempts} + 1`, error: message })
          .where(and(eq(paymentWebhookEvents.id, eventRowId), or(eq(paymentWebhookEvents.status, 'received'), eq(paymentWebhookEvents.status, 'failed')))),
      );
      throw error;
    }
  }

  /**
   * Sandbox simulator: completes a hosted checkout (Pay / Decline / Cancel on the simulator page) by
   * emitting a signed event through the real webhook path.
   */
  async completeSandboxCheckout(sessionId: string, outcome: 'pay' | 'decline' | 'cancel'): Promise<{ status: WebhookStatus; returnUrl: string | null }> {
    const payment = await this.db.tx(async (tx) => {
      const [p] = await tx.select().from(payments).where(and(eq(payments.provider, 'sandbox'), eq(payments.providerSessionId, sessionId))).limit(1);
      return p ?? null;
    });
    if (!payment || payment.mode !== 'sandbox') throw new UnauthenticatedError('This sandbox checkout session does not exist.', 'SANDBOX_SESSION_UNKNOWN');
    const gateway = await this.gateway.forPayment('sandbox', 'sandbox');
    const merchantId = gateway?.credentials.merchantId ?? null;
    const type = outcome === 'pay' ? 'checkout.completed' : outcome === 'decline' ? 'checkout.failed' : 'checkout.cancelled';
    const ev = sandboxEvent(type, merchantId, {
      sessionId,
      paymentIntentId: payment.providerPaymentId,
      amountCents: payment.amountCents,
      currency: payment.currency,
      failureCode: outcome === 'decline' ? 'card_declined' : null,
      failureMessage: outcome === 'decline' ? 'The sandbox card was declined.' : null,
      metadata: { paymentId: payment.id },
    });
    const status = await this.deliverSandbox(ev);
    return { status, returnUrl: null };
  }

  /** Signs a sandbox event with the active sandbox signing key and posts it to the webhook path in-process. */
  async deliverSandbox(event: SandboxEventBody): Promise<WebhookStatus> {
    const gateway = await this.gateway.forPayment('sandbox', 'sandbox');
    const key = gateway?.credentials.webhookSigningKey;
    if (!key) throw new Error('The sandbox webhook signing key is not configured.');
    const raw = Buffer.from(JSON.stringify(event));
    const receipt = await this.receive(raw, { 'solara-sandbox-signature': signPayload(raw, key) });
    return receipt.status;
  }

  /** S15 test: a signed ping must verify through the webhook path. */
  async signedPing(merchantId: string | null, signingKey: string): Promise<boolean> {
    const ev = sandboxEvent('ping', merchantId, {});
    const raw = Buffer.from(JSON.stringify(ev));
    try {
      const receipt = await this.receive(raw, { 'solara-sandbox-signature': signPayload(raw, signingKey) });
      return receipt.status === 'ignored' || receipt.status === 'processed';
    } catch {
      return false;
    }
  }

  // ------------------------------------------------------------------ rules

  private async apply(
    tx: Tx,
    row: EventRow,
    ev: StoredEvent,
  ): Promise<{ status: WebhookStatus; note?: string; companyId?: string | null; paymentId?: string | null; refundId?: string | null }> {
    if (ev.kind === 'ping') return { status: 'processed', note: 'Test webhook verified.' };
    if (ev.kind === 'other') return { status: 'ignored', note: `Event type ${ev.eventType} is not used.` };

    // S15: test events are ignored while live payments are active (and live events while in sandbox).
    const [active] = await tx
      .select({ mode: integrationSettings.mode, provider: integrationSettings.provider, config: integrationSettings.config })
      .from(integrationSettings)
      .where(and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.isActive, true)))
      .limit(1);
    if (active && active.mode === 'live' && ev.mode === 'sandbox') return { status: 'ignored', note: 'Test event received while live payments are active.' };
    if (ev.mode === 'live' && (!active || active.mode !== 'live')) return { status: 'ignored', note: 'Live event received while live payments are not enabled.' };
    const merchant = await this.merchantFor(tx, row.provider, ev.mode);

    if (ev.kind === 'refund_succeeded' || ev.kind === 'refund_failed') return this.applyRefund(tx, row, ev);

    const payment = await this.findPayment(tx, row.provider, ev);
    if (!payment) {
      if (ev.kind !== 'payment_succeeded') return { status: 'unmatched', note: 'No matching payment.' };
      await this.items.open(
        {
          provider: row.provider,
          mode: ev.mode,
          providerReference: ev.providerPaymentId ?? ev.providerSessionId ?? ev.providerEventId,
          reason: 'unmatched',
          webhookEventId: row.id,
          amountCents: ev.amountCents,
          details: { providerAmountCents: ev.amountCents ?? undefined, providerStatus: ev.eventType, merchantId: ev.merchantId ?? undefined },
        },
        tx,
      );
      return { status: 'unmatched', note: 'No payment matches this provider session.' };
    }
    const link = { companyId: payment.companyId, paymentId: payment.id };
    const mismatch =
      payment.mode !== ev.mode
        ? 'environment'
        : merchant && ev.merchantId && merchant !== ev.merchantId
          ? 'merchant'
          : ev.currency && ev.currency.toUpperCase() !== payment.currency
            ? 'currency'
            : ev.kind === 'payment_succeeded' && ev.amountCents !== null && ev.amountCents !== payment.amountCents
              ? 'amount'
              : null;
    if (mismatch) {
      if (ev.kind === 'payment_succeeded') {
        await this.items.open(
          {
            provider: row.provider,
            mode: ev.mode,
            providerReference: ev.providerPaymentId ?? ev.providerSessionId ?? ev.providerEventId,
            reason: mismatch === 'amount' ? 'amount_mismatch' : 'unmatched',
            companyId: payment.companyId,
            paymentId: payment.id,
            billingEventId: payment.billingEventId,
            webhookEventId: row.id,
            amountCents: ev.amountCents,
            details: { expectedAmountCents: payment.amountCents, providerAmountCents: ev.amountCents ?? undefined, localStatus: payment.status, providerStatus: ev.eventType, merchantId: ev.merchantId ?? undefined, note: `The ${mismatch} did not match.` },
          },
          tx,
        );
      }
      return { status: 'unmatched', note: `The ${mismatch} did not match the payment.`, ...link };
    }

    const occurredAt = ev.providerCreatedAt ? new Date(ev.providerCreatedAt) : null;
    if (ev.kind === 'payment_succeeded') {
      const outcome = await this.settlement.applySuccess(payment.id, { verifiedVia: 'webhook', providerPaymentId: ev.providerPaymentId, occurredAt });
      if (outcome === 'already') return { status: 'duplicate', note: 'The payment was already settled.', ...link };
      if (outcome === 'duplicate' || outcome === 'orphaned') {
        await this.items.open(
          {
            provider: row.provider,
            mode: ev.mode,
            providerReference: ev.providerPaymentId ?? payment.reference,
            reason: outcome === 'duplicate' ? 'duplicate' : 'late_success',
            companyId: payment.companyId,
            paymentId: payment.id,
            billingEventId: payment.billingEventId,
            webhookEventId: row.id,
            amountCents: payment.amountCents,
            details: { expectedAmountCents: payment.amountCents, providerAmountCents: ev.amountCents ?? undefined, localStatus: payment.status, providerStatus: ev.eventType },
          },
          tx,
        );
      }
      return { status: 'processed', ...link };
    }
    const state = ev.kind === 'payment_failed' ? 'failed' : ev.kind === 'payment_expired' ? 'expired' : 'cancelled';
    const result = await this.settlement.applyFailure(payment.id, { state, providerKey: row.provider, failureCode: ev.failureCode, failureMessage: ev.failureMessage, occurredAt });
    if (result === 'out_of_order') return { status: 'out_of_order', note: 'An earlier outcome was already applied.', ...link };
    if (result === 'ignored') return { status: 'ignored', note: 'The payment was already closed.', ...link };
    return { status: 'processed', ...link };
  }

  private async applyRefund(tx: Tx, row: EventRow, ev: StoredEvent): Promise<{ status: WebhookStatus; note?: string; companyId?: string | null; paymentId?: string | null; refundId?: string | null }> {
    const conditions = [
      ev.providerRefundId ? eq(refunds.providerRefundId, ev.providerRefundId) : undefined,
      ev.refundId && UUID.test(ev.refundId) ? eq(refunds.id, ev.refundId) : undefined,
    ].filter((c) => c !== undefined);
    const [refund] = conditions.length ? await tx.select().from(refunds).where(or(...conditions)).limit(1) : [];
    if (!refund) {
      if (ev.kind === 'refund_succeeded') {
        await this.items.open(
          { provider: row.provider, mode: ev.mode, providerReference: ev.providerRefundId ?? ev.providerEventId, reason: 'unmatched', webhookEventId: row.id, amountCents: ev.amountCents, details: { providerAmountCents: ev.amountCents ?? undefined, providerStatus: ev.eventType, note: 'Refund not raised on the platform.' } },
          tx,
        );
      }
      return { status: 'unmatched', note: 'No refund request matches this provider refund.' };
    }
    const link = { companyId: refund.companyId, paymentId: refund.paymentId, refundId: refund.id };
    if (ev.amountCents !== null && ev.amountCents !== refund.amountCents) {
      await this.items.open(
        { provider: row.provider, mode: ev.mode, providerReference: ev.providerRefundId ?? ev.providerEventId, reason: 'amount_mismatch', companyId: refund.companyId, paymentId: refund.paymentId, refundId: refund.id, webhookEventId: row.id, amountCents: ev.amountCents, details: { expectedAmountCents: refund.amountCents, providerAmountCents: ev.amountCents, localStatus: refund.status, providerStatus: ev.eventType } },
        tx,
      );
      return { status: 'unmatched', note: 'The refund amount did not match.', ...link };
    }
    if (ev.kind === 'refund_succeeded') {
      if (refund.status === 'succeeded') return { status: 'duplicate', note: 'The refund was already confirmed.', ...link };
      if (!['approved', 'processing', 'failed'].includes(refund.status)) return { status: 'ignored', note: `The refund is ${refund.status}.`, ...link };
      await this.refundsService.confirm(refund.id, { providerRefundId: ev.providerRefundId, occurredAt: ev.providerCreatedAt ? new Date(ev.providerCreatedAt) : null });
      return { status: 'processed', ...link };
    }
    if (refund.status === 'succeeded') return { status: 'out_of_order', note: 'The refund was already confirmed.', ...link };
    await this.refundsService.markFailed(refund.id, ev.failureMessage ?? 'The provider reported the refund failed.');
    return { status: 'processed', ...link };
  }

  private async findPayment(tx: Tx, provider: string, ev: StoredEvent) {
    const conditions = [
      ev.providerSessionId ? eq(payments.providerSessionId, ev.providerSessionId) : undefined,
      ev.providerPaymentId ? eq(payments.providerPaymentId, ev.providerPaymentId) : undefined,
      ev.paymentId && UUID.test(ev.paymentId) ? eq(payments.id, ev.paymentId) : undefined,
    ].filter((c) => c !== undefined);
    if (!conditions.length) return null;
    const [p] = await tx.select().from(payments).where(and(eq(payments.provider, provider as PaymentProviderKey), or(...conditions))).limit(1);
    return p ?? null;
  }

  private async merchantFor(tx: Tx, provider: string, mode: PaymentMode): Promise<string | null> {
    const [row] = await tx
      .select({ config: integrationSettings.config })
      .from(integrationSettings)
      .where(and(eq(integrationSettings.kind, 'payments'), eq(integrationSettings.provider, provider), eq(integrationSettings.mode, mode)))
      .limit(1);
    return (row?.config as PaymentGatewayConfig | undefined)?.merchantId ?? null;
  }

  private async recordRejected(provider: PaymentProvider, sha: string, message: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const now = new Date();
      const [row] = await tx
        .insert(paymentWebhookEvents)
        .values({ provider: provider.key, providerEventId: `rejected:${sha}`, eventType: 'signature_rejected', signatureValid: false, payloadSha256: sha, payload: {}, status: 'rejected', error: message, lastDeliveredAt: now, processedAt: now })
        .onConflictDoUpdate({ target: [paymentWebhookEvents.provider, paymentWebhookEvents.providerEventId], set: { deliveryCount: sql`${paymentWebhookEvents.deliveryCount} + 1`, lastDeliveredAt: now } })
        .returning({ id: paymentWebhookEvents.id, deliveryCount: paymentWebhookEvents.deliveryCount });
      // One forged request must not flip S15 to "failing": only repeated rejections in a short window do.
      const [recent] = await tx
        .select({ total: sql<number>`coalesce(sum(${paymentWebhookEvents.deliveryCount}), 0)::int` })
        .from(paymentWebhookEvents)
        .where(
          and(
            eq(paymentWebhookEvents.provider, provider.key),
            eq(paymentWebhookEvents.status, 'rejected'),
            sql`${paymentWebhookEvents.lastDeliveredAt} > ${new Date(now.getTime() - FAILING_WINDOW_MS).toISOString()}::timestamptz`,
          ),
        );
      if (Number(recent?.total ?? 0) >= SIGNATURE_FAILING_THRESHOLD) await this.gateway.recordSignature(provider.key, null, false, tx);
      // Repeats of the same rejected body are counted on its row, not audited again.
      if (row && row.deliveryCount > 1) return;
      await this.audit.record(
        {
          action: 'payments.webhook_rejected',
          entityType: 'payment_webhook_event',
          entityId: row?.id ?? null,
          companyId: null,
          summary: `Rejected a ${provider.label} webhook: ${message}`,
          after: { payloadSha256: sha, reason: message },
          actorType: 'provider',
          actorLabel: provider.label,
        },
        tx,
      );
    });
  }
}

function toStored(ev: NormalisedWebhookEvent): StoredEvent {
  const { redactedPayload: _payload, providerCreatedAt, ...rest } = ev;
  return { ...rest, providerCreatedAt: providerCreatedAt?.toISOString() ?? null };
}

/**
 * Why an event verified with a candidate's signing key must still be refused: the key belongs to another
 * environment, or the event names a different merchant account from the one configured for that environment.
 */
export function webhookBindingProblem(
  event: Pick<NormalisedWebhookEvent, 'mode' | 'merchantId'>,
  candidate: { mode: string; merchantId: string | null },
): string | null {
  if (event.mode !== candidate.mode) return `The event claims ${event.mode} mode but was signed with the ${candidate.mode} signing key.`;
  if (candidate.merchantId && event.merchantId && event.merchantId !== candidate.merchantId) return 'The event names a different merchant account.';
  return null;
}
