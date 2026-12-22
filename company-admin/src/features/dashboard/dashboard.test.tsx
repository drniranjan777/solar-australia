import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it } from 'vitest';
import dashboard from './index';
import type { AttentionList, DashboardSummary, JobsCreatedSeries } from './api';
import { kpiCaptions } from './DashboardPage';
import { chartSummary, presetOf, presetRange, rangeError, DASHBOARD_PRESETS } from './range';

interface Call {
  path: string;
  query: URLSearchParams;
}

const calls: Call[] = [];
const state = { permissions: ['dashboard.read', 'jobs.read', 'jobs.create', 'evidence.review'] as string[], attention: null as AttentionList | null, visibleJobs: 84 };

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

const range = { from: '2026-12-01', to: '2026-12-17', timeZone: 'Australia/Melbourne', today: '2026-12-17', defaulted: false, maxDays: 366 };

const summary = (): DashboardSummary => ({
  range,
  place: { city: 'Melbourne', state: 'VIC' },
  visibleJobs: state.visibleJobs,
  inProgress: { count: 26, fieldTeams: 7 },
  readyForReview: { count: 12, awaitingSignatures: 4 },
  actionNeeded: { count: 4, topCategory: { kind: 'missing_serials', count: 2 } },
  estimatedStcs: { total: 4862, pv: 4000, battery: 862, unavailableJobs: 2, estimatedJobs: 70 },
});

const series = (): JobsCreatedSeries => ({
  range,
  points: Array.from({ length: 17 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, count: i === 15 ? 87 : 3 })),
  total: 135,
  peak: { date: '2026-12-16', count: 87 },
});

const attention = (): AttentionList => ({
  total: 5,
  items: [
    {
      key: 'missing_unit:1',
      type: 'missing_unit',
      jobId: 'j-48',
      jobNumber: 'SL-1048',
      title: 'SL-1048 • Battery serial',
      detail: '5 of 6 recorded',
      severity: 'r',
      pill: { label: 'Missing', tone: 'r' },
      targetRoute: '/jobs/j-48/requirements',
      since: '2026-12-10T00:00:00Z',
      dueAt: null,
    },
    {
      key: 'signature_expired:2',
      type: 'signature_expired',
      jobId: 'j-38',
      jobNumber: 'SL-1038',
      title: 'SL-1038 • Signature',
      detail: 'Customer link has expired',
      severity: 'y',
      pill: { label: 'Resend', tone: 'y' },
      targetRoute: '/jobs/j-38/signatures',
      since: '2026-12-01T00:00:00Z',
      dueAt: null,
    },
  ],
});

