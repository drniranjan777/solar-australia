import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StcRuleControls, StcRuleVersionDetail, StcRuleVersionPage } from './api';
import stcRules from './index';
import { BATTERY_METHOD, batteryDetail } from './testData';

// ---- test doubles: the real api-client against a fake fetch; web-auth step-up runs the action directly.

const stepUpCalls: string[] = [];
vi.mock('@solara/web-auth', () => ({
  useStepUp: () => async <T,>(action: () => Promise<T>) => {
    stepUpCalls.push('step-up');
    return action();
  },
  isStepUpCancelled: () => false,
}));

interface Call {
  method: string;
  path: string;
  body: unknown;
  headers: Headers;
}

const api = {
  permissions: [] as string[],
  versions: null as StcRuleVersionPage | null,
  details: new Map<string, StcRuleVersionDetail>(),
  calls: [] as Call[],
  patchResponse: null as ((body: Record<string, unknown>) => Response) | null,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const controls: StcRuleControls = {
  requiredReviewers: 2,
  missingRuleBehaviour: 'block_estimate',
  engineVersion: 'stc-engine/1.0.0',
  illustrativeAllowed: true,
  environment: 'staging',
  methods: [BATTERY_METHOD],
  roundingModes: [
    { value: 'floor', label: 'Round down to whole STCs' },
    { value: 'half_up', label: 'Round to nearest (half up)' },
  ],
  revisionReasons: [
    { value: 'date_change', label: 'Date change' },
    { value: 'other', label: 'Other' },
  ],
  regions: [
    { value: 'AU', label: 'Australia' },
    { value: 'VIC', label: 'VIC' },
  ],
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  api.calls.push({ method: request.method, path, body, headers: request.headers });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') {
    return json({
      user: { id: 'u2', email: 'morgan@example.test', firstName: 'Morgan', lastName: 'Lee', initials: 'ML', mobile: null, mfaEnabled: true },
      surface: 'platform',
      company: null,
      membership: null,
      platformRole: { code: 'platform_compliance', name: 'Compliance' },
      permissions: api.permissions.map((code) => ({ code, scope: 'platform' })),
      companies: [],
      session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
      environment: 'staging',
      timezone: 'Australia/Melbourne',
    });
  }
  if (path === '/platform/stc-rules/versions' && request.method === 'GET') return json(api.versions);
  if (path === '/platform/stc-rules/controls') return json(controls);
  if (path === '/platform/stc-rules/reference-sources') {
    return json({ items: [{ id: 'src-1', name: 'Test reference', url: null, notes: null, active: true, versionCount: 2, rowVersion: 1, createdAt: '2026-01-01T00:00:00Z' }] });
  }
  const match = /^\/platform\/stc-rules\/versions\/([^/]+)(\/.*)?$/.exec(path);
  if (match) {
    const detail = api.details.get(match[1]);
    if (!detail) return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Rule version not found.', requestId: 'r' }, 404);
    if (!match[2] && request.method === 'GET') return json(detail);
    if (!match[2] && request.method === 'PATCH') return api.patchResponse ? api.patchResponse(body) : json({ ...detail, rowVersion: detail.rowVersion + 1 });
    if (match[2] === '/approvals') return json({ ...detail, status: 'published', approvalsRecorded: 2 });
    if (match[2] === '/fixtures') return json({ items: [] });
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'r' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([{ path: '/', children: stcRules.routes }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (children: ReactNode) => createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, children)));
  render(wrap(createElement(RouterProvider, { router })));
  return router;
}

function page(items: StcRuleVersionDetail[], extra: Partial<StcRuleVersionPage> = {}): StcRuleVersionPage {
  return { items, page: 1, pageSize: 100, total: items.length, notConfigured: [], illustrativeOnly: [], ...extra };
}

beforeEach(() => {
  api.permissions = ['platform.rules.read', 'platform.rules.manage', 'platform.rules.publish'];
  api.details = new Map();
  api.calls = [];
  api.patchResponse = null;
  stepUpCalls.length = 0;
});

