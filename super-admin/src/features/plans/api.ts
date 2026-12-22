import type { Schemas } from '@solara/api-client';
/**
 * Plans & pricing API (backend module `plans`). Response types mirror
 * backend/src/modules/plans/dto/plan.response.ts field for field.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

// ---------------------------------------------------------------- response types

export type PlanStatus = 'draft' | 'active' | 'archived';
export type PlanVersionStatus = 'draft' | 'scheduled' | 'active' | 'archived' | 'cancelled';
export type IncludedUnitsAllocation = 'pv_first' | 'battery_first';

export type PersonRef = Schemas['PersonRef'];

export interface PlanVersionSummary {
  id: string;
  versionNo: number;
  name: string;
  status: PlanVersionStatus;
  pvRateCents: number | null;
  batteryRateCents: number | null;
  userLimit: number | null;
  eligibleJobTypes: string[];
  billingCycle: string;
  includedUnits: number;
  effectiveFrom: string | null;
  effectiveTo: string | null;
}

export type ScheduledVersionRef = Schemas['ScheduledVersionRef'];

export interface PlanCard {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: PlanStatus;
  sortOrder: number;
  companiesCount: number;
  pricing: 'active' | 'pending';
  activeVersion: PlanVersionSummary | null;
  draftVersionId: string | null;
  scheduledVersion: ScheduledVersionRef | null;
  rowVersion: number;
}

export interface PlanList {
  items: PlanCard[];
}

export interface PlanVersionHistoryRow {
  id: string;
  versionNo: number;
  name: string;
  status: PlanVersionStatus;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  pvRateCents: number | null;
  batteryRateCents: number | null;
  updatedBy: PersonRef | null;
  updatedAt: string;
}

export interface PlanVersionHistory {
  planId: string;
  planName: string;
  items: PlanVersionHistoryRow[];
}

export interface PlanDetail extends PlanCard {
  versions: PlanVersionHistoryRow[];
}

export interface PlanVersionDetail {
  id: string;
  planId: string;
  planName: string;
  planStatus: PlanStatus;
  versionNo: number;
  status: PlanVersionStatus;
  editable: boolean;
  name: string;
  basedOnVersionId: string | null;
  basedOnVersionNo: number | null;
  billingCycle: string;
  validityMonths: number;
  userLimit: number | null;
  includedUnits: number;
  overageAllowed: boolean;
  billingTrigger: string;
  priceCents: number;
  pvRateCents: number | null;
  batteryRateCents: number | null;
  enteredUnit: 'cents' | 'aud';
  creditUnitPriceCents: number | null;
  creditExpiryMonths: number | null;
  currency: string;
  features: string[];
  eligibleJobTypes: string[];
  effectiveFrom: string | null;
  effectiveTo: string | null;
  changeNote: string | null;
  createdBy: PersonRef | null;
  updatedBy: PersonRef | null;
  publishedBy: PersonRef | null;
  publishedAt: string | null;
  activatedAt: string | null;
  archivedAt: string | null;
  cancelledBy: PersonRef | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  rowVersion: number;
}

export interface CreatedPlan {
  planId: string;
  versionId: string;
  version: PlanVersionDetail;
}

export interface AffectedCompany {
  id: string;
  code: string;
  tradingName: string;
  state: string | null;
  validUntil: string;
  seatsUsed: number;
  seatLimitOverride: number | null;
  exceedsUserLimit: boolean;
}

export type VersionOverlap = Schemas['VersionOverlap'];

export type ImpactIssue = Schemas['ImpactIssue'];

export interface PlanVersionImpact {
  count: number;
  companies: AffectedCompany[];
  currency: string;
  existingPayments: 'unchanged';
  seatWarnings: number;
  overlaps: VersionOverlap[];
  issues: ImpactIssue[];
  draftStatus: 'review_needed' | 'ready' | 'scheduled' | 'active' | 'archived' | 'cancelled';
  today: string;
}

export interface FeatureFlagOption {
  code: string;
  label: string;
  description: string | null;
}

export interface SelectOptionView {
  value: string;
  label: string;
  enabled: boolean;
  disabledReason: string | null;
}

export interface BillingTriggerDecision {
  gate: string;
  approved: boolean;
  itemReference: string | null;
  itemStatus: string | null;
}

export interface PlanFormOptions {
  validityMonths: number[];
  billingCycles: SelectOptionView[];
  billingEvents: SelectOptionView[];
  billingTriggerDecision: BillingTriggerDecision;
  jobTypes: SelectOptionView[];
  featureFlags: FeatureFlagOption[];
  feePreviewSample: { pvUnits: number; batteryUnits: number };
  includedUnitsAllocation: IncludedUnitsAllocation;
  today: string;
  timezone: string;
}

// ---------------------------------------------------------------- inputs

/** Fields of PATCH …/versions/:versionId (and POST /platform/plans). */
export interface PlanVersionFields {
  name?: string;
  validityMonths?: number;
  userLimit?: number | null;
  includedUnits?: number;
  effectiveFrom?: string | null;
  billingTrigger?: string;
  billingCycle?: string;
  eligibleJobTypes?: string[];
  overageAllowed?: boolean;
  features?: string[];
  pvRateCents?: number | null;
  batteryRateCents?: number | null;
  enteredUnit?: 'cents' | 'aud';
  creditUnitPriceCents?: number | null;
}

