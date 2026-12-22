/**
 * Payment provider abstraction (docs/MODULES.md "PaymentProvider"; BRD p5 gateway, p12 Pending / Success /
 * Failure / Refund). The platform never handles card data: providers host the checkout page and report
 * outcomes through signed webhooks or authenticated look-ups. Adapters are pure HTTP/crypto code with no
 * database access; credentials are resolved by GatewayService and passed in on every call.
 */

export type PaymentProviderKey = 'sandbox' | 'stripe';
export type PaymentMode = 'sandbox' | 'live';

/** Resolved secrets and settings of one gateway configuration (never logged, never returned by the API). */
export interface ProviderCredentials {
  mode: PaymentMode;
  merchantId: string | null;
  apiKey: string | null;
  webhookSigningKey: string | null;
}

export interface CheckoutInput {
  /** payments.id: sent as metadata and used as the provider idempotency key. */
  paymentId: string;
  /** TX-#### shown on the hosted page. */
  reference: string;
  amountCents: number;
  currency: 'AUD';
  description: string;
  successUrl: string;
  cancelUrl: string;
  expiresAt: Date;
  customerEmail?: string | null;
}

export interface CheckoutSession {
  sessionId: string;
  checkoutUrl: string;
  /** Some providers create the payment object up front. */
  providerPaymentId: string | null;
  expiresAt: Date;
}

/** Normalised provider status of a hosted payment. */
export type ProviderPaymentState = 'pending' | 'succeeded' | 'failed' | 'expired' | 'cancelled' | 'unknown';

export interface ProviderPaymentStatus {
  state: ProviderPaymentState;
  sessionId: string | null;
  providerPaymentId: string | null;
  merchantId: string | null;
  amountCents: number | null;
  currency: string | null;
  /** Our payments.id as echoed back by the provider (metadata), when present. */
  paymentId: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
  occurredAt: Date | null;
}

export interface RefundInput {
  /** refunds.id: the provider idempotency key (S16 "refund request ID as idempotency key"). */
  refundId: string;
  providerPaymentId: string;
  amountCents: number;
  currency: 'AUD';
  reasonCode: string;
}

export interface ProviderRefundResult {
  providerRefundId: string;
  state: 'pending' | 'succeeded' | 'failed';
  failureMessage?: string | null;
}

/** What a verified webhook means for the platform. */
export type WebhookKind =
  | 'payment_succeeded'
  | 'payment_failed'
  | 'payment_expired'
  | 'payment_cancelled'
  | 'refund_succeeded'
  | 'refund_failed'
  | 'ping'
  | 'other';

export interface NormalisedWebhookEvent {
  providerEventId: string;
  eventType: string;
  kind: WebhookKind;
  /** Environment the event claims (test events are ignored while live is active, S15). */
  mode: PaymentMode;
  providerCreatedAt: Date | null;
  providerSessionId: string | null;
  providerPaymentId: string | null;
  providerRefundId: string | null;
  merchantId: string | null;
  amountCents: number | null;
  currency: string | null;
  /** Our ids echoed back in provider metadata. */
  paymentId: string | null;
  refundId: string | null;
  failureCode: string | null;
  failureMessage: string | null;
  /** Payload with card details, customer details and secrets removed. */
  redactedPayload: Record<string, unknown>;
}

/** One captured payment or refund as the provider reports it (daily reconciliation, BRD p12). */
export interface ProviderTransaction {
  kind: 'payment' | 'refund';
  /** Provider payment id (payments) or refund id (refunds). */
  providerReference: string;
  /** For refunds: the payment the refund belongs to. */
  providerPaymentId: string | null;
  amountCents: number;
  currency: string;
  occurredAt: Date;
}

export interface ConnectionTestResult {
  ok: boolean;
  /** Redacted, safe to show. */
  message: string;
  latencyMs: number;
}

export interface PaymentProvider {
  readonly key: PaymentProviderKey;
  /** Label shown in S15 ("Hosted gateway"). */
  readonly label: string;
  /** Whether the adapter can process real money. The sandbox simulator never can. */
  readonly supportsLive: boolean;
  /** Request header carrying the webhook signature (lower case). */
  readonly signatureHeader: string;

  testConnection(credentials: ProviderCredentials): Promise<ConnectionTestResult>;
  createCheckout(input: CheckoutInput, credentials: ProviderCredentials): Promise<CheckoutSession>;
  lookup(ref: { sessionId?: string | null; providerPaymentId?: string | null }, credentials: ProviderCredentials): Promise<ProviderPaymentStatus>;
  refund(input: RefundInput, credentials: ProviderCredentials): Promise<ProviderRefundResult>;
  /** Verifies the signature over the raw body and normalises the event; throws WebhookSignatureError. */
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>, signingKey: string, now?: Date): NormalisedWebhookEvent;
  /** Captured payments and refunds between two instants (daily reconciliation). */
  listTransactions(from: Date, to: Date, credentials: ProviderCredentials): Promise<ProviderTransaction[]>;
}

/** Invalid, missing or stale webhook signature (401 + audit, never processed). */
export class WebhookSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebhookSignatureError';
  }
}

/**
 * Provider call failed. `transient` errors (network, 5xx, rate limit) are retried by the outbox or shown as
 * 503 with a retry reference; others are reported to the user with the redacted message.
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly transient: boolean,
    readonly code: string = transient ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_REJECTED',
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

/** Keys never copied from a provider payload into payment_webhook_events.payload. */
const REDACT_KEYS = /^(card|payment_method_details|billing_details|customer_details|customer_email|email|phone|address|shipping|shipping_details|name|client_secret|secret|source|fingerprint|last4|exp_month|exp_year|iin|cvc|number)$/i;

/** Removes card, customer and secret fields (at any depth) from a provider payload. */
export function redactPayload(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactPayload(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = REDACT_KEYS.test(k) ? '[redacted]' : redactPayload(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 500) return `${value.slice(0, 500)}…`;
  return value;
}

/** Lower-cased header lookup (Node gives lower-case keys; tests may not). */
export function headerValue(headers: Record<string, string | string[] | undefined>, name: string): string | null {
  const wanted = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === wanted) return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
  }
  return null;
}
