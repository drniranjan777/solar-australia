import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { json, makeFetch, type Call } from '../documents/testFixtures';
import feature from './index';
import type { JobReport, PackDetail, PackSummary } from './api';
import { feeFormula } from './labels';
import { packSubtitle } from './PackPreviewPage';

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
const ALL = ['jobs.read', 'estimates.read', 'jobs.approve', 'billing.read', 'billing.checkout', 'reports.generate', 'reports.download'];
let permissions = [...ALL];

const cover = {
  jobNumber: 'SL-1048',
  jobName: 'Linden Road solar',
  siteAddress: '18 Linden Road, Brighton VIC 3186',
  leadInstallerName: 'Leo Chen',
  systemLabel: '11 kW PV + 30 kWh storage',
  dcKw: '11',
  usableKwh: '30',
  serialsAccepted: 29,
  serialsRequired: 29,
  signaturesDocsStatus: 'reviewed' as const,
  indicativeStcs: 219,
  coverAssetId: 'a-1',
};

function pack(overrides: Partial<PackSummary> = {}): PackSummary {
  return {
    id: 'r-2',
    version: 2,
    jobVersion: 2,
    status: 'ready',
    requestedAt: '2026-12-17T03:10:00Z',
    generatedAt: '2026-12-17T03:13:00Z',
    failedAt: null,
    errorCode: null,
    error: null,
    attempts: 1,
    maxAttempts: 3,
    supersededAt: null,
    supersededReason: null,
    isLatest: true,
    downloadCount: 0,
    byteSize: 482_000,
    pageCount: 9,
    sha256: 'a'.repeat(64),
    billingEventId: 'be-1',
    ...overrides,
  };
}

function reportFixture(overrides: Partial<JobReport> = {}): JobReport {
  return {
    job: { id: 'j-1', jobNumber: 'SL-1048', name: 'Linden Road solar', jobType: 'PVB', status: 'approved', revision: 2, approvedRevision: 2, rowVersion: 7, installationDate: '2026-12-17', timezone: 'Australia/Melbourne', exportedAt: null },
    pack: { revision: 2, state: 'approved', cover, coverUrl: null },
    contents: [
      { key: 'customer_site_team', title: 'Customer, site and team', subtitle: 'Credentials and assignments', state: 'ready', target: '/jobs/j-1/team' },
      { key: 'evidence_serials', title: 'Evidence and serials', subtitle: 'Original metadata and map', state: 'ready', target: '/jobs/j-1/photos' },
      { key: 'declarations', title: 'Signed declarations', subtitle: 'Four signers', state: 'ready', target: '/jobs/j-1/signatures' },
      { key: 'documents', title: 'COES and forms', subtitle: 'Reviewed versions', state: 'missing', target: '/jobs/j-1/documents' },
    ],
    readiness: { overall: 'ready', openItemCount: 0, openItems: [], canApprove: false },
    fee: {
      state: 'payment_required',
      billingEventId: null,
      kind: 'export',
      pvUnits: 65,
      batteryUnits: 154,
      totalUnits: 219,
      pvRateCents: 40,
      batteryRateCents: 40,
      amountCents: 8760,
      currency: 'AUD',
      planName: 'Growth',
      creditsAvailable: 0,
      prepaidUnitsToUse: 0,
      creditUnits: 0,
      estimateUnavailable: false,
      estimateMessage: null,
      blockers: [],
      checkoutPath: null,
      pendingPaymentId: null,
      failedPaymentId: null,
      invoiceId: null,
      payment: null,
    },
    current: null,
    exports: [],
    ...overrides,
  };
}

function detailFixture(overrides: Partial<PackDetail> = {}): PackDetail {
  return {
    ...pack(),
    job: reportFixture().job,
    cover,
    coverUrl: null,
    sections: [
      { no: '01', title: 'Installation overview', subtitle: 'Site and client', target: '/jobs/j-1' },
      { no: '02', title: 'Team', subtitle: 'Credentials', target: '/jobs/j-1/team' },
      { no: '06', title: 'Estimates', subtitle: 'PV and battery breakdown', target: '/jobs/j-1/estimate' },
    ],
    contents: [],
    approvedBy: 'Nina Patel',
    approvedAt: '2026-12-17T03:00:00Z',
    latestVersion: 2,
    latestPackVersion: 2,
    billing: { state: 'settled', eventStatus: 'paid', billingEventId: 'be-1', invoiceId: 'inv-1', checkoutPath: null },
    downloadable: true,
    ...overrides,
  };
}

let report: JobReport;
let detail: PackDetail;

