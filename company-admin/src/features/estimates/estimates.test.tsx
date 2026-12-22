import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import jobs from '../jobs/index';
import { json, makeFetch, type Call } from '../documents/testFixtures';
import estimates from './index';
import type { CalculatorContextResponse, CalculatorEstimateResponse, EstimateSnapshotView, JobEstimateResponse } from './api';
import { rateText, rulesText } from './labels';

const stepUp = vi.fn();
vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => {
    stepUp();
    return action();
  },
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../jobs/wizard/PinMap', () => ({ default: () => null }));

const calls: Call[] = [];
const ALL = ['jobs.read', 'estimates.read', 'estimates.calculate', 'estimates.reconcile'];

function snapshot(overrides: Partial<EstimateSnapshotView> = {}): EstimateSnapshotView {
  return {
    id: 'e-2',
    snapshotNo: 2,
    status: 'current',
    basis: 'example_only',
    jobVersion: 7,
    pvStcs: 136,
    batteryStcs: 83,
    totalStcs: 219,
    pvRuleLabel: 'PV • v6',
    batteryRuleLabel: 'Battery • v4',
    unavailableReason: null,
    inputs: {},
    referenceRateCents: 3700,
    referenceSource: 'Broker quote 12 Dec',
    externalValueCents: 810_300,
    installationPriceInclGstCents: 1_890_000,
    customerBalanceCents: 1_079_700,
    reason: null,
    reconciliationReason: null,
    reconciliationSource: null,
    rejectionReason: null,
    calculatedBy: 'u-nina',
    calculatedByName: 'Nina Patel',
    calculatedAt: '2026-12-17T02:00:00Z',
    secondReviewerName: null,
    secondReviewedAt: null,
    previousEstimateId: 'e-1',
    supersededAt: null,
    rowVersion: 1,
    ...overrides,
  };
}

const component = (c: 'pv' | 'battery', quantity: number | null, status: 'ok' | 'unavailable' = 'ok') => ({
  component: c,
  label: c === 'pv' ? 'Solar PV' : 'Battery',
  status,
  quantity,
  unroundedQuantity: null,
  roundingMode: 'floor',
  ruleVersionId: `rv-${c}`,
  ruleLabel: c === 'pv' ? 'PV • v6' : 'Battery • v4',
  ruleSetCode: c,
  ruleEffectiveFrom: '2026-01-01',
  ruleParametersHash: null,
  ruleIsIllustrative: true,
  referenceSourceName: null,
  unavailableReason: status === 'unavailable' ? 'No rule' : null,
  externalValueCents: quantity === null ? null : quantity * 3700,
  inputs: {},
  trace: null,
});

let view: JobEstimateResponse;
function estimateView(overrides: Partial<JobEstimateResponse> = {}): JobEstimateResponse {
  return {
    job: { id: 'j-1', jobNumber: 'SL-1048', name: 'Linden Road solar', status: 'draft', jobType: 'PVB', installationDate: '2026-12-16', siteState: 'VIC', sitePostcode: '3186', materialVersion: 3 },
    current: snapshot(),
    components: [component('pv', 136), component('battery', 83)],
    invalidation: null,
    fee: { available: true, unavailableReason: null, planName: 'Growth', planVersionId: 'pv-1', pvRateCents: 40, batteryRateCents: 40, billableUnits: 219, amountCents: 8760 },
    history: [snapshot(), snapshot({ id: 'e-1', snapshotNo: 1, status: 'superseded', totalStcs: 200, previousEstimateId: null, calculatedAt: '2026-12-10T02:00:00Z' })],
    pendingReconciliation: null,
    missingInputs: [],
    actions: { canRecalculate: true, canEditExternalValues: true, canReconcile: true, canReviewReconciliation: false, reviewBlockedReason: null },
    ...overrides,
  };
}

