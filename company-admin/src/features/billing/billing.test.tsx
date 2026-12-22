import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { json, makeFetch, type Call } from '../documents/testFixtures';
import billing from './index';
import type { BillingEventView, BillingSummary, CreditStatement, InvoiceDetail, InvoicePage, PaymentStatusView, QuoteView } from './api';
import { FAILURE_POLL_WINDOW_MS, pollInterval } from './PaymentPage';
import { DocumentTitleRoot } from '../../app/layout/DocumentTitle';

const stepUp = vi.fn();
vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => {
    stepUp();
    return action();
  },
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));

const calls: Call[] = [];
let permissions: string[];
const ALL = ['billing.read', 'billing.checkout', 'billing.invoices', 'billing.credits', 'reports.download'];

function summaryFixture(overrides: Partial<BillingSummary> = {}): BillingSummary {
  return {
    company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active', restricted: false, timezone: 'Australia/Melbourne' },
    plan: { name: 'Growth', rate: { versionId: 'pv-1', pvRateCents: 40, batteryRateCents: 40, effectiveFrom: '2026-01-01' }, upcomingRate: null, userLimit: 25, overageAllowed: true, creditUnitPriceCents: 40 },
    subscription: { id: 's-1', status: 'active', startsOn: '2026-01-01', endsOn: '2026-12-31', includedUnits: 0, includedUnitsUsed: 0, renewalDue: false, daysToRenewal: 11 },
    seats: { used: 18, limit: 25 },
    usage: { monthName: 'December', from: '2026-12-01', to: '2026-12-31', paidUnits: 3240, serviceFeesCents: 129_600 },
    credits: { available: 80, reserved: 0, used: 120 },
    unpaidExports: 2,
    creditPurchase: { enabled: true, unitPriceCents: 40, minUnits: 1, maxUnits: 100_000, minimumChargeCents: null, creditExpiryMonths: 12, pendingPaymentId: null, blockers: [] },
    taxPolicy: 'to_be_confirmed',
    taxPolicyLabel: 'Tax treatment to be confirmed',
    invoicing: { issuerConfigured: true, awaitingReceipt: 0 },
    gatewayAvailable: true,
    blockers: [],
    ...overrides,
  };
}

const invoicePage: InvoicePage = {
  items: [
    { id: 'inv-1', number: 'INV-881', kind: 'service_fee', status: 'issued', issuedOn: '2026-12-17', jobNumber: 'SL-1048', jobId: 'j-1', creditPurchaseNumber: null, units: 219, unitPriceCents: 40, totalCents: 8760, taxCents: 0, refundedCents: 0, paymentReference: 'TX-3519' },
    { id: 'inv-2', number: 'INV-882', kind: 'credit_purchase', status: 'issued', issuedOn: '2026-12-18', jobNumber: null, jobId: null, creditPurchaseNumber: 'CR-301', units: 500, unitPriceCents: 40, totalCents: 20_000, taxCents: 0, refundedCents: 0, paymentReference: 'TX-3520' },
  ],
  page: 1,
  pageSize: 20,
  total: 2,
};

const ledger: CreditStatement = {
  items: [
    { id: 'l-1', reference: 'CR-301', occurredAt: '2026-12-17T04:26:00Z', entryType: 'purchase', label: 'Purchase', description: 'Prepaid credits', units: 500, availableDelta: 500, reservedDelta: 0, usedDelta: 0, availableAfter: 580, reservedAfter: 0, amountCents: 20_000, jobNumber: null },
  ],
  page: 1,
  pageSize: 10,
  total: 1,
  balance: { availableUnits: 580, reservedUnits: 0, usedUnits: 120 },
  totals: { openingAvailable: 80, purchases: 500, grants: 0, holds: 0, releases: 0, usedUnits: 0, reversals: 0, adjustments: 0, expired: 0, closingAvailable: 580 },
};

