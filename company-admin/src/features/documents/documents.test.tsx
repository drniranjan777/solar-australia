import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { createApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import jobs from '../jobs/index';
import documents from './index';
import { sendToSignedTargets, type CompanyDocumentsResponse, type DocumentUploadPlan, type JobDocumentDetailResponse, type JobDocumentListResponse, type JobDocumentRow, type MissingDocumentsResponse } from './api';
import { uploadErrorMessage } from './labels';
import { json, makeFetch, type Call } from './testFixtures';

vi.mock('@solara/web-auth', () => ({
  useStepUp: () => <T,>(action: () => Promise<T>) => action(),
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../jobs/wizard/PinMap', () => ({ default: () => null }));

const calls: Call[] = [];
const ALL = ['jobs.read', 'documents.read', 'documents.upload', 'documents.review'];
let permissions = [...ALL];
const summary = { id: 'j-1', jobNumber: 'SL-1048', name: 'Linden Road solar', status: 'in_progress', installationDate: '2026-12-16', siteState: 'VIC', siteTimezone: 'Australia/Melbourne' };

function row(overrides: Partial<JobDocumentRow> = {}): JobDocumentRow {
  return {
    id: 'd-1',
    jobId: 'j-1',
    seriesId: 'd-1',
    group: 'coes',
    groupLabel: 'CES form',
    docType: 'coes',
    title: 'COES',
    fileName: 'COES-48291.pdf',
    contentType: 'application/pdf',
    sizeBytes: 482_000,
    versionNo: 2,
    versionLabel: 'v2',
    isDefault: true,
    uploadedAt: '2026-12-16T05:12:00Z',
    uploadedBy: { userId: 'u-leo', name: 'Leo Chen' },
    source: 'web',
    scanStatus: 'clean',
    reviewStatus: 'pending',
    displayState: 'pending',
    certificateReference: 'VIC-COES-48291',
    issueDate: '2026-12-16',
    returnReason: null,
    supersededAt: null,
    rowVersion: 3,
    ...overrides,
  };
}

const allowedUpload = { allowed: true, reason: null, maxBytes: 25 * 1024 * 1024, allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'] };
let list: JobDocumentListResponse;
function listOf(items: JobDocumentRow[], coesState: 'missing' | 'pending' | 'reviewed' = 'pending'): JobDocumentListResponse {
  return {
    job: summary,
    items,
    counts: { all: items.length, coes: items.filter((i) => i.group === 'coes').length, stc_form: 0, other: items.filter((i) => i.group === 'other').length },
    requirements: [{ group: 'coes', required: true, notRequiredReason: null, state: coesState, defaultDocumentId: coesState === 'missing' ? null : 'd-1' }],
    upload: allowedUpload,
    canReview: true,
  };
}

function detail(overrides: Partial<JobDocumentDetailResponse> = {}): JobDocumentDetailResponse {
  return {
    job: summary,
    document: row(),
    scanDetail: null,
    scanCheckedAt: '2026-12-16T05:13:00Z',
    reviewedBy: null,
    reviewedAt: null,
    submittedBy: { userId: 'u-leo', name: 'Leo Chen', externalName: null },
    lockedAt: null,
    lockedReason: null,
    versions: [
      { id: 'd-1', versionNo: 2, versionLabel: 'v2', fileName: 'COES-48291.pdf', uploadedAt: '2026-12-16T05:12:00Z', uploadedByName: 'Leo Chen', displayState: 'pending', isDefault: true, current: true },
      { id: 'd-0', versionNo: 1, versionLabel: 'v1', fileName: 'COES-old.pdf', uploadedAt: '2026-12-15T05:12:00Z', uploadedByName: 'Leo Chen', displayState: 'superseded', isDefault: false, current: false },
    ],
    submitters: [{ userId: 'u-leo', name: 'Leo Chen', roleLabel: 'Installer' }],
    actions: { canReview: true, reviewBlockedReason: null, canOpenFile: true, fileBlockedReason: null, canUploadNewVersion: true },
    ...overrides,
  };
}

const companyList: CompanyDocumentsResponse = {
  items: [{ ...row(), job: { id: 'j-1', jobNumber: 'SL-1048', name: 'Linden Road solar', suburb: 'Brighton' } }],
  page: 1,
  pageSize: 25,
  total: 1,
  counts: { all: 3, coes: 1, stc_form: 1, other: 1, missing: 2 },
  uploaders: [{ userId: 'u-leo', name: 'Leo Chen' }],
};
const missing: MissingDocumentsResponse = {
  items: [
    { jobId: 'j-2', jobNumber: 'SL-1050', jobName: null, customerName: 'Sam Lee', suburb: 'Sandringham', group: 'coes', groupLabel: 'CES form', requiredFor: 'Approval', state: 'missing', documentId: null },
    { jobId: 'j-3', jobNumber: 'SL-1051', jobName: null, customerName: 'Ann Ito', suburb: 'Hampton', group: 'coes', groupLabel: 'CES form', requiredFor: 'Approval', state: 'returned', documentId: 'd-9' },
  ],
  page: 1,
  pageSize: 25,
  total: 2,
  counts: companyList.counts,
};

const fakeFetch = makeFetch(
  calls,
  () => permissions,
  ({ method, path, query, body }) => {
    if (path === '/jobs/j-1/documents' && method === 'GET') {
      const g = query.get('group');
      return json(g ? { ...list, items: list.items.filter((i) => i.group === g) } : list);
    }
    if (path === '/jobs/j-1/documents/d-1' && method === 'GET') return json(detail());
    if (path === '/jobs/j-1/documents/d-1/review' && method === 'PATCH') {
      if (body.expectedVersion !== 3) return json({ statusCode: 409, code: 'STALE_VERSION', message: 'Stale', requestId: 'r' }, 409);
      return json(detail({ document: row({ reviewStatus: body.reviewOutcome, displayState: body.reviewOutcome === 'returned' ? 'returned' : 'reviewed', rowVersion: 4 }) }));
    }
    if (path === '/jobs/j-1/documents/uploads' && method === 'POST') {
      const plan: DocumentUploadPlan = { uploadId: 'up-1', status: 'open', mode: 'single', partSize: body.sizeBytes, partCount: 1, expiresAt: '2026-12-20T00:00:00Z', resumed: false, putUrl: 'https://storage.test/put/up-1', headers: { 'Content-Type': body.mimeType }, parts: [], uploadedParts: [] };
      return json(plan, 201);
    }
    if (path === '/jobs/j-1/documents' && method === 'POST') return json(detail({ document: row({ id: 'd-7', group: body.group, fileName: 'site-plan.pdf', displayState: 'scanning', scanStatus: 'pending' }) }), 201);
    if (path === '/jobs/j-1/documents/d-7' && method === 'GET') return json(detail({ document: row({ id: 'd-7', group: 'other', fileName: 'site-plan.pdf', displayState: 'scanning', scanStatus: 'pending' }) }));
    if (path === '/documents') return json(companyList);
    if (path === '/documents/missing') return json(missing);
    return undefined;
  },
);

function renderAt(path: string) {
  const router = createMemoryRouter([...jobs.routes, ...documents.routes, { path: '*', element: <p>Elsewhere</p> }], { initialEntries: [path] });
  const client = createApiClient({ surface: 'company', clientApp: 'company-admin', fetch: fakeFetch });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(ApiProvider, { client, queryClient }, createElement(AuthProvider, null, createElement(ToastProvider, null, createElement(RouterProvider, { router })))));
  return router;
}
const last = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1);

beforeEach(() => {
  calls.length = 0;
  permissions = [...ALL];
  list = listOf([row(), row({ id: 'd-0', versionNo: 1, versionLabel: 'v1', fileName: 'COES-old.pdf', isDefault: false, displayState: 'superseded' })]);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('module registration', () => {
  it('registers the workspace tab, C34 child routes and /documents with permissions', () => {
    const workspace = documents.routes.find((r) => r.path === '/jobs/:jobId')!;
    expect(workspace.children!.map((c) => [c.path, (c.handle as { permission: string }).permission])).toEqual([
      ['documents', ['documents.read']],
      ['documents/new', 'documents.upload'],
      ['documents/:documentId', 'documents.read'],
    ]);
    expect(documents.routes.find((r) => r.path === '/documents')!.handle).toMatchObject({ permission: 'documents.read' });
    expect(documents.nav![0]).toMatchObject({ to: '/documents', permission: 'documents.read' });
  });
});

describe('C17 job documents', () => {
  it('lists files and versions with review state and switches group via the URL', async () => {
    const router = renderAt('/jobs/j-1/documents');
    const table = await screen.findByRole('table', { name: 'Files and versions' });
    expect(await within(table).findByText('COES-48291.pdf')).toBeInTheDocument();
    expect(within(table).getByText('Superseded')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Upload certificate' })).toHaveAttribute('href', '/jobs/j-1/documents/new?group=coes');
    expect(screen.getByRole('link', { name: 'Review certificate' })).toHaveAttribute('href', '/jobs/j-1/documents/d-1');
    expect(screen.getByText(/Upload the issued Victorian Certificate of Electrical Safety/)).toBeInTheDocument();
    expect(screen.queryByText('COES required')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: /Other/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?group=other'));
    await waitFor(() => expect(last('GET', '/jobs/j-1/documents')!.query.get('group')).toBe('other'));
  });

  it('shows the COES required alert when the certificate is missing and the lock reason when uploads are closed', async () => {
    list = { ...listOf([], 'missing'), upload: { ...allowedUpload, allowed: false, reason: 'Documents are locked because the job is cancelled.' } };
    renderAt('/jobs/j-1/documents');
    expect(await screen.findByText('COES required')).toBeInTheDocument();
    expect(screen.getByText('Documents are locked because the job is cancelled.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Upload certificate' })).not.toBeInTheDocument();
  });

  it('uploads a supporting document: hash, signed PUT, register, then opens it', async () => {
    const put = vi.fn(async () => new Response(null, { status: 200, headers: { ETag: '"abc"' } }));
    vi.stubGlobal('fetch', put);
    const router = renderAt('/jobs/j-1/documents');
    await screen.findByText('COES-48291.pdf');
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(['%PDF-1.7 site plan'], 'site-plan.pdf', { type: 'application/pdf' })] } });
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1/documents/d-7'));
    const open = last('POST', '/jobs/j-1/documents/uploads')!;
    expect(open.body).toMatchObject({ fileName: 'site-plan.pdf', mimeType: 'application/pdf', group: 'other' });
    expect(open.body.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(open.headers.get('Idempotency-Key')).toBeTruthy();
    expect(put).toHaveBeenCalledWith('https://storage.test/put/up-1', expect.objectContaining({ method: 'PUT' }));
    expect(last('POST', '/jobs/j-1/documents')!.body).toMatchObject({ uploadId: 'up-1', group: 'other' });
  });
});

describe('C34 document review', () => {
  it('returns a certificate with a reason and goes back to C17 with a toast', async () => {
    const router = renderAt('/jobs/j-1/documents/d-1');
    expect(await screen.findByText('External COES record')).toBeInTheDocument();
    expect(screen.getByText(/v1 • superseded/)).toBeInTheDocument();
    expect(screen.getByText('External document only')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(/Review outcome/), 'returned');
    await userEvent.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Explain why the document is returned (10–500 characters).')).toBeInTheDocument();
    expect(last('PATCH', '/jobs/j-1/documents/d-1/review')).toBeUndefined();
    await userEvent.type(screen.getByLabelText(/Reason for return/), 'Issue date does not match the installation.');
    await userEvent.click(screen.getByRole('button', { name: 'Save review' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/j-1/documents'));
    expect(router.state.location.search).toBe('?highlight=d-1');
    expect(last('PATCH', '/jobs/j-1/documents/d-1/review')!.body).toEqual({
      expectedVersion: 3,
      group: 'coes',
      certificateReference: 'VIC-COES-48291',
      issueDate: '2026-12-16',
      submittedBy: { userId: 'u-leo' },
      isDefault: true,
      reviewOutcome: 'returned',
      returnReason: 'Issue date does not match the installation.',
      notify: true,
    });
    expect(await screen.findByText('Review saved')).toBeInTheDocument();
  });

  it('requires the certificate reference for a COES record', async () => {
    renderAt('/jobs/j-1/documents/d-1');
    const reference = await screen.findByLabelText(/Certificate reference/);
    await userEvent.clear(reference);
    await userEvent.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Enter the certificate reference.')).toBeInTheDocument();
    expect(last('PATCH', '/jobs/j-1/documents/d-1/review')).toBeUndefined();
  });

  it('opens the upload mode with the requested group', async () => {
    renderAt('/jobs/j-1/documents/new?group=coes');
    expect(await screen.findByText('External COES record')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save document' }));
    expect(await screen.findByText('Choose the issued document to upload.')).toBeInTheDocument();
    expect(screen.getByText('Enter the certificate reference.')).toBeInTheDocument();
    expect(last('POST', '/jobs/j-1/documents/uploads')).toBeUndefined();
  });
});

describe('UI-CA-08 documents', () => {
  it('lists documents across jobs with group counts and filters', async () => {
    renderAt('/documents');
    const table = await screen.findByRole('table', { name: 'Documents' });
    expect(await within(table).findByText('COES-48291.pdf')).toBeInTheDocument();
    expect(within(table).getByText('SL-1048')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Missing/ })).toHaveTextContent('2');
    expect(last('GET', '/documents')!.query.get('reviewStatus')).toBe('current');
  });

  it('shows the missing documents tab with upload and review actions', async () => {
    renderAt('/documents?tab=missing');
    const table = await screen.findByRole('table', { name: 'Missing documents' });
    expect(await within(table).findByText('SL-1050')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Upload CES form for SL-1050' })).toHaveAttribute('href', '/jobs/j-2/documents/new?group=coes');
    expect(within(table).getByRole('link', { name: 'Review' })).toHaveAttribute('href', '/jobs/j-3/documents/d-9');
  });

  it('hides the upload action without documents.upload', async () => {
    permissions = ['jobs.read', 'documents.read'];
    renderAt('/documents?tab=missing');
    const table = await screen.findByRole('table', { name: 'Missing documents' });
    await within(table).findByText('SL-1050');
    expect(within(table).queryByRole('link', { name: /Upload/ })).not.toBeInTheDocument();
  });
});

describe('upload helpers', () => {
  it('sends multipart parts in order and collects ETags', async () => {
    const seen: Array<[string, number]> = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push([url, (init.body as Blob).size]);
      return new Response(null, { status: 200, headers: { ETag: `"e-${seen.length}"` } });
    }) as unknown as typeof fetch;
    const plan: DocumentUploadPlan = {
      uploadId: 'u',
      status: 'open',
      mode: 'multipart',
      partSize: 4,
      partCount: 3,
      expiresAt: '',
      resumed: true,
      putUrl: null,
      headers: {},
      parts: [
        { partNo: 2, sizeBytes: 4, url: 'p2', headers: {}, expiresAt: '' },
        { partNo: 3, sizeBytes: 2, url: 'p3', headers: {}, expiresAt: '' },
      ],
      uploadedParts: [{ partNo: 1, size: 4 }],
    };
    const progress: number[] = [];
    const parts = await sendToSignedTargets(plan, new Blob(['0123456789']), (sent) => progress.push(sent), fetchImpl);
    expect(seen).toEqual([
      ['p2', 4],
      ['p3', 2],
    ]);
    expect(parts).toEqual([
      { partNo: 2, etag: '"e-1"' },
      { partNo: 3, etag: '"e-2"' },
    ]);
    expect(progress).toEqual([8, 10]);
  });

  it('maps upload failures to the spec copy', () => {
    const limits = { maxBytes: 25 * 1024 * 1024, allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'] };
    expect(uploadErrorMessage(new TypeError('x'), limits)).toBe('Upload interrupted. Try again.');
  });
});