const context: CalculatorContextResponse = {
  plan: { planVersionId: 'pv-1', name: 'Growth', pvRateCents: 40, batteryRateCents: 40 },
  installationDate: '2026-12-16',
  state: 'VIC',
  states: ['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA'],
  rules: [
    { technology: 'pv', available: true, message: null, ruleLabel: 'PV • v6', ruleVersionId: 'rv-pv', isIllustrative: true, deemingYears: [1, 2, 3, 4, 5], systemClasses: [], configurations: [], maxEligibleKw: '100', minUsableKwh: null, maxUsableKwh: null },
    { technology: 'battery', available: true, message: null, ruleLabel: 'Battery • v4', ruleVersionId: 'rv-bat', isIllustrative: true, deemingYears: [], systemClasses: [], configurations: ['ac_coupled', 'dc_coupled'], maxEligibleKw: null, minUsableKwh: '5', maxUsableKwh: '50' },
  ],
};
let calcResult: CalculatorEstimateResponse;

const fakeFetch = makeFetch(
  calls,
  () => ALL,
  ({ method, path }) => {
    if (path === '/jobs/j-1/estimate' && method === 'GET') return json(view);
    if (path === '/jobs/j-1/estimates' && method === 'POST') {
      view = estimateView({ current: snapshot({ id: 'e-3', snapshotNo: 3, previousEstimateId: 'e-2' }) });
      return json(view, 201);
    }
    if (path === '/jobs/j-1/estimates/e-3/comparison') {
      return json({
        snapshot: snapshot({ id: 'e-3', snapshotNo: 3 }),
        against: snapshot(),
        components: [{ component: 'pv', previousQuantity: 136, newQuantity: 150, previousRuleLabel: 'PV • v6', newRuleLabel: 'PV • v6' }],
        previousTotal: 219,
        newTotal: 233,
        changedInputs: [{ key: 'pvCapacityKwDc', previous: '10.000', next: '11.000' }],
      });
    }
    if (path === '/jobs/j-1/estimate/external-values' && method === 'PATCH') return json(view);
    if (path === '/jobs/j-1/estimates/reconciliations' && method === 'POST') return json(view, 201);
    if (path === '/jobs/j-1/estimates/e-9/review' && method === 'POST') return json(estimateView());
    if (path === '/calculator/context') return json(context);
    if (path === '/calculator/estimates' && method === 'POST') return json(calcResult, 201);
    return undefined;
  },
);

function renderAt(path: string) {
  const router = createMemoryRouter([...jobs.routes, ...estimates.routes, { path: '*', element: <p>Elsewhere</p> }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}
const last = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  stepUp.mockClear();
  view = estimateView();
  calcResult = {
    estimateId: 'ce-1',
    status: 'current',
    mode: 'rules',
    basis: 'example_only',
    pvQuantity: 136,
    batteryQuantity: 83,
    totalQuantity: 219,
    ruleVersions: [
      { component: 'pv', ruleVersionId: 'rv-pv', ruleLabel: 'PV • v6', isIllustrative: true },
      { component: 'battery', ruleVersionId: 'rv-bat', ruleLabel: 'Battery • v4', isIllustrative: true },
    ],
    referenceRateCents: null,
    externalValueCents: null,
    fee: { available: true, unavailableReason: null, planName: 'Growth', planVersionId: 'pv-1', pvRateCents: 40, batteryRateCents: 40, billableUnits: 219, amountCents: 8760 },
    reasons: [],
    calculatedAt: '2026-12-17T02:00:00Z',
  };
});

describe('module registration', () => {
  it('registers C20 in the job workspace and the calculator with permissions', () => {
    const workspace = estimates.routes.find((r) => r.path === '/jobs/:jobId')!;
    expect(workspace.children!.map((c) => [c.path, (c.handle as { permission: string }).permission])).toEqual([['estimate', 'estimates.read']]);
    expect(estimates.routes.find((r) => r.path === '/calculator')!.handle).toMatchObject({ permission: 'estimates.calculate' });
    expect(estimates.nav![0]).toMatchObject({ to: '/calculator', permission: 'estimates.calculate' });
  });
});