describe('S07 STC calculation rules', () => {
  it('registers the nav entry and both routes behind platform.rules.read', () => {
    expect(stcRules.nav).toEqual([expect.objectContaining({ label: 'STC rules', to: '/stc-rules', permission: 'platform.rules.read', group: 'Overview', order: 50 })]);
    expect(stcRules.routes.map((r) => r.path)).toEqual(['/stc-rules', '/stc-rules/:ruleVersionId']);
  });

  it('shows the empty Rule library with Pending rows and "No verified rule"', async () => {
    api.versions = page([], { notConfigured: ['pv', 'battery'] });
    renderAt('/stc-rules');
    expect(await screen.findByRole('heading', { name: 'STC calculation rules' })).toBeInTheDocument();
    const library = await screen.findByRole('region', { name: 'Rule library' });
    expect(within(library).getAllByText('Not configured')).toHaveLength(2);
    expect(within(library).getAllByText('Pending')).toHaveLength(2);
    expect(screen.getAllByText('No verified rule').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Create draft' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review history' })).toHaveAttribute('href', '/activity?module=stc_rules');
  });

  it('edits a draft generically from the method schema and saves the PATCH body', async () => {
    const draft = batteryDetail();
    api.versions = page([draft]);
    api.details.set(draft.id, draft);
    renderAt('/stc-rules');
    expect(await screen.findByText('Publication locked')).toBeInTheDocument();
    expect(screen.getByText('Confirm the rounding against the reference.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review history' })).toHaveAttribute('href', `/activity?module=stc_rules&entityId=${draft.id}`);

    const save = screen.getByRole('button', { name: 'Save draft' });
    expect(save).toBeDisabled();
    const user = userEvent.setup();
    const share = screen.getByRole('textbox', { name: 'Capacity bands row 2 Factor share' });
    await user.clear(share);
    await user.type(share, '0.6');
    expect(await screen.findByText('Unsaved changes')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Rounding confirmed against the reference/ }));
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(api.calls.some((c) => c.method === 'PATCH')).toBe(true));
    const patch = api.calls.find((c) => c.method === 'PATCH')!;
    expect(patch.path).toBe(`/platform/stc-rules/versions/${draft.id}`);
    expect(patch.body).toMatchObject({
      rowVersion: 3,
      roundingConfirmed: true,
      regions: [],
      parameters: {
        capacityBands: [
          { ordinal: 1, lowerKwh: '0', upperKwh: '10', factorShare: '1.0000', lowerInclusive: true },
          { ordinal: 2, lowerKwh: '10', upperKwh: '20', factorShare: '0.6', lowerInclusive: false },
        ],
      },
    });
  });

  it('blocks saving a draft with format problems and shows them on the cells', async () => {
    const draft = batteryDetail();
    api.versions = page([draft]);
    api.details.set(draft.id, draft);
    renderAt(`/stc-rules/${draft.id}`);
    const user = userEvent.setup();
    const upper = await screen.findByRole('textbox', { name: 'Capacity bands row 1 Upper (kWh)' });
    await user.clear(upper);
    await user.type(upper, 'ten');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Enter a number, e.g. 14 or 0.6')).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('shows the stale alert when someone else saved first', async () => {
    const draft = batteryDetail();
    api.versions = page([draft]);
    api.details.set(draft.id, draft);
    api.patchResponse = () => json({ statusCode: 409, code: 'STALE_VERSION', message: 'This rule version was changed by someone else.', requestId: 'r' }, 409);
    renderAt(`/stc-rules/${draft.id}`);
    const user = userEvent.setup();
    const share = await screen.findByRole('textbox', { name: 'Capacity bands row 1 Factor share' });
    await user.clear(share);
    await user.type(share, '0.9');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('button', { name: /Reload/ })).toBeInTheDocument();
  });

  it('lets a reviewer approve an in-review version through step-up with an Idempotency-Key', async () => {
    const inReview = batteryDetail({
      status: 'in_review',
      submissionNo: 1,
      approvalsRecorded: 1,
      lockReasons: [],
      actions: { ...batteryDetail().actions, canEdit: false, canDelete: false, canApprove: true, canReturn: true },
    });
    api.versions = page([inReview]);
    api.details.set(inReview.id, inReview);
    renderAt(`/stc-rules/${inReview.id}`);
    expect(await screen.findByText('Awaiting review')).toBeInTheDocument();
    expect(screen.getByText(/1 of 2 approvals recorded/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog', { name: /Approve Battery v2/ });
    expect(within(dialog).getByText(/final approval/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.calls.some((c) => c.path.endsWith('/approvals'))).toBe(true));
    const call = api.calls.find((c) => c.path.endsWith('/approvals'))!;
    expect(call.body).toEqual({ decision: 'approve' });
    expect(call.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(stepUpCalls).toEqual(['step-up']);
  });

  it('tells the author why they cannot approve', async () => {
    const own = batteryDetail({
      status: 'in_review',
      submissionNo: 1,
      lockReasons: [],
      actions: { ...batteryDetail().actions, canEdit: false, canDelete: false, approveBlockedReason: 'You authored this version. Another reviewer must approve it.' },
    });
    api.versions = page([own]);
    api.details.set(own.id, own);
    renderAt(`/stc-rules/${own.id}`);
    expect(await screen.findByText('You authored this version. Another reviewer must approve it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('renders a published illustrative version read-only with band labels and the illustrative label', async () => {
    const published = batteryDetail({
      id: 'v-bat-1',
      versionNo: 1,
      status: 'published',
      isIllustrative: true,
      roundingConfirmed: true,
      lockReasons: [],
      actions: { ...batteryDetail().actions, canEdit: false, canDelete: false, canSubmit: false, canRetire: true },
    });
    api.versions = page([published], { notConfigured: ['pv', 'battery'], illustrativeOnly: ['battery'] });
    api.details.set(published.id, published);
    renderAt(`/stc-rules/${published.id}`);
    expect(await screen.findByText('Version 1 is active')).toBeInTheDocument();
    expect(screen.getByText('0 to 10 kWh')).toBeInTheDocument();
    expect(screen.getByText('Above 10 to 20 kWh')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('Illustrative values')).toBeInTheDocument();
    expect(screen.getAllByText('Illustrative').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create new version' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retire' })).toBeInTheDocument();
  });

  it('shows the not-found state for an unknown version', async () => {
    api.versions = page([]);
    renderAt('/stc-rules/00000000-0000-0000-0000-000000000000');
    expect(await screen.findByRole('link', { name: 'Back to STC rules' })).toBeInTheDocument();
  });
});
