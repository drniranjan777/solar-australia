import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { Suspense, type ReactNode } from 'react';
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider, RequireAuth } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import tasks from './index';
import { sampleSentence } from './pages/ChecklistPreviewPage';
import type { TaskDefinitionDetail, TemplateVersionDetail, TemplateVersionSummary } from './api';
import { exampleCount, exampleUnit } from './vocabulary';

vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => action(),
  isStepUpCancelled: () => false,
}));

// ---- fake API ---------------------------------------------------------------------------------------

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Headers;
}

const api = {
  userId: 'u-approver',
  permissions: ['platform.templates.read', 'platform.templates.manage', 'platform.templates.publish'],
  calls: [] as Call[],
  overrides: new Map<string, (call: Call) => Response>(),
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function summary(overrides: Partial<TemplateVersionSummary> = {}): TemplateVersionSummary {
  return {
    id: 'v1',
    templateId: 't-pvb',
    templateName: 'Solar and storage',
    templateCode: 'solar-and-storage',
    jobType: 'PVB',
    jobTypeLabel: 'PV + battery',
    versionNo: 1,
    status: 'published',
    statusLabel: 'Published',
    itemCount: 25,
    stageCount: 6,
    effectiveFrom: '2026-01-01',
    effectiveAt: '2025-12-31T13:00:00.000Z',
    changeNote: 'Reference checklist.',
    authorId: null,
    authorName: null,
    approverId: null,
    approverName: null,
    submittedAt: null,
    approvedAt: null,
    publishedAt: '2025-12-31T13:00:00.000Z',
    archivedAt: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
    validationStatus: 'passed',
    problemCount: 0,
    isCurrent: true,
    jobCount: 12,
    ...overrides,
  };
}

const published = summary();
const draft = summary({
  id: 'v2',
  versionNo: 2,
  status: 'draft',
  statusLabel: 'Draft',
  effectiveFrom: null,
  effectiveAt: null,
  changeNote: 'Battery wording review.',
  authorId: 'u-author',
  authorName: 'Ava Cooper',
  publishedAt: null,
  isCurrent: false,
  jobCount: 0,
  updatedAt: '2026-12-17T00:00:00.000Z',
});

function detail(base: TemplateVersionSummary, overrides: Partial<TemplateVersionDetail> = {}): TemplateVersionDetail {
  return {
    ...base,
    templateDescription: null,
    basedOnVersionId: base.id === 'v2' ? 'v1' : null,
    basedOnVersionNo: base.id === 'v2' ? 1 : null,
    compareVersionId: base.id === 'v2' ? 'v1' : null,
    compareVersionNo: base.id === 'v2' ? 1 : null,
    submissionNo: 0,
    submittedById: null,
    submittedByName: null,
    supersededAt: null,
    archiveReason: null,
    previewDefaults: { panels: 22, inverters: 1, batteryModules: 6, installers: 1 },
    validation: { status: 'passed', passed: true, problems: [], validatedAt: '2026-12-17T00:00:00.000Z' },
    definitions: [
      {
        id: `${base.id}-bat-02`,
        code: 'BAT-02',
        label: 'Module label',
        stage: 'storage',
        stageLabel: 'Storage',
        displayOrder: 1,
        jobTypes: ['PVB'],
        evidenceType: 'label_photo',
        evidenceLabel: 'Label photo',
        eligibleRoles: ['technician'],
        primaryRoleLabel: 'Technician',
        roleLabels: ['Technician'],
        quantityRule: 'per_module',
        quantityLabel: '1 per module',
        applicability: 'required',
        previewGroup: 'Storage • battery',
        problemCount: 0,
      },
      {
        id: `${base.id}-bat-03`,
        code: 'BAT-03',
        label: 'Battery serials',
        stage: 'storage',
        stageLabel: 'Storage',
        displayOrder: 2,
        jobTypes: ['PVB'],
        evidenceType: 'serial_scan',
        evidenceLabel: 'Barcode or QR + photo',
        eligibleRoles: ['technician', 'installer'],
        primaryRoleLabel: 'Technician',
        roleLabels: ['Technician', 'Installer'],
        quantityRule: 'per_module',
        quantityLabel: '1 per module',
        applicability: 'required',
        previewGroup: 'Storage • battery',
        problemCount: 0,
      },
    ],
    assignmentGroups: [],
    readiness: [
      {
        id: 'rr-1',
        reference: 'RR-012',
        kind: 'battery_evidence',
        title: 'Battery evidence requirements',
        status: 'approved',
        gate: null,
        documentReference: 'Memo 2026-11',
        requiredApproverRole: 'business_owner',
        approvedAt: '2026-11-20T00:00:00.000Z',
      },
    ],
    readinessRequirements: [{ requirement: 'battery_evidence', label: 'Battery evidence requirements confirmed by the business owner', satisfied: true, reference: 'RR-012' }],
    decisions: [],
    scheduledConflict: null,
    rowVersion: 3,
    ...overrides,
  };
}

function definition(): TaskDefinitionDetail {
  return {
    id: 'v2-bat-03',
    version: {
      id: 'v2',
      versionNo: 2,
      status: 'draft',
      statusLabel: 'Draft',
      templateId: 't-pvb',
      templateName: 'Solar and storage',
      jobType: 'PVB',
      editable: true,
      previewDefaults: { panels: 22, inverters: 1, batteryModules: 6, installers: 1 },
    },
    libraryItemId: 'li-bat-03',
    codeLocked: true,
    code: 'BAT-03',
    label: 'Battery serials',
    instructions: 'Scan every module label while the serial is visible.',
    displayOrder: 2,
    stage: 'storage',
    stageLabel: 'Storage',
    jobTypes: ['PVB'],
    applicability: 'required',
    conditionKey: null,
    notRequiredReason: null,
    evidenceType: 'serial_scan',
    cameraDefault: 'rear',
    eligibleRoles: ['technician', 'installer'],
    requiresAccreditation: false,
    quantityRule: 'per_module',
    quantityCategory: 'battery',
    minCount: 1,
    quantityLabel: '1 per module',
    slotLabel: null,
    requiredBefore: 'field_submission',
    locationPolicy: { required: true, strict: null, radiusMetres: 50, maxAccuracyMetres: 20, maxFixAgeSeconds: null },
    locationDefaults: { radiusMetres: 50, maxAccuracyMetres: 20, maxFixAgeSeconds: 30 },
    correctionPolicy: 'serial_correction',
    timeSensitive: false,
    allowSharedEnclosure: false,
    acceptsBarcode: true,
    checks: [{ code: 'serial_exact_match', label: 'Exact serial match', required: true }],
    dependencies: [{ dependsOnId: 'v2-bat-02', code: 'BAT-02', label: 'Module label', evidenceType: 'label_photo', required: true }],
    checklistGroupCode: null,
    checklistGroupLabel: null,
    assignmentGroupCode: null,
    handoffGroup: 'battery_modules',
    evidenceSection: 'equipment',
    viewerTitle: null,
    galleryCaption: null,
    previewIcon: null,
    previewGroup: 'Storage • battery',
    reviewScreens: null,
    problems: [],
    readiness: [],
    updatedAt: '2026-12-17T00:00:00.000Z',
    rowVersion: 4,
  };
}

const template = {
  id: 't-pvb',
  code: 'solar-and-storage',
  name: 'Solar and storage',
  description: null,
  jobType: 'PVB',
  jobTypeLabel: 'PV + battery',
  jobTypeEnabled: true,
  status: 'active',
  currentPublishedVersionId: 'v1',
  openVersionId: 'v2',
  scheduledVersionId: null,
  versions: [draft, published],
};

function route(call: Call): Response {
  const override = api.overrides.get(`${call.method} ${call.path}`);
  if (override) return override(call);
  const { path, method } = call;
  if (path === '/auth/refresh') return json({ accessToken: 'access-token', expiresIn: 900 });
  if (path === '/auth/me') {
    return json({
      user: { id: api.userId, email: 'morgan@example.test', firstName: 'Morgan', lastName: 'Ellis', initials: 'ME', mobile: null, mfaEnabled: true },
      surface: 'platform',
      company: null,
      membership: null,
      platformRole: { code: 'platform_compliance', name: 'Compliance' },
      permissions: api.permissions.map((code) => ({ code, scope: 'platform' })),
      companies: [],
      session: { id: 's1', expiresAt: '2099-12-18T10:00:00Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
      environment: 'staging',
      timezone: 'Australia/Sydney',
    });
  }
  if (path === '/platform/checklist-templates' && method === 'GET') return json({ items: [template] });
  if (path === '/platform/checklist-templates/t-pvb') return json(template);
  if (path === '/platform/checklist-templates/versions' && method === 'GET') {
    const status = call.query.get('status');
    const items = status === 'drafts' ? [draft] : status === 'published' ? [published] : status === 'archived' ? [] : [draft, published];
    return json({ items, page: 1, pageSize: 100, total: items.length, counts: { all: 2, published: 1, drafts: 1, archived: 0 } });
  }
  if (path === '/platform/checklist-templates/versions/v2' && method === 'GET') return json(detail(draft));
  if (path === '/platform/checklist-templates/versions/v1' && method === 'GET') return json(detail(published));
  if (path === '/platform/checklist-templates/approvers') return json({ items: [{ userId: 'u-approver', name: 'Morgan Ellis', email: 'morgan@example.test', roleName: 'Compliance' }] });
  if (path.endsWith('/preview')) {
    const body = (call.body ?? {}) as Record<string, number>;
    const modules = body.batteryModules ?? 6;
    return json({
      templateVersionId: 'v2',
      versionNo: 2,
      status: 'draft',
      templateName: 'Solar and storage',
      jobType: 'PVB',
      sample: { panels: body.panels ?? 22, inverters: body.inverters ?? 1, batteryModules: modules, installers: body.installers ?? 1 },
      requirements: [
        { definitionIds: ['v2-bat-02', 'v2-bat-03'], codes: ['BAT-02', 'BAT-03'], label: 'Storage • battery', roleLabel: 'Technician', quantity: modules * 2, noun: 'items', icon: 'battery', applicable: modules > 0, reason: modules > 0 ? null : 'No battery modules on this job.' },
      ],
      validation: { status: 'passed', passed: true, problems: [], validatedAt: null },
      itemCount: 2,
      stageCount: 1,
    });
  }
  if (path === '/platform/checklist-templates/versions/v2/diff') {
    return json({
      versionId: 'v2',
      versionNo: 2,
      againstVersionId: 'v1',
      againstVersionNo: 1,
      summary: { added: 0, changed: 1, removed: 0 },
      entries: [{ taskCode: 'BAT-03', change: 'changed', field: 'instructions', fieldLabel: 'On-screen instruction', previous: 'Scan each label.', next: 'Scan every module label while the serial is visible.' }],
    });
  }
  if (path === '/platform/checklist-templates/versions/v2/publish' && method === 'POST') return json(detail({ ...draft, status: 'scheduled', statusLabel: 'Scheduled' }));
  if (path === '/platform/checklist-templates/versions/v2/submit' && method === 'POST') return json(detail({ ...draft, status: 'in_review', statusLabel: 'In review' }));
  if (path === '/platform/checklist-templates/versions/v2/definitions/v2-bat-03' && method === 'GET') return json(definition());
  if (path === '/platform/checklist-templates/versions/v2/definitions/v2-bat-03' && method === 'PATCH') return json(definition());
  if (path === '/platform/task-definitions') {
    const stage = call.query.get('stage');
    const rows = [
      {
        definitionId: 'v2-bat-03',
        templateVersionId: 'v2',
        code: 'BAT-03',
        label: 'Battery serials',
        stage: 'storage',
        stageLabel: 'Storage',
        primaryRoleLabel: 'Technician',
        roleLabels: ['Technician', 'Installer'],
        quantityLabel: '1 per module',
        displayOrder: 2,
        latestStatus: 'draft',
        drafts: [{ templateId: 't-pvb', templateName: 'Solar and storage', versionId: 'v2', versionNo: 2, versionStatus: 'draft', definitionId: 'v2-bat-03' }],
        published: [{ templateId: 't-pvb', templateName: 'Solar and storage', versionId: 'v1', versionNo: 1, versionStatus: 'published', definitionId: 'v1-bat-03' }],
      },
      {
        definitionId: 'v1-arr-01',
        templateVersionId: 'v1',
        code: 'ARR-01',
        label: 'Selfie with letterbox',
        stage: 'arrival',
        stageLabel: 'Arrival',
        primaryRoleLabel: 'Installer',
        roleLabels: ['Installer'],
        quantityLabel: '1 per installer',
        displayOrder: 1,
        latestStatus: 'published',
        drafts: [],
        published: [{ templateId: 't-pvb', templateName: 'Solar and storage', versionId: 'v1', versionNo: 1, versionStatus: 'published', definitionId: 'v1-arr-01' }],
      },
    ].filter((r) => !stage || r.stage === stage);
    return json({ items: rows, total: rows.length });
  }
  return json({ statusCode: 404, code: 'NOT_FOUND', message: 'Not found', requestId: 'req-404' }, 404);
}

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const text = request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text();
  const call: Call = {
    method: request.method,
    path: url.pathname.replace(/^\/api\/v1/, ''),
    query: url.searchParams,
    body: text ? JSON.parse(text) : undefined,
    headers: request.headers,
  };
  api.calls.push(call);
  return route(call);
};

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="location">{`${location.pathname}${location.search}`}</output>;
}

