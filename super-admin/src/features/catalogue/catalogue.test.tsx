import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import catalogue from './index';
import type { ImportDetail, ModelRequestItem, ProductDetail, ProductListItem, ProductPage, ProductRevision } from './api';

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
let permissions = ['platform.catalogue.read', 'platform.catalogue.manage'];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = () => ({
  user: { id: 'u-self', email: 'ava@example.test', firstName: 'Ava', lastName: 'Cooper', initials: 'AC', mobile: null, mfaEnabled: true },
  surface: 'platform',
  company: null,
  membership: null,
  platformRole: { code: 'platform_owner', name: 'Platform owner' },
  permissions: permissions.map((code) => ({ code, scope: 'platform' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

function listItem(overrides: Partial<ProductListItem>): ProductListItem {
  return {
    id: 'p-1',
    category: 'panel',
    manufacturer: 'Trina Solar',
    brand: 'Trina',
    series: 'Vertex S+',
    model: 'TSM-440NEG9R.28',
    variant: '',
    listingId: 'CEC-PV-1001',
    panelW: '440',
    nominalAcKw: null,
    nominalKwh: null,
    usableKwh: null,
    approvedOn: '2025-03-01',
    expiresOn: '2028-03-01',
    status: 'active',
    verificationStatus: 'verified',
    displayStatus: 'active',
    revisionNo: 3,
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

const productPage: ProductPage = {
  items: [
    listItem({}),
    listItem({
      id: 'p-2',
      category: 'inverter',
      manufacturer: 'Fronius',
      brand: 'Fronius',
      series: 'Primo GEN24',
      model: 'Primo GEN24 5.0 Plus',
      panelW: null,
      nominalAcKw: '5',
      displayStatus: 'pending_verification',
      verificationStatus: 'pending_verification',
    }),
  ],
  page: 1,
  pageSize: 25,
  total: 2,
  counts: { all: 2, panel: 1, inverter: 1, battery: 0 },
  openModelRequests: 1,
};

const revision: ProductRevision = {
  id: 'rev-3',
  revisionNo: 3,
  status: 'active',
  category: 'panel',
  manufacturer: 'Trina Solar',
  brand: 'Trina',
  series: 'Vertex S+',
  model: 'TSM-440NEG9R.28',
  variant: '',
  listingId: 'CEC-PV-1001',
  source: 'product_register',
  approvedOn: '2025-03-01',
  expiresOn: '2028-03-01',
  verifiedOn: '2026-11-01',
  verificationStatus: 'verified',
  panelW: '440',
  nominalAcKw: null,
  mpptCount: null,
  permittedDcLoadingPct: null,
  nominalKwh: null,
  usableKwh: null,
  moduleCount: null,
  supportedConfiguration: null,
  serialUnit: null,
  serialPattern: null,
  serialExample: null,
  hasImage: false,
  changeNote: null,
  changedFields: ['panelW'],
  createdBy: { id: 'u-2', name: 'Nina Patel' },
  createdAt: '2026-11-01T00:00:00Z',
  importId: null,
  importReference: null,
};

const detail: ProductDetail = {
  id: 'p-1',
  category: 'panel',
  manufacturer: 'Trina Solar',
  model: 'TSM-440NEG9R.28',
  status: 'active',
  verificationStatus: 'verified',
  displayStatus: 'active',
  lastVerifiedOn: '2026-11-01',
  retiredAt: null,
  retiredReason: null,
  retiredBy: null,
  usedOnJobs: 12,
  currentRevision: revision,
  lastVerification: null,
  verificationBlockedReason: null,
  rowVersion: 7,
  createdAt: '2025-03-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
};

const request: ModelRequestItem = {
  id: 'mr-1',
  reference: 'MR-1001',
  kind: 'missing',
  category: 'battery',
  manufacturer: null,
  brand: 'Sigenergy',
  model: 'SigenStor BAT 8.0',
  variant: null,
  listingId: null,
  notes: 'Customer quoted this battery.',
  jobId: null,
  jobNumber: null,
  targetProductId: null,
  status: 'open',
  resolutionNote: null,
  productId: null,
  requestedBy: { id: 'u-9', name: 'Liam Ward' },
  company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar' },
  createdAt: '2026-12-10T00:00:00Z',
  resolvedAt: null,
  rowVersion: 2,
};

function importBatch(overrides: Partial<ImportDetail>): ImportDetail {
  return {
    id: 'imp-1',
    reference: 'EQ-104',
    fileName: 'december.csv',
    fileSizeBytes: 2048,
    sourceHash: 'abc',
    status: 'validated',
    totalRows: 3,
    productTypeCount: 2,
    counts: { new: 2, revisions: 1, unchanged: 0, blocked: 0 },
    columnsMatched: true,
    mapping: [],
    unrecognisedColumns: [],
    failureReason: null,
    validatedAt: '2026-12-18T00:00:00Z',
    stale: false,
    duplicateOf: null,
    supersedes: null,
    supersededBy: null,
    licence: { required: false, active: false, sourceName: null, expiresOn: null },
    uploadedBy: { id: 'u-self', name: 'Ava Cooper' },
    createdAt: '2026-12-18T00:00:00Z',
    committedBy: null,
    committedAt: null,
    cancelledAt: null,
    rowVersion: 2,
    ...overrides,
  };
}

let currentImport = importBatch({});
let commitResponse: Response | null = null;

const notFound = () => json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);

const fakeFetch: typeof fetch = async (input, init) => {
  const request_ = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request_.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const type = request_.headers.get('content-type') ?? '';
  const text = request_.method === 'GET' || !type.includes('json') ? '' : await request_.text();
  calls.push({ method: request_.method, path, query: url.searchParams, body: text ? JSON.parse(text) : undefined, headers: request_.headers });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/platform/catalogue/products' && request_.method === 'GET') return json(productPage);
  if (path === '/platform/catalogue/manufacturers') return json({ items: [{ name: 'Fronius', productCount: 1 }, { name: 'Trina Solar', productCount: 1 }] });
  if (path === '/platform/catalogue/model-requests') return json({ items: [request], page: 1, pageSize: 100, total: 1, counts: { open: 1, in_review: 0, added: 0, rejected: 0 } });
  if (path === '/platform/catalogue/model-requests/mr-1') return json(request);
  if (path === '/platform/catalogue/model-requests/mr-1/decline') return json({ ...request, status: 'declined' });
  if (path === '/platform/catalogue/products/p-1') return json(detail);
  if (path === '/platform/catalogue/products/p-1/revisions' && request_.method === 'POST') {
    return json({ ...detail, rowVersion: 8, currentRevision: { ...revision, id: 'rev-4', revisionNo: 4 } });
  }
  if (path === '/platform/catalogue/products/p-1/revisions') return json({ items: [revision] });
  if (path === '/platform/catalogue/products' && request_.method === 'POST') return json({ ...detail, id: 'p-new' }, 201);
  if (path === '/platform/catalogue/imports/imp-1') return json(currentImport);
  if (path === '/platform/catalogue/imports/imp-1/issues') return json({ items: [], page: 1, pageSize: 25, total: 0 });
  if (path === '/platform/catalogue/imports/imp-1/changes') {
    return json({
      items: [
        { id: 'c-1', changeKind: 'new_product', productLabel: 'Sigenergy SigenStor BAT 8.0', productId: null, columnName: 'usable_kwh', columnLabel: 'Usable capacity', previousValue: null, newValue: '8 kWh' },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
    });
  }
  if (path === '/platform/catalogue/imports/imp-1/commit') {
    return commitResponse ?? json({ importId: 'imp-1', reference: 'EQ-104', publishedAt: '2026-12-18T01:00:00Z', newProducts: 2, revisions: 1 });
  }
  if (path === '/platform/catalogue/imports/imp-1/revalidate') return json(importBatch({ rowVersion: 3 }));
  if (path === '/platform/catalogue/imports' && request_.method === 'POST') return json(importBatch({ id: 'imp-1' }), 201);
  return notFound();
};

function renderAt(path: string) {
  const router = createMemoryRouter(catalogue.routes, { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const lastCall = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  permissions = ['platform.catalogue.read', 'platform.catalogue.manage'];
  currentImport = importBatch({});
  commitResponse = null;
});

describe('Equipment catalogue feature', () => {
  it('registers the Configuration nav entry and every catalogue route', () => {
    expect(catalogue.nav?.[0]).toMatchObject({ group: 'Configuration', order: 60, label: 'Equipment', to: '/catalogue', permission: 'platform.catalogue.read' });
    expect(catalogue.routes.map((r) => r.path)).toEqual([
      '/catalogue',
      '/catalogue/new',
      '/catalogue/import',
      '/catalogue/import/:importId',
      '/catalogue/import/:importId/confirm',
      '/catalogue/:productId',
    ]);
    expect(catalogue.routes.find((r) => r.path === '/catalogue/new')?.handle).toEqual({ title: 'Add product', permission: 'platform.catalogue.manage' });
  });
});

describe('S08 Equipment catalogue', () => {
  it('lists products with tab counts, ratings and status pills', async () => {
    renderAt('/catalogue');
    expect(await screen.findByRole('heading', { name: 'Equipment catalogue' })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Product listings' });
    expect(await within(table).findByText(/TSM-440NEG9R\.28/)).toBeInTheDocument();
    expect(within(table).getByText('440 W')).toBeInTheDocument();
    expect(within(table).getByText('5 kW AC')).toBeInTheDocument();
    expect(within(table).getByText('Pending verification')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Inverters/ })).toHaveTextContent('1');
    expect(screen.getByRole('button', { name: /Model requests 1/ })).toBeInTheDocument();
    expect(lastCall('GET', '/platform/catalogue/products')?.query.get('pageSize')).toBe('25');
  });

  it('filters by category through the tabs', async () => {
    const user = userEvent.setup();
    renderAt('/catalogue');
    await user.click(await screen.findByRole('tab', { name: /Panels/ }));
    await waitFor(() => expect(lastCall('GET', '/platform/catalogue/products')?.query.get('category')).toBe('panel'));
  });

  it('hides management actions without platform.catalogue.manage', async () => {
    permissions = ['platform.catalogue.read'];
    renderAt('/catalogue');
    await screen.findByRole('table', { name: 'Product listings' });
    expect(screen.queryByRole('link', { name: 'Add product' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Import' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeInTheDocument();
  });

  it('declines a model request with a reason and the row version', async () => {
    const user = userEvent.setup();
    renderAt('/catalogue');
    await user.click(await screen.findByRole('button', { name: /Model requests/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Model requests' });
    expect(await within(dialog).findByText(/SigenStor BAT 8\.0/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Decline' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Decline MR-1001?' });
    await user.type(within(confirm).getByLabelText(/Reason/), 'Not an approved model');
    await user.click(within(confirm).getByRole('button', { name: 'Decline request' }));
    await waitFor(() => expect(lastCall('POST', '/platform/catalogue/model-requests/mr-1/decline')).toBeDefined());
    expect(lastCall('POST', '/platform/catalogue/model-requests/mr-1/decline')?.body).toEqual({ reason: 'Not an approved model', rowVersion: 2 });
  });
});

describe('S09 Product details', () => {
  it('locks the product type when used on jobs and saves a revision with the row version', async () => {
    const user = userEvent.setup();
    renderAt('/catalogue/p-1');
    const model = await screen.findByLabelText(/Model code/);
    await waitFor(() => expect(model).toHaveValue('TSM-440NEG9R.28'));
    expect(screen.getByLabelText(/Product type/)).toBeDisabled();
    expect(screen.getByText('Locked: used on 12 jobs')).toBeInTheDocument();
    const output = screen.getByLabelText(/Panel output/);
    await user.clear(output);
    await user.type(output, '445');
    await user.click(screen.getByRole('button', { name: 'Save revision' }));
    await waitFor(() => expect(lastCall('POST', '/platform/catalogue/products/p-1/revisions')).toBeDefined());
    expect(lastCall('POST', '/platform/catalogue/products/p-1/revisions')?.body).toMatchObject({ panelW: 445, rowVersion: 7, category: 'panel', publication: 'active' });
    expect(await screen.findByText('TSM-440NEG9R.28 saved as revision 4')).toBeInTheDocument();
  });

  it('validates a new product before calling the API', async () => {
    const user = userEvent.setup();
    renderAt('/catalogue/new');
    await user.click(await screen.findByRole('button', { name: 'Create product' }));
    expect((await screen.findAllByText('Enter the manufacturer.')).length).toBeGreaterThan(0);
    expect(lastCall('POST', '/platform/catalogue/products')).toBeUndefined();
  });

  it('prefills a new product from a model request', async () => {
    renderAt('/catalogue/new?requestId=mr-1');
    expect(await screen.findByText('Creating from MR-1001')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/Model code/)).toHaveValue('SigenStor BAT 8.0'));
    expect(screen.getByLabelText(/Usable capacity/)).toBeInTheDocument();
  });
});

describe('S10 and S24 Import', () => {
  it('shows the validation summary and links to confirmation', async () => {
    renderAt('/catalogue/import/imp-1');
    expect(await screen.findByText('New products')).toBeInTheDocument();
    expect(await screen.findByText('Every row passed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continue to confirmation' })).toHaveAttribute('href', '/catalogue/import/imp-1/confirm');
  });

  it('publishes a batch with an idempotency key and the row version', async () => {
    const user = userEvent.setup();
    const router = renderAt('/catalogue/import/imp-1/confirm');
    expect(await screen.findByText('Sigenergy SigenStor BAT 8.0')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Publish batch' }));
    await waitFor(() => expect(lastCall('POST', '/platform/catalogue/imports/imp-1/commit')).toBeDefined());
    const call = lastCall('POST', '/platform/catalogue/imports/imp-1/commit')!;
    expect(call.body).toEqual({ rowVersion: 2 });
    expect(call.headers.get('idempotency-key')).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(router.state.location.pathname).toBe('/catalogue'));
  });

  it('asks to validate again when the catalogue changed', async () => {
    const user = userEvent.setup();
    commitResponse = json({ statusCode: 409, code: 'IMPORT_STALE', message: 'The catalogue changed after this file was checked.', requestId: 'req-1' }, 409);
    renderAt('/catalogue/import/imp-1/confirm');
    await user.click(await screen.findByRole('button', { name: 'Publish batch' }));
    expect(await screen.findByText('The catalogue changed after this file was checked')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish batch' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Validate again' }));
    await waitFor(() => expect(lastCall('POST', '/platform/catalogue/imports/imp-1/revalidate')?.body).toEqual({ rowVersion: 2 }));
  });

  it('blocks publishing without a product data licence', async () => {
    currentImport = importBatch({ licence: { required: true, active: false, sourceName: null, expiresOn: null } });
    renderAt('/catalogue/import/imp-1/confirm');
    expect(await screen.findByText('Product data licence required')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish batch' })).toBeDisabled();
  });
});
