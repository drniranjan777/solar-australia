import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider, RequireAuth } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import feature from './index';
import SignaturesTab from './SignaturesTab';
import SendLinkPage from './SendLinkPage';
import SignaturesListPage from './SignaturesListPage';
import SigningPage from './signing/SigningPage';
import type { JobSignatures, LinkOptions, SignatureCard, SignatureList, SigningComplete, SigningSummary } from './api';

vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => action(),
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any;
  headers: Headers;
}
const calls: Call[] = [];
const TZ = 'Australia/Melbourne';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) => json({ statusCode: status, code, message, ...extra }, status);
const state = { permissions: ['signatures.read', 'signatures.request', 'signatures.approve_exception', 'jobs.read'] };
const me = () => ({
  user: { id: 'u-nina', email: 'nina@example.test', firstName: 'Nina', lastName: 'Patel', initials: 'NP', mobile: null, mfaEnabled: true },
  surface: 'company',
  company: { id: 'c-1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active', restricted: false, timezone: TZ },
  membership: { id: 'm-nina', roles: [] },
  platformRole: null,
  permissions: state.permissions.map((code) => ({ code, scope: 'company' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: TZ,
});

const actions = (over: Partial<SignatureCard['actions']> = {}) => ({ canRequest: false, canRemind: false, canSendLink: false, canCancelLink: false, canHandover: false, ...over });
function card(role: SignatureCard['role'], over: Partial<SignatureCard> = {}): SignatureCard {
  const label = role[0]!.toUpperCase() + role.slice(1);
  return {
    requestId: `r-${role}`,
    role,
    roleLabel: label,
    signerName: { installer: 'Leo Chen', designer: 'Zoe Lin', electrician: 'Jack Smith', customer: 'Amelia Park' }[role],
    signerIsRepresentative: false,
    status: 'pending',
    displayStatus: 'not_requested',
    channel: role === 'customer' ? 'email_and_sms' : 'in_app',
    channelLabel: role === 'customer' ? 'Email and SMS' : 'In app',
    declarationId: `d-${role}`,
    declarationVersion: 2,
    wordingConfigured: true,
    requestedAt: null,
    sentAt: null,
    viewedAt: null,
    signedAt: null,
    linkExpiresAt: null,
    linkActive: false,
    sentToEmailMasked: null,
    sentToMobileMasked: null,
    declinedAt: null,
    declineReasonCode: null,
    declineReasonLabel: null,
    declineReason: null,
    reason: null,
    reminderCount: 0,
    signature: null,
    locked: false,
    lockReason: null,
    actions: actions(),
    ...over,
  };
}
const signed = (role: SignatureCard['role']) =>
  card(role, { status: 'signed', displayStatus: 'signed', signedAt: '2026-12-17T02:04:00Z', signature: { id: `s-${role}`, signedAt: '2026-12-17T02:04:00Z', channel: 'in_app', channelLabel: 'In app', witnessName: null, status: 'valid' } });

function jobSignatures(over: Partial<JobSignatures> = {}): JobSignatures {
  return {
    jobId: 'j-1',
    jobNumber: 'SL-1048',
    jobStatus: 'in_progress',
    timezone: TZ,
    active: true,
    inactiveReason: null,
    jobVersion: 2,
    declarationVersion: 2,
    supersededVersion: null,
    cards: [
      signed('installer'),
      card('designer', { actions: actions({ canRequest: true }) }),
      card('electrician', { status: 'requested', displayStatus: 'awaiting', actions: actions({ canRemind: true }) }),
      card('customer', { locked: true, lockReason: 'Available after the designer and electrician sign.', actions: actions() }),
    ],
    wording: [
      { role: 'installer', roleLabel: 'Installer', configured: true },
      { role: 'designer', roleLabel: 'Designer', configured: true },
      { role: 'electrician', roleLabel: 'Electrician', configured: true },
      { role: 'customer', roleLabel: 'Customer', configured: true },
    ],
    professionalComplete: false,
    waitingFor: ['Designer', 'Electrician'],
    customerUnlocked: false,
    lockReason: 'Available after the designer and electrician sign.',
    allSigned: false,
    exception: null,
    exceptionReasons: [{ code: 'designer_unavailable', label: 'Designer unavailable' }],
    canRequestException: true,
    ...over,
  };
}

const linkOptions = (over: Partial<LinkOptions> = {}): LinkOptions => ({
  signatureRequestId: 'r-customer',
  jobNumber: 'SL-1048',
  declarationVersion: 2,
  status: 'sent',
  recipient: { name: 'Amelia Park', email: 'amelia@example.test', mobile: '+61491570006', mobileDisplay: '0491 570 006' },
  channels: [
    { value: 'email_and_sms', label: 'Email and SMS', available: true, unavailableReason: null },
    { value: 'email', label: 'Email', available: true, unavailableReason: null },
    { value: 'sms', label: 'SMS', available: true, unavailableReason: null },
  ],
  defaultChannel: 'email_and_sms',
  ttlOptionsHours: [24, 48, 72, 168],
  defaultTtlHours: 24,
  activeLink: { channel: 'email_and_sms', sentAt: '2026-12-17T02:40:00Z', expiresAt: '2026-12-18T02:40:00Z', sentToEmailMasked: 'a•••@example.test', sentToMobileMasked: '0491 ••• 006', mode: 'remote' },
  unlocked: true,
  lockReason: null,
  waitingFor: [],
  timezone: TZ,
  ...over,
});

const list: SignatureList = {
  items: [
    {
      jobId: 'j-1',
      jobNumber: 'SL-1048',
      jobName: 'Linden Road solar',
      customerName: 'Amelia Park',
      suburb: 'Brighton',
      installationDate: '2026-12-17',
      installer: { displayStatus: 'signed', signerName: 'Leo Chen', at: '2026-12-17T02:04:00Z', count: 1 },
      designer: { displayStatus: 'signed', signerName: 'Zoe Lin', at: '2026-12-17T02:18:00Z', count: 1 },
      electrician: { displayStatus: 'signed', signerName: 'Jack Smith', at: '2026-12-17T02:35:00Z', count: 1 },
      customer: { displayStatus: 'expired', signerName: 'Amelia Park', at: null, count: 1 },
      linkExpiresAt: null,
      canResend: true,
    },
  ],
  page: 1,
  pageSize: 25,
  total: 1,
  counts: { awaiting: 3, expiring: 1, expired_declined: 1, complete: 4, all: 9 },
  timezone: TZ,
};

let sigs = jobSignatures();
let summaryState: SigningSummary;
let signingMode: 'ok' | 'gone' | 'offline' = 'ok';

const summary = (over: Partial<SigningSummary> = {}): SigningSummary => ({
  state: 'ready',
  mode: 'remote',
  tenantTradingName: 'Bayline Solar',
  requiresVerification: true,
  verificationChannels: [
    { type: 'email', masked: 'a•••@example.test' },
    { type: 'sms', masked: '0491 ••• 006' },
  ],
  resendAvailableAt: null,
  codeSendsLeft: 3,
  codeSentTo: null,
  expiresAt: '2026-12-18T02:40:00Z',
  idleMinutes: 15,
  signerFirstName: 'Amelia',
  signerName: 'Amelia Park',
  jobName: 'Linden Road solar',
  jobNumber: 'SL-1048',
  customerName: 'Amelia Park',
  addressShort: '18 Linden Rd, Brighton',
  solarKw: '11',
  storageKwh: '30',
  hasSolar: true,
  hasStorage: true,
  installationDate: '2026-12-17',
  equipment: ['20 × Trina Vertex S+ 440 W'],
  declaration: {
    version: 2,
    wordingVersion: 3,
    summaryText: 'I have reviewed the site and equipment details above.',
    consentText: 'I agree to sign this installation record electronically.',
    consentTextVersion: 1,
    documentHash: 'a'.repeat(64),
    hasFullDocument: true,
  },
  privacyNotice: null,
  declineReasons: [
    { code: 'equipment_details', label: 'Equipment details' },
    { code: 'other', label: 'Other' },
  ],
  locked: false,
  minInk: { minStrokes: 2, minPathPx: 150, minBoxWidthPx: 40, minBoxHeightPx: 20 },
  timezone: TZ,
  ...over,
});

const complete: SigningComplete = { reference: 'SL-1048', signedAt: '2026-12-17T02:49:00Z', signedAtLocal: '13:49 AEDT', declarationVersion: 2, copySentToMasked: null, signerFirstName: 'Amelia' };

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body, headers: request.headers });
  const m = request.method;
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me());
  if (path === '/jobs/j-1/signatures') return json(sigs);
  if (path === '/jobs/j-1/declarations/d-installer')
    return json({
      id: 'd-installer',
      role: 'installer',
      roleLabel: 'Installer',
      versionNo: 2,
      status: 'current',
      jobNumber: 'SL-1048',
      wordingCode: 'DECL-INSTALLER',
      wordingVersion: 3,
      consentVersion: 1,
      declarationText: 'I installed the system.',
      consentText: 'I agree to sign electronically.',
      documentHash: 'abcdef1234567890'.padEnd(64, '0'),
      issuedAt: '2026-12-16T00:00:00Z',
      supersededAt: null,
      supersededReason: null,
      signatures: [{ id: 's-installer', signedAt: '2026-12-17T02:04:00Z', channel: 'in_app', channelLabel: 'Leo Chen • In app', witnessName: null, status: 'valid' }],
    });
  if (path === '/jobs/j-1/signature-requests' && m === 'POST') {
    if (body.role === 'customer') return json({ requestIds: ['r-customer'], outcome: 'link_sent', linkExpiresAt: '2026-12-19T02:40:00Z', sentToEmailMasked: 'a•••@example.test', sentToMobileMasked: null, replacedPrevious: true, recipientName: body.recipient.name }, 201);
    return json({ requestIds: [`r-${body.role}`], outcome: 'requested', linkExpiresAt: null, sentToEmailMasked: null, sentToMobileMasked: null, replacedPrevious: false, recipientName: null }, 201);
  }
  if (path === '/jobs/j-1/signature-order-exceptions' && m === 'POST') return json({ id: 'ex-1' }, 201);
  if (path === '/jobs/j-1/signature-requests/customer/link-options') return json(linkOptions());
  if (path === '/jobs/j-1/signature-requests/preview')
    return json({
      templateConfigured: true,
      companyName: 'Bayline Solar',
      title: 'Your installation is ready to review',
      body: `Hello ${(body.recipientName ?? 'there').split(' ')[0]}, please review the installation summary and the declaration for SL-1048.`,
      smsText: 'Bayline Solar: review and sign SL-1048: [secure link]',
      ctaLabel: 'Review and sign',
      previewUrl: body.includePageLink ? 'http://localhost/sign/preview-token?mode=preview' : null,
      previewExpiresAt: null,
    });
  if (path === '/signatures') return json(list);
  if (path === '/signatures/export') return new Response('Job\nSL-1048\n', { status: 200, headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="signatures.csv"' } });
  if (path.startsWith('/signing/tok-1')) {
    const sub = path.slice('/signing/tok-1'.length);
    if (signingMode === 'gone' && sub !== '/renewal-requests') return problem(410, 'LINK_EXPIRED', 'This signing link has expired.');
    if (signingMode === 'offline') throw new TypeError('Failed to fetch');
    if (sub === '' && m === 'GET') return json(summaryState);
    if (sub === '/verification-code') return new Response(null, { status: 202 });
    if (sub === '/verify') {
      if (body.code !== '184062') return problem(422, 'INVALID_CODE', 'That code is incorrect.', { details: { attemptsLeft: 4 } });
      summaryState = { ...summaryState, state: 'ready' };
      return new Response(null, { status: 204 });
    }
    if (sub === '/signature') return json(complete, 201);
    if (sub === '/decline') return new Response(null, { status: 204 });
    if (sub === '/close') return new Response(null, { status: 204 });
    if (sub === '/renewal-requests') return new Response(null, { status: 202 });
  }
  return problem(404, 'NOT_FOUND', `No fake for ${m} ${path}`);
};

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/jobs/:jobId/signatures', element: <SignaturesTab /> },
      { path: '/jobs/:jobId/signatures/customer/send', element: <SendLinkPage /> },
      { path: '/signatures', element: <RequireAuth surface="company"><SignaturesListPage /></RequireAuth> },
      { path: '/sign/:token', element: <SigningPage /> },
      { path: '*', element: <p>Elsewhere</p> },
    ],
    { initialEntries: [path] },
  );
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}
const last = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeAll(() => {
  // jsdom has no canvas: a stub context and a fixed-size pad.
  const ctx = new Proxy({}, { get: (_t, key) => (key === 'canvas' ? undefined : () => undefined), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 200, width: 300, height: 200, toJSON: () => ({}) }) as DOMRect);
});

