import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IssueDetail, IssueFormOptions, IssuesPage, JobIssueList, JobReadiness, ReviewQueuePage, SerialVerification } from './api';
import { fromZonedInput, toZonedInput } from './labels';
import review from './index';

vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => action(),
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../jobs/workspace/WorkspaceLayout', () => ({ default: () => <Outlet /> }));

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any;
  headers: Headers;
}
const calls: Call[] = [];
const state = { permissions: ['jobs.read', 'evidence.review', 'evidence.return', 'jobs.approve'] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const me = () => ({
  user: { id: 'u-nina', email: 'nina@example.test', firstName: 'Nina', lastName: 'Patel', initials: 'NP', mobile: null, mfaEnabled: true },
  surface: 'company',
  company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active', restricted: false, timezone: 'Australia/Melbourne' },
  membership: { id: 'm-nina', roles: [] },
  platformRole: null,
  permissions: state.permissions.map((code) => ({ code, scope: 'company' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
});

const formOptions = (): IssueFormOptions => ({
  tasks: [
    {
      taskId: 't-1',
      label: 'Battery module serials',
      stageLabel: 'Equipment',
      evidenceType: 'serial_scan',
      status: 'submitted',
      acceptedQuantity: 5,
      requiredQuantity: 6,
      latestAttemptId: 'at-1',
      latestAttemptNo: 1,
      assigneeUserId: 'u-leo',
      stagePassed: false,
      timeSensitive: false,
      slots: [
        { slotId: 's-5', slotNo: 5, label: 'Module 05', state: 'accepted' },
        { slotId: 's-6', slotNo: 6, label: 'Module 06', state: 'received' },
      ],
      contextAssetId: null,
    },
  ],
  assignees: [
    { userId: 'u-leo', name: 'Leo Chen', roleLabel: 'Installer', hasEmail: true, hasVerifiedMobile: false },
    { userId: 'u-maya', name: 'Maya Singh', roleLabel: 'Electrician', hasEmail: true, hasVerifiedMobile: true },
  ],
  reasons: [
    { code: 'missing_serial', label: 'Missing serial' },
    { code: 'blurred', label: 'Blurred photo' },
  ],
  holdReasons: [{ code: 'original_unavailable', label: 'Original unavailable' }],
  defaults: { dueAt: '2099-12-19T06:00:00Z', notifyChannels: ['in_app', 'email'] },
  activity: [{ label: 'Attempt 01 submitted', atLocal: '19 Dec • 11:14', actorName: 'Leo Chen', tone: 'g', pill: 'Synced', kind: 'attempt' }],
  draft: null,
  openIssues: [],
  locked: false,
  lockedReason: null,
  timezone: 'Australia/Melbourne',
  timezoneAbbreviation: 'AEDT',
});

const jobIssues: JobIssueList = {
  items: [
    {
      issueId: 'i-1',
      issueNumber: 'AUD-07',
      jobId: 'j-1',
      jobNumber: 'SL-1048',
      suburb: 'Brighton',
      kind: 'correction',
      taskId: 't-1',
      taskLabel: 'Battery module serials',
      stageLabel: 'Equipment',
      targetLabel: 'Module 06',
      reasonCode: 'missing_serial',
      reasonLabel: 'Missing serial',
      assignee: { userId: 'u-leo', membershipId: 'm-leo', name: 'Leo Chen', roleLabel: 'Installer' },
      dueAt: '2099-12-19T06:00:00Z',
      dueLocal: '19 Dec • 17:00',
      overdue: false,
      status: 'resubmitted',
      displayStatus: 'resubmitted',
      raisedAt: '2026-12-19T00:00:00Z',
      raisedLocal: '19 Dec • 11:00',
      resubmittedAt: '2026-12-19T02:00:00Z',
    },
  ],
  timezone: 'Australia/Melbourne',
};

const detail = (overrides: Partial<IssueDetail> = {}): IssueDetail => ({
  issueId: 'i-1',
  issueNumber: 'AUD-07',
  rowVersion: 3,
  jobId: 'j-1',
  jobNumber: 'SL-1048',
  jobStatus: 'in_review',
  kind: 'correction',
  status: 'resubmitted',
  displayStatus: 'resubmitted',
  statusLabel: 'Resubmitted',
  reasonCode: 'missing_serial',
  reasonLabel: 'Missing serial',
  reasonText: null,
  instructions: 'Scan the serial of module 06.',
  correctionPath: 'recapture',
  round: 1,
  task: { taskId: 't-1', code: 'BAT-02', label: 'Battery module serials', stage: 'equipment', stageLabel: 'Equipment', evidenceType: 'serial_scan', status: 'submitted', acceptedQuantity: 5, requiredQuantity: 6, timeSensitive: false, correctionPolicy: 'recapture' },
  slots: [{ slotId: 's-6', slotNo: 6, label: 'Module 06', state: 'received', requested: true }],
  slotIds: ['s-6'],
  targetLabel: 'Module 06',
  attemptId: 'at-1',
  attemptNo: 1,
  assetId: null,
  serialId: null,
  assignee: { userId: 'u-leo', membershipId: 'm-leo', name: 'Leo Chen', roleLabel: 'Installer' },
  raisedBy: { userId: 'u-nina', name: 'Nina Patel' },
  raisedAt: '2026-12-19T00:00:00Z',
  raisedAtLocal: '19 Dec 2026 • 11:00 AEDT',
  dueAt: '2099-12-19T06:00:00Z',
  dueAtLocal: '19 Dec 2099 • 17:00 AEDT',
  overdue: false,
  notifyChannels: ['in_app', 'email'],
  sentAt: '2026-12-19T00:00:00Z',
  preservedCount: 5,
  failedDeliveries: [],
  resubmission: {
    attemptId: 'at-2',
    attemptNo: 2,
    attemptStatus: 'submitted',
    submittedAt: '2026-12-19T02:00:00Z',
    submittedAtLocal: '19 Dec 2026 • 13:00 AEDT',
    submittedBy: { userId: 'u-leo', name: 'Leo Chen' },
    note: 'Scanned module 06 after removing the cover.',
    reasonText: null,
    changeKind: 'serial_added',
    receivedCount: 6,
    requiredCount: 6,
    items: [
      {
        slotId: 's-6',
        slotLabel: 'Module 06',
        assetId: null,
        assetReference: null,
        assetStatus: null,
        serialId: 'sr-6',
        serialValue: 'BC5-250384761030',
        serialStatus: 'pending_review',
        serialRowVersion: 1,
        labelAssetId: 'a-9',
        capturedAt: '2026-12-19T01:58:00Z',
        capturedAtLocal: '19 Dec 2026 • 12:58 AEDT',
        distanceM: 12.4,
        accuracyM: 5,
        carriedForward: false,
        duplicateCheck: 'clear',
        duplicateJobNumber: null,
      },
    ],
    ownWork: false,
  },
  attempts: [
    { attemptId: 'at-1', attemptNo: 1, kind: 'original', status: 'returned', outcomeLabel: 'incomplete', at: null, atLocal: '11:14', actorLabel: 'Returned by Nina Patel', resultCount: '5 / 6', tone: 'r' },
    { attemptId: 'at-2', attemptNo: 2, kind: 'resubmission', status: 'submitted', outcomeLabel: 'received', at: null, atLocal: '13:00', actorLabel: 'Leo Chen', resultCount: '6 / 6', tone: 'g' },
  ],
  resolution: null,
  resolutionNote: null,
  resolvedBy: null,
  resolvedAt: null,
  resolvedAtLocal: null,
  escalatedFrom: null,
  escalatedTo: null,
  allowedActions: ['accept_resubmission', 'return', 'report_mismatch', 'approve'],
  timezone: 'Australia/Melbourne',
  ...overrides,
});

const serial: SerialVerification = {
  serialId: 'sr-6',
  rowVersion: 1,
  status: 'pending_review',
  model: 'BC-5',
  slotLabel: 'Module 06',
  labelAssetId: 'a-9',
  frameAssetId: 'a-9',
  labelPreviewUrl: 'https://files.example.test/preview/a-8.jpg',
  labelPreviewExpiresAt: '2099-12-19T03:00:00Z',
  decodedValue: 'BC5-250384761030',
  registerValue: 'BC5-250384761030',
  mismatch: false,
  originalCaptureAt: '2026-12-19T01:58:00Z',
  originalCaptureLocal: '19 Dec 2026 • 12:58 AEDT',
  receivedAt: '2026-12-19T02:00:00Z',
  receivedLocal: '19 Dec 2026 • 13:00 AEDT',
  duplicateCheck: 'clear',
  duplicateJobNumber: null,
  captureMethod: 'barcode',
  captureMethodLabel: 'Barcode scan',
  correctionReason: null,
  correctionNote: null,
  capturedBy: { userId: 'u-leo', name: 'Leo Chen' },
  ownWork: false,
};

const readiness: JobReadiness = {
  jobId: 'j-1',
  jobNumber: 'SL-1048',
  jobStatus: 'in_review',
  rowVersion: 12,
  revision: 2,
  approvedRevision: null,
  installerName: 'Leo Chen',
  productVerification: 'passed',
  installationVerification: 'awaiting_decision',
  serialCounts: { pv: { accepted: 0, received: 0, required: 0 }, inverter: { accepted: 1, received: 1, required: 1 }, battery: { accepted: 5, received: 6, required: 6 } },
  pendingEvidenceTasks: 0,
  gpsExceptions: 0,
  signatures: { signed: 2, required: 2 },
  certificates: 'not_required',
  holds: 0,
  otherIssues: 1,
  estimateStatus: 'current',
  estimateExampleOnly: false,
  openItems: [{ code: 'issue', label: 'Open correction', count: 1 }],
  openItemCount: 1,
  overall: 'blocked',
};

const queuePage: ReviewQueuePage = {
  items: [
    {
      itemId: 'q-1',
      itemType: 'resubmission',
      jobId: 'j-1',
      jobNumber: 'SL-1048',
      suburb: 'Brighton',
      subject: 'Module 06 received',
      blocking: true,
      waitingSince: '2026-12-19T02:00:00Z',
      waitingLocal: '19 Dec • 13:00',
      sourceType: 'review_issue',
      sourceId: 'i-1',
      issueId: 'i-1',
      assetId: null,
      documentId: null,
      target: '/jobs/j-1/audit/i-1/review',
      reviewer: null,
      installationDate: '2026-12-18',
      accuracyM: null,
      distanceM: null,
      radiusM: null,
      accuracyLimitM: null,
      locationStatus: null,
      hasPosition: null,
    },
  ],
  page: 1,
  pageSize: 50,
  total: 1,
  reviewers: [{ membershipId: 'm-nina', name: 'Nina Patel' }],
  timezone: 'Australia/Melbourne',
};

const issuesPage = (): IssuesPage => ({ items: jobIssues.items, page: 1, pageSize: 25, total: 1, counts: { open: 2, resubmitted: 1, compliance_hold: 0, overdue: 0, closed: 4 }, reasons: [{ code: 'missing_serial', label: 'Missing serial' }], assignees: [{ membershipId: 'm-leo', name: 'Leo Chen' }], timezone: 'Australia/Melbourne' });

let currentDetail = detail();
let formNow: () => IssueFormOptions = () => formOptions();
let approveResponse: Response | null = null;
let readinessNow: JobReadiness = readiness;
let queueNow: ReviewQueuePage = queuePage;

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
  if (path === '/jobs/j-1/issues/form-options') return json(formNow());
  if (path === '/jobs/j-1/evidence/a-ctx/file') return json({ url: 'https://files.example.test/preview/a-ctx.jpg', expiresAt: '2099-12-19T03:00:00Z' });
  if (path === '/jobs/j-1/issues' && m === 'GET') return json(jobIssues);
  if (path === '/jobs/j-1/issues' && m === 'POST') {
    if (body.instructions?.includes('duplicate')) return json({ statusCode: 409, code: 'ISSUE_EXISTS', message: 'AUD-07 already covers this item.', details: { issueId: 'i-1', issueNumber: 'AUD-07' }, requestId: 'r' }, 409);
    return json({ issueId: 'i-2', issueNumber: 'AUD-08', status: body.send === false ? 'draft' : 'open', displayStatus: body.send === false ? 'draft' : 'waiting_for_assignee', rowVersion: 1, jobStatus: 'correction' }, 201);
  }
  if (path === '/jobs/j-1/issues/i-1' && m === 'GET') return json(currentDetail);
  if (path === '/jobs/j-1/issues/i-2' && m === 'GET') return json(detail({ issueId: 'i-2', issueNumber: 'AUD-08', status: 'open', displayStatus: 'waiting_for_assignee', resubmission: null, allowedActions: ['cancel', 'retry_notification'] }));
  if (path === '/jobs/j-1/issues/i-1/decisions' && m === 'POST') {
    currentDetail = detail({ status: body.action === 'cancel' ? 'cancelled' : 'resolved', displayStatus: body.action === 'cancel' ? 'cancelled' : 'closed', allowedActions: [] });
    return json({ issueId: 'i-1', status: currentDetail.status, displayStatus: currentDetail.displayStatus, round: 1, rowVersion: 4, jobStatus: 'in_review' });
  }
  if (path === '/jobs/j-1/issues/i-1/notifications/retry' && m === 'POST') return json({ retried: 1, channels: ['email'] });
  if (path === '/jobs/j-1/issues/i-1/field-preview') {
    return json({ title: 'Correction request', statusLabel: 'Action required', jobNumber: 'SL-1048', targetLabel: 'Module 06', requestedLine: 'Requested by Nina Patel at 11:00 AEDT', instructions: 'Scan the serial of module 06.', assigneeName: 'Leo Chen', dueLabel: 'Due today', dueTime: '17:00 AEDT', countLabel: 'Accepted serials', acceptedCount: 5, requiredCount: 6, attemptLabel: '01' });
  }
  if (path === '/jobs/j-1/serials/sr-6/verification') return json(serial);
  if (path === '/jobs/j-1/readiness') return json(readinessNow);
  if (path === '/jobs/j-1/reviews' && m === 'POST') return approveResponse ?? json({ status: 'approved', approvedRevision: 2, jobNumber: 'SL-1048', rowVersion: 14, resolvedIssueId: 'i-1' });
  if (path === '/review-queue') return json(queueNow);
  if (path === '/issues') return json(issuesPage());
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...review.routes, { path: '/jobs/:jobId', element: <p>Job overview</p> }, { path: '*', element: <p>Elsewhere</p> }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}
const last = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  currentDetail = detail();
  formNow = () => formOptions();
  approveResponse = null;
  readinessNow = readiness;
  queueNow = queuePage;
  state.permissions = ['jobs.read', 'evidence.review', 'evidence.return', 'jobs.approve'];
});

describe('company time zone helpers', () => {
  it('round-trips a Melbourne wall time through daylight saving', () => {
    expect(toZonedInput('2026-12-19T03:30:00Z', 'Australia/Melbourne')).toBe('2026-12-19T14:30');
    expect(fromZonedInput('2026-12-19T14:30', 'Australia/Melbourne')).toBe('2026-12-19T03:30:00.000Z');
    expect(fromZonedInput('2026-07-01T09:00', 'Australia/Melbourne')).toBe('2026-06-30T23:00:00.000Z');
    expect(fromZonedInput('', 'Australia/Melbourne')).toBeNull();
  });
});

describe('C15 Audit tab', () => {
  it('sends a correction for the chosen item with the assignee, due time and channels', async () => {
    const user = userEvent.setup();
    const router = renderAt('/jobs/j-1/audit?taskId=t-1&slots=s-6');
    expect(await screen.findByRole('heading', { name: 'Request a correction' })).toBeInTheDocument();
    expect(await screen.findByRole('checkbox', { name: /Module 05/ })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Module 06/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /SMS/ })).toBeDisabled();
    await user.selectOptions(screen.getByRole('combobox', { name: /Reason/ }), 'missing_serial');
    await user.type(screen.getByRole('textbox', { name: /Instructions/ }), 'Scan the serial of module 06.');
    await user.click(screen.getByRole('button', { name: 'Flag for correction' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1/audit/i-2'));
    const call = last('POST', '/jobs/j-1/issues')!;
    expect(call.body).toMatchObject({ taskId: 't-1', attemptId: 'at-1', slots: ['s-6'], reasonCode: 'missing_serial', instructions: 'Scan the serial of module 06.', assigneeUserId: 'u-leo', dueAt: '2099-12-19T06:00:00.000Z', notifyChannels: ['in_app', 'email'], send: true });
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('names the scope, protects stage evidence, shows the task photo and cancels back to requirements', async () => {
    formNow = () => ({ ...formOptions(), tasks: formOptions().tasks.map((t) => ({ ...t, contextAssetId: 'a-ctx' })) });
    renderAt('/jobs/j-1/audit?taskId=t-1&slots=06');
    expect(await screen.findByText('Battery module serials • 5 of 6')).toBeInTheDocument();
    expect(screen.getByText('Preserve the 1 accepted record. Only Module 06 requires action.')).toBeInTheDocument();
    expect(screen.getByText('Stage evidence is protected')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/jobs/j-1/requirements');
    expect(screen.getByLabelText(/Due date/)).toHaveValue('19/12/2099');
    expect(screen.getByLabelText(/Due time \(AEDT\)/)).toHaveValue('17:00');
    expect(await screen.findByRole('img', { name: 'Latest evidence for Battery module serials' })).toHaveAttribute('src', 'https://files.example.test/preview/a-ctx.jpg');
  });

  it('shows “No open gaps” instead of the form when every item is received', async () => {
    formNow = () => ({ ...formOptions(), tasks: formOptions().tasks.map((t) => ({ ...t, acceptedQuantity: 6, requiredQuantity: 6 })) });
    renderAt('/jobs/j-1/audit');
    expect(await screen.findByText('No open gaps')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Flag for correction' })).not.toBeInTheDocument();
  });

  it('autosaves the unsent request as a draft every 10 seconds while edited', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderAt('/jobs/j-1/audit?taskId=t-1&slots=s-6');
      await user.selectOptions(await screen.findByRole('combobox', { name: /Reason/ }), 'missing_serial');
      await user.type(screen.getByRole('textbox', { name: /Instructions/ }), 'Scan the serial of module 06.');
      expect(last('POST', '/jobs/j-1/issues')).toBeUndefined();
      await vi.advanceTimersByTimeAsync(10_500);
      await waitFor(() => expect(last('POST', '/jobs/j-1/issues')).toBeDefined());
      expect(last('POST', '/jobs/j-1/issues')!.body).toMatchObject({ taskId: 't-1', slots: ['s-6'], reasonCode: 'missing_serial', instructions: 'Scan the serial of module 06.', send: false });
      expect(await screen.findByText(/Draft saved at/)).toBeInTheDocument();
      // The edits survive the save.
      expect(screen.getByRole('textbox', { name: /Instructions/ })).toHaveValue('Scan the serial of module 06.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows validation errors before sending and the conflict with an open issue', async () => {
    const user = userEvent.setup();
    renderAt('/jobs/j-1/audit?taskId=t-1');
    await user.click(await screen.findByRole('button', { name: 'Flag for correction' }));
    expect(await screen.findByText('Choose a reason.', { selector: '.field-error' })).toBeInTheDocument();
    expect(last('POST', '/jobs/j-1/issues')).toBeUndefined();
    await user.selectOptions(screen.getByRole('combobox', { name: /Reason/ }), 'blurred');
    await user.type(screen.getByRole('textbox', { name: /Instructions/ }), 'This is a duplicate request.');
    await user.click(screen.getByRole('button', { name: 'Flag for correction' }));
    expect(await screen.findByText('AUD-07 already covers this item.')).toBeInTheDocument();
  });

  it('escalates to compliance with the hold reasons', async () => {
    const user = userEvent.setup();
    renderAt('/jobs/j-1/audit?taskId=t-1&mode=escalate');
    expect(await screen.findByRole('heading', { name: 'Escalate to compliance' })).toBeInTheDocument();
    await screen.findByRole('combobox', { name: /Reason/ });
    expect(screen.queryByRole('combobox', { name: /Assign to/ })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: /Reason/ }), 'original_unavailable');
    await user.type(screen.getByRole('textbox', { name: /What happened/ }), 'The phone was reset before upload.');
    await user.click(screen.getByRole('button', { name: 'Escalate to compliance' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/issues')).toBeDefined());
    expect(last('POST', '/jobs/j-1/issues')!.body).toEqual({ kind: 'compliance_hold', taskId: 't-1', slots: [], reasonCode: 'original_unavailable', details: 'The phone was reset before upload.' });
  });

  it('lists the job issues with their status and opens the mobile preview', async () => {
    const user = userEvent.setup();
    renderAt('/jobs/j-1/audit');
    const list = await screen.findByRole('list', { name: 'Job issues' });
    expect(within(list).getByRole('link', { name: 'AUD-07' })).toHaveAttribute('href', '/jobs/j-1/audit/i-1');
    expect(within(list).getByText('Resubmitted')).toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: 'View mobile request' }));
    expect(await screen.findByText('Requested by Nina Patel at 11:00 AEDT')).toBeInTheDocument();
    expect(screen.getByText('Due today • 17:00 AEDT')).toBeInTheDocument();
  });

  it('hides the form from members who cannot return work', async () => {
    state.permissions = ['jobs.read', 'evidence.review'];
    renderAt('/jobs/j-1/audit');
    expect(await screen.findByRole('list', { name: 'Job issues' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Request a correction' })).not.toBeInTheDocument();
  });
});

describe('C40 issue detail', () => {
  it('retries a failed notification and cancels with a reason', async () => {
    currentDetail = detail({ status: 'open', displayStatus: 'waiting_for_assignee', resubmission: null, failedDeliveries: [{ channel: 'email', failedAt: '2026-12-19T00:05:00Z', failedAtLocal: '19 Dec • 11:05' }], allowedActions: ['cancel', 'retry_notification'] });
    const user = userEvent.setup();
    renderAt('/jobs/j-1/audit/i-1');
    expect(await screen.findByText('Email failed 19 Dec • 11:05')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry notification' }));
    expect(await screen.findByText('1 notification queued again.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel request' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByRole('textbox'), 'Raised on the wrong photo.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel request' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/issues/i-1/decisions')).toBeDefined());
    expect(last('POST', '/jobs/j-1/issues/i-1/decisions')!.body).toEqual({ action: 'cancel', reason: 'Raised on the wrong photo.', expectedVersion: 3 });
  });

  it('shows the status alert and the next actions', async () => {
    state.permissions = [...state.permissions, 'activity.read'];
    renderAt('/jobs/j-1/audit/i-1');
    expect(await screen.findByText('Leo Chen resubmitted Module 06')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review submission' })).toHaveAttribute('href', '/jobs/j-1/audit/i-1/review');
    expect(screen.getByRole('heading', { name: 'Issue AUD-07' })).toBeInTheDocument();
    const next = screen.getByRole('list', { name: 'Next actions' });
    expect(within(next).getByRole('button', { name: /Installer notification/ })).toBeInTheDocument();
    expect(within(next).getByRole('link', { name: /Audit history/ })).toHaveAttribute('href', '/jobs/j-1/activity?issueId=i-1');
    expect(within(next).getByRole('link', { name: /Review queue/ })).toHaveAttribute('href', '/review-queue');
  });

  it('tells the reviewer the assignee was notified while waiting', async () => {
    currentDetail = detail({ status: 'open', displayStatus: 'waiting_for_assignee', resubmission: null, preservedCount: 5, allowedActions: ['cancel'] });
    renderAt('/jobs/j-1/audit/i-1');
    expect(await screen.findByText('Leo Chen has been notified')).toBeInTheDocument();
    expect(screen.getByText('Module 06 is due by 19 Dec 2099 • 17:00 AEDT. The 5 original records are preserved.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Audit history/ })).not.toBeInTheDocument();
  });

  it('resolves a field request (declaration issue) with a note', async () => {
    currentDetail = detail({ kind: 'declaration_issue', status: 'open', displayStatus: 'waiting_for_assignee', resubmission: null, assignee: null, allowedActions: ['resolve_field_request'] });
    const user = userEvent.setup();
    renderAt('/jobs/j-1/audit/i-1');
    expect(await screen.findByText('A signer reported a problem with the declaration')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resolve request' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByRole('textbox'), 'Customer name corrected on the job.');
    await user.click(within(dialog).getByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/issues/i-1/decisions')!.body).toEqual({ action: 'resolve_field_request', reason: 'Customer name corrected on the job.', expectedVersion: 3 }));
  });

  it('shows not found for another company’s issue', async () => {
    renderAt('/jobs/j-1/audit/i-404');
    expect(await screen.findByRole('link', { name: 'Back to audit' })).toBeInTheDocument();
  });
});

describe('C44 review resubmission', () => {
  it('shows the resubmitted serial and accepts it', async () => {
    const user = userEvent.setup();
    const router = renderAt('/jobs/j-1/audit/i-1/review');
    expect(await screen.findByText('BC5-250384761030')).toBeInTheDocument();
    expect(screen.getByText('12 m')).toBeInTheDocument();
    expect(screen.getByText('Clear')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Verify source label' })).toHaveAttribute('href', '/jobs/j-1/audit/i-1/verify?serialId=sr-6');
    await user.click(screen.getByRole('button', { name: 'Accept resubmission' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1/audit/i-1'));
    expect(last('POST', '/jobs/j-1/issues/i-1/decisions')!.body).toEqual({ action: 'accept_resubmission', expectedVersion: 3 });
  });

  it('warns the reviewer about their own work and hides accept', async () => {
    currentDetail = detail({ resubmission: { ...detail().resubmission!, ownWork: true }, allowedActions: ['return', 'report_mismatch'] });
    renderAt('/jobs/j-1/audit/i-1/review');
    expect(await screen.findByText('Independent review required')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept resubmission' })).not.toBeInTheDocument();
  });
});

describe('Final approval on the Audit tab', () => {
  it('keeps Approve disabled while items are open', async () => {
    renderAt('/jobs/j-1/audit');
    expect(await screen.findByText('Open correction')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });

  it('shows an estimate on an example rule as a blocking gate', async () => {
    readinessNow = { ...readiness, estimateExampleOnly: true, openItems: [{ code: 'estimate', label: 'Estimate uses an example rule', count: 1 }], openItemCount: 1, overall: 'blocked' };
    renderAt('/jobs/j-1/audit');
    expect(await screen.findByText('Example rule only')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });

  it('approves a ready job with the current version', async () => {
    readinessNow = { ...readiness, installationVerification: 'passed', otherIssues: 0, openItems: [], openItemCount: 0, overall: 'ready' };
    const user = userEvent.setup();
    renderAt('/jobs/j-1/audit');
    const approve = await screen.findByRole('button', { name: 'Approve' });
    await waitFor(() => expect(approve).toBeEnabled());
    await user.click(approve);
    await waitFor(() => expect(last('POST', '/jobs/j-1/reviews')).toBeDefined());
    expect(last('POST', '/jobs/j-1/reviews')!.body).toEqual({ decision: 'approve', expectedVersion: 12 });
  });

  it('is hidden from members who cannot approve', async () => {
    state.permissions = ['jobs.read', 'evidence.review', 'evidence.return'];
    renderAt('/jobs/j-1/audit');
    expect(await screen.findByRole('list', { name: 'Job issues' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
});

describe('C45 verify and approve', () => {
  it('requires the match confirmation, then approves with step-up and the version', async () => {
    const user = userEvent.setup();
    const router = renderAt('/jobs/j-1/audit/i-1/verify?serialId=sr-6');
    expect(await screen.findByText('Barcode scan')).toBeInTheDocument();
    const approve = await screen.findByRole('button', { name: 'Confirm match and approve' });
    expect(approve).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'The label matches the serial register' }));
    await user.click(approve);
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1/report'));
    expect(last('POST', '/jobs/j-1/reviews')!.body).toEqual({ decision: 'approve', resolveIssueId: 'i-1', serialId: 'sr-6', confirmation: 'label_matches_register', expectedVersion: 12 });
  });

  it('lists the open gates when approval is blocked', async () => {
    approveResponse = json({ statusCode: 409, code: 'GATES_NOT_MET', message: '1 item remains open.', details: { openItems: [{ code: 'signatures', label: 'Signatures outstanding', count: 1 }] }, requestId: 'r' }, 409);
    const user = userEvent.setup();
    renderAt('/jobs/j-1/audit/i-1/verify?serialId=sr-6');
    await user.click(await screen.findByRole('checkbox', { name: 'The label matches the serial register' }));
    await user.click(screen.getByRole('button', { name: 'Confirm match and approve' }));
    expect(await screen.findByText('Approval is blocked')).toBeInTheDocument();
    expect(screen.getByText('Signatures outstanding')).toBeInTheDocument();
    // The refused approval rolled back: the page now offers closing the correction only.
    expect(screen.getByText('Approval not yet available')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm match' })).toBeInTheDocument();
  });

  it('shows the source label preview and links a mismatch to the return-again form', async () => {
    renderAt('/jobs/j-1/audit/i-1/verify?serialId=sr-6');
    expect(await screen.findByRole('img', { name: /Source label of/ })).toHaveAttribute('src', 'https://files.example.test/preview/a-8.jpg');
    expect(screen.getByText('Reviewer confirmation')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Report a mismatch' })).toHaveAttribute('href', '/jobs/j-1/audit?returnIssueId=i-1&reason=invalid_serial');
  });

  it('closes the correction only when other gates are open', async () => {
    readinessNow = { ...readiness, openItems: [...readiness.openItems, { code: 'signatures', label: 'Signatures outstanding', count: 2 }], openItemCount: 3 };
    const user = userEvent.setup();
    const router = renderAt('/jobs/j-1/audit/i-1/verify?serialId=sr-6');
    expect(await screen.findByText('Approval not yet available')).toBeInTheDocument();
    expect(screen.getByText('2 items remain open. Confirming the match closes this correction only.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm match and approve' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'The label matches the serial register' }));
    await user.click(screen.getByRole('button', { name: 'Confirm match' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1/audit/i-1'));
    expect(last('POST', '/jobs/j-1/issues/i-1/decisions')!.body).toEqual({ action: 'accept_resubmission', expectedVersion: 3 });
    expect(last('POST', '/jobs/j-1/reviews')).toBeUndefined();
  });
});

describe('C18 review queue and UI-CA-09 audit issues', () => {
  it('lists items awaiting decision with the selected job\'s final checks, the CTA by type and keyboard opening', async () => {
    const user = userEvent.setup();
    state.permissions = [...state.permissions, 'activity.read'];
    const router = renderAt('/review-queue');
    const option = await screen.findByRole('option', { name: /SL-1048 • Brighton/ });
    expect(option).toHaveAttribute('aria-selected', 'true');
    expect(within(option).getByText(/Module 06 received/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Activity log' })).toHaveAttribute('href', '/activity');
    // Final checks of the selected item's job (GET /jobs/:jobId/readiness).
    expect(await screen.findByRole('heading', { name: 'SL-1048 • Final checks' })).toBeInTheDocument();
    expect(screen.getByText('1 open item')).toBeInTheDocument();
    expect(screen.getByText('Installation verification')).toBeInTheDocument();
    expect(screen.getByText('Review the correction')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review submission' })).toHaveAttribute('href', '/jobs/j-1/audit/i-1/review');
    expect(last('GET', '/jobs/j-1/readiness')).toBeDefined();
    // Click selects (URL ?item=), Enter opens the target.
    await user.click(option);
    await waitFor(() => expect(router.state.location.search).toBe('?item=q-1'));
    screen.getByRole('listbox', { name: 'Awaiting decision' }).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1/audit/i-1/review'));
  });

  it('lists an estimate calculated with an example rule as a blocking open item', async () => {
    readinessNow = { ...readiness, estimateExampleOnly: true, openItems: [...readiness.openItems, { code: 'estimate', label: 'Estimate uses an example rule', count: 1 }], openItemCount: 2 };
    renderAt('/review-queue');
    expect(await screen.findByRole('heading', { name: 'SL-1048 • Final checks' })).toBeInTheDocument();
    expect(await screen.findByText('Estimate uses an example rule')).toBeInTheDocument();
  });

  it.each([
    ['unknown accuracy inside the radius', { accuracyM: null, distanceM: 12 }, 'Captured 12 m from the site. GPS accuracy unknown: the device did not report it.'],
    ['another reason inside the radius', { accuracyM: 6, distanceM: 12 }, 'Captured 12 m from the site.'],
    ['on the radius', { accuracyM: 6, distanceM: 50 }, 'Captured 50 m from the site.'],
    ['just over the radius', { accuracyM: 6, distanceM: 50.2 }, 'Captured 51 m from the site, outside 50 m.'],
    ['unknown accuracy outside the radius', { accuracyM: null, distanceM: 130 }, 'Captured 130 m from the site, outside 50 m. GPS accuracy unknown: the device did not report it.'],
    ['accuracy over the limit', { accuracyM: 40, distanceM: 12 }, 'Captured 12 m from the site. Accuracy ±40 m exceeds the 25 m limit.'],
    ['no position', { accuracyM: null, distanceM: null }, 'The capture location needs a decision.'],
    ['an old position', { accuracyM: 6, distanceM: 12, locationStatus: 'stale', hasPosition: true }, 'The GPS position was out of date when the photo was taken. Captured 12 m from the site.'],
    ['a simulated position', { accuracyM: 6, distanceM: 12, locationStatus: 'mock_location', hasPosition: true }, 'The phone reported a simulated location. Captured 12 m from the site.'],
    ['a job without a site pin', { accuracyM: 6, distanceM: null, locationStatus: 'missing', hasPosition: true }, 'The job has no confirmed site pin, so no distance was measured. Accuracy ±6 m.'],
    ['no GPS at all', { accuracyM: null, distanceM: null, locationStatus: 'missing', hasPosition: false }, 'No GPS position was recorded.'],
  ])('describes a flagged location by what was measured: %s', async (_name, measured, text) => {
    queueNow = { ...queuePage, items: [{ ...queuePage.items[0]!, itemType: 'location_flag', subject: 'Property photo', radiusM: 50, accuracyLimitM: 25, ...measured }] };
    renderAt('/review-queue');
    expect(await screen.findByText(text)).toBeInTheDocument();
    const option = screen.getByRole('option', { name: /SL-1048/ });
    if (measured.distanceM === null) expect(option).not.toHaveTextContent(/GPS accuracy|outside \d/);
    else expect(option).toHaveTextContent(`Property photo • ${text} • waiting since`);
  });

  it('filters by state and installation date in the URL and clears the selection', async () => {
    const user = userEvent.setup();
    const router = renderAt('/review-queue?item=q-1&installedFrom=2026-12-01&installedTo=2026-12-31');
    expect(await screen.findByRole('option', { name: /SL-1048/ })).toBeInTheDocument();
    await waitFor(() => expect(last('GET', '/review-queue')!.query.get('installedFrom')).toBe('2026-12-01'));
    expect(last('GET', '/review-queue')!.query.get('installedTo')).toBe('2026-12-31');
    expect(screen.queryByRole('link', { name: 'Activity log' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /State/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Resubmitted' }));
    await waitFor(() => expect(router.state.location.search).toBe('?installedFrom=2026-12-01&installedTo=2026-12-31&state=resubmission'));
    await waitFor(() => expect(last('GET', '/review-queue')!.query.get('state')).toBe('resubmission'));
  });

  it('shows the issue tabs with counts and keeps the search out of the URL', async () => {
    const user = userEvent.setup();
    const router = renderAt('/audit-issues?tab=resubmitted');
    expect(await screen.findByRole('link', { name: 'View AUD-07' })).toHaveAttribute('href', '/jobs/j-1/audit/i-1/review');
    expect(last('GET', '/issues')!.query.get('tab')).toBe('resubmitted');
    expect(screen.getByRole('link', { name: /Closed/ })).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: 'Search issues' }), 'Brighton');
    await waitFor(() => expect(last('GET', '/issues')!.query.get('q')).toBe('Brighton'));
    expect(router.state.location.search).not.toContain('Brighton');
    expect(screen.getByRole('link', { name: 'Review queue' })).toHaveAttribute('href', '/review-queue');
    await user.click(screen.getByRole('button', { name: /Reason/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Missing serial' }));
    await waitFor(() => expect(last('GET', '/issues')!.query.get('reasonCode')).toBe('missing_serial'));
    await user.click(screen.getByRole('button', { name: /Assignee/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Leo Chen' }));
    await waitFor(() => expect(last('GET', '/issues')!.query.get('assigneeId')).toBe('m-leo'));
    expect(router.state.location.search).toBe('?tab=resubmitted&reasonCode=missing_serial&assigneeId=m-leo');
  });
});
