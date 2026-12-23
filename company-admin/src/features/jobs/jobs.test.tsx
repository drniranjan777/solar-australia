import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import jobs from './index';
import type { EquipmentResponse, JobCounts, JobFilterOptions, JobOverview, JobPage, JobValidation, JobView } from './api';
import { activeFilterCount, applyFilters, filtersFromSearch, stepPath, systemSizes } from './labels';
import { stepperSteps, wizardSteps } from './wizard/steps';

vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => action(),
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));
// Leaflet needs a real layout engine; the map is covered by manual coordinates in these tests.
import { googleReady, installFakeGoogle, mapsScript } from '../maps/fakeGoogle';

vi.mock('../maps/PinMap', () => ({ default: () => null }));

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Headers;
}
const calls: Call[] = [];
const ALL = ['jobs.read', 'jobs.create', 'jobs.edit', 'jobs.cancel', 'reports.download', 'billing.read', 'customers.read', 'customers.manage', 'customers.contact_details', 'activity.read', 'catalogue.read', 'catalogue.request'];
const state = { permissions: [...ALL], geocoder: false };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const me = () => ({
  user: { id: 'u-nina', email: 'nina@example.test', firstName: 'Nina', lastName: 'Patel', initials: 'NP', mobile: null, mfaEnabled: true },
  surface: 'company',
  company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active', timezone: 'Australia/Melbourne' },
  membership: { id: 'm-nina', roles: [] },
  platformRole: null,
  permissions: state.permissions.map((code) => ({ code, scope: 'company' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

const allowed = { allowed: true, reason: null };
function job(overrides: Partial<JobView> = {}): JobView {
  return {
    id: 'j-1',
    jobNumber: 'SL-1048',
    reference: 'BL-2041',
    name: 'Linden Road solar',
    jobType: 'PV',
    status: 'draft',
    statusChangedAt: '2026-12-10T00:00:00Z',
    installationDate: '2026-12-28',
    partner: { id: 'pa-1', name: 'Harbour Energy Partners' },
    retailer: { id: 're-1', name: 'Southern Solar Retail' },
    accountManager: null,
    clientType: 'individual',
    customer: {
      id: 'cu-1',
      type: 'individual',
      displayName: 'Amelia Park',
      firstName: 'Amelia',
      lastName: 'Park',
      organisationName: null,
      abn: null,
      contactName: null,
      email: 'amelia@example.test',
      phone: null,
      mobile: '+61491570006',
      missingChannelReasons: { phone: { code: 'no_landline', note: null }, mobile: null, email: null },
      preferredChannel: 'sms',
      notes: null,
      contactDetailsVisible: true,
      archivedAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      jobCount: 1,
      nonDraftJobCount: 0,
      rowVersion: 1,
    },
    site: {
      id: 's-1',
      unitType: null,
      unitNumber: null,
      streetNumber: '18',
      streetName: 'Linden',
      streetType: 'Road',
      suburb: 'Brighton',
      state: 'VIC',
      postcode: '3186',
      formattedAddress: '18 Linden Road, Brighton VIC 3186',
      timezone: 'Australia/Melbourne',
      addressLatitude: -37.9091,
      addressLongitude: 144.9924,
      latitude: null,
      longitude: null,
      pinVersion: 0,
      pinStatus: 'unconfirmed',
      pinSource: null,
      pinConfirmedAt: null,
      pinConfirmedByName: null,
      geocodeStatus: 'matched',
      postalSameAsSite: true,
      postalAddress: null,
      accessNotes: null,
      distanceFromAddressM: null,
      sharedWithOtherJobs: false,
    },
    siteTimezone: 'Australia/Melbourne',
    gridConnection: 'grid_connected',
    nmi: '6305123456',
    nmiMasked: false,
    meterNumber: null,
    gridApplicationRef: null,
    classification: null,
    previousSystem: null,
    buildingStatus: null,
    propertyUse: null,
    storeys: null,
    mounting: null,
    deemingPeriodMode: null,
    deemingPeriodYears: null,
    pvSystemClass: null,
    previousFailedClaim: null,
    previousFailedClaimNotes: null,
    multipleSystemsAtAddress: null,
    meterBoxSeparate: null,
    requiredBoardCount: 1,
    coesRequired: true,
    notes: null,
    battery: { aggregatedControl: null, defaultsChanged: null, changedSettings: null },
    totals: { dcKw: '8.800', acKw: '5.000', dcAcRatio: '1.76', batteryNominalKwh: null, batteryUsableKwh: null, panelCount: 20, inverterCount: 1, batteryModuleCount: 0 },
    estimate: { status: 'none', totalStcs: null, pvStcs: null, batteryStcs: null, reason: null },
    externalStatus: null,
    wizard: { step: 'site', completedSteps: ['customer'], visitedSteps: ['customer', 'site'] },
    validationStatus: 'incomplete',
    missingRequiredCount: 2,
    cancellation: null,
    version: 7,
    revision: 1,
    approvedRevision: null,
    allowedActions: { edit: allowed, editReopensReview: { allowed: false, reason: null }, assign: allowed, cancel: allowed, discardDraft: allowed, setExternalStatus: { allowed: false, reason: 'Assign the job first.' }, viewActivity: allowed, viewCustomer: allowed },
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-10T00:00:00Z',
    ...overrides,
  };
}

const step = (complete: boolean, issueCount = 0) => ({ complete, issueCount });
const validation: JobValidation = {
  canAssign: false,
  steps: { customer: step(true), site: step(false, 1), equipment: step(true), details: step(true), team: step(false, 1), review: step(true) },
  issues: [
    { code: 'site.pin_required', step: 'site', field: 'site.pin', severity: 'required', message: 'Confirm the roof pin.' },
    { code: 'equipment.pending_verification', step: 'equipment', field: null, severity: 'warning', message: 'Aurora AX-440 is waiting for listing verification.' },
  ],
  checks: [{ code: 'equipment_listing', label: 'Equipment listed on the installation date', result: 'pass', detail: null }],
  beforeApproval: [{ code: 'job.property_use_required', step: 'details', field: 'propertyUse', severity: 'before_approval', message: 'Choose the property use.' }],
  duplicates: [],
  missingRequiredCount: 1,
  checkedAt: '2026-12-10T00:00:00Z',
};

const list: JobPage = {
  items: [
    {
      id: 'j-2',
      jobNumber: 'SL-1050',
      reference: 'BL-2050',
      name: null,
      jobType: 'PV',
      status: 'assigned',
      statusChangedAt: '2026-12-10T00:00:00Z',
      installationDate: '2026-12-20',
      customer: { id: 'cu-1', displayName: 'Amelia Park' },
      site: { shortAddress: '18 Linden Road, Brighton', suburb: 'Brighton', state: 'VIC', postcode: '3186' },
      system: { dcKw: '8.800', acKw: '5.000', batteryUsableKwh: null, panelCount: 20, batteryModuleCount: 0 },
      estimate: { status: 'current', totalStcs: 100, pvStcs: 100, batteryStcs: 0, reason: null },
      leadInstaller: { memberId: 'm-leo', name: 'Leo Grant' },
      externalStatus: { code: 'submitted', label: 'Submitted', reference: null, updatedAt: '2026-12-11T00:00:00Z' },
      updatedAt: '2026-12-11T00:00:00Z',
      selectable: true,
    },
  ],
  page: 1,
  pageSize: 20,
  total: 1,
};
const counts: JobCounts = { all: 12, assigned: 3, inProgress: 2, review: 1, corrections: 0, approved: 4, exported: 1, drafts: 1 };
const options: JobFilterOptions = {
  partners: [{ id: 'pa-1', name: 'Harbour Energy Partners', status: 'active', isDefault: true }],
  retailers: [{ id: 're-1', name: 'Southern Solar Retail', status: 'active', isDefault: false }],
  installers: [{ memberId: 'm-leo', name: 'Leo Grant' }],
  accountManagers: [{ memberId: 'm-nina', name: 'Nina Patel' }],
  externalStatuses: [
    { code: 'not_submitted', label: 'Not submitted' },
    { code: 'submitted', label: 'Submitted' },
  ],
  eligibleJobTypes: ['PV', 'PVB'],
  defaultJobType: 'PV',
};
const equipment: EquipmentResponse = {
  lines: [
    {
      id: 'l-1',
      lineNo: 1,
      category: 'panel',
      productId: 'p-1',
      productVersionId: 'pv-1',
      snapshot: { manufacturer: 'Aurora', brand: 'Aurora Works', series: null, model: 'AX-440', variant: '', versionNo: 1, listingId: 'LST-1', approvedOn: '2025-01-01', expiresOn: '2030-01-01', verificationStatus: 'pending', panelW: '440', nominalAcKw: null, maxDcLoadingRatio: null, nominalKwh: null, usableKwh: null, moduleCount: null, takenAt: '2026-12-01T00:00:00Z' },
      snapshotStatus: 'valid',
      listingState: 'active',
      quantity: 20,
      unitRatingLabel: '440 W',
      totalLabel: '8.8 kW DC',
      verificationStatus: 'pending_verification',
      warnings: [],
    },
  ],
  totals: job().totals,
  battery: job().battery,
  warnings: [],
  version: 7,
};
const overview: JobOverview = {
  customer: { displayName: 'Amelia Park', mobile: '+61491570006', mobileMissingReason: null, email: 'amelia@example.test', emailMissingReason: null, contactDetailsVisible: true },
  site: { formattedAddress: '18 Linden Road, Brighton VIC 3186', suburb: 'Brighton', state: 'VIC', latitude: -37.9091, longitude: 144.9924, pinVersion: 1, pinStatus: 'confirmed' },
  requirements: { completedGroups: 3, totalGroups: 5 },
  blockers: [{ type: 'review_issue', severity: 'blocking', title: 'Serial photo unreadable', message: 'Retake the inverter serial photo.', targetRoute: '/jobs/j-1/photos' }],
  system: { solarKwDc: '8.800', inverterKwAc: '5.000', dcAcRatio: '1.76', storageNominalKwh: null, storageUsableKwh: null, panelCount: 20, inverterCount: 1, batteryModuleCount: 0 },
  estimate: { status: 'current', totalQuantity: 100, componentsLabel: 'PV', reason: null },
  externalStatus: null,
  externalStatusOptions: options.externalStatuses,
  reference: 'BL-2041',
  gridConnection: 'grid_connected',
  nmi: '6305123456',
};

let current: JobView = job();

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' || request.method === 'DELETE' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body, headers: request.headers });
  const m = request.method;
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/jobs' && m === 'GET') return json(list);
  if (path === '/jobs/counts') return json(counts);
  if (path === '/jobs/filter-options') return json(options);
  if (path === '/jobs/selection-summary') return json({ count: 1, stcs: 100, pvStcs: 100, batteryStcs: 0, unavailableCount: 0, feeCents: 4000, feeAvailable: true, rate: { pvRateCents: 40, batteryRateCents: 30, versionNo: 1 } });
  if (path === '/jobs/export') return new Response('Job number\nSL-1050\n', { status: 200, headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="stc-jobs.csv"' } });
  if (path === '/jobs' && m === 'POST') {
    current = job({ id: 'j-new', jobNumber: 'SL-1051', customer: null, site: null, version: 1, wizard: { step: 'customer', completedSteps: [], visitedSteps: ['customer'] } });
    return json({ job: current, validation }, 201);
  }
  if (path === '/jobs/j-new/customer' && m === 'PUT') {
    current = job({ id: 'j-new', jobNumber: 'SL-1051', site: null, version: 2 });
    return json({ job: current, validation, customer: current.customer });
  }
  const jobMatch = /^\/jobs\/(j-[a-z0-9]+)(\/.*)?$/.exec(path);
  if (jobMatch) {
    const sub = jobMatch[2] ?? '';
    if (sub === '' && m === 'GET') return json(current);
    if (sub === '' && m === 'PATCH') {
      current = { ...current, ...(body as object), version: current.version + 1 } as JobView;
      return json({ job: current, validation });
    }
    if (sub === '/validation') return json(validation);
    if (sub === '/equipment' && m === 'GET') return json(equipment);
    if (sub === '/rule-options') return json({ available: false, reason: 'no_rule_version', message: 'No STC rule version applies on this date yet.', ruleVersion: null, deemingPeriods: [], systemClasses: [], maxEligibleKw: null, minPanelCount: null, panelCount: 20, panelCountWarning: null, battery: null });
    if (sub === '/overview') return json(overview);
    if (sub === '/status-history') return json({ items: [{ fromStatus: null, toStatus: 'draft', revision: 1, reasonCode: null, reason: null, actorName: 'Nina Patel', createdAt: '2026-12-01T00:00:00Z' }] });
    if (sub === '/site' && m === 'PUT') return json({ job: current, validation, site: current.site });
    if (sub === '/external-status' && m === 'PUT') return json({ ...current, externalStatus: { code: 'submitted', label: 'Submitted', reference: null, updatedAt: '2026-12-12T00:00:00Z' } });
  }
  if (path === '/geo/address-suggestions') {
    return json(state.geocoder ? { available: true, provider: 'dataset', reason: null, message: null, suggestions: [] } : { available: false, provider: null, reason: 'not_configured', message: 'Address search isn’t set up. Enter the address and place the pin on the map.', suggestions: [] });
  }
  if (path === '/sites/s-1/pin' && m === 'POST') return json({ siteId: 's-1', pinVersion: 1, pinStatus: 'confirmed', pinSource: 'manual', latitude: -37.9, longitude: 144.99, pinConfirmedAt: '2026-12-12T00:00:00Z', pinConfirmedBy: null, distanceFromAddressM: 1012, warning: 'The pin is 1,012 m from the address point. Check it’s on the right property.', afterAssignment: false });
  if (path === '/activity') return json({ items: [{ id: 'a-1', seq: 1, occurredAt: '2026-12-01T00:00:00Z', actorKind: 'user', actorDisplay: 'Nina Patel', actorUserId: 'u-nina', module: 'jobs', action: 'job.created', actionLabel: 'Job created', entityType: 'job', entityId: 'j-1', reference: 'SL-1048', result: 'saved', reason: null, source: 'web', correlationId: null, hasChanges: false, jobId: 'j-1', jobNumber: 'SL-1048' }], page: 1, pageSize: 25, total: 1, timezone: 'Australia/Melbourne' });
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...jobs.routes, { path: '/customers', element: <p>Customer picker</p> }, { path: '*', element: <p>Elsewhere</p> }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const last = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  current = job();
  state.permissions = [...ALL];
  state.geocoder = false;
  // jsdom has no object URLs; the CSV download only needs them to exist.
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});

describe('helpers', () => {
  it('round-trips filters through the URL and counts them; the search text never goes into the URL', () => {
    const params = new URLSearchParams('tab=review&page=3&status=approved&status=exported&from=2026-12-01&q=linden');
    const filters = filtersFromSearch(params);
    expect(filters).toEqual({ from: '2026-12-01', status: ['approved', 'exported'] });
    expect(activeFilterCount(filters)).toBe(2);
    const next = applyFilters(params, { ...filters, q: 'Amelia 0491570006', partnerIds: ['pa-1'] });
    expect(next.get('tab')).toBe('review');
    expect(next.get('page')).toBeNull();
    expect(next.get('q')).toBeNull();
    expect(next.getAll('partnerIds')).toEqual(['pa-1']);
  });

  it('orders core wizard steps with registered job-team steps', () => {
    const lazy = async () => ({ Component: () => null });
    const steps = wizardSteps([{ id: 'team', label: 'Team', order: 50, path: 'team', lazy }]);
    expect(steps.map((s) => s.id)).toEqual(['customer', 'site', 'equipment', 'details', 'team', 'validation']);
    // C38 is a route reached from links, not a stepper step.
    expect(stepperSteps(steps).map((s) => s.id)).toEqual(['customer', 'site', 'equipment', 'details', 'team']);
    expect(stepPath('j-1', 'review')).toBe('/jobs/j-1/edit/validation');
  });
});

describe('C02 jobs list', () => {
  it('shows tabs with counts and rows, summarises a selection and exports CSV', async () => {
    renderAt('/jobs');
    const table = await screen.findByRole('table', { name: 'STC jobs' });
    expect(await within(table).findByText('SL-1050')).toBeInTheDocument();
    expect(within(table).getByText('Leo Grant')).toBeInTheDocument();
    expect(within(table).getByText('Submitted')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /In review\s*1/ })).toBeInTheDocument();
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Select SL-1050' }));
    const region = await screen.findByRole('region', { name: 'Selected jobs' });
    expect(await within(region).findByText('Estimated fee A$40.00')).toBeInTheDocument();
    expect(last('POST', '/jobs/selection-summary')?.body).toEqual({ jobIds: ['j-2'] });
    await userEvent.click(within(region).getByRole('button', { name: 'Export selected' }));
    await waitFor(() => expect(last('GET', '/jobs/export')?.query.getAll('ids')).toEqual(['j-2']));
  });

  it('keeps the search text out of the address bar but sends it to the API (BRD p14)', async () => {
    const router = renderAt('/jobs?tab=review');
    await screen.findByRole('table', { name: 'STC jobs' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search jobs' }), 'Amelia 0491570006');
    await waitFor(() => expect(calls.some((c) => c.method === 'GET' && c.path === '/jobs' && c.query.get('q') === 'Amelia 0491570006')).toBe(true));
    expect(router.state.location.search).toBe('?tab=review');
    expect(router.state.location.search).not.toContain('Amelia');
    expect((router.state.location.state as { q?: string } | null)?.q).toBe('Amelia 0491570006');
    // Switching tabs keeps the search (history state), still not in the URL.
    await userEvent.click(screen.getByRole('link', { name: /Approved/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?tab=approved'));
    expect((router.state.location.state as { q?: string } | null)?.q).toBe('Amelia 0491570006');
  });

  it('moves a bookmarked ?q= out of the address bar', async () => {
    const router = renderAt('/jobs?q=Amelia');
    await screen.findByRole('table', { name: 'STC jobs' });
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect((router.state.location.state as { q?: string } | null)?.q).toBe('Amelia');
  });

  it('shows the toolbar chips, the idle selection hint and links missing draft items to C38', async () => {
    const router = renderAt('/jobs');
    await screen.findByRole('table', { name: 'STC jobs' });
    expect(screen.getByText('Select jobs to total their STCs and estimated fees.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Job type:/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Installer:/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Date range:/ }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Next 7 days' }));
    await waitFor(() => expect(new URLSearchParams(router.state.location.search).get('from')).toBeTruthy());
    expect(new URLSearchParams(router.state.location.search).get('to')).toBeTruthy();
  });

  it('hides create and export without the permissions', async () => {
    state.permissions = ['jobs.read'];
    renderAt('/jobs');
    await screen.findByRole('table', { name: 'STC jobs' });
    expect(screen.queryByRole('link', { name: 'New job' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
  });
});

describe('C33 filters', () => {
  it('applies filters back to the list URL', async () => {
    const router = renderAt('/jobs/filters?tab=review');
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Approved' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Harbour Energy Partners' }));
    expect(await screen.findByRole('heading', { name: 'Job filters' })).toBeInTheDocument();
    // Live counts: matching jobs and per-tab counts from /jobs/counts.
    expect(await screen.findByText('Matching jobs')).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.path === '/jobs/counts' && c.query.getAll('status').includes('approved'))).toBe(true));
    await userEvent.click(await screen.findByRole('button', { name: 'Show 1 job' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs'));
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get('tab')).toBe('review');
    expect(params.getAll('status')).toEqual(['approved']);
    expect(params.getAll('partnerIds')).toEqual(['pa-1']);
  });
});

describe('job wizard', () => {
  it('creates the draft with an idempotency key, then saves the new customer', async () => {
    const router = renderAt('/jobs/new');
    expect(await screen.findByRole('heading', { name: 'Customer', level: 1 })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('First name'), 'Amelia');
    await userEvent.type(screen.getByLabelText('Last name'), 'Park');
    await userEvent.type(screen.getByLabelText('Mobile'), '0491 570 006');
    await userEvent.click(screen.getByRole('button', { name: 'Create job and continue' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-new/edit/site'));
    const create = last('POST', '/jobs')!;
    expect(create.headers.get('Idempotency-Key')).toBeTruthy();
    expect(create.body).toMatchObject({ jobType: 'PV' });
    expect(last('PUT', '/jobs/j-new/customer')?.body).toMatchObject({ expectedVersion: 1, customer: { type: 'individual', firstName: 'Amelia', lastName: 'Park', mobile: '0491 570 006' } });
  });

  it('blocks a new customer with format errors before calling the API', async () => {
    renderAt('/jobs/new');
    await userEvent.type(await screen.findByLabelText('First name'), 'Amelia');
    await userEvent.type(screen.getByLabelText('Email'), 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Create job and continue' }));
    expect(await screen.findByText('Enter an email address like name@example.com.')).toBeInTheDocument();
    expect(last('POST', '/jobs')).toBeUndefined();
  });

  it('falls back to manual address entry and confirms the pin from typed coordinates', async () => {
    renderAt('/jobs/j-1/edit/site');
    expect(await screen.findByRole('heading', { name: 'Site', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('New STC job / SL-1048 / Step 2 of 6')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Find the address'), '18 Lin');
    expect(await screen.findByText('Address search isn’t set up. Enter the address and place the pin on the map.')).toBeInTheDocument();
    const lat = screen.getByLabelText('Latitude');
    await userEvent.clear(lat);
    await userEvent.type(lat, '-37.9');
    await userEvent.tab();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm pin' }));
    expect(await screen.findByText(/1,012 m from the address point/)).toBeInTheDocument();
    expect(last('POST', '/sites/s-1/pin')?.body).toMatchObject({ expectedPinVersion: 0, source: 'manual', latitude: -37.9 });
  });

  it('starts the pin at the address found with Google and never sends Google’s place to the server', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'browser-key');
    installFakeGoogle();
    try {
      renderAt('/jobs/j-1/edit/site');
      await userEvent.type(await screen.findByLabelText('Find the address'), '18 Lin');
      await waitFor(() => expect(mapsScript()).not.toBeNull());
      googleReady();
      await userEvent.click(await screen.findByRole('option', { name: /18 Linden Road, Brighton/ }));
      await waitFor(() => expect(screen.getByLabelText('Postcode')).toHaveValue('3186'));
      await userEvent.type(screen.getByLabelText(/Access notes/), 'Side gate');
      await userEvent.click(screen.getByRole('button', { name: 'Save address' }));
      await waitFor(() => expect(last('PUT', '/jobs/j-1/site')).toBeDefined());
      expect(last('PUT', '/jobs/j-1/site')?.body).toMatchObject({ streetNumber: '18', postcode: '3186' });
      expect(last('PUT', '/jobs/j-1/site')?.body).not.toHaveProperty('placeId');
      expect(last('GET', '/geo/address-suggestions')).toBeUndefined();
    } finally {
      mapsScript()?.remove();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  it('lists equipment with verification state and rule availability', async () => {
    renderAt('/jobs/j-1/edit/equipment');
    const table = await screen.findByRole('table', { name: 'Equipment on this job' });
    expect(within(table).getByText('Aurora Works AX-440')).toBeInTheDocument();
    expect(within(table).getByText('Pending verification')).toBeInTheDocument();
    expect(await screen.findByText('No STC rule version applies on this date yet.')).toBeInTheDocument();
  });

  it('shows what blocks assignment with links to the steps, without a step bar', async () => {
    renderAt('/jobs/j-1/edit/validation');
    expect(await screen.findByText('1 item blocks assignment')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Job validation' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Job wizard steps' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fix on the Site step: Confirm the roof pin.' })).toHaveAttribute('href', '/jobs/j-1/edit/site');
    // The primary goes to the first step with blocking issues.
    expect(screen.getByRole('link', { name: 'Fix on Site' })).toHaveAttribute('href', '/jobs/j-1/edit/site');
    expect(screen.getByText('Choose the property use.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard draft' })).toBeInTheDocument();
  });

  it('sends a non-draft job from C38 to its workspace', async () => {
    current = job({ status: 'assigned' });
    const router = renderAt('/jobs/j-1/edit/validation');
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1'));
  });

  it('warns before leaving /jobs/new with typed details, and before the customer picker', async () => {
    const router = renderAt('/jobs/new');
    await userEvent.type(await screen.findByLabelText('Job name'), 'Linden Road solar');
    await router.navigate('/somewhere');
    expect(await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/jobs/new');
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await userEvent.click(screen.getByRole('link', { name: 'Choose an existing customer' }));
    expect(await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/jobs/new');
  });

  it('keeps guarding edits made after “Save draft”', async () => {
    const router = renderAt('/jobs/j-1/edit/customer');
    const name = await screen.findByLabelText('Job name');
    await userEvent.type(name, ' 2');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(last('PATCH', '/jobs/j-1')).toBeDefined());
    await waitFor(() => expect(screen.getByLabelText('Job name')).toHaveValue('Linden Road solar 2'));
    await userEvent.type(screen.getByLabelText('Job name'), ' more');
    await router.navigate('/somewhere');
    expect(await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })).toBeInTheDocument();
  });

  it('labels assignment-required fields and checks the reference format before saving', async () => {
    renderAt('/jobs/j-1/edit/customer');
    const ref = await screen.findByLabelText('Your reference');
    expect(screen.getByText(/Use letters, numbers, spaces, hyphens, underscores or slashes/)).toBeInTheDocument();
    expect(screen.getAllByText(/Needed before the job can be assigned/).length).toBeGreaterThanOrEqual(2);
    await userEvent.clear(ref);
    await userEvent.type(ref, 'BL.2041');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Use letters, numbers, spaces, hyphens, underscores or slashes.')).toBeInTheDocument();
    expect(last('PATCH', '/jobs/j-1')).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Discard draft' })).toBeInTheDocument();
  });

  it('opens the wizard read-only for jobs.read users', async () => {
    state.permissions = ['jobs.read', 'customers.read'];
    renderAt('/jobs/j-1/edit/details');
    expect(await screen.findByText('View only')).toBeInTheDocument();
    expect(screen.getByLabelText('Storeys')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Next step' })).toHaveAttribute('href', '/jobs/j-1/edit/team');
  });

  it('offers “Request a missing model” on the equipment step', async () => {
    renderAt('/jobs/j-1/edit/equipment');
    await screen.findByRole('table', { name: 'Equipment on this job' });
    await userEvent.click(screen.getByRole('button', { name: 'Request a missing model' }));
    expect(await screen.findByRole('dialog', { name: 'Request a missing model' })).toBeInTheDocument();
  });

  it('asks for a reason before saving changes to an assigned job', async () => {
    current = job({ status: 'assigned', allowedActions: { ...job().allowedActions, setExternalStatus: allowed } });
    renderAt('/jobs/j-1/edit/details');
    const storeys = await screen.findByLabelText('Storeys');
    await userEvent.type(storeys, '2');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Enter the reason for the change at the top of the page.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Reason for the change/), 'Customer confirmed two storeys.');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(last('PATCH', '/jobs/j-1')?.body).toMatchObject({ expectedVersion: 7, storeys: 2, reason: 'Customer confirmed two storeys.' }));
  });
});

describe('job workspace', () => {
  it('shows only tabs whose routes exist, the overview panels and saves the external status', async () => {
    current = job({ status: 'assigned', allowedActions: { ...job().allowedActions, setExternalStatus: allowed } });
    renderAt('/jobs/j-1');
    const nav = await screen.findByRole('navigation', { name: 'Job sections' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Overview', 'Equipment', 'Activity']);
    expect(await screen.findByText('Serial photo unreadable')).toBeInTheDocument();
    expect(screen.getByText('3 of 5 requirement groups complete')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'submitted');
    await userEvent.click(screen.getByRole('button', { name: 'Save status' }));
    await waitFor(() => expect(last('PUT', '/jobs/j-1/external-status')?.body).toMatchObject({ expectedVersion: 7, status: 'submitted' }));
  });

  it('says a capacity is not entered instead of 0 or no equipment', async () => {
    const totals = { ...equipment.totals };
    const system = { ...overview.system };
    try {
      Object.assign(equipment.totals, { dcKw: null, dcAcRatio: null, batteryUsableKwh: '10.000', batteryNominalKwh: null, batteryModuleCount: 1 });
      Object.assign(overview.system, { solarKwDc: null, dcAcRatio: null });
      const router = renderAt('/jobs/j-1/equipment');
      expect(await screen.findByText('10 kWh')).toBeInTheDocument();
      expect(screen.getAllByText('Not entered')).toHaveLength(2);
      expect(screen.queryByText('No panels')).toBeNull();
      await act(() => router.navigate('/jobs/j-1'));
      await screen.findByText('Serial photo unreadable');
      expect(await screen.findAllByText('Not entered')).toHaveLength(1);
    } finally {
      Object.assign(equipment.totals, totals);
      Object.assign(overview.system, system);
    }
    expect(systemSizes({ dcKw: null, batteryUsableKwh: '10.000', panelCount: 25, batteryModuleCount: 1 })).toEqual(['PV capacity not entered', '10 kWh']);
    expect(systemSizes({ dcKw: null, batteryUsableKwh: null, panelCount: 0, batteryModuleCount: 0 })).toEqual([]);
  });

  it('shows the job activity from the activity log', async () => {
    renderAt('/jobs/j-1/activity');
    expect(await screen.findByText('Job created')).toBeInTheDocument();
    expect(last('GET', '/activity')?.query.get('jobId')).toBe('j-1');
  });
});