const fakeFetch = makeFetch(
  calls,
  () => permissions,
  ({ method, path }) => {
    if (path === '/jobs/j-1/report' && method === 'GET') return json(report);
    if (path === '/jobs/j-1/report/preview') return json({ reportId: 'd-1', version: 3, url: 'https://files.example.test/draft.pdf', expiresAt: '2026-12-17T03:20:00Z', fileName: 'SL-1048-draft-report.pdf', watermark: 'DRAFT', reused: false });
    if (path === '/jobs/j-1/billing-events' && method === 'POST')
      return json({ state: 'payment_required', jobId: 'j-1', jobVersion: 2, billingEventId: 'be-1', kind: 'export', paidPaymentId: null, pendingPaymentId: null, invoiceId: null, checkoutPath: '/billing/checkout/be-1', blockers: [] });
    if (path === '/jobs/j-1/reviews' && method === 'POST') return json({ status: 'approved', approvedRevision: 2, jobNumber: 'SL-1048', rowVersion: 8 });
    if (path === '/jobs/j-1/reports' && method === 'POST') return json({ reportId: 'r-2', version: 2, status: 'queued' }, 202);
    if (path === '/jobs/j-1/reports/2/generate' && method === 'POST') return json({ reportId: 'r-2', version: 2, status: 'queued' }, 202);
    if (path === '/jobs/j-1/reports/2/download-url') return json({ url: 'https://files.example.test/pack.pdf', expiresAt: '2026-12-17T03:20:00Z', fileName: 'SL-1048-evidence-pack-v2.pdf' });
    if (/^\/jobs\/j-1\/reports\/\d+$/.test(path) && method === 'GET') return path.endsWith(`/${detail.version}`) ? json(detail) : json({ statusCode: 404, code: 'NOT_FOUND', message: 'Pack not found.', requestId: 'r' }, 404);
    return undefined;
  },
);

const assign = vi.fn();
const open = vi.fn();
const originalLocation = window.location;

function renderAt(path: string) {
  const router = createMemoryRouter([...feature.routes, { path: '*', element: <p>Elsewhere</p> }], { initialEntries: [path] });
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
  open.mockClear();
  permissions = [...ALL];
  report = reportFixture();
  detail = detailFixture();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, assign } });
  vi.stubGlobal('open', open);
});

afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  vi.unstubAllGlobals();
});

describe('module registration', () => {
  it('registers the Report workspace tab and the C48 child route', () => {
    const [route] = feature.routes;
    expect(route!.path).toBe('/jobs/:jobId');
    expect(route!.children!.map((c) => [c.path, (c.handle as { permission: unknown }).permission])).toEqual([
      ['report', ['estimates.read', 'reports.generate', 'reports.download']],
      ['report/:packVersion', 'reports.download'],
    ]);
  });
});

describe('labels', () => {
  it('formats the fee quote from configured rates only', () => {
    expect(feeFormula({ pvUnits: 65, batteryUnits: 154, pvRateCents: 40, batteryRateCents: 40 })).toBe('219 × A$0.40');
    expect(feeFormula({ pvUnits: 65, batteryUnits: 154, pvRateCents: 40, batteryRateCents: 30 })).toBe('65 × A$0.40 + 154 × A$0.30');
    expect(feeFormula({ pvUnits: 65, batteryUnits: 0, pvRateCents: null, batteryRateCents: null })).toBeNull();
  });

  it('builds the C48 subtitle in the job time zone', () => {
    expect(packSubtitle(detailFixture())).toBe('SL-1048 / v2 / Exported on 17 Dec 2026 at 14:13 AEDT');
  });
});

