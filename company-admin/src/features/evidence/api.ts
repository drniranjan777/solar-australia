import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

/*
 * Response types mirror backend/src/modules/evidence/dto/evidence.response.ts field for field
 * (the integrator regenerates the typed client; pages call client.request<T>() meanwhile).
 */

export type TaskStage = 'arrival' | 'baseline' | 'equipment' | 'installation' | 'storage' | 'completion';
export type GalleryStatusFilter = 'synced' | 'pending_review' | 'accepted' | 'flagged' | 'returned' | 'restricted';
export type OverlayState = 'restricted_review' | 'out_of_range' | 'poor_accuracy' | 'accuracy_unknown' | 'stale' | 'mock_location' | 'precise_off' | 'no_site_pin' | 'no_fix' | 'synced';
export type ReviewStatus = 'pending' | 'accepted' | 'flagged' | 'returned' | 'on_hold' | 'superseded' | 'duplicate_blocked';

export type SignedUrlResponse = Schemas['SignedUrlResponse'];

export interface GalleryItem {
  assetId: string;
  reference: string;
  caption: string;
  kind: string;
  taskId: string;
  taskCode: string;
  taskLabel: string;
  stage: string;
  stageLabel: string;
  slotNo: number;
  slotLabel: string | null;
  capturedAt: string;
  capturedAtLocal: string;
  capturedByName: string | null;
  distanceM: number | null;
  radiusM: number | null;
  locationStatus: string;
  overlayState: OverlayState | string;
  reviewStatus: ReviewStatus | string;
  restrictedReason: string | null;
  flags: string[];
  integrityOk: boolean;
  serial: string | null;
  previewUrl: string | null;
  rowVersion: number;
}

export type MissingSlot = Schemas['MissingSlot'];

export type FilterOption = Schemas['FilterOption'];

export type GalleryFilters = Schemas['GalleryFilters'];

export type GalleryCounts = Schemas['GalleryCounts'];

export interface SerialRegisterEntry {
  serialId: string;
  serial: string;
  slotNo: number;
  slotLabel: string | null;
  status: string;
  formatCheck: string;
  captureMethod: string;
  symbology: string | null;
  duplicateScope: string | null;
  restrictedReason: string | null;
  capturedAt: string;
  capturedAtLocal: string;
  capturedByName: string | null;
  frameAssetId: string;
  labelAssetId: string | null;
  correctionNote: string | null;
  rowVersion: number;
}

export interface SerialRegisterLine {
  equipmentLineId: string;
  category: string;
  productLabel: string;
  taskId: string;
  taskLabel: string;
  required: number;
  captured: number;
  accepted: number;
  missing: number;
  duplicates: number;
  serials: SerialRegisterEntry[];
}

export interface SerialRegisterResponse {
  lines: SerialRegisterLine[];
  required: number;
  captured: number;
  accepted: number;
  timezone: string;
}

export interface GalleryResponse {
  items: GalleryItem[];
  nextCursor: string | null;
  counts: GalleryCounts;
  missingSlots: MissingSlot[];
  serialRegister: SerialRegisterResponse;
  filters: GalleryFilters;
  timezone: string;
  sitePinConfirmed: boolean;
  canReview: boolean;
  canViewOriginal: boolean;
  jobVersion: number;
}

export type AllowedDecision = Schemas['AllowedDecision'];

export type ViewerAllowed = Schemas['ViewerAllowed'];

export interface ViewerLocation {
  status: string;
  reason: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  fixAgeS: number | null;
  fixAt: string | null;
  provider: string | null;
  mock: boolean;
  siteLatitude: number | null;
  siteLongitude: number | null;
  sitePinVersion: number | null;
  distanceM: number | null;
  deviceDistanceM: number | null;
  radiusM: number | null;
  accuracyLimitM: number | null;
  maxFixAgeS: number | null;
  withinRadius: boolean | null;
  exceptionAccepted: boolean;
}

export interface ViewerCapture {
  captureSource: string;
  methodLabel: string;
  deviceCapturedAt: string;
  deviceLocalTime: string;
  capturedAtLocal: string;
  serverReceivedAt: string;
  serverReceivedAtLocal: string;
  clockDriftS: number | null;
  capturedByName: string | null;
  deviceLabel: string | null;
  appVersion: string | null;
  connectivity: string;
  cameraFacing: string | null;
  widthPx: number | null;
  heightPx: number | null;
  contentType: string;
  byteSize: number;
}

