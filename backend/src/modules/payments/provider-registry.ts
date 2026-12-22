import { Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import { config } from '../../config/env';
import { OutboxService } from '../../core/outbox/outbox.service';
import { DbService } from '../../database/db.service';
import { paymentWebhookEvents } from '../../database/schema';
import type { PaymentProvider } from './providers/payment-provider';
import { SandboxProvider, type SandboxEventBody, type SandboxStore } from './providers/sandbox.provider';
import { StripeProvider } from './providers/stripe.provider';

/** Outbox topic: deliver a signed sandbox event to the webhook endpoint (handled by WebhookService). */
export const SANDBOX_DELIVER_TOPIC = 'payments.sandbox.deliver';

/** Path (under the API prefix) of the sandbox simulator's hosted checkout page. */
export const SANDBOX_CHECKOUT_PATH = '/webhooks/payment/sandbox/checkout';

/** The sandbox simulator's provider-side records: the signed events it emitted (payment_webhook_events). */
@Injectable()
export class SandboxStoreService implements SandboxStore {
  constructor(
    private readonly db: DbService,
    private readonly outbox: OutboxService,
  ) {}

  async latestCheckoutEvent(ref: { sessionId?: string | null; paymentIntentId?: string | null }): Promise<SandboxEventBody | null> {
    const match = [
      ref.sessionId ? eq(paymentWebhookEvents.providerSessionId, ref.sessionId) : undefined,
      ref.paymentIntentId ? eq(paymentWebhookEvents.providerPaymentId, ref.paymentIntentId) : undefined,
    ].filter((c) => c !== undefined);
    if (!match.length) return null;
    const [row] = await this.db.systemTx((tx) =>
      tx
        .select({ payload: paymentWebhookEvents.payload })
        .from(paymentWebhookEvents)
        .where(and(eq(paymentWebhookEvents.provider, 'sandbox'), eq(paymentWebhookEvents.signatureValid, true), sql`${paymentWebhookEvents.eventType} like 'checkout.%'`, or(...match)))
        .orderBy(desc(paymentWebhookEvents.providerCreatedAt), desc(paymentWebhookEvents.receivedAt))
        .limit(1),
    );
    return row ? (row.payload as unknown as SandboxEventBody) : null;
  }

  async eventsBetween(from: Date, to: Date): Promise<SandboxEventBody[]> {
    const rows = await this.db.systemTx((tx) =>
      tx
        .select({ payload: paymentWebhookEvents.payload })
        .from(paymentWebhookEvents)
        .where(
          and(
            eq(paymentWebhookEvents.provider, 'sandbox'),
            eq(paymentWebhookEvents.signatureValid, true),
            inArray(paymentWebhookEvents.eventType, ['checkout.completed', 'refund.succeeded']),
            gte(paymentWebhookEvents.providerCreatedAt, from),
            lt(paymentWebhookEvents.providerCreatedAt, to),
          ),
        ),
    );
    return rows.map((r) => r.payload as unknown as SandboxEventBody);
  }

  async emit(event: SandboxEventBody): Promise<void> {
    await this.outbox.enqueue(SANDBOX_DELIVER_TOPIC, { event: event as unknown as Record<string, unknown> }, { companyId: null, dedupeKey: `sandbox:${event.id}` });
  }
}

/**
 * Adapters available in this deployment: the sandbox simulator always (sandbox mode only), Stripe when
 * PAYMENTS_PROVIDER=stripe. S15 lists these; only an adapter that supportsLive can be configured for live.
 */
@Injectable()
export class ProviderRegistry {
  private readonly sandbox: SandboxProvider;
  private readonly stripe: StripeProvider;

  constructor(store: SandboxStoreService) {
    const base = `${config().PUBLIC_API_URL.replace(/\/$/, '')}/${config().API_PREFIX.replace(/^\/|\/$/g, '')}`;
    this.sandbox = new SandboxProvider(store, `${base}${SANDBOX_CHECKOUT_PATH}`);
    this.stripe = new StripeProvider();
  }

  available(): PaymentProvider[] {
    return config().PAYMENTS_PROVIDER === 'stripe' ? [this.sandbox, this.stripe] : [this.sandbox];
  }

  /** Any known adapter (also Stripe after the deployment switched back, so its old webhooks still verify). */
  get(key: string): PaymentProvider | null {
    if (key === 'sandbox') return this.sandbox;
    if (key === 'stripe') return config().PAYMENTS_PROVIDER === 'stripe' || !!config().STRIPE_WEBHOOK_SECRET ? this.stripe : null;
    return null;
  }

  /** Adapter whose signature header is present on a webhook request. */
  forHeaders(headers: Record<string, string | string[] | undefined>): PaymentProvider | null {
    const names = Object.keys(headers).map((h) => h.toLowerCase());
    for (const p of [this.stripe, this.sandbox]) {
      if (names.includes(p.signatureHeader)) return p;
    }
    return null;
  }
}
