import type { Schemas } from '@solara/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

/* Response types are the generated OpenAPI schemas (backend/src/modules/reports/dto). */

export type ContentState = 'ready' | 'pending' | 'missing' | 'not_required';
export type PackStatus = 'queued' | 'generating' | 'ready' | 'failed' | 'superseded';
export type GateState = 'paid' | 'covered' | 'not_required' | 'payment_required' | 'pending_payment' | 'agreement_required' | 'blocked';
export type PackState = 'draft' | 'approved' | 'exported';

export type PackCover = Schemas['PackCoverView'];

export type ReportContentItem = Schemas['ReportContentItemView'];

export type ReportSection = Schemas['ReportSectionView'];

export type PackSummary = Schemas['PackSummary'];

export type ReportBlocker = Schemas['ReportBlocker'];

export type ReportPaymentRef = Schemas['ReportPaymentRef'];

export type ReportFee = Schemas['ReportFeeView'];

export type ReportJobRef = Schemas['ReportJobRef'];

export type JobReport = Schemas['JobReportView'];

export type PackDetail = Schemas['PackDetailView'];

export type SignedUrl = Schemas['PackSignedUrl'];

export type PreviewUrl = Schemas['PackPreviewUrl'];

export type GenerationAccepted = Schemas['PackGenerationAccepted'];

export type ExportGate = Schemas['ReportExportGate'];

export const reportKeys = {
  all: ['job-report'] as const,
  report: (jobId: string) => ['job-report', jobId, 'report'] as const,
  pack: (jobId: string, version: number) => ['job-report', jobId, 'pack', version] as const,
};

/** Poll every 5 s while a pack is queued or generating (stops when it settles). */
export const GENERATION_POLL_MS = 5_000;
const inFlight = (s: PackStatus | undefined) => s === 'queued' || s === 'generating';

export function useJobReport(jobId: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: reportKeys.report(jobId),
    queryFn: () => client.request<JobReport>(`/jobs/${jobId}/report`),
    refetchInterval: (q) => (inFlight(q.state.data?.current?.status) ? GENERATION_POLL_MS : false),
  });
}

export function usePack(jobId: string, version: number) {
  const client = useApiClient();
  return useQuery({
    queryKey: reportKeys.pack(jobId, version),
    queryFn: () => client.request<PackDetail>(`/jobs/${jobId}/reports/${version}`),
    enabled: Number.isInteger(version) && version > 0,
    refetchInterval: (q) => (inFlight(q.state.data?.status) ? GENERATION_POLL_MS : false),
  });
}

function useInvalidate(jobId: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['job-report', jobId] });
    void qc.invalidateQueries({ queryKey: ['billing'] });
    void qc.invalidateQueries({ queryKey: ['jobs'] });
  };
}

/** UI-JW-10: a signed URL of the DRAFT-watermarked preview PDF (fetched on demand, never cached). */
export function usePreview(jobId: string) {
  const client = useApiClient();
  return useMutation({ mutationFn: () => client.request<PreviewUrl>(`/jobs/${jobId}/report/preview`) });
}

/** C19 "Review payment": create or reuse the export billing event (billing module), then go to checkout. */
export function useEnsureBillingEvent(jobId: string) {
  const client = useApiClient();
  const invalidate = useInvalidate(jobId);
  return useMutation({
    mutationFn: () => client.request<ExportGate>(`/jobs/${jobId}/billing-events`, { method: 'POST', body: {}, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: invalidate,
  });
}

/** Generate the final pack of a paid or covered export (never charges). */
export function useGeneratePack(jobId: string) {
  const client = useApiClient();
  const invalidate = useInvalidate(jobId);
  return useMutation({
    mutationFn: (billingEventId: string | null) =>
      client.request<GenerationAccepted>(`/jobs/${jobId}/reports`, { method: 'POST', body: billingEventId ? { billingEventId } : {}, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: invalidate,
  });
}

/** Retry generation of a failed pack: same pack, same billing event. */
export function useRetryPack(jobId: string) {
  const client = useApiClient();
  const invalidate = useInvalidate(jobId);
  return useMutation({
    mutationFn: (version: number) => client.request<GenerationAccepted>(`/jobs/${jobId}/reports/${version}/generate`, { method: 'POST', body: {} }),
    onSuccess: invalidate,
  });
}

/** Short-lived signed download URL (logged and audited server-side). */
export function usePackDownload(jobId: string) {
  const client = useApiClient();
  const invalidate = useInvalidate(jobId);
  return useMutation({
    mutationFn: (version: number) => client.request<SignedUrl>(`/jobs/${jobId}/reports/${version}/download-url`, { method: 'POST', body: {} }),
    onSuccess: invalidate,
  });
}

/** Approval from the report tab (review module endpoint; step-up and Idempotency-Key). */
export function useApproveFromReport(jobId: string) {
  const client = useApiClient();
  const stepUp = useStepUp();
  const invalidate = useInvalidate(jobId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (expectedVersion: number) => {
      const key = newIdempotencyKey();
      return stepUp(() => client.request<{ status: string; approvedRevision: number }>(`/jobs/${jobId}/reviews`, { method: 'POST', body: { decision: 'approve', expectedVersion }, headers: { 'Idempotency-Key': key } }));
    },
    onSuccess: () => {
      invalidate();
      void qc.invalidateQueries({ queryKey: ['review'] });
    },
  });
}