beforeEach(() => {
  calls.length = 0;
  sigs = jobSignatures();
  summaryState = summary();
  signingMode = 'ok';
});
afterEach(() => {
  vi.useRealTimers();
});

describe('feature registration', () => {
  it('registers the nav entry, the workspace tab, C43, UI-CA-07 and the public signing page', () => {
    expect(feature.nav?.map((n) => n.to)).toEqual(['/signatures']);
    const paths = feature.routes.flatMap((r) => [r.path, ...(r.children ?? []).map((c) => c.path)]);
    expect(paths).toEqual(expect.arrayContaining(['/jobs/:jobId', 'signatures', 'signatures/customer/send', '/signatures']));
    expect(feature.publicRoutes?.map((r) => r.path)).toEqual(['/sign/closed', '/sign/:token']);
  });
});

describe('C16 signatures', () => {
  it('shows role cards, requests a professional signature and keeps the customer locked', async () => {
    renderAt('/jobs/j-1/signatures');
    const designer = (await screen.findByRole('heading', { name: 'Designer' })).closest('section')!;
    expect(within(designer).getByText('Not requested')).toBeInTheDocument();
    expect(screen.getByText('Awaiting electrician')).toBeInTheDocument();
    expect(screen.getByText('Professional signatures outstanding')).toBeInTheDocument();
    const customer = screen.getByRole('heading', { name: 'Customer' }).closest('section')!;
    expect(within(customer).getByRole('button', { name: 'Send secure link' })).toBeDisabled();
    expect(within(customer).getByText('Available after the designer and electrician sign.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'In-person signing' })).toBeDisabled();

    await userEvent.click(within(designer).getByRole('button', { name: 'Request signature' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/signature-requests')).toBeDefined());
    const post = last('POST', '/jobs/j-1/signature-requests')!;
    expect(post.body).toEqual({ role: 'designer', requestId: 'r-designer', channel: 'in_app' });
    expect(post.headers.get('Idempotency-Key')).toBeTruthy();
    expect(await screen.findByText('Signature requested from Zoe Lin.')).toBeInTheDocument();
  });

  it('opens the declaration with versions and the short document hash', async () => {
    renderAt('/jobs/j-1/signatures');
    const installer = (await screen.findByRole('heading', { name: 'Installer' })).closest('section')!;
    await userEvent.click(within(installer).getByRole('button', { name: 'View declaration' }));
    const dialog = await screen.findByRole('dialog', { name: 'Declaration v2' });
    expect(await within(dialog).findByText('DECL-INSTALLER v3')).toBeInTheDocument();
    expect(within(dialog).getByText('abcdef123456')).toBeInTheDocument();
    expect(within(dialog).getByText('I installed the system.')).toBeInTheDocument();
  });

  it('requests a documented order exception', async () => {
    renderAt('/jobs/j-1/signatures');
    const panel = (await screen.findByRole('heading', { name: 'Signing order exception' })).closest('section')!;
    await userEvent.click(within(panel).getByRole('button', { name: 'Request exception' }));
    expect(await within(panel).findByText('Choose a reason.')).toBeInTheDocument();
    await userEvent.selectOptions(within(panel).getByLabelText(/Reason/), 'designer_unavailable');
    await userEvent.type(within(panel).getByLabelText(/Why must the customer sign first/), 'Designer is overseas until January.');
    await userEvent.click(within(panel).getByRole('button', { name: 'Request exception' }));
    await waitFor(() => expect(last('POST', '/jobs/j-1/signature-order-exceptions')?.body).toEqual({ reasonCode: 'designer_unavailable', note: 'Designer is overseas until January.' }));
  });

  it('flags missing wording, material change and completion', async () => {
    sigs = jobSignatures({
      supersededVersion: 1,
      wording: [{ role: 'designer', roleLabel: 'Designer', configured: false }],
      cards: [card('designer', { requestId: null, declarationId: null, declarationVersion: null, wordingConfigured: false, reason: 'Declaration wording not configured' })],
    });
    renderAt('/jobs/j-1/signatures');
    expect(await screen.findByText('Job details changed')).toBeInTheDocument();
    expect(screen.getByText(/Declaration v1 is no longer current. Request new signatures for v2./)).toBeInTheDocument();
    expect(screen.getAllByText('Declaration wording not configured').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Request signature' })).not.toBeInTheDocument();
  });
});

describe('C43 send a signing link', () => {
  it('validates, previews and sends with an idempotency key', async () => {
    const router = renderAt('/jobs/j-1/signatures/customer/send');
    expect(await screen.findByText('Cancel the previous link')).toBeInTheDocument();
    expect(await screen.findByText('Your installation is ready to review')).toBeInTheDocument();
    const mobile = screen.getByLabelText(/Contact mobile/);
    await userEvent.clear(mobile);
    await userEvent.type(mobile, '1234');
    await userEvent.click(screen.getByRole('button', { name: 'Resend now' }));
    expect((await screen.findAllByText('Enter an Australian mobile number like 0412 345 678.')).length).toBeGreaterThan(0);
    expect(last('POST', '/jobs/j-1/signature-requests')).toBeUndefined();

    await userEvent.clear(mobile);
    await userEvent.type(mobile, '0491 570 006');
    await userEvent.selectOptions(screen.getByLabelText(/Valid for/), '48');
    await userEvent.click(screen.getByRole('button', { name: 'Resend now' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1/signatures'));
    const post = last('POST', '/jobs/j-1/signature-requests')!;
    expect(post.body).toEqual({
      role: 'customer',
      requestId: 'r-customer',
      channel: 'email_and_sms',
      validForHours: 48,
      recipient: { name: 'Amelia Park', email: 'amelia@example.test', mobile: '0491 570 006' },
    });
    expect(post.headers.get('Idempotency-Key')).toBeTruthy();
    expect(await screen.findByText('Secure link sent to Amelia Park. The previous link no longer works.')).toBeInTheDocument();
    expect(calls.some((c) => c.path === '/jobs/j-1/signature-requests/preview' && c.body.channel === 'email_and_sms')).toBe(true);
  });
});

describe('UI-CA-07 signatures list', () => {
  it('shows tab counts, role cells and the resend action', async () => {
    renderAt('/signatures?tab=expired_declined');
    expect(await screen.findByText('SL-1048')).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Signature status' });
    expect(within(tabs).getByText('Awaiting signature')).toBeInTheDocument();
    expect(within(tabs).getByText('9')).toBeInTheDocument();
    expect(screen.getByText('Expired')).toBeInTheDocument();
    expect(screen.getAllByText('Signed')).toHaveLength(3);
    expect(screen.getByRole('link', { name: 'Resend link' })).toHaveAttribute('href', '/jobs/j-1/signatures/customer/send');
    expect(last('GET', '/signatures')!.query.get('tab')).toBe('expired_declined');
  });
});

describe('public signing page', () => {
  it('verifies by code, reviews, signs once and closes the session', async () => {
    summaryState = summary({ state: 'verify' });
    renderAt('/sign/tok-1');
    expect(await screen.findByRole('heading', { name: 'Verify it’s you' })).toBeInTheDocument();
    expect(screen.queryByText('18 Linden Rd, Brighton')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /SMS 0491/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await waitFor(() => expect(last('POST', '/signing/tok-1/verification-code')?.body).toEqual({ channel: 'sms' }));
    const otp = await screen.findByLabelText(/One-time code/);
    await userEvent.type(otp, '111111');
    expect(await screen.findByText('That code is incorrect. 4 attempts left.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/One-time code/), '184062');

    expect(await screen.findByRole('heading', { name: 'Review your installation' })).toBeInTheDocument();
    expect(screen.getByText('Prepared by Bayline Solar')).toBeInTheDocument();
    expect(screen.getByText('18 Linden Rd, Brighton')).toBeInTheDocument();
    expect(screen.getByText('11 kW')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue to sign' }));

    const confirm = await screen.findByRole('button', { name: 'Confirm and finish' });
    expect(confirm).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: 'I consent to electronic signing.' }));
    const pad = screen.getByTestId('signature-pad');
    for (const [id, y] of [
      [1, 40],
      [2, 120],
    ] as const) {
      fireEvent.pointerDown(pad, { pointerId: id, clientX: 20, clientY: y, pointerType: 'touch' });
      for (let x = 30; x <= 200; x += 10) fireEvent.pointerMove(pad, { pointerId: id, clientX: x, clientY: y + (x % 20), pointerType: 'touch' });
      fireEvent.pointerUp(pad, { pointerId: id, pointerType: 'touch' });
    }
    await waitFor(() => expect(confirm).toBeEnabled());
    await userEvent.click(confirm);

    expect(await screen.findByRole('heading', { name: 'Thank you, Amelia' })).toBeInTheDocument();
    const sent = last('POST', '/signing/tok-1/signature')!;
    expect(sent.body).toMatchObject({ consent: true, consentTextVersion: 1, documentHash: 'a'.repeat(64) });
    expect(sent.body.strokes).toHaveLength(2);
    expect(sent.body.imagePng).toMatch(/^data:image\/png;base64,/);
    expect(screen.getByText('Ask your installer for a copy')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close session' }));
    expect(await screen.findByRole('heading', { name: 'Session closed' })).toBeInTheDocument();
    expect(last('POST', '/signing/tok-1/close')).toBeDefined();
    expect(screen.queryByText('Amelia Park')).not.toBeInTheDocument();
  });

  it('sends a change request without recording a signature', async () => {
    renderAt('/sign/tok-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Details are incorrect' }));
    await userEvent.selectOptions(screen.getByLabelText(/Reason/), 'other');
    await userEvent.click(screen.getByRole('button', { name: 'Send and close' }));
    expect(await screen.findByText('Tell us what needs to change.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Comment/), 'Please check the battery capacity.');
    await userEvent.click(screen.getByRole('button', { name: 'Send and close' }));
    expect(await screen.findByText('Your installer will review the details and send a new link if needed.')).toBeInTheDocument();
    expect(last('POST', '/signing/tok-1/decline')!.body).toEqual({ reasonCode: 'other', comment: 'Please check the battery capacity.' });
    expect(last('POST', '/signing/tok-1/signature')).toBeUndefined();
  });

  it('shows M54 for an unusable link and asks for a new one without private data', async () => {
    signingMode = 'gone';
    renderAt('/sign/tok-1');
    expect(await screen.findByRole('heading', { name: 'This link has expired' })).toBeInTheDocument();
    expect(screen.queryByText('Bayline Solar')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Request a new link' }));
    expect(await screen.findByText('If this link was issued to you, your installer has been asked to send a new one.')).toBeInTheDocument();
    expect(last('POST', '/signing/tok-1/renewal-requests')).toBeDefined();
    expect(last('POST', '/signing/tok-1/close')).toBeUndefined();
  });

  it('tells the customer to hand the device back when a hand-over session cannot load', async () => {
    signingMode = 'offline';
    renderAt('/sign/tok-1?mode=handover');
    expect(await screen.findByText('No connection. Hand the device back to your installer.')).toBeInTheDocument();
  });

  it('asks a link signer to refresh when the page cannot load', async () => {
    signingMode = 'offline';
    renderAt('/sign/tok-1');
    expect(await screen.findByText('Refresh to try again.')).toBeInTheDocument();
  });

  it('tells the signer when a capacity is not entered, and hides storage on a PV job', async () => {
    summaryState = summary({ solarKw: null, storageKwh: null, hasStorage: false });
    renderAt('/sign/tok-1');
    expect(await screen.findByText('Capacity not entered')).toBeInTheDocument();
    expect(screen.queryByText('Storage')).toBeNull();
    await act(async () => undefined);
  });

  it('disables signing in preview mode', async () => {
    summaryState = summary({ mode: 'preview' });
    renderAt('/sign/tok-1');
    expect(await screen.findByText(/Signing is turned off in the preview/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue to sign' })).toBeDisabled();
    await act(async () => undefined);
  });
});
