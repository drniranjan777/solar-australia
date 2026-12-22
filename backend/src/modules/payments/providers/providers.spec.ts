import { ProviderError, WebhookSignatureError, type ProviderCredentials } from './payment-provider';
import { SandboxProvider, sandboxEvent, type SandboxEventBody, type SandboxStore } from './sandbox.provider';
import { signPayload, verifySignedPayload } from './signature';
import { webhookBindingProblem } from '../webhook.service';
import { formEncode, StripeProvider, stripeFailureCategory, type FetchLike } from './stripe.provider';

const stripeTest: ProviderCredentials = { mode: 'sandbox', merchantId: 'acct_test', apiKey: 'sk_test_abc123', webhookSigningKey: 'whsec_test' };

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

/** Mocked HTTP: answers by "METHOD path-prefix" and records every call. */
function mockFetch(routes: Record<string, { status?: number; body: unknown } | (() => never)>): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body });
    const path = url.replace('https://api.stripe.com/v1', '');
    const key = Object.keys(routes).find((k) => {
      const [m, p] = k.split(' ');
      return m === init.method && path.startsWith(p);
    });
    if (!key) throw new Error(`unexpected ${init.method} ${path}`);
    const route = routes[key];
    if (typeof route === 'function') return route();
    return { ok: (route.status ?? 200) < 400, status: route.status ?? 200, json: async () => route.body };
  };
  return { fetch, calls };
}

describe('webhook signatures', () => {
  const body = Buffer.from('{"id":"evt_1"}');
  const now = new Date('2026-12-19T00:00:00Z');
  const ts = Math.floor(now.getTime() / 1000);

  it('accepts a valid signature and rejects tampering, wrong keys, stale and malformed headers', () => {
    const header = signPayload(body, 'secret', ts);
    expect(() => verifySignedPayload(body, header, 'secret', now)).not.toThrow();
    expect(() => verifySignedPayload(Buffer.from('{"id":"evt_2"}'), header, 'secret', now)).toThrow(WebhookSignatureError);
    expect(() => verifySignedPayload(body, header, 'other', now)).toThrow('does not match');
    expect(() => verifySignedPayload(body, signPayload(body, 'secret', ts - 301), 'secret', now)).toThrow('outside the allowed window');
    expect(() => verifySignedPayload(body, 'v1=abc', 'secret', now)).toThrow('malformed');
    expect(() => verifySignedPayload(body, null, 'secret', now)).toThrow('missing');
    expect(() => verifySignedPayload(body, header, '', now)).toThrow('No webhook signing key');
  });
});