describe('C20 indicative STC estimate', () => {
  it('shows the three separate figures and the discussion-example basis', async () => {
    renderAt('/jobs/j-1/estimate');
    expect(await screen.findByText('Discussion example')).toBeInTheDocument();
    expect(screen.getByText(/Job approval stays blocked until a verified rule is/)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Certificate quantity' });
    expect(within(table).getByText('136')).toBeInTheDocument();
    expect(within(table).getByText('83')).toBeInTheDocument();
    expect(within(table).getByText('219')).toBeInTheDocument();
    expect(screen.getByText('A$87.60')).toBeInTheDocument();
    expect(screen.getByText('A$10,797.00')).toBeInTheDocument();
    expect(screen.getByText('Snapshot v2')).toBeInTheDocument();
    expect(screen.getByText(/Snapshot v1 • .* • 200 STCs/)).toBeInTheDocument();
  });

  it('saves external values in cents with the row version', async () => {
    renderAt('/jobs/j-1/estimate');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit values' }));
    const dialog = await screen.findByRole('dialog', { name: 'External values' });
    const price = within(dialog).getByLabelText(/Installation price/);
    await userEvent.clear(price);
    await userEvent.type(price, '19500');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save values' }));
    await waitFor(() => expect(last('PATCH', '/jobs/j-1/estimate/external-values')).toBeDefined());
    expect(last('PATCH', '/jobs/j-1/estimate/external-values')!.body).toEqual({ expectedVersion: 1, referenceRateCents: 3700, referenceSource: 'Broker quote 12 Dec', installationPriceInclGstCents: 1_950_000 });
  });

  it('flags an out-of-date estimate, recalculates and opens the comparison', async () => {
    view = estimateView({ current: snapshot({ status: 'invalidated' }), invalidation: { reason: 'PV capacity changed', changedAt: '2026-12-17T03:00:00Z', materialChangeId: 'mc-1' } });
    renderAt('/jobs/j-1/estimate');
    expect(await screen.findByText('Estimate out of date')).toBeInTheDocument();
    expect(screen.getByText(/PV capacity changed/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Recalculate' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/estimates')).toBeDefined());
    expect(last('POST', '/jobs/j-1/estimates')!.headers.get('Idempotency-Key')).toBeTruthy();
    const dialog = await screen.findByRole('dialog', { name: 'Compare snapshots' });
    expect(await within(dialog).findByText('233')).toBeInTheDocument();
    expect(within(dialog).getByText('pvCapacityKwDc: 10.000 → 11.000')).toBeInTheDocument();
  });

  it('shows "Estimate unavailable" and the blocked fee when no verified rule applies', async () => {
    view = estimateView({
      current: snapshot({ status: 'unavailable', totalStcs: null, pvStcs: null, batteryStcs: null, externalValueCents: null, customerBalanceCents: null }),
      components: [component('pv', null, 'unavailable'), component('battery', null, 'unavailable')],
      fee: { available: false, unavailableReason: 'Fee unavailable until a verified rule is published.', planName: 'Growth', planVersionId: 'pv-1', pvRateCents: 40, batteryRateCents: 40, billableUnits: null, amountCents: null },
    });
    renderAt('/jobs/j-1/estimate');
    expect((await screen.findAllByText('Estimate unavailable')).length).toBeGreaterThan(1);
    expect(screen.getByText(/No verified rule applies to solar pv and battery/)).toBeInTheDocument();
    expect(screen.getByText('Fee unavailable until a verified rule is published.')).toBeInTheDocument();
  });

  it('records a manual reconciliation through step-up and lets a second reviewer approve it', async () => {
    renderAt('/jobs/j-1/estimate');
    await userEvent.click(await screen.findByRole('button', { name: 'Manual reconciliation' }));
    const dialog = await screen.findByRole('dialog', { name: 'Manual reconciliation' });
    await userEvent.type(within(dialog).getByLabelText(/PV certificates/), '130');
    await userEvent.type(within(dialog).getByLabelText(/Battery certificates/), '80');
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'Registry record differs from the rule example.');
    await userEvent.type(within(dialog).getByLabelText(/Source of the verified quantity/), 'Registry PVD-2291');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send for second review' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/estimates/reconciliations')).toBeDefined());
    expect(last('POST', '/jobs/j-1/estimates/reconciliations')!.body).toEqual({ pvStcs: 130, batteryStcs: 80, reason: 'Registry record differs from the rule example.', source: 'Registry PVD-2291' });
    expect(stepUp).toHaveBeenCalled();
  });

  it('approves a pending reconciliation as the second reviewer', async () => {
    view = estimateView({
      pendingReconciliation: snapshot({ id: 'e-9', snapshotNo: null, status: 'pending_review', basis: 'manual_reconciliation', pvStcs: 130, batteryStcs: 80, totalStcs: 210, reconciliationSource: 'Registry PVD-2291', reconciliationReason: 'Registry record differs.' }),
      actions: { canRecalculate: true, canEditExternalValues: true, canReconcile: true, canReviewReconciliation: true, reviewBlockedReason: null },
    });
    renderAt('/jobs/j-1/estimate');
    expect(await screen.findByText('210 STCs (PV 130 • Battery 80)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/estimates/e-9/review')).toBeDefined());
    expect(last('POST', '/jobs/j-1/estimates/e-9/review')!.body).toEqual({ decision: 'approve' });
  });
});

