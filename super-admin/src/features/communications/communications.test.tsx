import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import communications from './index';
import type { CommunicationSettingsView, DeliveryRuleView, TemplateDetail, TemplatePreview } from './api';

const stepUps: number[] = [];
vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => {
    stepUps.push(1);
    return action();
  },
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any;
}
const calls: Call[] = [];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const me = {
  user: { id: 'u-self', email: 'ava@example.test', firstName: 'Ava', lastName: 'Cooper', initials: 'AC', mobile: null, mfaEnabled: true },
  surface: 'platform',
  company: null,
  membership: null,
  platformRole: { code: 'platform_owner', name: 'Platform owner' },
  permissions: ['platform.communications.manage', 'platform.audit.read'].map((code) => ({ code, scope: 'platform' })),
  companies: [],
  session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
  environment: 'staging',
  timezone: 'Australia/Melbourne',
};

const settings: CommunicationSettingsView = {
  email: {
    environment: 'sandbox',
    configStatus: 'connected',
    healthStatus: 'healthy',
    lastTestedAt: '2026-12-18T03:00:00Z',
    lastTestResult: { ok: true, message: 'Delivered', messageReference: 'MSG-921' },
    apiKey: { configured: true, last4: '4281' },
    rowVersion: 3,
    smtpHost: 'smtp.example.test',
    smtpPort: 587,
    smtpSecurity: 'starttls',
    senderNamePattern: '{company} via Solara',
    senderNameExample: 'Bayline Solar via Solara',
    fromAddress: 'jobs@example.test',
    domainStatus: 'verified',
    configured: true,
  },
  sms: {
    environment: 'sandbox',
    configStatus: 'untested',
    healthStatus: 'unknown',
    lastTestedAt: null,
    lastTestResult: null,
    apiKey: { configured: false, last4: null },
    rowVersion: 1,
    provider: 'sandbox',
    providerLabel: 'Sandbox',
    senderId: 'Solara',
    configured: true,
  },
  smsProviders: [
    { value: 'sandbox', label: 'Sandbox' },
    { value: 'twilio', label: 'Twilio' },
  ],
  smtpSecurityOptions: [
    { value: 'starttls', label: 'STARTTLS' },
    { value: 'tls', label: 'TLS' },
  ],
  testRecipient: { email: 'a•••@example.test', mobile: null, pushDevices: 0 },
  canManage: true,
};

function rule(overrides: Partial<DeliveryRuleView> = {}): DeliveryRuleView {
  return {
    triggerKey: 'task_due',
    name: 'Task due soon',
    description: 'Reminder before a task is due.',
    audience: 'field_staff',
    channels: ['push'],
    supportedChannels: ['push', 'email'],
    channelsLabel: 'Push',
    timing: 'before_due',
    timingHours: 1,
    remindEveryHours: null,
    maxReminders: null,
    daysBefore: [],
    timingLabel: '1 hour before due',
    enabled: true,
    locked: false,
    companyConfigurable: false,
    templateKey: 'task_due',
    templateName: 'Task due soon',
    lastDelivery: 'sent',
    lastDeliveryAt: '2026-12-18T02:00:00Z',
    lastDeliveryReference: 'MSG-930',
    rowVersion: 4,
    ...overrides,
  };
}

const rules = [
  rule(),
  rule({ triggerKey: 'correction_request', name: 'Correction request', templateKey: 'correction_request', templateName: 'Return for correction', locked: true, timing: 'immediate', timingLabel: 'Immediate', lastDelivery: 'failed' }),
];

const template: TemplateDetail = {
  key: 'correction_request',
  name: 'Return for correction',
  description: 'A reviewer returned an item for correction.',
  audience: 'field_staff',
  variables: [
    { name: 'recipient.first_name', token: '{{recipient.first_name}}', sample: 'Leo' },
    { name: 'job.number', token: '{{job.number}}', sample: 'SL-1048' },
  ],
  allowsSigningLink: false,
  hasCta: true,
  usesPersonalData: false,
  channels: ['push', 'email'],
  usedBy: ['Correction request'],
  published: {
    id: 'v1',
    versionNo: 1,
    status: 'published',
    title: 'Fix {{job.number}}',
    body: 'Hi {{recipient.first_name}}',
    smsText: null,
    pushText: '{{job.number}} needs a fix',
    ctaLabel: 'Review task',
    changeNote: 'Seeded',
    authorName: null,
    publishedByName: 'System',
    publishedAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    rowVersion: 1,
  },
  draft: null,
  canManage: true,
};