function quote(overrides: Partial<QuoteView> = {}): QuoteView {
  return {
    id: 'q-1',
    number: 'Q-1842',
    status: 'active',
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    planVersionId: 'pv-1',
    pvUnits: 65,
    batteryUnits: 154,
    totalUnits: 219,
    pvRateCents: 40,
    batteryRateCents: 40,
    pvAmountCents: 2600,
    batteryAmountCents: 6160,
    includedUnitsApplied: 0,
    includedValueCents: 0,
    chargeablePvUnits: 65,
    chargeableBatteryUnits: 154,
    feeCents: 8760,
    creditBalanceUnits: 80,
    creditsApplied: 80,
    creditsValueCents: 3200,
    taxPolicy: 'to_be_confirmed',
    taxRateBp: null,
    taxCents: 0,
    totalCents: 8760,
    currency: 'AUD',
    ...overrides,
  };
}

function eventView(overrides: Partial<BillingEventView> = {}): BillingEventView {
  return {
    event: { id: 'be-1', kind: 'export', status: 'quoted', triggerLabel: 'First approved export', jobVersion: 2, pvUnits: 65, batteryUnits: 154, totalUnits: 219, priorPaidUnits: 0, creditUnits: 0, creditValueCents: 0, agreedAt: null, settlement: null, paidAt: null, rowVersion: 3 },
    job: { id: 'j-1', number: 'SL-1048', name: 'Linden Road solar', status: 'approved' },
    reportVersion: null,
    quote: quote(),
    credits: { available: 80, reserved: 0, applicableUnits: 80, applicableValueCents: 3200, payableWithCreditsCents: 5560, taxWithCreditsCents: 0 },
    defaults: { billingName: 'Bayline Solar Pty Ltd', receiptEmail: 'accounts@example.test' },
    pendingPaymentId: null,
    paidPaymentId: null,
    gatewayAvailable: true,
    canCheckout: true,
    taxPolicy: 'to_be_confirmed',
    taxPolicyLabel: 'Tax treatment to be confirmed',
    timezone: 'Australia/Melbourne',
    blockers: [],
    ...overrides,
  };
}

function paymentView(overrides: Partial<PaymentStatusView> = {}, payment: Partial<PaymentStatusView['payment']> = {}): PaymentStatusView {
  return {
    payment: {
      id: 'pay-1',
      reference: 'TX-3519',
      purpose: 'export_fee',
      method: 'hosted',
      status: 'pending',
      amountCents: 8760,
      currency: 'AUD',
      units: 219,
      creditsAppliedUnits: 0,
      failureCategory: null,
      failureMessage: null,
      verifiedVia: null,
      verifiedAt: null,
      createdAt: new Date().toISOString(),
      closedAt: null,
      refundedCents: 0,
      sessionExpiresAt: null,
      refreshAvailableAt: null,
      checkoutUrl: 'https://sandbox.example.test/checkout/cs_1',
      billingName: 'Bayline Solar Pty Ltd',
      receiptEmail: 'accounts@example.test',
      mode: 'sandbox',
      ...payment,
    },
    quote: quote(),
    billingEvent: { id: 'be-1', status: 'pending_payment', kind: 'export', jobVersion: 2, totalUnits: 219, paidUnits: 0, feeCents: 8760 },
    job: { id: 'j-1', number: 'SL-1048', name: 'Linden Road solar', status: 'approved' },
    invoice: null,
    report: null,
    creditPurchase: null,
    company: { tradingName: 'Bayline Solar' },
    plan: { name: 'Growth' },
    steps: { checkoutStarted: true, providerResponded: false, verified: false },
    creditsAvailable: 80,
    pendingWarning: false,
    timezone: 'Australia/Melbourne',
    ...overrides,
  };
}