// ---------------------------------------------------------------- queries

export const plansKeys = {
  all: ['plans'] as const,
  list: () => ['plans', 'list'] as const,
  detail: (planId: string) => ['plans', 'detail', planId] as const,
  history: (planId: string) => ['plans', 'history', planId] as const,
  version: (planId: string, versionId: string) => ['plans', 'version', planId, versionId] as const,
  impact: (planId: string, versionId: string) => ['plans', 'impact', planId, versionId] as const,
  options: ['plans', 'options'] as const,
};

const planPath = (planId: string) => `/platform/plans/${encodeURIComponent(planId)}`;
const versionPath = (planId: string, versionId: string) => `${planPath(planId)}/versions/${encodeURIComponent(versionId)}`;

export function usePlans() {
  const client = useApiClient();
  return useQuery({ queryKey: plansKeys.list(), queryFn: () => client.request<PlanList>('/platform/plans') });
}

export function usePlanHistory(planId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: plansKeys.history(planId ?? ''),
    queryFn: () => client.request<PlanVersionHistory>(`${planPath(planId!)}/versions`),
    enabled: !!planId,
    placeholderData: keepPreviousData,
  });
}

export function usePlan(planId: string | null) {
  const client = useApiClient();
  return useQuery({ queryKey: plansKeys.detail(planId ?? ''), queryFn: () => client.request<PlanDetail>(planPath(planId!)), enabled: !!planId });
}

export function usePlanVersion(planId: string | null, versionId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: plansKeys.version(planId ?? '', versionId ?? ''),
    queryFn: () => client.request<PlanVersionDetail>(versionPath(planId!, versionId!)),
    enabled: !!planId && !!versionId,
  });
}

export function usePlanImpact(planId: string | null, versionId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: plansKeys.impact(planId ?? '', versionId ?? ''),
    queryFn: () => client.request<PlanVersionImpact>(`${versionPath(planId!, versionId!)}/impact`),
    enabled: !!planId && !!versionId,
  });
}

export function usePlanOptions() {
  const client = useApiClient();
  return useQuery({ queryKey: plansKeys.options, queryFn: () => client.request<PlanFormOptions>('/platform/plans/options'), staleTime: 60_000 });
}

// ---------------------------------------------------------------- mutations

export function usePlanActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: plansKeys.all });

  const createPlan = useMutation({
    mutationFn: (body: PlanVersionFields & { name: string }) =>
      client.request<CreatedPlan>('/platform/plans', { method: 'POST', body, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: invalidate,
  });
  const createVersion = useMutation({
    mutationFn: ({ planId, basedOnVersionId }: { planId: string; basedOnVersionId?: string }) =>
      client.request<PlanVersionDetail>(`${planPath(planId)}/versions`, {
        method: 'POST',
        body: basedOnVersionId ? { basedOnVersionId } : {},
        headers: { 'Idempotency-Key': newIdempotencyKey() },
      }),
    onSuccess: invalidate,
  });
  const updateVersion = useMutation({
    mutationFn: ({ planId, versionId, ...body }: PlanVersionFields & { planId: string; versionId: string; rowVersion: number }) =>
      client.request<PlanVersionDetail>(versionPath(planId, versionId), { method: 'PATCH', body }),
    onSuccess: (version) => {
      queryClient.setQueryData(plansKeys.version(version.planId, version.id), version);
      void queryClient.invalidateQueries({ queryKey: plansKeys.impact(version.planId, version.id) });
      void queryClient.invalidateQueries({ queryKey: plansKeys.list() });
    },
  });
  const discardVersion = useMutation({
    mutationFn: ({ planId, versionId, rowVersion }: { planId: string; versionId: string; rowVersion: number }) =>
      client.request<{ planDeleted: boolean }>(versionPath(planId, versionId), { method: 'DELETE', query: { rowVersion } }),
    onSuccess: invalidate,
  });
  const schedule = useMutation({
    mutationFn: ({ planId, versionId, changeNote, rowVersion, idempotencyKey }: { planId: string; versionId: string; changeNote: string; rowVersion: number; idempotencyKey: string }) =>
      stepUp(() =>
        client.request<PlanVersionDetail>(`${versionPath(planId, versionId)}/schedule`, {
          method: 'POST',
          body: { changeNote, rowVersion },
          headers: { 'Idempotency-Key': idempotencyKey },
        }),
      ),
    onSuccess: invalidate,
  });
  const cancel = useMutation({
    mutationFn: ({ planId, versionId, reason, rowVersion }: { planId: string; versionId: string; reason: string; rowVersion: number }) =>
      stepUp(() => client.request<PlanVersionDetail>(`${versionPath(planId, versionId)}/cancel`, { method: 'POST', body: { reason, rowVersion } })),
    onSuccess: invalidate,
  });
  return { createPlan, createVersion, updateVersion, discardVersion, schedule, cancel };
}
