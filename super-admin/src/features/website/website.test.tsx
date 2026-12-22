import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it } from 'vitest';
import website from './index';
import type { CompanySignup, WebsiteEnquiry } from './api';

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any;
}
const calls: Call[] = [];
const state = { permissions: [] as string[], conflict: false };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const enquiry: WebsiteEnquiry = {
  id: 'e-1', kind: 'contact', fullName: 'Sam Tester', email: 'sam@example.test', phone: '0491 570 006', message: 'Do you cover Darwin?',
  status: 'new', note: null, handledAt: null, handledByName: null, createdAt: '2026-12-20T01:00:00Z', rowVersion: 3,
};
const signup: CompanySignup = {
  id: 's-1', abn: '51 824 753 556', legalName: 'Wattle Ridge Solar Pty Ltd', tradingName: 'Wattle Ridge Solar', abnVerified: false, businessType: 'installer', jobsPerMonth: '20_50',
  installs: ['solar_pv', 'batteries'], contactName: 'Priya Nair', email: 'priya@example.test', mobile: '0491 570 006', status: 'confirmed', needsPlan: true, companyId: 'c-9', createdAt: '2026-12-20T01:00:00Z',
} as CompanySignup;

const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = await request.text();
  calls.push({ method: request.method, path, query: url.searchParams, body: text ? JSON.parse(text) : undefined });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me')
    return json({
      user: { id: 'u-self', email: 'ava@example.test', firstName: 'Ava', lastName: 'Cooper', initials: 'AC', mobile: null, mfaEnabled: true },
      surface: 'platform', company: null, membership: null, platformRole: { code: 'platform_owner', name: 'Platform owner' },
      permissions: state.permissions.map((code) => ({ code, scope: 'platform' })), companies: [],
      session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true }, environment: 'staging', timezone: 'Australia/Melbourne',
    });
  if (path === '/platform/website/enquiries') return json({ items: [enquiry], page: 1, pageSize: 20, total: 1 });
  if (path === '/platform/website/signups') return json({ items: [signup], page: 1, pageSize: 20, total: 1 });
  if (path === '/platform/website/enquiries/e-1')
    return state.conflict ? json({ statusCode: 409, code: 'CONFLICT', message: 'Someone else changed this request.', requestId: 'r' }, 409) : json({ ...enquiry, status: 'handled', rowVersion: 4 });
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'r' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...website.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  render(
    <ApiProvider client={client} queryClient={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </AuthProvider>
    </ApiProvider>,
  );
}

beforeEach(() => {
  calls.length = 0;
  state.permissions = ['platform.companies.read', 'platform.companies.manage'];
  state.conflict = false;
});

describe('Website feature', () => {
  it('marks a request as handled with a note', async () => {
    const user = userEvent.setup();
    renderAt('/website?status=new');
    await user.click(await screen.findByRole('button', { name: 'Open request from Sam Tester' }));
    expect(calls.find((c) => c.path === '/platform/website/enquiries')!.query.get('status')).toBe('new');
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Do you cover Darwin?')).toBeInTheDocument();
    await user.type(dialog.getByLabelText(/Note/), 'Called back');
    await user.click(dialog.getByRole('button', { name: 'Mark as handled' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ status: 'handled', rowVersion: 3, note: 'Called back' });
  });

  it('keeps the request open when someone else changed it', async () => {
    state.conflict = true;
    const user = userEvent.setup();
    renderAt('/website');
    await user.click(await screen.findByRole('button', { name: 'Open request from Sam Tester' }));
    await user.click(await screen.findByRole('button', { name: 'Mark as handled' }));
    expect(await screen.findByText('Someone else changed this request.')).toBeInTheDocument();
  });

  it('is read-only without the manage permission', async () => {
    state.permissions = ['platform.companies.read'];
    const user = userEvent.setup();
    renderAt('/website');
    await user.click(await screen.findByRole('button', { name: 'Open request from Sam Tester' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.queryByRole('button', { name: 'Mark as handled' })).toBeNull();
    expect(dialog.queryByLabelText(/Note/)).toBeNull();
  });

  it('lists sign-ups with a link to the company', async () => {
    renderAt('/website?tab=signups');
    expect(await screen.findByRole('link', { name: 'Wattle Ridge Solar' })).toHaveAttribute('href', '/companies/c-9');
    expect(screen.getByText('Needs a plan')).toBeInTheDocument();
    expect(screen.getByText('20 to 50 jobs a month • Solar PV, Batteries')).toBeInTheDocument();
  });
});
