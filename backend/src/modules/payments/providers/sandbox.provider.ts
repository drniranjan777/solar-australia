import { randomBytes } from 'node:crypto';
import {
  ProviderError,
  WebhookSignatureError,
  headerValue,
  redactPayload,
  type CheckoutInput,
  type CheckoutSession,
  type ConnectionTestResult,
  type NormalisedWebhookEvent,
  type PaymentProvider,
  type ProviderCredentials,
  type ProviderPaymentStatus,
  type ProviderRefundResult,
  type ProviderTransaction,
  type RefundInput,
  type WebhookKind,
} from './payment-provider';
import { verifySignedPayload } from './signature';

/** Event types emitted by the sandbox simulator. */
export const SANDBOX_EVENT_TYPES = [
  'checkout.completed',
  'checkout.failed',
  'checkout.expired',
  'checkout.cancelled',
  'refund.succeeded',
  'refund.failed',
  'ping',
] as const;
export type SandboxEventType = (typeof SANDBOX_EVENT_TYPES)[number];

/** Body of a sandbox webhook (signed with the sandbox webhook signing key). */
export interface SandboxEventBody {
  id: string;
  type: SandboxEventType;
  /** Unix seconds. */
  created: number;
  mode: 'sandbox';
  merchantId: string | null;
  data: {
    sessionId?: string | null;
    paymentIntentId?: string | null;
    refundId?: string | null;
    amountCents?: number | null;
    currency?: string | null;
    failureCode?: string | null;
    failureMessage?: string | null;
    metadata?: { paymentId?: string | null; refundId?: string | null };
  };
}

/**
 * The simulator's "provider side": it remembers nothing itself. Its record of sessions, payments and
 * refunds is the signed events it emitted (payment_webhook_events), so look-ups and reconciliation behave
 * like a real provider across restarts.
 */
export interface SandboxStore {
  /** Latest emitted checkout event for a session or payment intent. */
  latestCheckoutEvent(ref: { sessionId?: string | null; paymentIntentId?: string | null }): Promise<SandboxEventBody | null>;
  /** Checkout completions and refund successes emitted between two instants. */
  eventsBetween(from: Date, to: Date): Promise<SandboxEventBody[]>;
  /** Queues a signed delivery of the event to POST /webhooks/payment (asynchronous, like a provider). */
  emit(event: SandboxEventBody): Promise<void>;
}

const MERCHANT = /^[A-Za-z0-9_.-]{3,64}$/;
const SANDBOX_KEY = /^sbx_[A-Za-z0-9_]{4,}$/;

export function sandboxId(prefix: string): string {
  return `${prefix}_sbx_${randomBytes(12).toString('hex')}`;
}

/** Builds a sandbox event with a fresh id. */
export function sandboxEvent(type: SandboxEventType, merchantId: string | null, data: SandboxEventBody['data'], now = new Date()): SandboxEventBody {
  return { id: sandboxId('evt'), type, created: Math.floor(now.getTime() / 1000), mode: 'sandbox', merchantId, data };
}

const KIND: Record<SandboxEventType, WebhookKind> = {
  'checkout.completed': 'payment_succeeded',
  'checkout.failed': 'payment_failed',
  'checkout.expired': 'payment_expired',
  'checkout.cancelled': 'payment_cancelled',
  'refund.succeeded': 'refund_succeeded',
  'refund.failed': 'refund_failed',
  ping: 'ping',
};

/**
 * Hosted gateway simulator (S15 "Hosted gateway"; the real gateway is a procurement decision, BRD p11).
 * Checkout pages are served by the API at /webhooks/payment/sandbox/checkout/:sessionId; completing one
 * emits a signed webhook exactly like a provider would. It can never process real money.
 */
export class SandboxProvider implements PaymentProvider {
  readonly key = 'sandbox' as const;
  readonly label = 'Hosted gateway (sandbox simulator)';
  readonly supportsLive = false;
  readonly signatureHeader = 'solara-sandbox-signature';

  constructor(
    private readonly store: SandboxStore,
    private readonly checkoutBaseUrl: string,
  ) {}

  async testConnection(credentials: ProviderCredentials): Promise<ConnectionTestResult> {
    const started = Date.now();
    const fail = (message: string): ConnectionTestResult => ({ ok: false, message, latencyMs: Date.now() - started });
    if (credentials.mode !== 'sandbox') return fail('The sandbox simulator cannot be used for live payments.');
    if (!credentials.merchantId || !MERCHANT.test(credentials.merchantId)) return fail('The sandbox rejected the merchant ID.');
    if (!credentials.apiKey || !SANDBOX_KEY.test(credentials.apiKey)) return fail('The sandbox rejected the API key. Sandbox keys start with "sbx_".');
    if (!credentials.webhookSigningKey || credentials.webhookSigningKey.length < 8) return fail('Save a webhook signing key of at least 8 characters.');
    return { ok: true, message: 'The sandbox accepted the merchant ID and API key.', latencyMs: Date.now() - started };
  }