describe('UI-CA-10 STC calculator', () => {
  it('validates, then calculates from the published rules and shows the fee', async () => {
    renderAt('/calculator');
    await screen.findByText(/Battery • v4/);
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));
    expect(await screen.findByText('Enter a four-digit postcode.')).toBeInTheDocument();
    expect(last('POST', '/calculator/estimates')).toBeUndefined();
    await userEvent.type(screen.getByLabelText(/Postcode/), '3186');
    await userEvent.selectOptions(screen.getByLabelText(/^State/), 'VIC');
    await userEvent.type(screen.getByLabelText(/PV capacity/), '10');
    await userEvent.selectOptions(screen.getByLabelText(/Deeming period/), '5');
    await userEvent.type(screen.getByLabelText(/Usable battery capacity/), '30');
    await userEvent.selectOptions(screen.getByLabelText(/Battery configuration/), 'ac_coupled');
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));
    await waitFor(() => expect(last('POST', '/calculator/estimates')).toBeDefined());
    expect(last('POST', '/calculator/estimates')!.body).toMatchObject({
      mode: 'rules',
      inputs: { jobType: 'PVB', postcode: '3186', state: 'VIC', pvCapacityKw: '10', deemingYears: 5, batteryUsableKwh: '30', batteryConfiguration: 'ac_coupled' },
      referenceRateCents: null,
    });
    expect(await screen.findByText('A$87.60')).toBeInTheDocument();
    expect(screen.getByText('Discussion example')).toBeInTheDocument();
  });

  it('shows "Estimate unavailable" and "Fee unavailable" for verified quantities without a rule', async () => {
    calcResult = { ...calcResult, status: 'unavailable', mode: 'quantities', pvQuantity: null, batteryQuantity: null, totalQuantity: null, reasons: [{ component: 'pv', code: 'NO_RULE', message: 'No verified rule for 16 Dec 2019.' }], fee: { ...calcResult.fee, available: false, amountCents: null, unavailableReason: null } };
    renderAt('/calculator');
    await screen.findByText(/Battery • v4/);
    await userEvent.click(screen.getByRole('button', { name: /Verified quantities/ }));
    await userEvent.type(screen.getByLabelText(/Verified PV certificates/), '100');
    await userEvent.type(screen.getByLabelText(/Verified battery certificates/), '50');
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));
    await waitFor(() => expect(last('POST', '/calculator/estimates')!.body).toMatchObject({ mode: 'quantities', inputs: { pvQuantity: 100, batteryQuantity: 50 } }));
    expect(await screen.findByText('Estimate unavailable')).toBeInTheDocument();
    expect(screen.getByText('No verified rule for 16 Dec 2019.')).toBeInTheDocument();
    expect(screen.getByText('Fee unavailable')).toBeInTheDocument();
  });
});

describe('labels', () => {
  it('formats rule labels and plan rates', () => {
    expect(rateText({ pvRateCents: 40, batteryRateCents: 45 })).toMatch(/^PV .* • Battery /);
    expect(rateText({ pvRateCents: null, batteryRateCents: null }, 'PV')).toBe('No published rate');
    expect(rulesText('PV • v6', 'Battery • v4')).toBe('PV v6 • Battery v4');
  });
});
