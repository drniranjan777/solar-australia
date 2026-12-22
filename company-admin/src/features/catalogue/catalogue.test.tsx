import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it } from 'vitest';
import catalogue from './index';
import type { CompanyProductDetail, CompanyProductItem } from './api';
import { productQuery } from './api';
import { ratingLabel } from './labels';

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Headers;
}

const calls: Call[] = [];
const state = { permissions: ['catalogue.read', 'catalogue.request', 'jobs.read'] as string[], conflict: null as null | string };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = () => ({
  user: { id: 'u1', email: 'nina@example.test', firstName: 'Nina', lastName: 'Patel', initials: 'NP', mobile: null, mfaEnabled: true },
  surface: 'company',
  company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active', restricted: false, legalName: 'Bayline Solar Pty Ltd', timezone: 'Australia/Melbourne', subscriptionEndedOn: null },
  membership: { id: 'm1', jobTitle: 'Administrator', roles: [] },
  platformRole: null,
  permissions: state.permissions.map((code) => ({ code, scope: 'company' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

const PRODUCT_ID = '22222222-2222-4222-8222-222222222222';

const product: CompanyProductItem = {
  id: PRODUCT_ID,
  category: 'panel',
  manufacturer: 'Aurora Works',
  brand: 'Aurora Works',
  series: 'AX',
  model: 'AX-500',
  variant: 'AX5',
  listingId: 'DEMO-AX-500',
  panelW: '500.000',
  nominalAcKw: null,
  nominalKwh: null,
  usableKwh: null,
  approvedOn: '2025-06-03',
  expiresOn: '2028-06-03',
  status: 'pending_verification',
  revisionNo: 3,
  revisionId: 'rev-3',
  selectability: { selectable: false, state: 'pending_verification', reason: 'Listing awaits verification.' },
};

const detail: CompanyProductDetail = {
  ...product,
  source: 'product_register',
  mpptCount: null,
  permittedDcLoadingPct: null,
  moduleCount: null,
  supportedConfiguration: null,
  serialUnit: 'module',
  serialExample: null,
  lastVerifiedOn: '2026-12-15',
  usedOnCompanyJobs: 4,
  validOn: '2026-12-19',
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  calls.push({ method: request.method, path, query: url.searchParams, body: text ? JSON.parse(text) : undefined, headers: request.headers });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/catalogue/products') return json({ items: [product], page: 1, pageSize: 20, total: 1, validOn: '2026-12-19' });
  if (path === '/catalogue/counts') return json({ all: 643, panel: 316, inverter: 214, battery: 113, requests: 2, selectionEnabled: true });
  if (path === '/catalogue/manufacturers') return json({ items: [{ name: 'Aurora Works', productCount: 12 }] });
  if (path === `/catalogue/products/${PRODUCT_ID}`) return json(detail);
  if (path === '/jobs') return json({ items: [{ id: 'j-1', jobNumber: 'SL-1048', name: 'Alex Morgan' }], page: 1, pageSize: 100, total: 1 });
  if (path === '/catalogue/model-requests' && request.method === 'GET') {
    return json({
      items: [
        { id: 'mr-1', reference: 'MR-0039', kind: 'missing', category: 'inverter', manufacturer: null, brand: 'Volta', model: 'V-10', variant: null, listingId: null, notes: null, jobId: null, jobNumber: null, targetProductId: null, status: 'rejected', resolutionNote: 'Not on the register yet.', productId: null, requestedBy: { id: 'u1', name: 'Nina Patel' }, company: null, createdAt: '2026-12-10T01:00:00Z', resolvedAt: '2026-12-11T01:00:00Z', rowVersion: 2 },
      ],
      page: 1,
      pageSize: 20,
      total: 1,
      counts: { open: 0, in_review: 0, added: 0, rejected: 1 },
    });
  }
  if (path === '/catalogue/model-requests' && request.method === 'POST') {
    if (state.conflict === 'PRODUCT_EXISTS') return json({ statusCode: 409, code: 'PRODUCT_EXISTS', message: 'Already listed.', details: { productId: PRODUCT_ID }, requestId: 'r-1' }, 409);
    return json({ id: 'mr-2', reference: 'MR-0042' }, 201);
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...catalogue.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  calls.length = 0;
  state.permissions = ['catalogue.read', 'catalogue.request', 'jobs.read'];
  state.conflict = null;
});

describe('UI-CA-05 Equipment catalogue', () => {
  it('registers read-only routes behind catalogue.read and formats ratings', () => {
    expect(catalogue.routes.map((r) => r.path)).toEqual(['/catalogue', '/catalogue/:productId']);
    expect(ratingLabel(product)).toBe('500 W');
    expect(ratingLabel({ ...product, category: 'battery', panelW: null, usableKwh: '5.0' })).toBe('5 kWh usable');
    expect(productQuery({ listingStatus: 'all', q: 'a', page: 1 })).toEqual({ listingStatus: ['active', 'expiring', 'pending_verification', 'expired', 'retired'], page: 1 });
  });

  it('lists products with tab counts, pills and no edit controls', async () => {
    renderAt('/catalogue');
    const table = await screen.findByRole('table', { name: 'Product listings' });
    expect(await within(table).findByText('Aurora Works · AX-500')).toBeInTheDocument();
    expect(within(table).getByText('Pending verification')).toBeInTheDocument();
    expect(within(table).getByText('03 Jun 2025')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('tab', { name: /All products/ })).toHaveTextContent('643'));
    expect(screen.getByText('Maintained by Super Admin')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Import|Add product|Edit/ })).not.toBeInTheDocument();
  });

  it('filters by category tab and listing status', async () => {
    const user = userEvent.setup();
    renderAt('/catalogue');
    await screen.findByText('Aurora Works · AX-500');
    await user.click(screen.getByRole('tab', { name: /Panels/ }));
    await waitFor(() => expect(calls.filter((c) => c.path === '/catalogue/products').at(-1)!.query.get('category')).toBe('panel'));
    await user.click(screen.getByRole('button', { name: /^Listing status:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Expired' }));
    await waitFor(() => expect(calls.filter((c) => c.path === '/catalogue/products').at(-1)!.query.getAll('listingStatus')).toEqual(['expired']));
  });

  it('shows your requests with outcome', async () => {
    renderAt('/catalogue?tab=requests');
    const table = await screen.findByRole('table', { name: 'Model requests' });
    expect(await within(table).findByText('MR-0039')).toBeInTheDocument();
    expect(within(table).getByText('Rejected')).toBeInTheDocument();
    expect(within(table).getByText('Not on the register yet.')).toBeInTheDocument();
  });

  it('sends a missing model request with an idempotency key', async () => {
    const user = userEvent.setup();
    renderAt('/catalogue');
    await user.click(await screen.findByRole('button', { name: /Request a missing model/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Request a missing model' });
    await user.click(within(dialog).getByRole('button', { name: /Send request/ }));
    expect(await within(dialog).findByText('Choose a product type.')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter the brand.')).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText(/Category/), 'inverter');
    await user.type(within(dialog).getByLabelText(/Brand/), 'Volta');
    await user.type(within(dialog).getByLabelText(/^Model/), 'V-12');
    await waitFor(() => expect(within(dialog).getByLabelText(/Related job/)).toHaveTextContent('SL-1048'));
    await user.selectOptions(within(dialog).getByLabelText(/Related job/), 'j-1');
    await user.click(within(dialog).getByRole('button', { name: /Send request/ }));
    expect(await screen.findByText("Request MR-0042 sent. We'll notify you when it's reviewed.")).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/catalogue/model-requests')!;
    expect(post.body).toMatchObject({ kind: 'missing', category: 'inverter', brand: 'Volta', model: 'V-12', jobId: 'j-1' });
    expect(post.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('shows a product record read-only and reports an existing product', async () => {
    state.conflict = 'PRODUCT_EXISTS';
    const user = userEvent.setup();
    renderAt(`/catalogue/${PRODUCT_ID}`);
    expect(await screen.findByText('Panel / AX-500 / Catalogue record v3')).toBeInTheDocument();
    expect(screen.getByText('DEMO-AX-500')).toBeInTheDocument();
    expect(screen.getByText('4 jobs')).toBeInTheDocument();
    expect(screen.getByText('Product register')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Request a correction' }));
    const dialog = await screen.findByRole('dialog', { name: 'Request a correction' });
    expect(within(dialog).getByLabelText(/Brand/)).toHaveValue('Aurora Works');
    await user.click(within(dialog).getByRole('button', { name: /Send request/ }));
    expect(await within(dialog).findByText('Aurora Works AX-500 is already in the catalogue.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST' && c.path === '/catalogue/model-requests')!.body).toMatchObject({ kind: 'correction', productId: PRODUCT_ID });
  });

  it('hides request actions without catalogue.request', async () => {
    state.permissions = ['catalogue.read'];
    renderAt('/catalogue');
    await screen.findByText('Aurora Works · AX-500');
    expect(screen.queryByRole('button', { name: /Request a missing model/ })).not.toBeInTheDocument();
  });
});
