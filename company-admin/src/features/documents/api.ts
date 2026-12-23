import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ApiClient, newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { compressImage } from '@solara/ui';

/*
 * Response types mirror backend/src/modules/documents/dto/documents.response.ts field for field.
 */

export type DocumentGroup = 'coes' | 'stc_form' | 'other';
export type DocumentListGroup = 'all' | DocumentGroup;
export type DocumentDisplayState = 'reviewed' | 'pending' | 'returned' | 'superseded' | 'scanning' | 'blocked';
export type ReviewOutcome = 'pending' | 'accepted' | 'returned';
export type ReviewFilter = DocumentDisplayState | 'current' | 'all';

export type DocumentPerson = Schemas['DocumentPerson'];

export interface JobDocumentRow {
  id: string;
  jobId: string;
  seriesId: string;
  group: DocumentGroup;
  groupLabel: string;
  docType: string;
  title: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  versionNo: number;
  versionLabel: string;
  isDefault: boolean;
  uploadedAt: string;
  uploadedBy: DocumentPerson;
  source: string;
  scanStatus: string;
  reviewStatus: ReviewOutcome;
  displayState: DocumentDisplayState;
  certificateReference: string | null;
  issueDate: string | null;
  returnReason: string | null;
  supersededAt: string | null;
  rowVersion: number;
}

export interface DocumentJobSummary {
  id: string;
  jobNumber: string;
  name: string | null;
  status: string;
  installationDate: string | null;
  siteState: string | null;
  siteTimezone: string | null;
}

export type DocumentGroupCounts = Schemas['DocumentGroupCounts'];

export type DocumentRequirement = Schemas['DocumentRequirement'];

export type UploadAvailability = Schemas['UploadAvailability'];

export interface JobDocumentListResponse {
  job: DocumentJobSummary;
  items: JobDocumentRow[];
  counts: DocumentGroupCounts;
  requirements: DocumentRequirement[];
  upload: UploadAvailability;
  canReview: boolean;
}

export type UploadTarget = Schemas['UploadTarget'];

export interface DocumentUploadPlan {
  uploadId: string;
  status: string;
  mode: 'single' | 'multipart';
  partSize: number;
  partCount: number;
  expiresAt: string;
  resumed: boolean;
  putUrl: string | null;
  headers: Record<string, string>;
  parts: UploadTarget[];
  uploadedParts: Array<{ partNo: number; size: number }>;
}

export type DocumentVersionItem = Schemas['DocumentVersionItem'];

export type SubmitterOption = Schemas['SubmitterOption'];

export type DocumentActions = Schemas['DocumentActions'];

export interface JobDocumentDetailResponse {
  job: DocumentJobSummary;
  document: JobDocumentRow;
  scanDetail: string | null;
  scanCheckedAt: string | null;
  reviewedBy: DocumentPerson | null;
  reviewedAt: string | null;
  submittedBy: { userId: string | null; name: string | null; externalName: string | null };
  lockedAt: string | null;
  lockedReason: string | null;
  versions: DocumentVersionItem[];
  submitters: SubmitterOption[];
  actions: DocumentActions;
}

export type SignedFileLink = Schemas['SignedFileLink'];

export interface CompanyDocumentRow extends JobDocumentRow {
  job: { id: string; jobNumber: string; name: string | null; suburb: string | null };
}

export type CompanyDocumentCounts = Schemas['CompanyDocumentCounts'];

export interface CompanyDocumentsResponse {
  items: CompanyDocumentRow[];
  page: number;
  pageSize: number;
  total: number;
  counts: CompanyDocumentCounts;
  uploaders: DocumentPerson[];
}

export type MissingDocumentRow = Schemas['MissingDocumentRow'];

export type MissingDocumentsResponse = Schemas['MissingDocumentsResponse'];

export interface ReviewDocumentInput {
  expectedVersion: number;
  group: DocumentGroup;
  certificateReference?: string | null;
  issueDate?: string | null;
  submittedBy?: { userId?: string | null; externalName?: string | null };
  isDefault: boolean;
  reviewOutcome: ReviewOutcome;
  returnReason?: string | null;
  notify?: boolean;
}

export interface CompanyDocumentsQuery {
  page?: number;
  pageSize?: number;
  q?: string;
  group?: DocumentListGroup;
  reviewStatus?: ReviewFilter;
  uploadedBy?: string;
  from?: string;
  to?: string;
}

export const documentKeys = {
  all: ['documents'] as const,
  job: (jobId: string) => ['documents', 'job', jobId] as const,
  jobList: (jobId: string, group: DocumentListGroup) => ['documents', 'job', jobId, 'list', group] as const,
  detail: (jobId: string, documentId: string) => ['documents', 'job', jobId, 'detail', documentId] as const,
  company: (query: CompanyDocumentsQuery) => ['documents', 'company', query] as const,
  missing: (query: { page?: number; q?: string }) => ['documents', 'missing', query] as const,
};

export function useJobDocuments(jobId: string, group: DocumentListGroup) {
  const client = useApiClient();
  return useQuery({
    queryKey: documentKeys.jobList(jobId, group),
    queryFn: () => client.request<JobDocumentListResponse>(`/jobs/${jobId}/documents`, { query: { group: group === 'all' ? undefined : group } }),
    placeholderData: keepPreviousData,
    // Poll while a file safety check is running so "Scanning" turns into a result without a reload.
    refetchInterval: (q) => (q.state.data?.items.some((i) => i.displayState === 'scanning') ? 4000 : false),
  });
}