function renderAt(path: string) {
  const routes = tasks.routes.map((r) => ({
    ...r,
    path: `/${r.path}`,
    element: (
      <>
        {r.element as ReactNode}
        <LocationProbe />
      </>
    ),
  }));
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <RequireAuth surface="platform">
            <Suspense fallback={<p>Loading page</p>}>
              <Outlet />
            </Suspense>
          </RequireAuth>
        ),
        children: routes,
      },
    ],
    { initialEntries: [path] },
  );
  const client = createApiClient({ surface: 'platform', clientApp: 'super-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ApiProvider client={client} queryClient={queryClient}>
      <AuthProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </AuthProvider>
    </ApiProvider>,
  );
  return router;
}


const callsTo = (method: string, path: string) => api.calls.filter((c) => c.method === method && c.path === path);

beforeEach(() => {
  api.userId = 'u-approver';
  api.permissions = ['platform.templates.read', 'platform.templates.manage', 'platform.templates.publish'];
  api.calls = [];
  api.overrides.clear();
});

// ---- tests -------------------------------------------------------------------------------------------

describe('tasks feature registration', () => {
  it('adds the Task library nav entry for template readers and highlights checklist templates too', () => {
    expect(tasks.nav?.[0]).toMatchObject({ group: 'Configuration', order: 70, to: '/tasks', activePaths: ['/tasks', '/checklist-templates'] });
    expect(tasks.nav?.[0].permission).toEqual(['platform.templates.read', 'platform.templates.manage', 'platform.templates.publish']);
    expect(tasks.routes.map((r) => r.path)).toEqual([
      'tasks',
      'tasks/:templateId/definitions/new',
      'tasks/:templateId/definitions/:definitionId',
      'tasks/:templateId/preview',
      'checklist-templates',
      'checklist-templates/:templateId',
    ]);
  });
});