  async createCheckout(input: CheckoutInput, credentials: ProviderCredentials): Promise<CheckoutSession> {
    const check = await this.testConnection(credentials);
    if (!check.ok) throw new ProviderError(check.message, false, 'PROVIDER_AUTH_FAILED');
    if (input.currency !== 'AUD' || !Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
      throw new ProviderError('The sandbox accepts positive AUD amounts in whole cents only.', false);
    }
    const sessionId = sandboxId('cs');
    return {
      sessionId,
      // The simulator page returns the payer to these URLs after the signed webhook was processed.
      checkoutUrl: `${this.checkoutBaseUrl.replace(/\/$/, '')}/${sessionId}?${new URLSearchParams({ success: input.successUrl, cancel: input.cancelUrl }).toString()}`,
      providerPaymentId: sandboxId('pi'),
      expiresAt: input.expiresAt,
    };
  }

  async lookup(ref: { sessionId?: string | null; providerPaymentId?: string | null }, credentials: ProviderCredentials): Promise<ProviderPaymentStatus> {
    if (!ref.sessionId && !ref.providerPaymentId) throw new ProviderError('Nothing to look up: the payment has no provider session.', false);
    const event = await this.store.latestCheckoutEvent({ sessionId: ref.sessionId, paymentIntentId: ref.providerPaymentId });
    if (!event) {
      return {
        state: 'pending',
        sessionId: ref.sessionId ?? null,
        providerPaymentId: ref.providerPaymentId ?? null,
        merchantId: credentials.merchantId,
        amountCents: null,
        currency: null,
        paymentId: null,
        occurredAt: null,
      };
    }
    const kind = KIND[event.type];
    return {
      state: kind === 'payment_succeeded' ? 'succeeded' : kind === 'payment_failed' ? 'failed' : kind === 'payment_expired' ? 'expired' : kind === 'payment_cancelled' ? 'cancelled' : 'unknown',
      sessionId: event.data.sessionId ?? null,
      providerPaymentId: event.data.paymentIntentId ?? null,
      merchantId: event.merchantId,
      amountCents: event.data.amountCents ?? null,
      currency: event.data.currency ?? null,
      paymentId: event.data.metadata?.paymentId ?? null,
      failureCode: event.data.failureCode ?? null,
      failureMessage: event.data.failureMessage ?? null,
      occurredAt: new Date(event.created * 1000),
    };
  }

  async refund(input: RefundInput, credentials: ProviderCredentials): Promise<ProviderRefundResult> {
    const check = await this.testConnection(credentials);
    if (!check.ok) throw new ProviderError(check.message, false, 'PROVIDER_AUTH_FAILED');
    const providerRefundId = sandboxId('re');
    // Like a real provider, confirmation arrives later as a signed webhook.
    await this.store.emit(
      sandboxEvent('refund.succeeded', credentials.merchantId, {
        refundId: providerRefundId,
        paymentIntentId: input.providerPaymentId,
        amountCents: input.amountCents,
        currency: input.currency,
        metadata: { refundId: input.refundId },
      }),
    );
    return { providerRefundId, state: 'pending' };
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>, signingKey: string, now = new Date()): NormalisedWebhookEvent {
    verifySignedPayload(rawBody, headerValue(headers, this.signatureHeader), signingKey, now);
    let event: SandboxEventBody;
    try {
      event = JSON.parse(rawBody.toString('utf8')) as SandboxEventBody;
    } catch {
      throw new WebhookSignatureError('The event body is not valid JSON.');
    }
    if (!event || typeof event.id !== 'string' || !(SANDBOX_EVENT_TYPES as readonly string[]).includes(event.type)) {
      throw new WebhookSignatureError('The event has no id or an unknown type.');
    }
    const data = event.data ?? {};
    return {
      providerEventId: event.id,
      eventType: event.type,
      kind: KIND[event.type],
      mode: 'sandbox',
      providerCreatedAt: Number.isSafeInteger(event.created) ? new Date(event.created * 1000) : null,
      providerSessionId: data.sessionId ?? null,
      providerPaymentId: data.paymentIntentId ?? null,
      providerRefundId: data.refundId ?? null,
      merchantId: event.merchantId ?? null,
      amountCents: typeof data.amountCents === 'number' ? data.amountCents : null,
      currency: data.currency ?? null,
      paymentId: data.metadata?.paymentId ?? null,
      refundId: data.metadata?.refundId ?? null,
      failureCode: data.failureCode ?? null,
      failureMessage: data.failureMessage ?? null,
      redactedPayload: redactPayload(event) as Record<string, unknown>,
    };
  }

  async listTransactions(from: Date, to: Date): Promise<ProviderTransaction[]> {
    const events = await this.store.eventsBetween(from, to);
    const out: ProviderTransaction[] = [];
    for (const e of events) {
      const occurredAt = new Date(e.created * 1000);
      if (e.type === 'checkout.completed' && e.data.paymentIntentId) {
        out.push({ kind: 'payment', providerReference: e.data.paymentIntentId, providerPaymentId: e.data.paymentIntentId, amountCents: e.data.amountCents ?? 0, currency: e.data.currency ?? 'AUD', occurredAt });
      } else if (e.type === 'refund.succeeded' && e.data.refundId) {
        out.push({ kind: 'refund', providerReference: e.data.refundId, providerPaymentId: e.data.paymentIntentId ?? null, amountCents: e.data.amountCents ?? 0, currency: e.data.currency ?? 'AUD', occurredAt });
      }
    }
    return out;
  }
}