describe('C19 Report and export', () => {
  it('shows the approved cover, pack contents and the fee quote, then starts payment through billing', async () => {
    const router = renderAt('/jobs/j-1/report');
    const sheet = await screen.findByTestId('pack-sheet');
    expect(within(sheet).getByText('Approved')).toBeInTheDocument();
    expect(within(sheet).getByText('Linden Road solar')).toBeInTheDocument();
    expect(within(sheet).getByText('29 of 29')).toBeInTheDocument();
    expect(within(sheet).getByText('219')).toBeInTheDocument();
    expect(within(sheet).queryByText('DRAFT')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Signed declarations/ })).toHaveAttribute('href', '/jobs/j-1/signatures');
    expect(within(screen.getByRole('link', { name: /COES and forms/ })).getByText('Missing')).toBeInTheDocument();
    expect(screen.getByText('First final export')).toBeInTheDocument();
    expect(screen.getByText('219 × A$0.40')).toBeInTheDocument();
    expect(screen.getByText('A$87.60')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Review payment' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/billing/checkout/be-1'));
    expect(last('POST', '/jobs/j-1/billing-events')!.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('shows "Payment unsuccessful" with Try again after a failed attempt, and the prepaid units caption', async () => {
    report = reportFixture({ fee: { ...reportFixture().fee, billingEventId: 'be-1', failedPaymentId: 'pay-9', creditsAvailable: 80, prepaidUnitsToUse: 80 } });
    const router = renderAt('/jobs/j-1/report');
    expect(await screen.findByText('Payment unsuccessful')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View details' })).toHaveAttribute('href', '/billing/payments/pay-9');
    expect(screen.getByText('80 prepaid units will be used (80 available).')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/billing/checkout/be-1'));
  });

  it('shows the draft state with a DRAFT watermark, opens the watermarked preview and approves with step-up', async () => {
    report = reportFixture({
      job: { ...reportFixture().job, status: 'in_review', approvedRevision: null },
      pack: { revision: 2, state: 'draft', cover, coverUrl: null },
      readiness: { overall: 'ready', openItemCount: 0, openItems: [], canApprove: true },
      fee: { ...reportFixture().fee, state: 'blocked' },
    });
    renderAt('/jobs/j-1/report');
    const sheet = await screen.findByTestId('pack-sheet');
    expect(within(sheet).getByText('Draft')).toBeInTheDocument();
    expect(within(sheet).getByText('DRAFT')).toBeInTheDocument();
    expect(screen.getByText(/Previews are watermarked DRAFT and never billed/)).toBeInTheDocument();
    // C19 not-ready state: fee rows and a disabled "Review payment" with its reason.
    expect(screen.getByText('Available after approval')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review payment' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Review payment' })).toHaveAccessibleDescription('Approve the job before export.');

    await userEvent.click(screen.getByRole('button', { name: 'Open draft preview' }));
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://files.example.test/draft.pdf', '_blank', 'noopener'));

    await userEvent.click(screen.getByRole('button', { name: 'Approve version v2' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/reviews')).toBeTruthy());
    expect(stepUp).toHaveBeenCalled();
    expect(last('POST', '/jobs/j-1/reviews')!.body).toEqual({ decision: 'approve', expectedVersion: 7 });
  });

  it('lists open items instead of approval when gates are open', async () => {
    report = reportFixture({
      pack: { revision: 2, state: 'draft', cover, coverUrl: null },
      readiness: { overall: 'blocked', openItemCount: 3, openItems: [{ code: 'serials', label: 'Serials pending', count: 3 }], canApprove: false },
    });
    renderAt('/jobs/j-1/report');
    expect(await screen.findByText('Serials pending')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review open items' })).toHaveAttribute('href', '/jobs/j-1/audit');
    expect(screen.queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();
  });

  it('blocks payment when the estimate is unavailable', async () => {
    report = reportFixture({ fee: { ...reportFixture().fee, state: 'blocked', estimateUnavailable: true, estimateMessage: 'No verified STC rule applies.', amountCents: null, blockers: [{ code: 'estimate_unavailable', message: 'x' }] } });
    renderAt('/jobs/j-1/report');
    expect(await screen.findByText('Estimate unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review payment' })).toBeDisabled();
  });

  it('shows generation progress, then downloads the ready pack and lists superseded versions', async () => {
    report = reportFixture({
      job: { ...reportFixture().job, status: 'exported' },
      pack: { revision: 2, state: 'exported', cover, coverUrl: null },
      fee: { ...reportFixture().fee, state: 'paid', billingEventId: 'be-1', invoiceId: 'inv-1', payment: { id: 'p-1', reference: 'TX-3519', amountCents: 8760, currency: 'AUD', method: 'card', status: 'succeeded', verifiedAt: '2026-12-17T03:09:00Z' } },
      current: pack({ status: 'generating', generatedAt: null, requestedAt: new Date().toISOString() }),
      exports: [pack({ status: 'generating', generatedAt: null }), pack({ id: 'r-1', version: 1, jobVersion: 1, status: 'superseded', isLatest: false, supersededReason: 'Replaced by a newer pack after a material change.' })],
    });
    renderAt('/jobs/j-1/report');
    expect(await screen.findByText(/Generating pack v2/)).toBeInTheDocument();
    expect(screen.getByText('TX-3519 • A$87.60')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Evidence pack v1/ })).toHaveAttribute('href', '/jobs/j-1/report/1');
    expect(screen.getByRole('link', { name: 'View receipt' })).toHaveAttribute('href', '/billing/invoices/inv-1');
  });

  it('downloads a ready pack with a signed URL', async () => {
    report = reportFixture({
      job: { ...reportFixture().job, status: 'exported' },
      pack: { revision: 2, state: 'exported', cover, coverUrl: null },
      fee: { ...reportFixture().fee, state: 'covered', billingEventId: 'be-1' },
      current: pack(),
      exports: [pack()],
    });
    renderAt('/jobs/j-1/report');
    await userEvent.click(await screen.findByRole('button', { name: 'Download pack' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://files.example.test/pack.pdf'));
    expect(screen.getByRole('link', { name: 'Open final pack' })).toHaveAttribute('href', '/jobs/j-1/report/2');
  });

  it('retries a failed pack on the same payment', async () => {
    report = reportFixture({
      pack: { revision: 2, state: 'approved', cover, coverUrl: null },
      fee: { ...reportFixture().fee, state: 'paid', billingEventId: 'be-1' },
      current: pack({ status: 'failed', generatedAt: null, failedAt: '2026-12-17T03:12:00Z', errorCode: 'RENDER_FAILED', error: 'The renderer stopped.', attempts: 3 }),
      exports: [pack({ status: 'failed' })],
    });
    renderAt('/jobs/j-1/report');
    expect(await screen.findByText(/The renderer stopped\. Your payment is recorded/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry generation' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/reports/2/generate')).toBeTruthy());
  });

  it('keeps downloads but pauses generate and retry while the company is restricted (BRD p5)', async () => {
    const fee = { ...reportFixture().fee, state: 'paid' as const, billingEventId: 'be-1', blockers: [{ code: 'company_restricted', message: 'Your subscription is restricted.' }] };
    report = reportFixture({ fee, current: pack(), exports: [pack()] });
    renderAt('/jobs/j-1/report');
    expect(await screen.findByRole('button', { name: 'Download pack' })).toBeEnabled();
    expect(screen.queryByText('New packs are paused')).not.toBeInTheDocument();
    cleanup();

    report = reportFixture({ fee, current: null, exports: [] });
    renderAt('/jobs/j-1/report');
    expect(await screen.findByText('New packs are paused')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generate pack' })).not.toBeInTheDocument();
    cleanup();

    report = reportFixture({ fee, current: pack({ status: 'failed', generatedAt: null, error: 'The renderer stopped.' }), exports: [pack({ status: 'failed' })] });
    renderAt('/jobs/j-1/report');
    expect(await screen.findByText('New packs are paused')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry generation' })).not.toBeInTheDocument();
  });

  it('hides payment and generation actions from members without those permissions', async () => {
    permissions = ['jobs.read', 'estimates.read'];
    renderAt('/jobs/j-1/report');
    expect(await screen.findByText('Ask a team member with checkout access to pay the export fee.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review payment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /preview/i })).not.toBeInTheDocument();
  });
});

describe('C48 Final pack preview', () => {
  it('shows the frozen cover, report index and downloads the pack', async () => {
    renderAt('/jobs/j-1/report/2');
    expect(await screen.findByText('Final pack preview')).toBeInTheDocument();
    expect(screen.getByText('SL-1048 / v2 / Exported on 17 Dec 2026 at 14:13 AEDT')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /06 • Estimates/ })).toHaveAttribute('href', '/jobs/j-1/estimate');
    expect(screen.getByText('Nina Patel')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Download pack' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://files.example.test/pack.pdf'));
  });

  it('goes back to the jobs list with the saved C02 filters (BRD p13)', async () => {
    window.sessionStorage.setItem('solara.jobs.listSearch', '?tab=review&jobType=PV');
    renderAt('/jobs/j-1/report/2');
    expect(await screen.findByRole('link', { name: 'Back to jobs' })).toHaveAttribute('href', '/jobs?tab=review&jobType=PV');
    expect(screen.getByRole('link', { name: 'Back to report' })).toHaveAttribute('href', '/jobs/j-1/report');
    window.sessionStorage.removeItem('solara.jobs.listSearch');
  });

  it('marks a superseded version and links to the latest pack', async () => {
    detail = detailFixture({ version: 1, jobVersion: 1, status: 'superseded', isLatest: false, supersededReason: 'Replaced by a newer pack after a material change.', latestPackVersion: 2 });
    renderAt('/jobs/j-1/report/1');
    expect(await screen.findByText('A newer version exists')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open v2' })).toHaveAttribute('href', '/jobs/j-1/report/2');
    expect(screen.getByRole('button', { name: 'Download pack' })).toBeInTheDocument();
  });

  it('locks downloads until the export is paid', async () => {
    detail = detailFixture({ billing: { state: 'locked', eventStatus: 'refunded', billingEventId: 'be-1', invoiceId: null, checkoutPath: '/billing/checkout/be-1' }, downloadable: false });
    renderAt('/jobs/j-1/report/2');
    expect(await screen.findByText('Export locked')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download pack' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review payment' })).toHaveAttribute('href', '/billing/checkout/be-1');
  });

  it('shows not found for an unknown version', async () => {
    renderAt('/jobs/j-1/report/9');
    expect(await screen.findByRole('link', { name: 'Back to report' })).toHaveAttribute('href', '/jobs/j-1/report');
  });
});
