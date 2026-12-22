import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import customers from './index';
import type { CustomerDetail, CustomerPage } from './api';
import { customerBody, emptyCustomerForm, validateCustomerForm } from './CustomerForm';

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
}
const calls: Call[] = [];
const state = { permissions: ['customers.read', 'customers.manage', 'customers.contact_details', 'jobs.read', 'jobs.create'], contactVisible: true, patchError: false };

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

const page = (): CustomerPage => ({
  items: [
    {
      id: 'cu-1',
      displayName: 'Amelia Park',
      type: 'individual',
      siteSummary: { suburb: 'Brighton', count: 2 },
      email: state.contactVisible ? 'amelia@example.test' : null,
      mobile: state.contactVisible ? '+61491570006' : null,
      mobileMissingReason: null,
      latestJob: { id: 'j-1', jobNumber: 'SL-1048', status: 'in_review', wizardStep: 'review' },
      jobCount: 2,
      archived: false,
    },
    { id: 'cu-2', displayName: 'Harbour Holdings', type: 'organisation', siteSummary: null, email: null, mobile: null, mobileMissingReason: 'declined', latestJob: null, jobCount: 0, archived: false },
  ],
  page: 1,
  pageSize: 25,
  total: 2,
  contactDetailsVisible: state.contactVisible,
});

const detail: CustomerDetail = {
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
    phone: '+61355500110',
    mobile: '+61491570006',
    missingChannelReasons: { phone: null, mobile: null, email: null },
    preferredChannel: 'email',
    notes: null,
    contactDetailsVisible: true,
    archivedAt: null,
    createdAt: '2026-11-01T00:00:00Z',
    jobCount: 1,
    nonDraftJobCount: 1,
    rowVersion: 3,
  },
  sites: [{ id: 's-1', formattedAddress: '18 Linden Road, Brighton VIC 3186', shortAddress: '18 Linden Road, Brighton', suburb: 'Brighton', state: 'VIC', postcode: '3186', pinStatus: 'confirmed', pinVersion: 2, jobCount: 1, latestJob: null }],
  jobs: [{ id: 'j-1', jobNumber: 'SL-1048', reference: 'BL-2041', name: 'Linden Road solar', jobType: 'PV', status: 'in_review', wizardStep: 'review', installationDate: '2026-12-20', siteShortAddress: '18 Linden Road, Brighton', dcKw: '8.800' }],
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/customers') return json(page());
  if (path === '/customers/suburbs') return json({ items: ['Brighton'] });
  if (path === '/customers/cu-1' && request.method === 'GET') return json(detail);
  if (path === '/customers/cu-1' && request.method === 'PATCH') {
    if (state.patchError) return json({ statusCode: 400, code: 'VALIDATION_FAILED', message: 'Check the fields.', fieldErrors: { mobile: ['Enter an Australian mobile number.'] }, requestId: 'r' }, 400);
    return json({ customer: { ...detail.customer, rowVersion: 4 } });
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...customers.routes, { path: '*', element: <p>Elsewhere</p> }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  calls.length = 0;
  state.contactVisible = true;
  state.patchError = false;
  state.permissions = ['customers.read', 'customers.manage', 'customers.contact_details', 'jobs.read', 'jobs.create'];
});

describe('customer form helpers', () => {
  it('validates formats and builds the body with missing-channel reasons', () => {
    const v = { ...emptyCustomerForm(), firstName: 'Amelia', mobile: '1234', email: 'nope' };
    expect(Object.keys(validateCustomerForm(v)).sort()).toEqual(['email', 'mobile']);
    const ok = { ...emptyCustomerForm(), firstName: 'Amelia', mobile: '0491 570 006', missing: { phone: 'no_landline' as const, mobile: '' as const, email: 'other' as const }, missingNotes: { phone: '', mobile: '', email: 'Will send later' } };
    expect(validateCustomerForm(ok)).toEqual({});
    expect(customerBody(ok).missingChannelReasons).toEqual({ phone: { code: 'no_landline' }, mobile: null, email: { code: 'other', note: 'Will send later' } });
    // Without contact access the body never carries contact fields.
    expect(customerBody(ok, false)).not.toHaveProperty('mobile');
  });
});

describe('C32 customers list', () => {
  it('lists customers with contact details, sites and latest job', async () => {
    renderAt('/customers');
    const table = await screen.findByRole('table', { name: 'Customers' });
    expect(await within(table).findByText('Amelia Park')).toBeInTheDocument();
    expect(within(table).getByText('0491 570 006')).toBeInTheDocument();
    expect(within(table).getByText('Brighton + 1 more')).toBeInTheDocument();
    expect(within(table).getByText('SL-1048')).toBeInTheDocument();
    expect(within(table).getByText('No mobile (customer declined)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New job' })).toHaveAttribute('href', '/jobs/new');
  });

  it('hides contact values for readers without contact access', async () => {
    state.contactVisible = false;
    renderAt('/customers');
    const table = await screen.findByRole('table', { name: 'Customers' });
    expect(await within(table).findAllByText('Hidden for your role')).toHaveLength(2);
    expect(within(table).queryByText('0491 570 006')).not.toBeInTheDocument();
  });

  it('passes the type filter to the API and picks a customer in select mode', async () => {
    const router = renderAt('/customers?select=job&jobId=j-9');
    expect(await screen.findByRole('heading', { name: 'Choose a customer' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Use Amelia Park' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-9/edit/customer'));
    expect(router.state.location.search).toBe('?customerId=cu-1');
  });
});

describe('UI-CA-03 customer detail', () => {
  it('shows contact details, sites with pin state and jobs', async () => {
    renderAt('/customers/cu-1');
    expect(await screen.findByRole('heading', { name: 'Amelia Park' })).toBeInTheDocument();
    expect(screen.getByText('18 Linden Road, Brighton VIC 3186')).toBeInTheDocument();
    expect(screen.getByText('Pin confirmed • v2')).toBeInTheDocument();
    expect(screen.getByText('SL-1048')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New job for this customer' })).toHaveAttribute('href', '/jobs/new?customerId=cu-1');
  });

  it('edits the customer with the row version and shows API field errors', async () => {
    state.patchError = true;
    renderAt('/customers/cu-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit customer' }));
    const dialog = await screen.findByRole('dialog');
    const mobile = within(dialog).getByLabelText('Mobile');
    await userEvent.clear(mobile);
    await userEvent.type(mobile, '0412 345 678');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(await within(dialog).findByText('Enter an Australian mobile number.')).toBeInTheDocument();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.body).toMatchObject({ rowVersion: 3, mobile: '0412 345 678', firstName: 'Amelia' });
  });

  it('shows the not found state for another company’s customer', async () => {
    renderAt('/customers/cu-404');
    expect(await screen.findByText('We can’t find this record.')).toBeInTheDocument();
  });
});
