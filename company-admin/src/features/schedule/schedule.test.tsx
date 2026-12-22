import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScheduleResponse } from './api';
import schedule from './index';

vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => action(),
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const state = { permissions: ['schedule.read', 'jobs.create', 'team.invite'], response: null as ScheduleResponse | null };
const queries: URLSearchParams[] = [];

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

const cell = (slotIndex: number, over: Partial<ScheduleResponse['rows'][number]['cells'][number]> = {}) => ({
  slotIndex,
  date: '2026-12-17',
  state: 'available' as const,
  entries: [],
  bookedMinutes: 0,
  note: null,
  ...over,
});

function day(): ScheduleResponse {
  return {
    view: 'day',
    date: '2026-12-17',
    today: '2026-12-17',
    timezone: 'Australia/Melbourne',
    businessHoursSet: true,
    slots: [
      { start: '08:00', end: '10:00' },
      { start: '10:00', end: '12:00' },
    ],
    days: [],
    rows: [
      {
        memberId: 'm-leo',
        name: 'Leo Chen',
        role: 'installer',
        roleLabel: 'Installer',
        cells: [
          cell(0, { state: 'booked', entries: [{ jobId: 'j-1', jobNumber: 'SL-1048', label: 'SL-1048 • Arrival', tone: 'b' }], bookedMinutes: 120 }),
          cell(1, { state: 'booked', entries: [{ jobId: 'j-1', jobNumber: 'SL-1048', label: 'Module check', tone: 'r' }], bookedMinutes: 120 }),
        ],
      },
      { memberId: 'm-maya', name: 'Maya Ross', role: 'installer', roleLabel: 'Installer', cells: [cell(0, { state: 'leave', note: 'Annual leave' }), cell(1, { state: 'leave' })] },
    ],
    roleOptions: [{ value: 'installer', label: 'Installers', count: 2 }],
    memberOptions: [
      { memberId: 'm-leo', name: 'Leo Chen', roleLabel: 'Installer' },
      { memberId: 'm-maya', name: 'Maya Ross', roleLabel: 'Installer' },
    ],
    hasCrew: true,
  };
}

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/schedule') {
    queries.push(url.searchParams);
    const base = state.response ?? day();
    if (url.searchParams.get('view') === 'week') {
      return json({
        ...base,
        view: 'week',
        slots: [],
        days: [{ date: '2026-12-14', label: 'Mon 14', isToday: false }],
        rows: [{ ...base.rows[0]!, cells: [cell(0, { date: '2026-12-14', state: 'booked', entries: [{ jobId: 'j-1', jobNumber: 'SL-1048', label: 'SL-1048', tone: 'b' }], bookedMinutes: 480 })] }],
      });
    }
    return json({ ...base, date: url.searchParams.get('date') ?? base.date });
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...schedule.routes, { path: '*', element: <p>Elsewhere</p> }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

beforeEach(() => {
  queries.length = 0;
  state.response = null;
  state.permissions = ['schedule.read', 'jobs.create', 'team.invite'];
});

describe('C31 crew schedule', () => {
  it('registers the nav entry and route', () => {
    expect(schedule.nav?.[0]).toMatchObject({ to: '/schedule', permission: 'schedule.read' });
    expect(schedule.routes[0]).toMatchObject({ path: '/schedule', handle: { title: 'Crew schedule', permission: 'schedule.read' } });
  });

  it('shows the day grid with booked pills, leave and the dispatch check', async () => {
    renderAt('/schedule');
    const table = await screen.findByRole('table', { name: 'Today’s assignments' });
    expect(within(table).getByRole('columnheader', { name: '08:00–10:00' })).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: /SL-1048 • Arrival/ })).toHaveAttribute('href', '/jobs/j-1/team');
    expect(within(table).getByText('Module check')).toBeInTheDocument();
    expect(within(table).getAllByText('Leave').length).toBe(2);
    expect(within(table).getByText('Annual leave')).toBeInTheDocument();
    expect(screen.getByText('Dispatch check')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /New job/ })).toHaveAttribute('href', '/jobs/new');
  });

  it('moves between days, filters by role and switches to the week', async () => {
    const router = renderAt('/schedule?date=2026-12-17');
    await screen.findByRole('table', { name: 'Today’s assignments' });
    await userEvent.click(screen.getByRole('button', { name: 'Next day' }));
    await waitFor(() => expect(router.state.location.search).toContain('date=2026-12-18'));
    expect(await screen.findByRole('table', { name: 'Assignments for 18 Dec 2026' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'People' }), 'role:installer');
    await waitFor(() => expect(queries.at(-1)?.get('roles')).toBe('installer'));
    await userEvent.click(screen.getByRole('tab', { name: 'Week' }));
    expect(await screen.findByText('8 h booked')).toBeInTheDocument();
    expect(queries.at(-1)?.get('view')).toBe('week');
  });

  it('shows the empty state and the missing business hours alert', async () => {
    state.response = { ...day(), rows: [], hasCrew: false };
    renderAt('/schedule');
    expect(await screen.findByText('No field team members yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Invite team member' })).toHaveAttribute('href', '/team/invite');
  });

  it('asks for business hours when they are not set', async () => {
    state.response = { ...day(), businessHoursSet: false, slots: [], rows: day().rows.map((r) => ({ ...r, cells: [] })) };
    renderAt('/schedule');
    expect(await screen.findByText('Business hours not set')).toBeInTheDocument();
  });
});