export function useJobDocument(jobId: string, documentId: string | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: documentKeys.detail(jobId, documentId ?? ''),
    queryFn: () => client.request<JobDocumentDetailResponse>(`/jobs/${jobId}/documents/${documentId}`),
    enabled: Boolean(documentId),
    refetchInterval: (q) => (q.state.data?.document.displayState === 'scanning' ? 4000 : false),
  });
}

export function useCompanyDocuments(query: CompanyDocumentsQuery, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: documentKeys.company(query),
    queryFn: () => client.request<CompanyDocumentsResponse>('/documents', { query: { ...query } }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useMissingDocuments(query: { page?: number; pageSize?: number; q?: string }, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: documentKeys.missing(query),
    queryFn: () => client.request<MissingDocumentsResponse>('/documents/missing', { query: { ...query } }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useReviewDocument(jobId: string, documentId: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ReviewDocumentInput) =>
      client.request<JobDocumentDetailResponse>(`/jobs/${jobId}/documents/${documentId}/review`, { method: 'PATCH', body }),
    onSuccess: (data) => {
      qc.setQueryData(documentKeys.detail(jobId, documentId), data);
      void qc.invalidateQueries({ queryKey: documentKeys.all });
    },
  });
}

/** Opens a short-lived signed link to the file in a new tab (the server logs every link). */
export function useOpenDocumentFile(jobId: string) {
  const client = useApiClient();
  return useMutation({
    mutationFn: async (documentId: string) => {
      // Open the tab synchronously (popup blockers), then point it at the signed link.
      const tab = typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null;
      try {
        const link = await client.request<SignedFileLink>(`/jobs/${jobId}/documents/${documentId}/file`);
        if (tab) {
          tab.opener = null;
          tab.location.href = link.url;
        }
        return link;
      } catch (e) {
        tab?.close();
        throw e;
      }
    },
  });
}

// ------------------------------------------------------------------ uploads

function readBytes(file: Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('The file couldn’t be read.'));
    reader.readAsArrayBuffer(file);
  });
}

export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(await readBytes(file)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export class UploadInterruptedError extends Error {
  constructor() {
    super('Upload interrupted. Try again.');
    this.name = 'UploadInterruptedError';
  }
}

/** Sends the bytes to the signed targets of the plan; returns the parts (multipart) for registration. */
export async function sendToSignedTargets(
  plan: DocumentUploadPlan,
  file: Blob,
  onProgress?: (sentBytes: number, totalBytes: number) => void,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<Array<{ partNo: number; etag: string }> | undefined> {
  const put = async (url: string, headers: Record<string, string>, body: Blob) => {
    let res: Response;
    try {
      res = await fetchImpl(url, { method: 'PUT', headers, body });
    } catch {
      throw new UploadInterruptedError();
    }
    if (!res.ok) throw new UploadInterruptedError();
    return res.headers.get('ETag') ?? '';
  };
  if (plan.mode === 'single') {
    if (plan.putUrl) {
      onProgress?.(0, file.size);
      await put(plan.putUrl, plan.headers, file);
    }
    onProgress?.(file.size, file.size);
    return undefined;
  }
  let sent = plan.uploadedParts.reduce((n, p) => n + p.size, 0);
  const parts: Array<{ partNo: number; etag: string }> = [];
  for (const target of plan.parts) {
    const start = (target.partNo - 1) * plan.partSize;
    const etag = await put(target.url, target.headers, file.slice(start, start + target.sizeBytes));
    parts.push({ partNo: target.partNo, etag });
    sent += target.sizeBytes;
    onProgress?.(sent, file.size);
  }
  return parts;
}

export interface UploadDocumentInput {
  file: File;
  group: DocumentGroup;
  certificateReference?: string | null;
  issueDate?: string | null;
  replacesDocumentId?: string | null;
}

/**
 * C17 / C34 upload: images are compressed → SHA-256 in the browser → POST …/documents/uploads → PUT to the signed URL(s) →
 * POST …/documents (server verifies size, hash and type, then queues the file safety check).
 * The same idempotency key resumes an interrupted upload.
 */
export async function uploadJobDocument(
  client: ApiClient,
  jobId: string,
  input: UploadDocumentInput,
  options: { idempotencyKey?: string; onProgress?: (sent: number, total: number) => void; fetchImpl?: typeof fetch } = {},
): Promise<JobDocumentDetailResponse> {
  const key = options.idempotencyKey ?? newIdempotencyKey();
  const file = await compressImage(input.file);
  const plan = await client.request<DocumentUploadPlan>(`/jobs/${jobId}/documents/uploads`, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    body: { fileName: file.name, mimeType: file.type || 'application/octet-stream', sizeBytes: file.size, sha256: await sha256Hex(file), group: input.group },
  });
  const parts = await sendToSignedTargets(plan, file, options.onProgress, options.fetchImpl);
  return client.request<JobDocumentDetailResponse>(`/jobs/${jobId}/documents`, {
    method: 'POST',
    headers: { 'Idempotency-Key': `${key}:register` },
    body: {
      uploadId: plan.uploadId,
      group: input.group,
      certificateReference: input.certificateReference || undefined,
      issueDate: input.issueDate || undefined,
      replacesDocumentId: input.replacesDocumentId || undefined,
      parts,
    },
  });
}

export function useUploadDocument(jobId: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { input: UploadDocumentInput; idempotencyKey: string; onProgress?: (sent: number, total: number) => void }) =>
      uploadJobDocument(client, jobId, args.input, { idempotencyKey: args.idempotencyKey, onProgress: args.onProgress }),
    onSuccess: (data) => {
      qc.setQueryData(documentKeys.detail(jobId, data.document.id), data);
      void qc.invalidateQueries({ queryKey: documentKeys.all });
    },
  });
}

export { newIdempotencyKey };
