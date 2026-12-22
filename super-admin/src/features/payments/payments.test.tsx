import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import payments from './index';
import { validateGateway } from './PaymentSettingsPage';
import { validateRefund } from './RefundRequestModal';
import { validateResolution } from './ResolveItemModal';
import { attentionAction } from './TransactionsPage';
import type { GatewayConfig, PaymentHealth, TransactionDetail, TransactionItem } from './api';

vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => action(),
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Headers;
}
const calls: Call[] = [];
let permissions: string[] = [];
let userId = 'u-rory';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = () => ({
  user: { id: userId, email: 'rory@example.test', firstName: 'Rory', lastName: 'Bell', initials: 'RB', mobile: null, mfaEnabled: true },
  surface: 'platform',
  company: null,
  membership: null,
  platformRole: { code: 'platform_finance', name: 'Finance' },
  permissions: permissions.map((code) => ({ code, scope: 'platform' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

const bayline = { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar' };

const rows: TransactionItem[] = [
  {
    id: 'pay-1',
    kind: 'payment',
    paymentId: 'pay-1',
    reference: 'TX-3519',
    occurredAt: '2026-12-17T03:12:00Z',
    company: bayline,
    type: 'export_payment',
    typeLabel: 'Export payment',
    subjectLabel: 'SL-1048 • v1',
    units: 219,
    amountCents: 8760,
    status: 'paid',
    statusLabel: 'Paid',
    mode: 'live',
    providerReference: 'pi_3519',
  },
  {
    id: 'ref-1',
    kind: 'refund',
    paymentId: 'pay-1',
    reference: 'TX-3530',
    occurredAt: '2026-12-18T03:12:00Z',
    company: bayline,
    type: 'refund',
    typeLabel: 'Refund',
    subjectLabel: 'Reverses TX-3519',
    units: -20,
    amountCents: -800,
    status: 'refunded',
    statusLabel: 'Refunded',
    mode: 'live',
    providerReference: 're_1',
  },
];

const totals = { capturedCents: 8760, capturedCount: 1, refundedCents: 800, refundCount: 1, netCents: 7960, needsAttention: 2, failedCount: 1, unmatchedCount: 1, refundApprovals: 0 };

function detail(overrides: Partial<TransactionDetail> = {}): TransactionDetail {
  return {
    id: 'pay-1',
    kind: 'payment',
    paymentId: 'pay-1',
    reference: 'TX-3519',
    eventLabel: 'Export paid',
    type: 'export_payment',
    typeLabel: 'Export payment',
    company: bayline,
    status: 'paid',
    statusLabel: 'Paid',
    mode: 'live',
    provider: 'stripe',
    providerLabel: 'Stripe',
    providerPaymentId: 'pi_3519',
    method: 'hosted',
    units: 219,
    creditsAppliedUnits: 0,
    pvRateCents: 40,
    batteryRateCents: 40,
    amountCents: 8760,
    refundedCents: 0,
    refundedUnits: 0,
    createdAt: '2026-12-17T03:10:00Z',
    confirmedAt: '2026-12-17T03:12:00Z',
    verifiedVia: 'webhook',
    failureCategory: null,
    failureLabel: null,
    failureMessage: null,
    job: { id: 'j-1', reference: 'SL-1048' },
    quote: { id: 'q-1', reference: 'FQ-0091' },
    creditPurchase: null,
    original: null,
    timeline: [
      { id: 't1', kind: 'checkout_started', title: 'Checkout started', occurredAt: '2026-12-17T03:10:00Z', reference: 'FQ-0091', status: 'pending', statusLabel: 'Pending', tone: 'b', auditEventId: null },
      { id: 't2', kind: 'payment_verified', title: 'Payment verified', occurredAt: '2026-12-17T03:12:00Z', reference: 'event 9832', status: 'paid', statusLabel: 'Paid', tone: 'g', auditEventId: 'a-1' },
    ],
    refundable: { maximumCents: 8760, unitsRemaining: 219, unusedCreditUnits: null, refundable: true, reason: null },
    openRefund: null,
    refunds: [],
    nextLookupAt: null,
    viewer: { canRequestRefund: true, canDecide: false, canWithdraw: false, canVerify: false },
    rowVersion: 1,
    ...overrides,
  };
}

const openRefund = {
  id: 'rf-1',
  reference: 'CS-1942',
  amountCents: 800,
  unitsConcerned: 20,
  pvUnits: 20,
  batteryUnits: 0,
  reasonCode: 'incorrect_quantity',
  reasonLabel: 'Incorrect quantity',
  reason: null,
  status: 'pending_approval',
  displayStatus: 'awaiting_approval',
  statusLabel: 'Awaiting approval',
  requestedBy: { id: 'u-ava', name: 'Ava Cooper' },
  requestedAt: '2026-12-18T01:00:00Z',
  approver: { id: 'u-rory', name: 'Rory Bell' },
  decidedAt: null,
  decisionNote: null,
  transactionReference: null,
  confirmedAt: null,
  failureMessage: null,
  rowVersion: 1,
};

let detailState = detail();

const gateway: GatewayConfig = {
  environment: 'sandbox',
  providerKey: 'sandbox',
  providerLabel: 'Solara sandbox',
  merchantId: 'demo_au_018',
  currency: 'AUD',
  apiKeyLast4: '5321',
  apiKeySource: 'stored',
  webhookSecretLast4: null,
  webhookSecretSource: 'environment',
  callbackPath: '/api/v1/webhooks/payment',
  callbackUrl: 'https://api.example.test/api/v1/webhooks/payment',
  configStatus: 'connected',
  lastTestAt: '2026-12-18T00:00:00Z',
  lastTestResult: { ok: true, message: 'Connected to the sandbox.' },
  webhookSignature: 'verified',
  isActive: true,
  rowVersion: 3,
};

const health: PaymentHealth = {
  configured: true,
  activeEnvironment: 'sandbox',
  providerKey: 'sandbox',
  providerLabel: 'Solara sandbox',
  configStatus: 'connected',
  webhookSignature: 'verified',
  lastWebhookAt: '2026-12-18T00:00:00Z',
  lastTestAt: '2026-12-18T00:00:00Z',
  lastTestResult: { ok: true, message: 'Connected.' },
  unmatchedEvents: 1,
  liveEnabled: false,
  liveConfigured: false,
  liveConfigTested: false,
  liveActivatedAt: null,
  liveActivatedBy: null,
  liveGate: { enforced: false, satisfied: true, items: [] },
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body, headers: request.headers });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/platform/transactions') {
    const status = url.searchParams.get('status');
    const items = status ? rows.filter((r) => r.status === status) : rows;
    return json({ items, page: 1, pageSize: 20, total: items.length, totals, from: '2026-12-01', to: '2026-12-19' });
  }
  if (path === '/platform/transactions/attention') {
    return json({
      items: [
        { kind: 'reconciliation', id: 'ri-1', receivedAt: '2026-12-18T00:00:00Z', sourceLabel: 'Provider event evt_…9832', company: null, amountCents: 2600, reason: 'unmatched', reasonLabel: 'No matching billing event', paymentId: null, reference: 'REC-0001' },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    });
  }
  if (path === '/platform/reconciliation-items/ri-1') {
    return json({
      id: 'ri-1',
      reference: 'REC-0001',
      reason: 'unmatched',
      reasonLabel: 'No matching billing event',
      status: 'open',
      provider: 'sandbox',
      mode: 'sandbox',
      providerReference: 'pi_sbx_9832',
      amountCents: 2600,
      expectedAmountCents: null,
      currency: 'AUD',
      receivedAt: '2026-12-18T00:00:00Z',
      signature: 'verified',
      providerEventType: 'payment.succeeded',
      company: null,
      payment: null,
      note: null,
      allowedResolutions: ['matched_to_billing_event', 'marked_for_refund', 'investigated_no_action'],
      resolution: null,
      resolutionLabel: null,
      resolvedBy: null,
      resolvedAt: null,
      resolutionNote: null,
      rowVersion: 1,
    });
  }
  if (path === '/platform/reconciliation-items/ri-1/resolve') return json({ status: 'resolved' });
  if (path === '/platform/transactions/pay-1') return json(detailState);
  if (path === '/platform/transactions/pay-1/refund-approvers') return json({ items: [{ id: 'u-ava', name: 'Ava Cooper', title: 'Owner' }] });
  if (path === '/platform/transactions/pay-1/refund-requests') return json({ id: 'rf-2', reference: 'CS-2001', status: 'pending_approval', approver: { id: 'u-ava', name: 'Ava Cooper' } }, 201);
  if (path === '/platform/refund-requests/rf-1/approve') {
    detailState = detail({ status: 'partially_refunded', statusLabel: 'Part refunded', refundedCents: 800, refunds: [{ ...openRefund, status: 'succeeded', displayStatus: 'refunded', statusLabel: 'Refunded', transactionReference: 'TX-3530' }] });
    return json(detailState);
  }
  if (path === '/platform/payments/health') return json(health);
  if (path === '/platform/payments/providers') return json({ items: [{ key: 'sandbox', label: 'Solara sandbox', supportsLive: false }, { key: 'stripe', label: 'Stripe', supportsLive: true }] });
  if (path === '/platform/payments/gateway/sandbox' && request.method === 'GET') return json(gateway);
  if (path === '/platform/payments/gateway/sandbox' && request.method === 'PUT') return json({ ...gateway, rowVersion: 4, configStatus: 'untested' });
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const routes = [...payments.routes, { path: '/activity/:id', element: createElement('h1', null, 'Activity') }, { path: '/companies/:id', element: createElement('h1', null, 'Company') }];
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  calls.length = 0;
  userId = 'u-rory';
  permissions = ['platform.payments.read', 'platform.payments.refund', 'platform.payments.reconcile', 'platform.payments.manage', 'platform.companies.read'];
  detailState = detail();
});

describe('UI-05 transactions', () => {
  it('shows totals, signed refund rows and status pills, and filters through the URL', async () => {
    const router = renderAt('/transactions?status=paid');
    expect(await screen.findByRole('heading', { name: 'Transactions' })).toBeInTheDocument();
    expect(await screen.findByText('TX-3519')).toBeInTheDocument();
    expect(screen.queryByText('TX-3530')).not.toBeInTheDocument();
    expect(screen.getByText('A$79.60')).toBeInTheDocument();
    const query = calls.find((c) => c.path === '/platform/transactions')!.query;
    expect(query.get('status')).toBe('paid');
    expect(query.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
    await userEvent.click(screen.getByText('TX-3519'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/transactions/pay-1'));
  });

  it('resolves an unmatched provider event from the attention queue', async () => {
    renderAt('/transactions?tab=attention');
    expect(await screen.findByText('Provider event evt_…9832')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('pi_sbx_9832')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Investigated — no action'));
    await userEvent.type(within(dialog).getByRole('textbox'), 'Provider test charge, no customer');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/platform/reconciliation-items/ri-1/resolve')).toBe(true));
    const call = calls.find((c) => c.path.endsWith('/resolve'))!;
    expect(call.body).toEqual({ resolution: 'investigated_no_action', reason: 'Provider test charge, no customer', rowVersion: 1 });
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('routes attention rows', () => {
    expect(attentionAction({ kind: 'reconciliation', id: 'ri-1', paymentId: null } as never)).toEqual({ kind: 'resolve', itemId: 'ri-1' });
    expect(attentionAction({ kind: 'failed_payment', id: 'p-9', paymentId: 'p-9' } as never)).toEqual({ kind: 'open', href: '/transactions/p-9' });
  });
});

describe('S16 transaction review', () => {
  it('shows facts and the timeline with an activity link', async () => {
    renderAt('/transactions/pay-1');
    expect(await screen.findByRole('heading', { name: 'TX-3519' })).toBeInTheDocument();
    expect(screen.getByText('Payment verified')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View activity' })).toHaveAttribute('href', '/activity/a-1');
    expect(screen.getByText('SL-1048')).toBeInTheDocument();
  });

  it('sends a refund request with an idempotency key', async () => {
    renderAt('/transactions/pay-1');
    await userEvent.click(await screen.findByRole('button', { name: /Request refund/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Amount/), '8.00');
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: /^Reason/ }), 'incorrect_quantity');
    await waitFor(() => expect(within(dialog).getByRole('option', { name: /Ava Cooper/ })).toBeInTheDocument());
    await userEvent.selectOptions(within(dialog).getByLabelText(/Approver/), 'u-ava');
    await userEvent.type(within(dialog).getByLabelText(/Case reference/), 'cs-2001');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send for approval' }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/refund-requests'))).toBe(true));
    const call = calls.find((c) => c.path.endsWith('/refund-requests'))!;
    expect(call.body).toMatchObject({ amountCents: 800, reasonCode: 'incorrect_quantity', approverId: 'u-ava', reference: 'CS-2001' });
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('lets the named approver approve the open refund', async () => {
    detailState = detail({ openRefund, viewer: { canRequestRefund: false, canDecide: true, canWithdraw: false, canVerify: false } });
    renderAt('/transactions/pay-1');
    await userEvent.click(await screen.findByRole('button', { name: /Approve refund/ }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve refund' }));
    expect(await screen.findByText(/TX-3530/)).toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith('/approve'))?.body).toEqual({ rowVersion: 1 });
  });

  it('validates refunds against the refundable amount', () => {
    const draft = { amountCents: 9000, unitsConcerned: 300, reasonCode: 'other', reason: '', approverId: '', reference: 'x' };
    expect(validateRefund(draft, { maximumCents: 8760, unitsRemaining: 219 })).toEqual({
      amountCents: 'Cannot exceed A$87.60.',
      unitsConcerned: 'Enter between 0 and 219 units.',
      reason: 'Describe the reason in at least 5 characters.',
      approverId: 'Choose who approves this refund.',
      reference: 'Use a case reference like CS-1942.',
    });
    expect(validateRefund({ ...draft, amountCents: 800, unitsConcerned: 20, reasonCode: 'goodwill', approverId: 'u', reference: 'CS-1' }, { maximumCents: 8760, unitsRemaining: 219 })).toEqual({});
  });
});

describe('S15 payment settings', () => {
  it('shows masked keys, health and saves without resending stored secrets', async () => {
    renderAt('/payments/settings');
    expect(await screen.findByText(/Stored key ending 5321/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '1 to resolve' })).toHaveAttribute('href', '/transactions?tab=attention');
    expect(screen.getByRole('button', { name: /Enable live payments/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /Save settings/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ providerKey: 'sandbox', merchantId: 'demo_au_018', currency: 'AUD', rowVersion: 3 });
  });

  it('lets payments.read users view the page read-only, with payment events and the live-mode alert', async () => {
    permissions = ['platform.payments.read'];
    renderAt('/payments/settings');
    expect(await screen.findByRole('heading', { name: 'Gateway connection' })).toBeInTheDocument();
    expect(await screen.findByText(/Stored key ending 5321/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save settings/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Test connection/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enable live payments/ })).not.toBeInTheDocument();
    expect(screen.getByText('Live payments disabled')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Payment events' })).toBeInTheDocument();
    expect(await screen.findByText('TX-3519')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Review ledger/ })).toHaveAttribute('href', '/ledger');
    const eventsCall = calls.find((c) => c.path === '/platform/transactions');
    expect(eventsCall!.query.get('environment')).toBe('sandbox');
  });

  it('asks to save before testing and to discard edits before switching environment', async () => {
    renderAt('/payments/settings');
    const merchant = await screen.findByDisplayValue('demo_au_018');
    await userEvent.clear(merchant);
    await userEvent.type(merchant, 'demo_au_019');
    await userEvent.click(screen.getByRole('button', { name: /Test connection/ }));
    expect(await screen.findByText('Save settings before testing.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/test'))).toBe(false);
    await userEvent.click(screen.getByRole('tab', { name: 'Live' }));
    expect(await screen.findByText('Discard unsaved changes?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByDisplayValue('demo_au_019')).toBeInTheDocument();
  });

  it('validates the gateway form', () => {
    const providers = [
      { key: 'sandbox', label: 'Solara sandbox', supportsLive: false },
      { key: 'stripe', label: 'Stripe', supportsLive: true },
    ];
    expect(validateGateway({ providerKey: 'sandbox', merchantId: 'a', apiKey: '', webhookSigningKey: '' }, { apiKeyLast4: null }, providers, 'live')).toEqual({
      providerKey: 'Solara sandbox cannot process real payments.',
      merchantId: 'Use 3 to 64 letters, numbers, dots, dashes or underscores.',
      apiKey: 'Enter the API key.',
    });
    expect(validateResolution({ resolution: 'matched_to_billing_event', billingEventId: null, reason: 'ok' })).toEqual({
      billingEventId: 'Choose the billing event this payment belongs to.',
      reason: 'Enter a reason of at least 5 characters.',
    });
  });
});