const invoiceDetail: InvoiceDetail = {
  id: 'inv-1',
  number: 'INV-881',
  kind: 'service_fee',
  status: 'issued',
  billedToName: 'Bayline Solar Pty Ltd',
  billedToAbn: null,
  issueDate: '2026-12-17',
  issuerName: 'Solara Platform Pty Ltd',
  issuerAbn: '51824753556',
  issuerFooter: null,
  payment: { reference: 'TX-3519', method: 'hosted' },
  job: { id: 'j-1', number: 'SL-1048' },
  creditPurchase: null,
  lines: [
    { lineNo: 1, component: 'pv', description: 'PV service units', units: 65, unitPriceCents: 40, amountCents: 2600 },
    { lineNo: 2, component: 'battery', description: 'Battery service units', units: 154, unitPriceCents: 40, amountCents: 6160 },
  ],
  refunds: [],
  subtotalCents: 8760,
  taxPolicy: 'to_be_confirmed',
  taxPolicyLabel: 'Tax treatment to be confirmed',
  taxCents: 0,
  totalCents: 8760,
  creditsAppliedUnits: 0,
  amountReceivedCents: 8760,
  refundedCents: 0,
  balanceCents: 0,
  pdfStatus: 'ready',
  delivery: { recipient: 'a•••@example.test', channel: 'email', status: 'sent', sentAt: '2026-12-17T03:12:00Z', failureReason: null },
  timezone: 'Australia/Melbourne',
};

let summary: BillingSummary;
let event: BillingEventView;
let payment: PaymentStatusView;

const fakeFetch = makeFetch(
  calls,
  () => permissions,
  ({ method, path, body }) => {
    if (path === '/billing/summary') return json(summary);
    if (path === '/billing/invoices') return json(invoicePage);
    if (path === '/billing/credits/ledger') return json(ledger);
    if (path === '/billing/fee-estimate' && method === 'POST')
      return json({ rateVersionId: 'pv-1', pvRateCents: 40, batteryRateCents: 40, pvFeeCents: body.pvUnits * 40, batteryFeeCents: body.batteryUnits * 40, totalFeeCents: (body.pvUnits + body.batteryUnits) * 40, totalUnits: body.pvUnits + body.batteryUnits, externalValueCents: body.externalValuePerUnitCents ? (body.pvUnits + body.batteryUnits) * body.externalValuePerUnitCents : null });
    if (path === '/billing/events/be-1' && method === 'GET') return json(event);
    if (path === '/billing/events/be-1/quotes' && method === 'POST') {
      event = eventView({ quote: quote({ id: 'q-2', number: 'Q-1843' }) });
      return json(event, 201);
    }
    if (path === '/billing/events/be-1/checkout' && method === 'POST') return json({ paymentId: 'pay-1', status: 'pending', redirectUrl: 'https://sandbox.example.test/checkout/cs_1', billingEventId: 'be-1' }, 201);
    if (path === '/billing/payments/pay-1' && method === 'GET') return json(payment);
    if (path === '/billing/payments/pay-1/refresh' && method === 'POST') return json(payment);
    if (path === '/jobs/j-1/reports/2' && method === 'GET') return json({ version: 2, status: 'ready', coverUrl: 'https://files.example.test/cover.jpg' });
    if (path === '/jobs/j-1/reports/2/generate' && method === 'POST') return json({ reportId: 'r-1', version: 2, status: 'queued' }, 202);
    if (path === '/billing/invoices/inv-1' && method === 'GET') return json(invoiceDetail);
    if (path === '/billing/invoices/inv-1/download-url') return json({ url: 'https://files.example.test/inv.pdf', expiresAt: '2026-12-17T03:20:00Z' });
    if (path === '/billing/invoices/inv-1/resend') return json({ recipient: 'a•••@example.test', remaining: 2 }, 202);
    if (path === '/billing/credit-purchases/preview' && method === 'POST')
      return json({ units: body.units, unitPriceCents: 40, amountCents: body.units * 40, taxCents: 0, totalCents: body.units * 40, balanceBefore: 80, balanceAfter: 80 + body.units, expiresOn: '2027-12-17', taxPolicy: 'to_be_confirmed', taxPolicyLabel: 'Tax treatment to be confirmed' });
    if (path === '/billing/credit-purchases' && method === 'POST') return json({ creditPurchaseId: 'cp-1', number: 'CR-301', paymentId: 'pay-2', redirectUrl: 'https://sandbox.example.test/checkout/cs_2' }, 201);
    return undefined;
  },
);

const assign = vi.fn();
const originalLocation = window.location;