export type ViewerIntegrity = Schemas['ViewerIntegrity'];

export interface ViewerSerial {
  serialId: string;
  serial: string;
  decodedValue: string | null;
  captureMethod: string;
  symbology: string | null;
  formatCheck: string;
  serialPattern: string | null;
  status: string;
  duplicateScope: string | null;
  duplicateJobNumber: string | null;
  correctionReason: string | null;
  correctionNote: string | null;
  productLabel: string | null;
  rowVersion: number;
}

export type ViewerAttempt = Schemas['ViewerAttempt'];

export type ViewerDecision = Schemas['ViewerDecision'];

export interface EvidenceViewerResponse {
  assetId: string;
  reference: string;
  title: string;
  caption: string;
  kind: string;
  job: { id: string; jobNumber: string; status: string; version: number; locked: boolean };
  task: { id: string; code: string; label: string; stage: string; stageLabel: string; groupLabel: string | null; evidenceType: string; status: string; requiredQuantity: number; acceptedQuantity: number };
  slot: { slotNo: number; label: string | null };
  capture: ViewerCapture;
  location: ViewerLocation;
  integrity: ViewerIntegrity;
  serial: ViewerSerial | null;
  attempts: ViewerAttempt[];
  decisions: ViewerDecision[];
  reviewStatus: ReviewStatus | string;
  reviewNote: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  overlayState: OverlayState | string;
  restrictedReason: string | null;
  restrictedReasonLabel: string | null;
  restrictedReleased: boolean;
  flags: string[];
  supersededByAssetId: string | null;
  previewUrl: string | null;
  previewExpiresAt: string | null;
  previousAssetId: string | null;
  nextAssetId: string | null;
  allowed: ViewerAllowed;
  rowVersion: number;
  timezone: string;
}

export interface DecisionTask {
  id: string;
  status: string;
  acceptedQuantity: number;
  requiredQuantity: number;
}

export interface AssetDecisionResult {
  assetId: string;
  reviewStatus: string;
  rowVersion: number;
  restrictedReason: string | null;
  restrictedReleased: boolean;
  task: DecisionTask;
}

export interface BulkDecisionResult {
  bulkDecisionId: string;
  accepted: string[];
  skipped: Array<{ assetId: string; reason: string }>;
}

export interface SerialDecisionResult {
  serialId: string;
  status: string;
  rowVersion: number;
  task: DecisionTask;
}

export interface ExportResponse {
  exportId: string;
  status: 'queued' | 'building' | 'ready' | 'failed' | 'expired' | string;
  assetCount: number;
  includeMetadata: boolean;
  byteSize: number | null;
  sha256: string | null;
  expiresAt: string | null;
  failureReason: string | null;
  downloadCount: number;
  createdAt: string;
}

export type EvidenceReviewTab = 'needs_review' | 'flagged' | 'missing' | 'complete' | 'all';

export type EvidenceReviewRow = Schemas['EvidenceReviewRow'];

export type EvidenceReviewTabCounts = Record<EvidenceReviewTab, number>;

export type EvidenceReviewPage = Schemas['EvidenceReviewPage'];

export interface GalleryQuery {
  q?: string;
  stage?: string;
  installerId?: string;
  status?: string;
  taskId?: string;
  equipmentLineId?: string;
  /** C13 section: equipment and site tiles, or installer attendance selfies. */
  section?: 'equipment' | 'attendance';
}

export interface EvidenceReviewQuery {
  tab: EvidenceReviewTab;
  q?: string;
  jobType?: string;
  installerId?: string;
  installedFrom?: string;
  installedTo?: string;
  page: number;
  pageSize: number;
}

export interface AssetDecisionInput {
  decision: 'accept' | 'flag' | 'release';
  note?: string;
  reasonCode?: string;
  confirmations?: string[];
  expectedVersion: number;
}

export interface SerialDecisionInput {
  decision: 'accept' | 'reject' | 'release';
  note?: string;
  expectedVersion: number;
}

export const GALLERY_PAGE_SIZE = 24;

