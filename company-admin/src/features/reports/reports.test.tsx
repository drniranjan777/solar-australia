import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it } from 'vitest';
import reports from './index';
import type { InstallationPage, OperationsReport } from './api';
import { formatBaseline, pilotCurrent } from './ReportsPage';

interface Call {
  path: string;
  query: URLSearchParams;
}

const calls: Call[] = [];
const state = { permissions: ['operations.read', 'operations.export', 'reports.download'] as string[], noSubmissions: false };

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

const report = (): OperationsReport => ({
  range,
  kpis: {
    firstPass: state.noSubmissions ? { rate: null, approved: 0, submissions: 0 } : { rate: 0.88, approved: 44, submissions: 50 },
    returnedJobs: state.noSubmissions ? { count: 0, topReason: null, topReasonCount: 0 } : { count: 6, topReason: 'serial', topReasonCount: 3 },
    medianExportDays: state.noSubmissions ? null : 2.4,
    exportedJobs: 40,
    totalStcs: 4862,
    unavailableEstimates: 2,
    jobs: 84,
  },
  jobsCreated: [
    { date: '2026-12-01', count: 3 },
    { date: '2026-12-02', count: 5 },
  ],
  returnReasons: [
    { reason: 'serial', count: state.noSubmissions ? 0 : 3 },
    { reason: 'gps', count: state.noSubmissions ? 0 : 1 },
    { reason: 'photo', count: 0 },
    { reason: 'document', count: 0 },
    { reason: 'signature', count: 0 },
    { reason: 'other', count: 0 },
  ],
  crew: state.noSubmissions ? [] : [{ leadInstallerId: 'm-leo', name: 'Leo Chen', submitted: 20, firstPass: 18, returned: 2, medianDays: 2.2 }],
  pilotMeasures: {
    incompleteSerialSets: { jobs: 3, submittedJobs: 50, perJob: 0.06 },
    uploadRetries: { retries: 12, uploadsWithRetries: 9, uploads: 640 },
    medianAssignmentToExportHours: 57.6,
    baselines: [{ measure: 'first_pass_approval_rate', label: 'First-pass approval rate', dimension: null, value: '62.5000', unit: 'percent', periodStart: '2026-06-01', periodEnd: '2026-06-30' }],
  },
});

const installations = (): InstallationPage => ({
  items: [
    {
      jobId: 'j-48',
      jobNumber: 'SL-1048',
      customerName: 'Alex Morgan',
      suburb: 'Doncaster',
      state: 'VIC',
      jobType: 'PVB',
      dcKw: '11.000',
      batteryUsableKwh: '13.500',
      indicativeStcs: 219,
      estimateStatus: 'current',
      status: 'in_review',
      installationDate: '2026-12-16',
    },
    {
      jobId: 'j-47',
      jobNumber: 'SL-1047',
      customerName: 'Jamie Taylor',
      suburb: 'Geelong',
      state: 'VIC',
      jobType: 'PV',
      dcKw: '6.600',
      batteryUsableKwh: null,
      indicativeStcs: null,
      estimateStatus: 'unavailable',
      status: 'approved',
      installationDate: '2026-12-15',
    },
  ],
  page: 1,
  pageSize: 20,
  total: 2,
  range,
});

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  calls.push({ path, query: url.searchParams });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/reports/operations') return json(report());
  if (path === '/reports/installations') return json(installations());
  if (path.endsWith('/export')) return new Response('a,b\n', { status: 200, headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="operations_2026-12-01_2026-12-17.csv"' } });
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...reports.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  calls.length = 0;
  state.permissions = ['operations.read', 'operations.export', 'reports.download'];
  state.noSubmissions = false;
  if (!URL.createObjectURL) Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
});

describe('C27 Operations reports', () => {
  it('registers /reports for operations.read or reports.download', () => {
    expect(reports.routes[0]).toMatchObject({ path: '/reports', handle: { title: 'Operations reports', permission: ['operations.read', 'reports.download'] } });
  });

  it('shows the KPIs, crew breakdown and pilot measures beside the baselines', async () => {
    renderAt('/reports?from=2026-12-01&to=2026-12-17');
    expect((await screen.findAllByText('88%', {}, { timeout: 5000 })).length).toBe(2);
    expect(screen.getAllByText('44 of 50 submissions').length).toBe(2);
    expect(screen.getByText('3 serial issues')).toBeInTheDocument();
    expect(screen.getByText('2.4 days')).toBeInTheDocument();
    expect(screen.getByText(/\+2 unavailable/)).toBeInTheDocument();
    const crew = screen.getByRole('table', { name: 'Crew breakdown' });
    expect(within(crew).getByText('Leo Chen')).toBeInTheDocument();
    expect(within(crew).getByText('2.2 days')).toBeInTheDocument();
    const pilot = screen.getByRole('table', { name: 'Pilot measures and baselines' });
    expect(within(pilot).getByText('62.5%')).toBeInTheDocument();
    expect(within(pilot).getByText('0.06 per job')).toBeInTheDocument();
    expect(within(pilot).getByText('9 of 640 uploads retried')).toBeInTheDocument();
    expect(within(pilot).getAllByText('Not configured').length).toBe(4);
    expect(calls.find((c) => c.path === '/reports/operations')?.query.get('from')).toBe('2026-12-01');
  });

  it('lists installations with View links to the job report', async () => {
    renderAt('/reports?from=2026-12-01&to=2026-12-17');
    const table = await screen.findByRole('table', { name: 'Installation reports' }, { timeout: 5000 });
    expect(await within(table).findByText('Alex Morgan', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(within(table).getByText('Doncaster, VIC')).toBeInTheDocument();
    expect(within(table).getByText('Unavailable')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'View SL-1048' })).toHaveAttribute('href', '/jobs/j-48/report');
  });

  it('exports the operations CSV for the range', async () => {
    renderAt('/reports?from=2026-12-01&to=2026-12-17');
    await screen.findAllByText('44 of 50 submissions', {}, { timeout: 5000 });
    const [headerExport] = screen.getAllByRole('button', { name: 'Export CSV' });
    await userEvent.click(headerExport!);
    await waitFor(() => expect(calls.some((c) => c.path === '/reports/operations/export')).toBe(true));
    expect(calls.find((c) => c.path === '/reports/operations/export')?.query.get('to')).toBe('2026-12-17');
  });

  it('shows the empty-period states', async () => {
    state.noSubmissions = true;
    renderAt('/reports?from=2026-12-01&to=2026-12-17');
    expect(await screen.findByText('No submissions in this period', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getAllByText('No returns in this period').length).toBeGreaterThan(0);
  });

  it('shows only the installation list to a reports.download reader, without export', async () => {
    state.permissions = ['reports.download'];
    renderAt('/reports');
    expect(await screen.findByRole('table', { name: 'Installation reports' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText('First-pass approval')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.path === '/reports/operations')).toBe(false);
  });
});

describe('report helpers', () => {
  it('formats baselines in their units', () => {
    expect(formatBaseline({ value: '62.5000', unit: 'percent' })).toBe('62.5%');
    expect(formatBaseline({ value: '57.6', unit: 'hours' })).toBe('57.6 hours');
    expect(formatBaseline({ value: '12', unit: 'count' })).toBe('12');
  });

  it('derives the current pilot values', () => {
    const current = pilotCurrent(report());
    expect(current.first_pass_approval_rate.value).toBe('88%');
    expect(current.returns_by_reason).toEqual({ value: '4', detail: 'Across 6 jobs' });
    expect(current.median_assignment_to_export_hours.value).toBe('57.6 hours');
  });
});