describe('StripeProvider (mocked HTTP)', () => {
  it('form-encodes nested objects and arrays the Stripe way', () => {
    expect(formEncode({ a: 1, b: { c: 'x y' }, d: [{ e: 2 }], skip: null })).toBe('a=1&b%5Bc%5D=x%20y&d%5B0%5D%5Be%5D=2');
  });

  it('tests the connection with the right mode and never sends keys of the other mode', async () => {
    const { fetch, calls } = mockFetch({ 'GET /balance': { body: { object: 'balance', livemode: false } } });
    const stripe = new StripeProvider(fetch);
    await expect(stripe.testConnection(stripeTest)).resolves.toMatchObject({ ok: true });
    expect(calls[0].headers.Authorization).toBe('Bearer sk_test_abc123');
    const live = await stripe.testConnection({ ...stripeTest, mode: 'live' });
    expect(live).toMatchObject({ ok: false });
    expect(calls).toHaveLength(1);
  });

  it('creates a hosted checkout session with an idempotency key and AUD cents', async () => {
    const { fetch, calls } = mockFetch({
      'POST /checkout/sessions': { body: { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1', payment_intent: 'pi_1', expires_at: 1_800_000_000 } },
    });
    const session = await new StripeProvider(fetch).createCheckout(
      {
        paymentId: 'p-1',
        reference: 'TX-3519',
        amountCents: 8760,
        currency: 'AUD',
        description: 'Export fee SL-1048',
        successUrl: 'https://app.example.test/ok',
        cancelUrl: 'https://app.example.test/cancel',
        expiresAt: new Date('2026-12-19T01:00:00Z'),
        customerEmail: null,
      },
      stripeTest,
    );
    expect(session).toMatchObject({ sessionId: 'cs_test_1', providerPaymentId: 'pi_1' });
    expect(calls[0].headers['Idempotency-Key']).toBe('checkout:p-1');
    expect(decodeURIComponent(calls[0].body!)).toContain('line_items[0][price_data][unit_amount]=8760');
    expect(decodeURIComponent(calls[0].body!)).toContain('line_items[0][price_data][currency]=aud');
  });

  it('looks up a session and maps paid, expired and declined states', async () => {
    const paid = mockFetch({
      'GET /checkout/sessions/': { body: { id: 'cs_1', payment_status: 'paid', status: 'complete', amount_total: 8760, currency: 'aud', payment_intent: { id: 'pi_1', status: 'succeeded' }, metadata: { paymentId: 'p-1' }, created: 1_800_000_000 } },
    });
    await expect(new StripeProvider(paid.fetch).lookup({ sessionId: 'cs_1' }, stripeTest)).resolves.toMatchObject({ state: 'succeeded', amountCents: 8760, currency: 'AUD', paymentId: 'p-1', providerPaymentId: 'pi_1' });
    const expired = mockFetch({ 'GET /checkout/sessions/': { body: { id: 'cs_2', payment_status: 'unpaid', status: 'expired', payment_intent: null } } });
    await expect(new StripeProvider(expired.fetch).lookup({ sessionId: 'cs_2' }, stripeTest)).resolves.toMatchObject({ state: 'expired' });
    const declined = mockFetch({
      'GET /payment_intents/': { body: { id: 'pi_3', status: 'requires_payment_method', amount: 100, currency: 'aud', last_payment_error: { code: 'card_declined', decline_code: 'insufficient_funds', message: 'Your card has insufficient funds.' } } },
    });
    const status = await new StripeProvider(declined.fetch).lookup({ providerPaymentId: 'pi_3' }, stripeTest);
    expect(status).toMatchObject({ state: 'failed', failureCode: 'insufficient_funds' });
    expect(stripeFailureCategory(status.failureCode ?? null)).toBe('insufficient_funds');
  });

  it('refunds with the refund id as idempotency key', async () => {
    const { fetch, calls } = mockFetch({ 'POST /refunds': { body: { id: 're_1', status: 'succeeded' } } });
    await expect(new StripeProvider(fetch).refund({ refundId: 'r-1', providerPaymentId: 'pi_1', amountCents: 800, currency: 'AUD', reasonCode: 'incorrect_quantity' }, stripeTest)).resolves.toMatchObject({
      providerRefundId: 're_1',
      state: 'succeeded',
    });
    expect(calls[0].headers['Idempotency-Key']).toBe('refund:r-1');
  });

  it('maps 5xx, 429 and network failures to transient errors and 401 to an auth error', async () => {
    const down = mockFetch({ 'GET /payment_intents/': { status: 503, body: { error: { message: 'Service unavailable' } } } });
    await expect(new StripeProvider(down.fetch).lookup({ providerPaymentId: 'x' }, stripeTest)).rejects.toMatchObject({ transient: true, message: 'Service unavailable' });
    const busy = mockFetch({ 'GET /payment_intents/': { status: 429, body: {} } });
    const e429 = (await new StripeProvider(busy.fetch).lookup({ providerPaymentId: 'x' }, stripeTest).catch((e) => e)) as ProviderError;
    expect(e429).toBeInstanceOf(ProviderError);
    expect(e429.transient).toBe(true);
    const auth = mockFetch({ 'GET /payment_intents/': { status: 401, body: { error: { message: 'Invalid API Key provided' } } } });
    const e401 = (await new StripeProvider(auth.fetch).lookup({ providerPaymentId: 'x' }, stripeTest).catch((e) => e)) as ProviderError;
    expect(e401).toMatchObject({ transient: false, code: 'PROVIDER_AUTH_FAILED' });
    const offline = mockFetch({
      'GET /payment_intents/': () => {
        throw new Error('ECONNRESET');
      },
    });
    const eNet = (await new StripeProvider(offline.fetch).lookup({ providerPaymentId: 'x' }, stripeTest).catch((e) => e)) as ProviderError;
    expect(eNet).toMatchObject({ transient: true });
    await expect(new StripeProvider(offline.fetch).lookup({ providerPaymentId: 'x' }, { ...stripeTest, apiKey: null })).rejects.toMatchObject({ code: 'PROVIDER_NOT_CONFIGURED' });
  });

  it('verifies and normalises webhook events', () => {
    const stripe = new StripeProvider(mockFetch({}).fetch);
    const now = new Date();
    const event = {
      id: 'evt_1',
      type: 'checkout.session.completed',
      livemode: false,
      created: Math.floor(now.getTime() / 1000),
      data: { object: { id: 'cs_1', payment_status: 'paid', amount_total: 8760, currency: 'aud', payment_intent: 'pi_1', metadata: { paymentId: 'p-1' }, customer_details: { email: 'x@example.test' } } },
    };
    const raw = Buffer.from(JSON.stringify(event));
    const normalised = stripe.verifyWebhook(raw, { 'stripe-signature': signPayload(raw, 'whsec_test') }, 'whsec_test', now);
    expect(normalised).toMatchObject({ kind: 'payment_succeeded', mode: 'sandbox', providerSessionId: 'cs_1', providerPaymentId: 'pi_1', amountCents: 8760, currency: 'AUD', paymentId: 'p-1' });
    expect(() => stripe.verifyWebhook(raw, { 'stripe-signature': signPayload(raw, 'other') }, 'whsec_test', now)).toThrow(WebhookSignatureError);
    const refund = Buffer.from(JSON.stringify({ id: 'evt_2', type: 'refund.updated', created: event.created, data: { object: { id: 're_1', status: 'succeeded', amount: 800, currency: 'aud', payment_intent: 'pi_1', metadata: { refundId: 'r-1' } } } }));
    expect(stripe.verifyWebhook(refund, { 'stripe-signature': signPayload(refund, 'whsec_test') }, 'whsec_test', now)).toMatchObject({ kind: 'refund_succeeded', providerRefundId: 're_1', refundId: 'r-1' });
  });

  it('lists balance transactions across pages', async () => {
    let page = 0;
    const fetch: FetchLike = async () => {
      page++;
      const body =
        page === 1
          ? { has_more: true, data: [{ id: 'txn_1', type: 'charge', amount: 8760, currency: 'aud', created: 1_800_000_000, source: { id: 'ch_1', payment_intent: 'pi_1' } }] }
          : { has_more: false, data: [{ id: 'txn_2', type: 'refund', amount: -800, currency: 'aud', created: 1_800_000_100, source: { id: 're_1', payment_intent: 'pi_1' } }] };
      return { ok: true, status: 200, json: async () => body };
    };
    const list = await new StripeProvider(fetch).listTransactions(new Date(0), new Date(), stripeTest);
    expect(list).toEqual([
      expect.objectContaining({ kind: 'payment', providerReference: 'pi_1', amountCents: 8760 }),
      expect.objectContaining({ kind: 'refund', providerReference: 're_1', providerPaymentId: 'pi_1', amountCents: 800 }),
    ]);
  });
});

describe('SandboxProvider', () => {
  const creds: ProviderCredentials = { mode: 'sandbox', merchantId: 'demo_au_018', apiKey: 'sbx_demo_key', webhookSigningKey: 'sandbox-signing-key' };
  const emitted: SandboxEventBody[] = [];
  const store: SandboxStore = {
    latestCheckoutEvent: async (ref) => emitted.filter((e) => e.type.startsWith('checkout.') && (e.data.sessionId === ref.sessionId || e.data.paymentIntentId === ref.paymentIntentId)).at(-1) ?? null,
    eventsBetween: async () => emitted,
    emit: async (e) => {
      emitted.push(e);
    },
  };
  const sandbox = new SandboxProvider(store, 'https://api.example.test/api/v1/webhooks/payment/sandbox/checkout');

  it('never runs live and validates its keys', async () => {
    expect(sandbox.supportsLive).toBe(false);
    await expect(sandbox.testConnection({ ...creds, mode: 'live' })).resolves.toMatchObject({ ok: false });
    await expect(sandbox.testConnection({ ...creds, apiKey: 'sk_live_x' })).resolves.toMatchObject({ ok: false });
    await expect(sandbox.testConnection(creds)).resolves.toMatchObject({ ok: true });
  });

  it('creates a checkout page URL carrying the return URLs and reports pending until an event exists', async () => {
    const session = await sandbox.createCheckout(
      { paymentId: 'p-1', reference: 'TX-1', amountCents: 100, currency: 'AUD', description: 'x', successUrl: 'http://localhost:5173/ok', cancelUrl: 'http://localhost:5173/no', expiresAt: new Date(Date.now() + 60_000), customerEmail: null },
      creds,
    );
    expect(session.checkoutUrl).toMatch(/\/sandbox\/checkout\/cs_sbx_[0-9a-f]+\?success=/);
    await expect(sandbox.lookup({ sessionId: session.sessionId }, creds)).resolves.toMatchObject({ state: 'pending' });
    emitted.push(sandboxEvent('checkout.completed', creds.merchantId, { sessionId: session.sessionId, paymentIntentId: session.providerPaymentId, amountCents: 100, currency: 'AUD', metadata: { paymentId: 'p-1' } }));
    await expect(sandbox.lookup({ sessionId: session.sessionId }, creds)).resolves.toMatchObject({ state: 'succeeded', amountCents: 100 });
  });

  it('verifies its own signed events and rejects others', () => {
    const ev = sandboxEvent('checkout.failed', creds.merchantId, { paymentIntentId: 'pi_sbx_1', amountCents: 100, currency: 'AUD', failureCode: 'card_declined' });
    const raw = Buffer.from(JSON.stringify(ev));
    expect(sandbox.verifyWebhook(raw, { 'solara-sandbox-signature': signPayload(raw, 'sandbox-signing-key') }, 'sandbox-signing-key')).toMatchObject({ kind: 'payment_failed', failureCode: 'card_declined' });
    expect(() => sandbox.verifyWebhook(raw, { 'solara-sandbox-signature': signPayload(raw, 'nope') }, 'sandbox-signing-key')).toThrow(WebhookSignatureError);
  });
});

describe('webhook environment binding', () => {
  const stripe = new StripeProvider(async () => {
    throw new Error('no network in this test');
  });

  it('refuses a live event verified with the test-mode signing key', () => {
    const raw = Buffer.from(JSON.stringify({ id: 'evt_forged', type: 'checkout.session.completed', livemode: true, created: 1, data: { object: { id: 'cs_1', amount_total: 100, currency: 'aud' } } }));
    const event = stripe.verifyWebhook(raw, { 'stripe-signature': signPayload(raw, 'whsec_test') }, 'whsec_test');
    expect(event.mode).toBe('live');
    expect(webhookBindingProblem(event, { mode: 'sandbox', merchantId: null })).toMatch(/live mode/);
    expect(webhookBindingProblem(event, { mode: 'live', merchantId: null })).toBeNull();
  });

  it('refuses an event naming another merchant account when one is configured', () => {
    expect(webhookBindingProblem({ mode: 'live', merchantId: 'acct_other' }, { mode: 'live', merchantId: 'acct_mine' })).toMatch(/merchant/);
    expect(webhookBindingProblem({ mode: 'live', merchantId: null }, { mode: 'live', merchantId: 'acct_mine' })).toBeNull();
  });
});