export const evidenceKeys = {
  all: ['evidence'] as const,
  job: (jobId: string) => ['evidence', 'job', jobId] as const,
  gallery: (jobId: string, query: GalleryQuery) => ['evidence', 'job', jobId, 'gallery', query] as const,
  viewer: (jobId: string, assetId: string) => ['evidence', 'job', jobId, 'asset', assetId] as const,
  exportJob: (jobId: string, exportId: string) => ['evidence', 'job', jobId, 'export', exportId] as const,
  review: (query: EvidenceReviewQuery) => ['evidence', 'review', query] as const,
};

/** C13 gallery, 24 tiles per page ("Load more" fetches the next cursor). */
export function useGallery(jobId: string, query: GalleryQuery) {
  const client = useApiClient();
  return useInfiniteQuery({
    queryKey: evidenceKeys.gallery(jobId, query),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      client.request<GalleryResponse>(`/jobs/${jobId}/evidence`, { query: { ...query, limit: GALLERY_PAGE_SIZE, cursor: pageParam ?? undefined } }),
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  });
}

/** C14/C39/C41/C42 viewer. Signed preview links are short-lived, so the data refreshes on focus. */
export function useEvidenceViewer(jobId: string, assetId: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: evidenceKeys.viewer(jobId, assetId),
    queryFn: () => client.request<EvidenceViewerResponse>(`/jobs/${jobId}/evidence/${assetId}`),
    staleTime: 60_000,
  });
}

export function useAssetDecision(jobId: string, assetId: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AssetDecisionInput) =>
      client.request<AssetDecisionResult>(`/jobs/${jobId}/evidence/${assetId}/decisions`, { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: evidenceKeys.job(jobId) }),
  });
}

export function useSerialDecision(jobId: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ serialId, ...body }: SerialDecisionInput & { serialId: string }) =>
      client.request<SerialDecisionResult>(`/jobs/${jobId}/evidence/serials/${serialId}/decisions`, { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: evidenceKeys.job(jobId) }),
  });
}

export function useBulkAccept(jobId: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (assetIds: string[]) =>
      client.request<BulkDecisionResult>(`/jobs/${jobId}/evidence/bulk-decisions`, {
        method: 'POST',
        body: { assetIds, decision: 'accept' },
        headers: { 'Idempotency-Key': newIdempotencyKey() },
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: evidenceKeys.job(jobId) }),
  });
}

export function useCreateExport(jobId: string) {
  const client = useApiClient();
  return useMutation({
    mutationFn: (assetIds: string[]) =>
      client.request<ExportResponse>(`/jobs/${jobId}/evidence/exports`, {
        method: 'POST',
        body: { assetIds, includeMetadata: true },
        headers: { 'Idempotency-Key': newIdempotencyKey() },
      }),
  });
}

/** Polls an export while it is being built. */
export function useExportStatus(jobId: string, exportId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: evidenceKeys.exportJob(jobId, exportId ?? ''),
    queryFn: () => client.request<ExportResponse>(`/jobs/${jobId}/evidence/exports/${exportId}`),
    enabled: Boolean(exportId),
    refetchInterval: (q) => (q.state.data && (q.state.data.status === 'queued' || q.state.data.status === 'building') ? 3000 : false),
  });
}

/** Opens a signed link in a new tab (opened synchronously so popup blockers allow it). The server logs every link. */
function useOpenSigned(path: (id: string) => string) {
  const client = useApiClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const tab = typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null;
      try {
        const link = await client.request<SignedUrlResponse>(path(id));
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

export function useOpenOriginal(jobId: string) {
  return useOpenSigned((assetId) => `/jobs/${jobId}/evidence/${assetId}/file?variant=original`);
}

export function useDownloadExport(jobId: string) {
  return useOpenSigned((exportId) => `/jobs/${jobId}/evidence/exports/${exportId}/file`);
}

/** UI-CA-06 Evidence review list. */
export function useEvidenceReview(query: EvidenceReviewQuery) {
  const client = useApiClient();
  return useQuery({
    queryKey: evidenceKeys.review(query),
    queryFn: () => client.request<EvidenceReviewPage>('/evidence-review', { query: { ...query } }),
    placeholderData: keepPreviousData,
  });
}
