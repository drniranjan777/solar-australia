import type { Schemas } from '@solara/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';
import { jobKeys } from '../jobs/api';

/*
 * Response types mirror backend/src/modules/estimates/dto/estimates.response.ts field for field.
 */

export type Component = 'pv' | 'battery';
export type EstimateStatus = 'current' | 'invalidated' | 'superseded' | 'unavailable' | 'pending_review' | 'rejected';
export type EstimateBasis = 'verified_rule' | 'example_only' | 'manual_reconciliation' | 'entered_quantities';

export type EstimateJobSummary = Schemas['EstimateJobSummary'];

export type EstimateComponentView = Schemas['EstimateComponentView'];

export type EstimateSnapshotView = Schemas['EstimateSnapshotView'];

export type EstimateFee = Schemas['EstimateFee'];

export type JobEstimateResponse = Schemas['JobEstimateResponse'];

export interface EstimateComparisonResponse {
  snapshot: EstimateSnapshotView;
  against: EstimateSnapshotView;
  components: Array<{ component: Component; previousQuantity: number | null; newQuantity: number | null; previousRuleLabel: string | null; newRuleLabel: string | null }>;
  previousTotal: number | null;
  newTotal: number | null;
  changedInputs: Array<{ key: string; previous: unknown; next: unknown }>;
}

export type CalculatorRuleOption = Schemas['CalculatorRuleOption'];

export type CalculatorContextResponse = Schemas['CalculatorContextResponse'];

export interface CalculatorInputs {
  jobType?: 'PV' | 'PVB';
  installationDate?: string;
  postcode?: string;
  state?: string;
  pvCapacityKw?: string;
  deemingYears?: number;
  systemClass?: string;
  batteryUsableKwh?: string;
  batteryConfiguration?: string;
  pvQuantity?: number;
  batteryQuantity?: number;
}

export interface CalculatorEstimateResponse {
  estimateId: string;
  status: 'current' | 'unavailable';
  mode: 'rules' | 'quantities';
  basis: EstimateBasis;
  pvQuantity: number | null;
  batteryQuantity: number | null;
  totalQuantity: number | null;
  ruleVersions: Array<{ component: Component; ruleVersionId: string; ruleLabel: string; isIllustrative: boolean }>;
  referenceRateCents: number | null;
  externalValueCents: number | null;
  fee: EstimateFee;
  reasons: Array<{ component: string; code: string; message: string }>;
  calculatedAt: string;
}

export interface ExternalValuesInput {
  expectedVersion: number;
  referenceRateCents: number | null;
  referenceSource: string | null;
  installationPriceInclGstCents: number | null;
}

export const estimateKeys = {
  job: (jobId: string) => ['estimates', 'job', jobId] as const,
  comparison: (jobId: string, snapshotId: string, against?: string) => ['estimates', 'job', jobId, 'comparison', snapshotId, against ?? null] as const,
  context: (date: string | undefined, state: string | undefined) => ['estimates', 'calculator', 'context', date ?? null, state ?? null] as const,
};

export function useJobEstimate(jobId: string) {
  const client = useApiClient();
  return useQuery({ queryKey: estimateKeys.job(jobId), queryFn: () => client.request<JobEstimateResponse>(`/jobs/${jobId}/estimate`) });
}

export function useEstimateComparison(jobId: string, snapshotId: string | null, against?: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: estimateKeys.comparison(jobId, snapshotId ?? '', against),
    queryFn: () => client.request<EstimateComparisonResponse>(`/jobs/${jobId}/estimates/${snapshotId}/comparison`, { query: { against } }),
    enabled: Boolean(snapshotId),
  });
}

function useStore(jobId: string) {
  const qc = useQueryClient();
  return (data: JobEstimateResponse) => {
    qc.setQueryData(estimateKeys.job(jobId), data);
    void qc.invalidateQueries({ queryKey: jobKeys.detail(jobId) });
  };
}

export function useRecalculateEstimate(jobId: string) {
  const client = useApiClient();
  const store = useStore(jobId);
  return useMutation({
    mutationFn: (body: { reason?: string }) =>
      client.request<JobEstimateResponse>(`/jobs/${jobId}/estimates`, { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: store,
  });
}

export function useUpdateExternalValues(jobId: string) {
  const client = useApiClient();
  const store = useStore(jobId);
  return useMutation({
    mutationFn: (body: ExternalValuesInput) => client.request<JobEstimateResponse>(`/jobs/${jobId}/estimate/external-values`, { method: 'PATCH', body }),
    onSuccess: store,
  });
}

/** Manual reconciliation and its second review (estimates.reconcile is sensitive: step-up first). */
export function useReconciliation(jobId: string) {
  const client = useApiClient();
  const stepUp = useStepUp();
  const store = useStore(jobId);
  const request = useMutation({
    mutationFn: (body: { pvStcs: number; batteryStcs: number | null; reason: string; source: string }) =>
      stepUp(() => client.request<JobEstimateResponse>(`/jobs/${jobId}/estimates/reconciliations`, { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } })),
    onSuccess: store,
  });
  const review = useMutation({
    mutationFn: ({ estimateId, ...body }: { estimateId: string; decision: 'approve' | 'reject'; reason?: string }) =>
      stepUp(() => client.request<JobEstimateResponse>(`/jobs/${jobId}/estimates/${estimateId}/review`, { method: 'POST', body })),
    onSuccess: store,
  });
  return { request, review };
}

export function useCalculatorContext(installationDate: string | undefined, state: string | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: estimateKeys.context(installationDate, state),
    queryFn: () => client.request<CalculatorContextResponse>('/calculator/context', { query: { installationDate, state } }),
    placeholderData: (prev) => prev,
  });
}

export function useCalculate() {
  const client = useApiClient();
  return useMutation({
    mutationFn: (body: { mode: 'rules' | 'quantities'; inputs: CalculatorInputs; referenceRateCents?: number | null }) =>
      client.request<CalculatorEstimateResponse>('/calculator/estimates', { method: 'POST', body }),
  });
}
