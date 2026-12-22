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

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

const STRIPE_API = 'https://api.stripe.com/v1';
const TIMEOUT_MS = 15_000;

type Obj = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const idOf = (v: unknown): string | null => str(v) ?? str(obj(v).id);

/** application/x-www-form-urlencoded with Stripe's bracket notation for nested objects and arrays. */
export function formEncode(data: Obj, prefix = ''): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(value)) {
      value.forEach((item, i) => {
        if (item && typeof item === 'object') parts.push(formEncode(item as Obj, `${name}[${i}]`));
        else parts.push(`${encodeURIComponent(`${name}[${i}]`)}=${encodeURIComponent(String(item))}`);
      });
    } else if (typeof value === 'object') {
      parts.push(formEncode(value as Obj, name));
    } else {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.filter(Boolean).join('&');
}

/** Stripe decline codes → C36 failure categories (redacted messages only). */
export function stripeFailureCategory(code: string | null): string {
  switch (code) {
    case 'insufficient_funds':
      return 'insufficient_funds';
    case 'authentication_required':
    case 'payment_intent_authentication_failure':
      return 'authentication_failed';
    case 'card_declined':
    case 'expired_card':
    case 'incorrect_cvc':
    case 'do_not_honor':
    case 'generic_decline':
    case 'lost_card':
    case 'stolen_card':
      return 'card_declined';
    default:
      return 'processing_error';
  }
}

/**
 * Stripe adapter (hosted Checkout + webhooks). Selected when PAYMENTS_PROVIDER=stripe; keys come from the
 * gateway configuration (S15) or the STRIPE_* environment variables. The HTTP layer is injectable so the
 * adapter is unit-tested without network access.
 */
export class StripeProvider implements PaymentProvider {
  readonly key = 'stripe' as const;
  readonly label = 'Stripe hosted checkout';
  readonly supportsLive = true;
  readonly signatureHeader = 'stripe-signature';

  constructor(private readonly fetchImpl: FetchLike = (url, init) => fetch(url, init)) {}