function preview(body: { title?: string; body?: string } = {}): TemplatePreview {
  const unknown = body.body?.includes('{{mystery}}');
  return {
    eyebrow: 'Return for correction',
    title: (body.title ?? 'Fix {{job.number}}').replace('{{job.number}}', 'SL-1048'),
    body: (body.body ?? 'Hi {{recipient.first_name}}').replace('{{recipient.first_name}}', 'Leo'),
    smsText: null,
    smsLength: null,
    smsParts: null,
    pushText: 'SL-1048 needs a fix',
    ctaLabel: 'Review task',
    channelsLabel: 'App notification and email',
    personalData: false,
    source: body.title ? 'unsaved' : 'published',
    versionNo: 1,
    problems: unknown ? [{ field: 'body', message: 'Unknown variable {{mystery}}' }] : [],
  };
}

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '');
  const text = request.method === 'GET' ? '' : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: request.method, path, query: url.searchParams, body });
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') return json(me);
  if (path === '/platform/communications/settings' && request.method === 'GET') return json(settings);
  if (path === '/platform/communications/settings' && request.method === 'PUT') return json({ ...settings, email: { ...settings.email, rowVersion: 4 } });
  if (path === '/platform/communications/rules') return json({ items: rules });
  if (path === '/platform/communications/rules/task_due') return json({ ...rules[0], ...body, rowVersion: 5 });
  if (path === '/platform/communications/test') return json({ messageReference: 'MSG-950', messageId: 'm-1', channel: body.channel, recipient: 'a•••@example.test' }, 202);
  if (path === '/platform/communications/templates/correction_request' && request.method === 'GET') return json(template);
  if (path === '/platform/communications/templates/correction_request/preview') return json(preview(request.method === 'POST' ? body.draft : {}));
  if (path === '/platform/communications/templates/correction_request/draft' && request.method === 'PUT') {
    return json({ ...template, draft: { ...template.published!, id: 'v2', versionNo: 2, status: 'draft', title: body.title, body: body.body, rowVersion: 1 } });
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-x' }, 404);
};

function renderAt(path: string) {
  const router = createMemoryRouter([...communications.routes, { path: '*', element: null }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}

const lastCall = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  stepUps.length = 0;
});