const job = {
  id: 'j-48',
  jobNumber: 'SL-1048',
  reference: 'BL-2041',
  name: null,
  jobType: 'PVB',
  status: 'in_review',
  statusChangedAt: '2026-12-16T00:00:00Z',
  installationDate: '2026-12-17',
  customer: { id: 'cu-1', displayName: 'Amelia Park' },
  site: { shortAddress: '18 Linden Rd, Brighton', suburb: 'Brighton', state: 'VIC', postcode: '3186' },
  system: { dcKw: '11.000', acKw: '10.000', batteryUsableKwh: '13.500', panelCount: 22, batteryModuleCount: 1 },
  estimate: { status: 'unavailable', totalStcs: null, pvStcs: null, batteryStcs: null, reason: null },
  leadInstaller: { memberId: 'm-leo', name: 'Leo Chen' },
  externalStatus: null,
  updatedAt: '2026-12-16T00:00:00Z',
  selectable: true,
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  calls.push({ path, query: url.searchParams });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/dashboard/summary') return json(summary());
  if (path === '/dashboard/jobs-created') return json(series());
  if (path === '/dashboard/attention') return json(state.attention ?? attention());
  if (path === '/jobs') return json({ items: [job], page: 1, pageSize: 5, total: 1 });
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...dashboard.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const last = (path: string) => calls.filter((c) => c.path === path).at(-1)?.query;

beforeEach(() => {
  calls.length = 0;
  state.permissions = ['dashboard.read', 'jobs.read', 'jobs.create', 'evidence.review'];
  state.attention = null;
  state.visibleJobs = 84;
});

describe('C01 Installation dashboard', () => {
  it('registers /dashboard behind dashboard.read with the nav entry', () => {
    expect(dashboard.routes[0]).toMatchObject({ path: '/dashboard', handle: { title: 'Installation dashboard', permission: 'dashboard.read' } });
    expect(dashboard.nav?.[0]).toMatchObject({ to: '/dashboard', permission: 'dashboard.read' });
  });

  it('shows the KPIs with their captions and links carrying the range', async () => {
    renderAt('/dashboard?from=2026-12-01&to=2026-12-17');
    expect(await screen.findByText('26', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Across 7 field teams')).toBeInTheDocument();
    expect(screen.getByText('4 awaiting signatures')).toBeInTheDocument();
    expect(screen.getByText('2 missing serials')).toBeInTheDocument();
    expect(screen.getByText('4,862')).toBeInTheDocument();
    expect(screen.getByText(/2 unavailable/)).toBeInTheDocument();
    // The link's accessible name is its visible content, caption included (no aria-label override).
    expect(screen.getByRole('link', { name: /Jobs in progress.*26.*Across 7 field teams/ })).toHaveAttribute('href', '/jobs?tab=in_progress&from=2026-12-01&to=2026-12-17');
    expect(screen.getByRole('link', { name: /Action needed.*4.*2 missing serials/ })).toHaveAttribute('href', '/jobs?actionNeeded=true&from=2026-12-01&to=2026-12-17');
    const stcs = screen.getByRole('link', { name: /Estimated STCs/ });
    expect(stcs).toHaveAccessibleDescription('Indicative estimate only. Not a certificate entitlement.');
    expect(stcs).not.toHaveAttribute('title');
    expect(last('/dashboard/summary')?.get('from')).toBe('2026-12-01');
    expect(last('/jobs')?.get('sort')).toBe('installationDate:desc');
    expect(last('/jobs')?.get('pageSize')).toBe('5');
    expect(screen.getByText(/Melbourne, VIC/)).toBeInTheDocument();
  });

  it('lists the attention items with their routes and pills', async () => {
    renderAt('/dashboard?from=2026-12-01&to=2026-12-17');
    const list = await screen.findByRole('list', { name: 'Needs attention' }, { timeout: 5000 });
    expect(within(list).getByRole('link', { name: /SL-1048 • Battery serial/ })).toHaveAttribute('href', '/jobs/j-48/requirements');
    expect(within(list).getByText('Resend')).toBeInTheDocument();
    expect(screen.getByText('Showing 2 of 5')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review all' })).toHaveAttribute('href', '/review-queue');
  });

  it('shows the empty attention state', async () => {
    state.attention = { items: [], total: 0 };
    renderAt('/dashboard');
    expect(await screen.findByText('Nothing needs attention', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('shows recent installations with an unavailable estimate as a dash', async () => {
    renderAt('/dashboard?from=2026-12-01&to=2026-12-17');
    const table = await screen.findByRole('table', { name: 'Recent installations' }, { timeout: 5000 });
    expect(await within(table).findByText('Amelia Park', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(within(table).getByTitle('Estimate unavailable')).toBeInTheDocument();
    expect(within(table).getByText('PVB • 11 kW')).toBeInTheDocument();
  });

  it('replaces the chart with the first-job prompt when the company has no jobs', async () => {
    state.visibleJobs = 0;
    renderAt('/dashboard');
    expect(await screen.findByText('No jobs yet', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('hides New job without jobs.create', async () => {
    state.permissions = ['dashboard.read', 'jobs.read'];
    renderAt('/dashboard');
    await screen.findByText('Across 7 field teams', {}, { timeout: 5000 });
    await waitFor(() => expect(screen.queryByRole('link', { name: 'New job' })).not.toBeInTheDocument());
  });
});

describe('dashboard helpers', () => {
  it('computes the presets', () => {
    expect(presetRange('month_to_date', '2026-12-17')).toEqual({ from: '2026-12-01', to: '2026-12-17' });
    expect(presetRange('this_week', '2026-12-17')).toEqual({ from: '2026-12-14', to: '2026-12-17' });
    expect(presetRange('last_month', '2026-01-10')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(presetRange('last_30_days', '2026-12-17')).toEqual({ from: '2026-11-18', to: '2026-12-17' });
    expect(presetOf({ from: '2026-12-01', to: '2026-12-17' }, '2026-12-17', DASHBOARD_PRESETS)).toBe('month_to_date');
    expect(presetOf({ from: '2026-12-02', to: '2026-12-17' }, '2026-12-17', DASHBOARD_PRESETS)).toBe('custom');
  });

  it('validates custom ranges with the spec copy', () => {
    expect(rangeError({ from: '2026-12-17', to: '2026-12-01' })).toBe('End date must be on or after the start date.');
    expect(rangeError({ from: '2025-01-01', to: '2026-12-17' })).toBe('Choose a range of up to 12 months.');
    expect(rangeError({ from: '2026-01-01', to: '2026-12-17' })).toBeNull();
  });

  it('writes the captions and the chart summary', () => {
    expect(kpiCaptions({ ...summary(), inProgress: { count: 1, fieldTeams: 1 }, readyForReview: { count: 0, awaitingSignatures: 0 }, actionNeeded: { count: 0, topCategory: null } })).toEqual({
      inProgress: 'Across 1 field team',
      review: 'No signatures outstanding',
      action: 'No open blockers',
    });
    expect(chartSummary({ from: '2026-12-01', to: '2026-12-17' }, { date: '2026-12-16', count: 87 })).toBe('Jobs created per day, 01 to 17 Dec 2026, highest 87 on 16 Dec');
  });
});