describe('helpers', () => {
  it('describes the preview sample in words', () => {
    expect(sampleSentence({ panels: 22, inverters: 1, batteryModules: 6, installers: 1 }, true)).toBe('22 panels, one inverter and six battery modules');
    expect(sampleSentence({ panels: 22, inverters: 2, batteryModules: 0, installers: 1 }, false)).toBe('22 panels and two inverters');
  });

  it('computes the S12 example from the preview sample', () => {
    const sample = { panels: 22, inverters: 1, batteryModules: 6, installers: 1 };
    expect(exampleCount('per_module', 'battery', 1, sample)).toBe(6);
    expect(exampleUnit('per_module', 'battery', 'serial_scan', 6)).toBe('modules');
    expect(exampleCount('fixed', null, 1, sample)).toBe(1);
    expect(exampleUnit('fixed', null, 'photo', 1)).toBe('photo');
  });
});

describe('S11 Task library', () => {
  it('lists template versions and task definitions and filters by stage', async () => {
    renderAt('/tasks');
    expect(await screen.findByRole('heading', { name: 'Task library' })).toBeInTheDocument();
    const versions = await screen.findByRole('table', { name: 'Checklist template versions' });
    await waitFor(() => expect(within(versions).getAllByRole('row')).toHaveLength(3));
    expect(within(versions).getByText('Draft')).toBeInTheDocument();
    expect(within(versions).getByText('Published')).toBeInTheDocument();
    const defs = await screen.findByRole('table', { name: 'Task definitions' });
    await waitFor(() => expect(within(defs).getByText('BAT-03')).toBeInTheDocument());
    expect(within(defs).getByText('1 per module')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Stage/ }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Storage' }));
    await waitFor(() => expect(screen.getByLabelText('location')).toHaveTextContent('/tasks?stage=storage'));
    await waitFor(() => expect(api.calls.some((c) => c.path === '/platform/task-definitions' && c.query.get('stage') === 'storage')).toBe(true));
  });

  it('opens the draft copy of a task for editing', async () => {
    renderAt('/tasks');
    const defs = await screen.findByRole('table', { name: 'Task definitions' });
    const row = (await within(defs).findByText('BAT-03')).closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(screen.getByLabelText('location')).toHaveTextContent('/tasks/v2/definitions/v2-bat-03'));
  });

  it('hides Create task for read-only users', async () => {
    api.permissions = ['platform.templates.read'];
    renderAt('/tasks');
    expect(await screen.findByRole('heading', { name: 'Task library' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create task' })).not.toBeInTheDocument();
  });
});

describe('S12 Task definition', () => {
  it('shows the capture rules, example, dependencies and locked code', async () => {
    renderAt('/tasks/v2/definitions/v2-bat-03');
    expect(await screen.findByText('Solar and storage / Draft v2 / Shared across all companies')).toBeInTheDocument();
    expect(screen.getByDisplayValue('BAT-03')).toBeDisabled();
    expect(screen.getByText('Example • 6 modules')).toBeInTheDocument();
    expect(screen.getByText('5 of 6')).toBeInTheDocument();
    expect(screen.getByText('Module label')).toBeInTheDocument();
    expect(screen.getByText('Exact serial match')).toBeInTheDocument();
  });

  it('rejects an accuracy limit above the site radius before saving', async () => {
    renderAt('/tasks/v2/definitions/v2-bat-03');
    const accuracy = await screen.findByLabelText(/GPS accuracy limit/);
    fireEvent.change(accuracy, { target: { value: '80' } });
    fireEvent.blur(accuracy);
    await userEvent.click(screen.getByRole('button', { name: 'Preview task' }));
    expect((await screen.findAllByText("Accuracy limit can't exceed the site radius.")).length).toBeGreaterThan(0);
    expect(callsTo('PATCH', '/platform/checklist-templates/versions/v2/definitions/v2-bat-03')).toHaveLength(0);
  });

  it('saves with the row version and opens the preview', async () => {
    renderAt('/tasks/v2/definitions/v2-bat-03');
    const name = await screen.findByDisplayValue('Battery serials');
    await userEvent.clear(name);
    await userEvent.type(name, 'Battery module serials');
    await userEvent.click(screen.getByRole('button', { name: 'Preview task' }));
    await waitFor(() => expect(screen.getByLabelText('location')).toHaveTextContent('/tasks/v2/preview'));
    const [patch] = callsTo('PATCH', '/platform/checklist-templates/versions/v2/definitions/v2-bat-03');
    expect(patch.body).toMatchObject({ rowVersion: 4, label: 'Battery module serials', quantityRule: 'per_module', quantityCategory: 'battery' });
    expect(patch.body).not.toHaveProperty('code');
  });

  it('maps server field errors to fields (dependency cycle)', async () => {
    api.overrides.set('PATCH /platform/checklist-templates/versions/v2/definitions/v2-bat-03', () =>
      json({ statusCode: 400, code: 'VALIDATION_FAILED', message: 'Dependency cycle: BAT-03 → BAT-02 → BAT-03', fieldErrors: { dependencies: ['Dependency cycle: BAT-03 → BAT-02 → BAT-03'] }, requestId: 'r' }, 400),
    );
    renderAt('/tasks/v2/definitions/v2-bat-03');
    await screen.findByDisplayValue('Battery serials');
    await userEvent.click(screen.getByRole('button', { name: 'Preview task' }));
    expect((await screen.findAllByText('Dependency cycle: BAT-03 → BAT-02 → BAT-03')).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('location')).toHaveTextContent('/tasks/v2/definitions/v2-bat-03');
  });
});

describe('S13 Preview checklist', () => {
  it('shows generated requirements, validation and the readiness approval', async () => {
    renderAt('/tasks/v2/preview');
    expect(await screen.findByText('Solar and storage / v2 draft / 22 panels, one inverter and six battery modules')).toBeInTheDocument();
    expect(await screen.findByText('Storage • battery')).toBeInTheDocument();
    expect(screen.getByText('12 items')).toBeInTheDocument();
    expect(screen.getByText('Checklist validated')).toBeInTheDocument();
    expect(screen.getByText('RR-012 • Battery evidence requirements')).toBeInTheDocument();
  });

  it('blocks the author from publishing and offers Request approval', async () => {
    api.userId = 'u-author';
    renderAt('/tasks/v2/preview');
    const publish = await screen.findByRole('button', { name: 'Publish version 2' });
    expect(publish).toBeDisabled();
    expect(screen.getByText('You authored this draft. Another Super Admin must publish it.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Request approval' }));
    const dialog = await screen.findByRole('dialog', { name: 'Request approval for v2' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Request approval' }));
    await waitFor(() => expect(callsTo('POST', '/platform/checklist-templates/versions/v2/submit')).toHaveLength(1));
    expect(callsTo('POST', '/platform/checklist-templates/versions/v2/submit')[0].body).toEqual({ changeNote: 'Battery wording review.' });
  });

  it('publishes with an effective date, change note and idempotency key', async () => {
    renderAt('/tasks/v2/preview');
    await userEvent.click(await screen.findByRole('button', { name: 'Publish version 2' }));
    const dialog = await screen.findByRole('dialog', { name: 'Publish Solar and storage version 2' });
    expect(within(dialog).getByText('Unchanged — existing jobs keep v1')).toBeInTheDocument();
    expect(await within(dialog).findByText('Changes since v1: 0 added, 1 changed, 0 removed')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish version 2' }));
    await waitFor(() => expect(screen.getByLabelText('location')).toHaveTextContent(/^\/tasks$/));
    const [call] = callsTo('POST', '/platform/checklist-templates/versions/v2/publish');
    expect(call.body).toMatchObject({ changeNote: 'Battery wording review.' });
    expect((call.body as { effectiveFrom: string }).effectiveFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('reads the sample from the query string', async () => {
    renderAt('/tasks/v2/preview?panels=30&inverters=2&modules=0&installers=1');
    expect(await screen.findByText('Solar and storage / v2 draft / 30 panels, two inverters and no battery modules')).toBeInTheDocument();
    expect(await screen.findByText('Not required')).toBeInTheDocument();
  });
});

describe('UI-08 Checklist templates', () => {
  it('shows tab counts and filters versions by status', async () => {
    renderAt('/checklist-templates');
    expect(await screen.findByRole('heading', { name: 'Checklist templates' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('tab', { name: /Drafts/ })).toHaveTextContent('1'));
    await userEvent.click(screen.getByRole('tab', { name: /Drafts/ }));
    await waitFor(() => expect(screen.getByLabelText('location')).toHaveTextContent('/checklist-templates?status=drafts'));
    const table = screen.getByRole('table', { name: 'Checklist template versions' });
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(2));
  });
});

describe('UI-08-A Checklist template versions', () => {
  it('submits a draft for approval with a nominated approver', async () => {
    api.userId = 'u-author';
    renderAt('/checklist-templates/t-pvb?version=v2');
    expect(await screen.findByRole('heading', { name: 'Solar and storage' })).toBeInTheDocument();
    const approver = await screen.findByLabelText(/Approver/);
    await waitFor(() => expect(within(approver).getByRole('option', { name: 'Morgan Ellis • Compliance' })).toBeInTheDocument());
    await userEvent.selectOptions(approver, 'u-approver');
    await userEvent.click(screen.getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(callsTo('POST', '/platform/checklist-templates/versions/v2/submit')).toHaveLength(1));
    expect(callsTo('POST', '/platform/checklist-templates/versions/v2/submit')[0].body).toEqual({ changeNote: 'Battery wording review.', approverId: 'u-approver' });
  });

  it('compares the version with its baseline', async () => {
    renderAt('/checklist-templates/t-pvb?version=v2');
    await userEvent.click(await screen.findByRole('button', { name: 'Compare with v1' }));
    const table = await screen.findByRole('table', { name: 'Changes in v2 from v1' });
    await waitFor(() => expect(within(table).getByText('On-screen instruction')).toBeInTheDocument());
    expect(within(table).getByText('Changed')).toBeInTheDocument();
  });
});