describe('Email & SMS feature', () => {
  it('registers the nav entry and routes', () => {
    expect(communications.nav?.[0]).toMatchObject({ group: 'Configuration', order: 120, label: 'Email & SMS', to: '/communications', permission: ['platform.communications.manage', 'platform.audit.read'] });
    expect(communications.routes.map((r) => r.path)).toEqual(['/communications', '/communications/templates/:templateKey']);
  });

  it('S17 shows the saved provider state without the key and the delivery rules', async () => {
    renderAt('/communications');
    expect(await screen.findByDisplayValue('smtp.example.test')).toBeInTheDocument();
    expect(screen.getByText(/Recipients see “Bayline Solar via Solara”/)).toBeInTheDocument();
    expect(screen.getByText('Domain verified')).toBeInTheDocument();
    expect(screen.getByText(/Saved key ending 4281/)).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Delivery rules' });
    expect(await within(table).findByText('1 hour before due')).toBeInTheDocument();
    expect(within(table).getByText('Always on')).toBeInTheDocument();
    expect(within(table).getByText('Failed')).toBeInTheDocument();
  });

  it('saves the email settings with no SMS sender ID while SMS is on Sandbox, but not for a real provider', async () => {
    const user = userEvent.setup();
    renderAt('/communications');
    const sender = await screen.findByDisplayValue('Solara');
    await user.clear(sender);
    await user.selectOptions(screen.getByRole('combobox', { name: /^Provider/ }), 'twilio');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText(/Use 3–11 letters, digits or spaces/)).toBeInTheDocument();
    expect(lastCall('PUT', '/platform/communications/settings')).toBeUndefined();

    await user.selectOptions(screen.getByRole('combobox', { name: /^Provider/ }), 'sandbox');
    expect(screen.getByText(/Leave blank if you don’t use SMS/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(lastCall('PUT', '/platform/communications/settings')).toBeDefined());
    expect(lastCall('PUT', '/platform/communications/settings')!.body.sms).toEqual({ provider: 'sandbox', rowVersion: 1 });
  });

  it('saves settings and asks for step-up only when a new key is entered', async () => {
    const user = userEvent.setup();
    renderAt('/communications');
    const host = await screen.findByDisplayValue('smtp.example.test');
    await user.clear(host);
    await user.type(host, 'smtp.mail.example.test');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(lastCall('PUT', '/platform/communications/settings')).toBeDefined());
    expect(lastCall('PUT', '/platform/communications/settings')!.body.email).toMatchObject({ smtpHost: 'smtp.mail.example.test', smtpPort: 587, rowVersion: 3 });
    expect(lastCall('PUT', '/platform/communications/settings')!.body.email.apiKey).toBeUndefined();
    expect(stepUps).toHaveLength(0);

    await user.type(screen.getByLabelText(/SMTP password \/ API key/), 'SG.new-provider-key-9917');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(stepUps).toHaveLength(1));
    expect(lastCall('PUT', '/platform/communications/settings')!.body.email.apiKey).toBe('SG.new-provider-key-9917');
  });

  it('sends a test message to the administrator', async () => {
    const user = userEvent.setup();
    renderAt('/communications');
    await screen.findByText('1 hour before due');
    await user.click(screen.getByRole('button', { name: 'Send test' }));
    const dialog = await screen.findByRole('dialog', { name: 'Send a test message' });
    expect(within(dialog).getByText('a•••@example.test')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Send test' }));
    await waitFor(() => expect(lastCall('POST', '/platform/communications/test')).toBeDefined());
    expect(lastCall('POST', '/platform/communications/test')!.body).toEqual({ channel: 'email', templateKey: 'task_due' });
    expect(await screen.findByText('Test MSG-950 queued to a•••@example.test')).toBeInTheDocument();
  });

  it('edits a delivery rule with its version', async () => {
    const user = userEvent.setup();
    renderAt('/communications');
    await user.click(await screen.findByRole('button', { name: 'Edit Task due soon' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Task due soon' });
    await user.click(within(dialog).getByLabelText('Email'));
    await user.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(lastCall('PUT', '/platform/communications/rules/task_due')).toBeDefined());
    expect(lastCall('PUT', '/platform/communications/rules/task_due')!.body).toEqual({ channels: ['push', 'email'], timing: 'before_due', timingHours: 1, enabled: true, rowVersion: 4 });
  });

  it('S17-A previews unsaved wording, lists variable problems and saves a draft', async () => {
    const user = userEvent.setup();
    renderAt('/communications/templates/correction_request');
    expect(await screen.findByRole('heading', { name: 'Return for correction' })).toBeInTheDocument();
    const message = screen.getByLabelText(/^Message/);
    await user.clear(message);
    await user.type(message, 'Hello {{{{recipient.first_name}} see {{{{mystery}}');
    expect(await screen.findByText('Unknown variable {{mystery}}', {}, { timeout: 3000 })).toBeInTheDocument();
    await user.clear(message);
    await user.type(message, 'Hello {{{{recipient.first_name}}');
    await waitFor(() => expect(screen.queryByText('Unknown variable {{mystery}}')).not.toBeInTheDocument(), { timeout: 3000 });
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(lastCall('PUT', '/platform/communications/templates/correction_request/draft')).toBeDefined());
    expect(lastCall('PUT', '/platform/communications/templates/correction_request/draft')!.body).toMatchObject({ title: 'Fix {{job.number}}', body: 'Hello {{recipient.first_name}}', rowVersion: 0 });
    expect(await screen.findByText('Draft v2')).toBeInTheDocument();
  });
});