  async testConnection(credentials: ProviderCredentials): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      if (!credentials.apiKey) return { ok: false, message: 'No API key is saved for this environment.', latencyMs: 0 };
      const expectedPrefix = credentials.mode === 'live' ? 'sk_live_' : 'sk_test_';
      if (!credentials.apiKey.startsWith(expectedPrefix) && !credentials.apiKey.startsWith(expectedPrefix.replace('sk_', 'rk_'))) {
        return { ok: false, message: `The API key is not a ${credentials.mode === 'live' ? 'live' : 'test'} mode key.`, latencyMs: 0 };
      }
      const balance = obj(await this.call('GET', '/balance', credentials));
      const livemode = balance.livemode === true;
      if (livemode !== (credentials.mode === 'live')) return { ok: false, message: 'The key belongs to the other Stripe mode.', latencyMs: Date.now() - started };
      return { ok: true, message: 'Stripe accepted the API key.', latencyMs: Date.now() - started };
    } catch (error) {
      return { ok: false, message: (error as Error).message, latencyMs: Date.now() - started };
    }
  }

  async createCheckout(input: CheckoutInput, credentials: ProviderCredentials): Promise<CheckoutSession> {
    const session = obj(
      await this.call(
        'POST',
        '/checkout/sessions',
        credentials,
        {
          mode: 'payment',
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          client_reference_id: input.paymentId,
          customer_email: input.customerEmail ?? undefined,
          expires_at: Math.floor(input.expiresAt.getTime() / 1000),
          line_items: [{ quantity: 1, price_data: { currency: input.currency.toLowerCase(), unit_amount: input.amountCents, product_data: { name: input.description } } }],
          metadata: { paymentId: input.paymentId, reference: input.reference },
          payment_intent_data: { metadata: { paymentId: input.paymentId, reference: input.reference } },
        },
        `checkout:${input.paymentId}`,
      ),
    );
    const sessionId = str(session.id);
    const url = str(session.url);
    if (!sessionId || !url) throw new ProviderError('Stripe did not return a checkout session.', false);
    const expires = num(session.expires_at);
    return { sessionId, checkoutUrl: url, providerPaymentId: idOf(session.payment_intent), expiresAt: expires ? new Date(expires * 1000) : input.expiresAt };
  }

  async lookup(ref: { sessionId?: string | null; providerPaymentId?: string | null }, credentials: ProviderCredentials): Promise<ProviderPaymentStatus> {
    if (ref.sessionId) {
      const s = obj(await this.call('GET', `/checkout/sessions/${encodeURIComponent(ref.sessionId)}?expand[]=payment_intent`, credentials));
      const intent = obj(s.payment_intent);
      const lastError = obj(intent.last_payment_error);
      const state =
        s.payment_status === 'paid' || s.payment_status === 'no_payment_required'
          ? 'succeeded'
          : s.status === 'expired'
            ? 'expired'
            : intent.status === 'canceled'
              ? 'cancelled'
              : str(lastError.code) && intent.status === 'requires_payment_method'
                ? 'failed'
                : 'pending';
      return {
        state,
        sessionId: str(s.id),
        providerPaymentId: idOf(s.payment_intent),
        merchantId: null,
        amountCents: num(s.amount_total),
        currency: str(s.currency)?.toUpperCase() ?? null,
        paymentId: str(obj(s.metadata).paymentId) ?? str(s.client_reference_id),
        failureCode: str(lastError.decline_code) ?? str(lastError.code),
        failureMessage: str(lastError.message),
        occurredAt: num(s.created) ? new Date(num(s.created)! * 1000) : null,
      };
    }
    if (ref.providerPaymentId) {
      const pi = obj(await this.call('GET', `/payment_intents/${encodeURIComponent(ref.providerPaymentId)}`, credentials));
      const lastError = obj(pi.last_payment_error);
      const state = pi.status === 'succeeded' ? 'succeeded' : pi.status === 'canceled' ? 'cancelled' : str(lastError.code) ? 'failed' : 'pending';
      return {
        state,
        sessionId: null,
        providerPaymentId: str(pi.id),
        merchantId: null,
        amountCents: num(pi.amount_received) || num(pi.amount),
        currency: str(pi.currency)?.toUpperCase() ?? null,
        paymentId: str(obj(pi.metadata).paymentId),
        failureCode: str(lastError.decline_code) ?? str(lastError.code),
        failureMessage: str(lastError.message),
        occurredAt: num(pi.created) ? new Date(num(pi.created)! * 1000) : null,
      };
    }
    throw new ProviderError('Nothing to look up: the payment has no provider session.', false);
  }

  async refund(input: RefundInput, credentials: ProviderCredentials): Promise<ProviderRefundResult> {
    const r = obj(
      await this.call(
        'POST',
        '/refunds',
        credentials,
        { payment_intent: input.providerPaymentId, amount: input.amountCents, metadata: { refundId: input.refundId, reasonCode: input.reasonCode } },
        `refund:${input.refundId}`,
      ),
    );
    const id = str(r.id);
    if (!id) throw new ProviderError('Stripe did not return a refund.', false);
    const state = r.status === 'succeeded' ? 'succeeded' : r.status === 'failed' || r.status === 'canceled' ? 'failed' : 'pending';
    return { providerRefundId: id, state, failureMessage: state === 'failed' ? (str(r.failure_reason) ?? 'The refund failed at Stripe.') : null };
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>, signingKey: string, now = new Date()): NormalisedWebhookEvent {
    verifySignedPayload(rawBody, headerValue(headers, this.signatureHeader), signingKey, now);
    let event: Obj;
    try {
      event = obj(JSON.parse(rawBody.toString('utf8')));
    } catch {
      throw new WebhookSignatureError('The event body is not valid JSON.');
    }
    const id = str(event.id);
    const type = str(event.type);
    if (!id || !type) throw new WebhookSignatureError('The event has no id or type.');
    const data = obj(obj(event.data).object);
    const metadata = obj(data.metadata);
    const base = {
      providerEventId: id,
      eventType: type,
      mode: event.livemode === true ? ('live' as const) : ('sandbox' as const),
      providerCreatedAt: num(event.created) ? new Date(num(event.created)! * 1000) : null,
      merchantId: str(event.account),
      paymentId: str(metadata.paymentId) ?? str(data.client_reference_id),
      refundId: str(metadata.refundId),
      redactedPayload: redactPayload({ id, type, livemode: event.livemode, created: event.created, account: event.account, data: { object: data } }) as Record<string, unknown>,
    };
    type Detail = Pick<NormalisedWebhookEvent, 'providerSessionId' | 'providerPaymentId' | 'providerRefundId' | 'amountCents' | 'currency' | 'failureCode' | 'failureMessage'>;
    const empty: Detail = { providerSessionId: null, providerPaymentId: null, providerRefundId: null, amountCents: null, currency: null, failureCode: null, failureMessage: null };
    const currency = str(data.currency)?.toUpperCase() ?? null;
    let kind: WebhookKind = 'other';
    let detail: Detail = { ...empty };
    if (type.startsWith('checkout.session.')) {
      detail = { ...empty, providerSessionId: str(data.id), providerPaymentId: idOf(data.payment_intent), amountCents: num(data.amount_total), currency };
      if ((type === 'checkout.session.completed' && data.payment_status === 'paid') || type === 'checkout.session.async_payment_succeeded') kind = 'payment_succeeded';
      else if (type === 'checkout.session.async_payment_failed') kind = 'payment_failed';
      else if (type === 'checkout.session.expired') kind = 'payment_expired';
    } else if (type.startsWith('payment_intent.')) {
      const lastError = obj(data.last_payment_error);
      detail = {
        ...empty,
        providerPaymentId: str(data.id),
        amountCents: num(data.amount_received) || num(data.amount),
        currency,
        failureCode: str(lastError.decline_code) ?? str(lastError.code),
        failureMessage: str(lastError.message),
      };
      if (type === 'payment_intent.payment_failed') kind = 'payment_failed';
      else if (type === 'payment_intent.canceled') kind = 'payment_cancelled';
    } else if (type === 'refund.updated' || type === 'refund.created' || type === 'refund.failed') {
      detail = { ...empty, providerRefundId: str(data.id), providerPaymentId: idOf(data.payment_intent), amountCents: num(data.amount), currency, failureMessage: str(data.failure_reason) };
      if (data.status === 'succeeded') kind = 'refund_succeeded';
      else if (data.status === 'failed' || data.status === 'canceled' || type === 'refund.failed') kind = 'refund_failed';
    }
    return { ...base, ...detail, kind };
  }

  async listTransactions(from: Date, to: Date, credentials: ProviderCredentials): Promise<ProviderTransaction[]> {
    const out: ProviderTransaction[] = [];
    let startingAfter: string | null = null;
    for (let page = 0; page < 100; page++) {
      const query = [
        `created[gte]=${Math.floor(from.getTime() / 1000)}`,
        `created[lt]=${Math.floor(to.getTime() / 1000)}`,
        'limit=100',
        'expand[]=data.source',
        startingAfter ? `starting_after=${encodeURIComponent(startingAfter)}` : '',
      ]
        .filter(Boolean)
        .join('&');
      const list = obj(await this.call('GET', `/balance_transactions?${query}`, credentials));
      const data = Array.isArray(list.data) ? (list.data as unknown[]).map(obj) : [];
      for (const tx of data) {
        const source = obj(tx.source);
        const created = num(tx.created) ? new Date(num(tx.created)! * 1000) : from;
        const currency = str(tx.currency)?.toUpperCase() ?? 'AUD';
        if (tx.type === 'charge' || tx.type === 'payment') {
          const intent = idOf(source.payment_intent) ?? str(source.id);
          if (intent) out.push({ kind: 'payment', providerReference: intent, providerPaymentId: intent, amountCents: Math.abs(num(tx.amount) ?? 0), currency, occurredAt: created });
        } else if (tx.type === 'refund' || tx.type === 'payment_refund') {
          const refundId = str(source.id);
          if (refundId) out.push({ kind: 'refund', providerReference: refundId, providerPaymentId: idOf(source.payment_intent), amountCents: Math.abs(num(tx.amount) ?? 0), currency, occurredAt: created });
        }
      }
      if (list.has_more !== true || !data.length) break;
      startingAfter = str(data[data.length - 1].id);
    }
    return out;
  }

  /** Authenticated Stripe call; maps network errors, 429 and 5xx to transient ProviderErrors. */
  private async call(method: 'GET' | 'POST', path: string, credentials: ProviderCredentials, body?: Obj, idempotencyKey?: string): Promise<unknown> {
    if (!credentials.apiKey) throw new ProviderError('No Stripe API key is configured for this environment.', false, 'PROVIDER_NOT_CONFIGURED');
    const headers: Record<string, string> = { Authorization: `Bearer ${credentials.apiKey}`, 'Stripe-Version': '2024-06-20' };
    if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await this.fetchImpl(`${STRIPE_API}${path}`, { method, headers, body: body ? formEncode(body) : undefined, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new ProviderError('Stripe could not be reached.', true);
    }
    const payload = obj(await res.json().catch(() => ({})));
    if (!res.ok) {
      const error = obj(payload.error);
      // Messages from Stripe describe the request, never card numbers; keep them short.
      const message = (str(error.message) ?? `Stripe answered ${res.status}.`).slice(0, 300);
      throw new ProviderError(message, res.status === 429 || res.status >= 500, res.status === 401 ? 'PROVIDER_AUTH_FAILED' : undefined);
    }
    return payload;
  }
}