function renderAt(path: string) {
  const router = createMemoryRouter([{ element: <DocumentTitleRoot />, children: [...billing.routes, { path: '*', element: <p>Elsewhere</p> }] }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}
const last = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  stepUp.mockClear();
  assign.mockClear();
  permissions = ALL;
  summary = summaryFixture();
  event = eventView();
  payment = paymentView();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, assign } });
});

afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
});

describe('module registration', () => {
  it('registers the billing routes with permissions and the nav item', () => {
    expect(billing.routes.map((r) => [r.path, (r.handle as { permission: string }).permission])).toEqual([
      ['/billing', 'billing.read'],
      ['/billing/checkout/:billingEventId', 'billing.read'],
      ['/billing/payments/:paymentId', 'billing.read'],
      ['/billing/invoices/:invoiceId', 'billing.read'],
      ['/billing/credits/buy', 'billing.credits'],
    ]);
    expect(billing.nav![0]).toMatchObject({ to: '/billing', permission: 'billing.read' });
  });
});

describe('C21 Billing and usage', () => {
  it('shows plan, usage, credits, invoices and the credit ledger from the API', async () => {
    renderAt('/billing');
    expect(await screen.findByText('Bayline Solar / Growth plan / Valid until 31 December 2026')).toBeInTheDocument();
    expect(screen.getByText('18 of 25')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'December usage' })).toBeInTheDocument();
    expect(screen.getByText('3,240')).toBeInTheDocument();
    expect(screen.getByText('A$1,296.00')).toBeInTheDocument();
    const invoices = await screen.findByRole('table', { name: 'Invoices' });
    expect(within(invoices).getByText('INV-881')).toBeInTheDocument();
    expect(within(invoices).getByText('Credits • CR-301')).toBeInTheDocument();
    expect(within(invoices).getAllByText('Paid').length).toBe(2);
    const credit = await screen.findByRole('table', { name: 'Credit ledger' });
    expect(within(credit).getByText('+500')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Buy credits' })).toHaveAttribute('href', '/billing/credits/buy');
  });

  it('blocks buying credits and warns when the company is restricted', async () => {
    summary = summaryFixture({
      company: { ...summaryFixture().company, restricted: true, status: 'suspended' },
      creditPurchase: { ...summaryFixture().creditPurchase, enabled: false, blockers: [{ code: 'company_restricted', message: 'Your company is restricted. Contact the platform operator.' }] },
    });
    renderAt('/billing');
    expect(await screen.findByText('Account restricted')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Buy credits' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Buy credits' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows the month grid of the credit ledger and keeps its page in the URL', async () => {
    renderAt('/billing?ledgerPage=1');
    const grid = await screen.findByLabelText('Credit movements this month');
    expect(within(grid).getByText('Opening credits')).toBeInTheDocument();
    expect(within(grid).getByText('Closing availability')).toBeInTheDocument();
    expect(within(grid).getByText('+500')).toBeInTheDocument();
    expect(last('GET', '/billing/credits/ledger')?.query.get('page')).toBe('1');
  });

  it('formats key and table dates in the short form (§0.4)', async () => {
    summary = summaryFixture({ plan: { ...summaryFixture().plan, upcomingRate: { versionId: 'pv-2', pvRateCents: 45, batteryRateCents: 45, effectiveFrom: '2027-01-01' } } });
    renderAt('/billing');
    expect(await screen.findByText('31 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText(/A\$0\.45 from 01 Jan 2027/)).toBeInTheDocument();
    const invoices = await screen.findByRole('table', { name: 'Invoices' });
    expect(within(invoices).getByText('17 Dec 2026')).toBeInTheDocument();
  });

  it('shows the fee estimator link only with estimates.calculate', async () => {
    permissions = [...ALL];
    renderAt('/billing');
    await screen.findByRole('table', { name: 'Invoices' });
    expect(screen.queryByRole('link', { name: 'Fee estimator' })).toBeNull();
  });

  it('links the fee estimator for members who can calculate', async () => {
    permissions = [...ALL, 'estimates.calculate'];
    renderAt('/billing');
    expect(await screen.findByRole('link', { name: 'Fee estimator' })).toHaveAttribute('href', '/calculator');
  });

  it('hides purchase and export controls from read-only members', async () => {
    permissions = ['billing.read'];
    renderAt('/billing');
    await screen.findByRole('table', { name: 'Invoices' });
    expect(screen.queryByRole('link', { name: 'Buy credits' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Buy credits' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Export CSV' })).toHaveLength(1);
  });

  it('estimates fees on the server from entered quantities (UI-11)', async () => {
    renderAt('/billing');
    await userEvent.type(await screen.findByLabelText('PV certificates'), '65');
    await userEvent.type(screen.getByLabelText('Battery certificates'), '154');
    await userEvent.type(screen.getByLabelText(/External value per STC/), '37');
    await userEvent.click(screen.getByRole('button', { name: 'Estimate' }));
    await waitFor(() => expect(last('POST', '/billing/fee-estimate')).toBeDefined());
    expect(last('POST', '/billing/fee-estimate')!.body).toEqual({ pvUnits: 65, batteryUnits: 154, externalValuePerUnitCents: 3700 });
    expect(await screen.findByText('A$8,103.00')).toBeInTheDocument();
    expect(screen.getByText('219 STCs')).toBeInTheDocument();
  });
});

describe('C22 Review payment', () => {
  it('shows the quote, applies prepaid units and starts hosted checkout with step-up and an idempotency key', async () => {
    renderAt('/billing/checkout/be-1');
    expect(await screen.findByText('Fee quote • Q-1842')).toBeInTheDocument();
    expect(screen.getByText('A$26.00')).toBeInTheDocument();
    expect(screen.getByText('A$61.60')).toBeInTheDocument();
    expect(screen.getByText('A$87.60')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /Use prepaid units/ }));
    expect(screen.getByText('A$55.60')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue to checkout' }));
    await waitFor(() => expect(last('POST', '/billing/events/be-1/checkout')).toBeDefined());
    const call = last('POST', '/billing/events/be-1/checkout')!;
    expect(call.body).toEqual({ quoteId: 'q-1', method: 'credits', billingName: 'Bayline Solar Pty Ltd', receiptEmail: 'accounts@example.test' });
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
    expect(stepUp).toHaveBeenCalled();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://sandbox.example.test/checkout/cs_1'));
  });

  it('validates the billing fields before calling the API', async () => {
    event = eventView({ defaults: { billingName: 'Bayline Solar Pty Ltd', receiptEmail: null } });
    renderAt('/billing/checkout/be-1');
    await screen.findByText('Fee quote • Q-1842');
    await userEvent.click(screen.getByRole('button', { name: 'Continue to checkout' }));
    expect(await screen.findByText('Enter the receipt email.')).toBeInTheDocument();
    expect(last('POST', '/billing/events/be-1/checkout')).toBeUndefined();
  });

  it('refreshes an expired quote once on load', async () => {
    event = eventView({ quote: quote({ status: 'expired', expiresAt: '2026-01-01T00:00:00Z' }), blockers: [{ code: 'quote_expired', message: 'Expired' }] });
    renderAt('/billing/checkout/be-1');
    await waitFor(() => expect(last('POST', '/billing/events/be-1/quotes')).toBeDefined());
    expect(await screen.findByText('Fee quote • Q-1843')).toBeInTheDocument();
  });

  it('blocks payment when the estimate is unavailable and explains why', async () => {
    event = eventView({ blockers: [{ code: 'estimate_unavailable', message: 'No verified estimate.' }] });
    renderAt('/billing/checkout/be-1');
    expect(await screen.findAllByText('Estimate unavailable')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Continue to checkout' })).toBeDisabled();
  });

  it('sends a pending payment to its status page instead of charging again', async () => {
    event = eventView({ pendingPaymentId: 'pay-1' });
    renderAt('/billing/checkout/be-1');
    expect(await screen.findByRole('heading', { name: 'Payment pending' })).toBeInTheDocument();
  });

  it('asks the company to agree a changed-job credit (BRD-p12-20)', async () => {
    event = eventView({ event: { ...eventView().event, kind: 'delta', totalUnits: 0, priorPaidUnits: 219, creditUnits: 9, creditValueCents: 360 }, quote: null, blockers: [{ code: 'agreement_required', message: 'Agree' }] });
    renderAt('/billing/checkout/be-1');
    expect(await screen.findByText('Changed job credit')).toBeInTheDocument();
    expect(screen.getByText('A$3.60')).toBeInTheDocument();
    expect(last('POST', '/billing/events/be-1/quotes')).toBeUndefined();
  });

  it('is read-only for members without billing.checkout', async () => {
    permissions = ['billing.read'];
    renderAt('/billing/checkout/be-1');
    await screen.findByText('Fee quote • Q-1842');
    expect(screen.getByRole('button', { name: 'Continue to checkout' })).toBeDisabled();
    expect(screen.getByText('You need permission to pay for exports.')).toBeInTheDocument();
  });
});

describe('payment outcome (C47, C23, C36, C49)', () => {
  it('C47 waits for verification and checks the provider on request', async () => {
    renderAt('/billing/payments/pay-1');
    expect(await screen.findByRole('heading', { name: 'Payment pending' })).toBeInTheDocument();
    expect(screen.getByText('Q-1842')).toBeInTheDocument();
    expect(screen.getByText('Awaiting confirmation')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check status' }));
    await waitFor(() => expect(last('POST', '/billing/payments/pay-1/refresh')).toBeDefined());
  });

  it('C23 confirms a verified export payment with the receipt', async () => {
    payment = paymentView(
      { invoice: { id: 'inv-1', number: 'INV-881', status: 'issued', pdfStatus: 'ready', delivery: null }, billingEvent: { id: 'be-1', status: 'paid', kind: 'export', jobVersion: 2, totalUnits: 219, paidUnits: 219, feeCents: 8760 }, report: { id: 'r-1', version: 2, status: 'ready', cover: null }, steps: { checkoutStarted: true, providerResponded: true, verified: true } },
      { status: 'succeeded', verifiedAt: '2026-12-17T03:12:00Z', verifiedVia: 'webhook' },
    );
    renderAt('/billing/payments/pay-1');
    expect(await screen.findByRole('heading', { name: 'Payment confirmed' })).toBeInTheDocument();
    expect(screen.getByText('Export unlocked')).toBeInTheDocument();
    expect(screen.getByText('INV-881')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View receipt' })).toHaveAttribute('href', '/billing/invoices/inv-1');
    expect(screen.getByRole('link', { name: 'Open final pack preview' })).toHaveAttribute('href', '/jobs/j-1/report/2');
  });

  it('C23 shows the frozen pack cover with the indicative STCs from the cover', async () => {
    const cover = { jobNumber: 'SL-1048', jobName: 'Linden Road solar', siteAddress: '14 Linden Rd, Brighton VIC 3186', leadInstallerName: 'Leo Chen', systemLabel: '6.6 kW PV • 13.5 kWh battery', serialsAccepted: 29, serialsRequired: 29, signaturesDocsStatus: 'complete', indicativeStcs: 212, coverAssetId: null };
    payment = paymentView(
      { invoice: { id: 'inv-1', number: 'INV-881', status: 'issued', pdfStatus: 'ready', delivery: null }, billingEvent: { id: 'be-1', status: 'paid', kind: 'export', jobVersion: 2, totalUnits: 219, paidUnits: 219, feeCents: 8760 }, report: { id: 'r-1', version: 2, status: 'ready', cover }, steps: { checkoutStarted: true, providerResponded: true, verified: true } },
      { status: 'succeeded', verifiedAt: '2026-12-17T03:12:00Z' },
    );
    renderAt('/billing/payments/pay-1');
    const sheet = await screen.findByTestId('pack-sheet');
    expect(within(sheet).getByText('Installation report / SL-1048')).toBeInTheDocument();
    expect(within(sheet).getByText('Approved')).toBeInTheDocument();
    expect(within(sheet).getByText('212')).toBeInTheDocument();
    expect(within(sheet).getByText('29 of 29')).toBeInTheDocument();
    await waitFor(() => expect(last('GET', '/jobs/j-1/reports/2')).toBeDefined());
    await waitFor(() => expect(document.title).toBe('Payment confirmed • Bayline Solar • Solara'));
  });

  it('C23 offers Retry generation and the report when the pack failed', async () => {
    payment = paymentView(
      { invoice: null, billingEvent: { id: 'be-1', status: 'paid', kind: 'export', jobVersion: 2, totalUnits: 219, paidUnits: 219, feeCents: 8760 }, report: { id: 'r-1', version: 2, status: 'failed', cover: null }, steps: { checkoutStarted: true, providerResponded: true, verified: true } },
      { status: 'succeeded', verifiedAt: '2026-12-17T03:12:00Z' },
    );
    renderAt('/billing/payments/pay-1');
    expect(await screen.findByText('Pack generation failed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open report' })).toHaveAttribute('href', '/jobs/j-1/report');
    expect(screen.getByRole('button', { name: 'Open final pack preview' })).toHaveAccessibleDescription('Pack generation failed. Retry generation first.');
    await userEvent.click(screen.getByRole('button', { name: 'Retry generation' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/reports/2/generate')).toBeDefined());
  });

  it('C23 shows a refunded export payment as refunded', async () => {
    payment = paymentView(
      { invoice: { id: 'inv-1', number: 'INV-881', status: 'refunded', pdfStatus: 'ready', delivery: null }, billingEvent: { id: 'be-1', status: 'refunded', kind: 'export', jobVersion: 2, totalUnits: 219, paidUnits: 219, feeCents: 8760 }, report: null, steps: { checkoutStarted: true, providerResponded: true, verified: true } },
      { status: 'refunded', refundedCents: 8760, verifiedAt: '2026-12-17T03:12:00Z' },
    );
    renderAt('/billing/payments/pay-1');
    expect(await screen.findByRole('heading', { name: 'Payment refunded' })).toBeInTheDocument();
    expect(screen.queryByText('Export unlocked')).toBeNull();
    expect(screen.getAllByText('Refunded').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/A\$87\.60 of A\$87\.60 was refunded/)).toBeInTheDocument();
  });

  it('C47 says when automatic refresh has stopped', async () => {
    payment = paymentView({}, { createdAt: new Date(Date.now() - 31 * 60_000).toISOString() });
    renderAt('/billing/payments/pay-1');
    expect(await screen.findByText('Still waiting for the provider')).toBeInTheDocument();
    expect(screen.getByText(/stopped refreshing automatically/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check status' })).toBeEnabled();
  });

  it('C36 explains a declined card and offers a retry', async () => {
    payment = paymentView({ billingEvent: { id: 'be-1', status: 'failed', kind: 'export', jobVersion: 2, totalUnits: 219, paidUnits: 0, feeCents: 8760 } }, { status: 'failed', failureCategory: 'card_declined' });
    renderAt('/billing/payments/pay-1');
    expect(await screen.findByRole('heading', { name: 'Payment unsuccessful' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Card declined' })).toBeInTheDocument();
    expect(screen.getByText('Declined')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try another method' })).toHaveAttribute('href', '/billing/checkout/be-1');
  });

  it('C49 shows the credits added at posting time', async () => {
    payment = paymentView(
      { quote: null, billingEvent: null, job: null, creditPurchase: { id: 'cp-1', number: 'CR-301', units: 500, unitPriceCents: 40, status: 'paid', openingBalance: 80, closingBalance: 580, expiresOn: null }, invoice: { id: 'inv-2', number: 'INV-882', status: 'issued', pdfStatus: 'ready', delivery: null } },
      { purpose: 'credit_purchase', status: 'succeeded', amountCents: 20_000, units: 500, verifiedAt: '2026-12-17T04:26:00Z' },
    );
    renderAt('/billing/payments/pay-1');
    expect(await screen.findByRole('heading', { name: 'Credit purchase receipt' })).toBeInTheDocument();
    expect(screen.getByText('500 credits added')).toBeInTheDocument();
    expect(screen.getByText('580')).toBeInTheDocument();
    expect(screen.getByText('A$200.00')).toBeInTheDocument();
  });

  it('polls fast while open, slower later and stops after a settled receipt', () => {
    const now = Date.now();
    expect(pollInterval(paymentView({}, { createdAt: new Date(now - 10_000).toISOString() }), now)).toBe(3_000);
    expect(pollInterval(paymentView({}, { createdAt: new Date(now - 5 * 60_000).toISOString() }), now)).toBe(30_000);
    expect(pollInterval(paymentView({}, { createdAt: new Date(now - 31 * 60_000).toISOString() }), now)).toBe(false);
    // C36: the 10-minute window for a late success starts when the attempt failed, not at checkout start.
    const created = new Date(now - 31 * 60_000).toISOString();
    expect(pollInterval(paymentView({}, { status: 'expired', createdAt: created, closedAt: new Date(now - 60_000).toISOString() }), now)).toBe(30_000);
    expect(pollInterval(paymentView({}, { status: 'failed', createdAt: created, closedAt: new Date(now - FAILURE_POLL_WINDOW_MS - 1_000).toISOString() }), now)).toBe(false);
    expect(pollInterval(paymentView({ invoice: { id: 'i', number: 'INV-1', status: 'issued', pdfStatus: 'ready', delivery: null }, report: { id: 'r-1', version: 2, status: 'ready', cover: null } }, { status: 'succeeded' }), now)).toBe(false);
    // A queued pack (row written in the settling transaction) keeps the page polling like generating.
    expect(pollInterval(paymentView({ invoice: { id: 'i', number: 'INV-1', status: 'issued', pdfStatus: 'ready', delivery: null }, report: { id: 'r-1', version: 2, status: 'queued', cover: null } }, { status: 'succeeded' }), now)).toBe(5_000);
    expect(pollInterval(paymentView({ invoice: { id: 'i', number: 'INV-1', status: 'issued', pdfStatus: 'ready', delivery: null } }, { status: 'succeeded' }), now)).toBe(5_000);
  });
});

describe('C35 Invoice', () => {
  it('shows the receipt lines, downloads the PDF and resends the receipt', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderAt('/billing/invoices/inv-1');
    expect(await screen.findByRole('heading', { name: 'Invoice INV-881' })).toBeInTheDocument();
    const lines = screen.getByRole('table', { name: 'Invoice lines' });
    expect(within(lines).getByText('PV service units')).toBeInTheDocument();
    expect(within(lines).getByText('A$61.60')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(last('POST', '/billing/invoices/inv-1/download-url')).toBeDefined());
    await userEvent.click(screen.getByRole('button', { name: 'Resend receipt' }));
    expect(await screen.findByText('Receipt sent to a•••@example.test')).toBeInTheDocument();
    open.mockRestore();
  });
});

describe('C46 Buy STC credits', () => {
  it('previews the server price for ?units= and starts checkout with an idempotency key', async () => {
    renderAt('/billing/credits/buy?units=500');
    expect(await screen.findAllByText('A$200.00', {}, { timeout: 3000 })).toHaveLength(2);
    expect(last('POST', '/billing/credit-purchases/preview')!.body).toEqual({ units: 500 });
    expect(screen.getByText('580')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue to checkout' }));
    await waitFor(() => expect(last('POST', '/billing/credit-purchases')).toBeDefined());
    expect(last('POST', '/billing/credit-purchases')!.body).toEqual({ units: 500 });
    expect(last('POST', '/billing/credit-purchases')!.headers.get('Idempotency-Key')).toBeTruthy();
    expect(stepUp).toHaveBeenCalled();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://sandbox.example.test/checkout/cs_2'));
  });

  it('blocks a second purchase while one awaits confirmation', async () => {
    summary = summaryFixture({ creditPurchase: { ...summaryFixture().creditPurchase, pendingPaymentId: 'pay-2' } });
    renderAt('/billing/credits/buy?units=20');
    expect(await screen.findByText('A purchase is awaiting confirmation')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View status' })).toHaveAttribute('href', '/billing/payments/pay-2');
    expect(screen.getByRole('button', { name: 'Continue to checkout' })).toBeDisabled();
  });
});
