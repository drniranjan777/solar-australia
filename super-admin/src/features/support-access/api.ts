import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

// Response types mirror backend/src/modules/support-access/dto/support-access.response.ts field for field.

export type SupportScopeType = 'upload_event' | 'delivery_log' | 'invoice_check' | 'job_record' | 'user_access';
export type SupportGrantStatus = 'pending' | 'active' | 'declined' | 'withdrawn' | 'lapsed' | 'revoked' | 'ended' | 'expired';

export type SupportCompanyRef = Schemas['SupportCompanyRef'];

export type SupportPersonRef = Schemas['SupportPersonRef'];

export type SupportJobRef = Schemas['SupportJobRef'];

export type SupportRequestSummary = Schemas['SupportRequestSummary'];

export type SupportRequestPage = Schemas['SupportRequestPage'];

export interface SupportAccessEventView {
  id: string;
  occurredAt: string;
  actorName: string;
  action: string;
  objectType: string;
  objectId: string | null;
  result: string;
  denialCode: string | null;
}

export interface SupportRequestDetail extends SupportRequestSummary {
  purpose: string;
  uploadRef: string | null;
  downloadAllowed: boolean;
  approverLabel: string;
  decidedBy: SupportPersonRef | null;
  decidedAt: string | null;
  decisionNote: string | null;
  withdrawnAt: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
  endedAt: string | null;
  endReason: string | null;
  canOpen: boolean;
  accessLog: SupportAccessEventView[];
  rowVersion: number;
}

export type SupportOptionDuration = Schemas['SupportOptionDuration'];

export type SupportScopeOption = Schemas['SupportScopeOption'];

export type SupportRequestOptions = Schemas['SupportRequestOptions'];

export type ScopedField = Schemas['ScopedField'];

export type ScopedColumn = Schemas['ScopedColumn'];

export type ScopedTable = Schemas['ScopedTable'];

export type ScopedResource = Schemas['ScopedResource'];

export interface CreateSupportRequestInput {
  companyId: string;
  ticket: string;
  scopeType: SupportScopeType;
  jobRef?: string;
  uploadRef?: string;
  durationMinutes: number;
  reason: string;
}

export interface SupportListFilters {
  companyId?: string;
  status?: SupportGrantStatus;
  page?: number;
  pageSize?: number;
}

export const supportKeys = {
  all: ['support-access'] as const,
  options: () => ['support-access', 'options'] as const,
  list: (filters: SupportListFilters) => ['support-access', 'list', filters] as const,
  detail: (id: string) => ['support-access', 'detail', id] as const,
  resource: (id: string) => ['support-access', 'resource', id] as const,
};

const BASE = '/platform/support-access';

function cleanQuery(filters: SupportListFilters): Record<string, string | number> {
  const query: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') query[key] = value as string | number;
  return query;
}

export function useSupportOptions(enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: supportKeys.options(), queryFn: () => client.request<SupportRequestOptions>(`${BASE}/options`), enabled, staleTime: 60_000 });
}

export function useSupportRequests(filters: SupportListFilters, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: supportKeys.list(filters),
    queryFn: () => client.request<SupportRequestPage>(`${BASE}/requests`, { query: cleanQuery(filters) }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** S20 Access limits of one company (GET /platform/support-access/companies/:companyId/summary). */
export type SupportCompanySummary = Schemas['SupportCompanySummary'];

export function useSupportCompanySummary(companyId: string | undefined, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: [...supportKeys.all, 'company-summary', companyId ?? ''] as const,
    queryFn: () => client.request<SupportCompanySummary>(`${BASE}/companies/${companyId}/summary`),
    enabled: enabled && !!companyId,
  });
}

export function useSupportRequest(id: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: supportKeys.detail(id),
    queryFn: () => client.request<SupportRequestDetail>(`${BASE}/requests/${encodeURIComponent(id)}`),
    // The status phrase and countdown refresh every minute (S20-A).
    refetchInterval: 60_000,
  });
}

export function useSupportActions(id?: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: supportKeys.all });
  const path = (suffix: string) => `${BASE}/requests/${encodeURIComponent(id!)}/${suffix}`;

  const create = useMutation({
    mutationFn: ({ idempotencyKey, ...body }: CreateSupportRequestInput & { idempotencyKey: string }) =>
      client.request<SupportRequestDetail>(`${BASE}/requests`, { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }),
    onSuccess: invalidate,
  });
  const withdraw = useMutation({
    mutationFn: () => client.request<SupportRequestDetail>(path('withdraw'), { method: 'POST' }),
    onSuccess: invalidate,
  });
  const end = useMutation({
    mutationFn: (reason?: string) => client.request<SupportRequestDetail>(path('end'), { method: 'POST', body: { reason: reason || undefined } }),
    onSuccess: invalidate,
  });
  const open = useMutation({
    mutationFn: () => client.request<ScopedResource>(path('resource')),
    // Every read is logged server-side; refresh the access log after each one.
    onSettled: () => queryClient.invalidateQueries({ queryKey: supportKeys.detail(id!) }),
  });
  return { create, withdraw, end, open };
}

export { newIdempotencyKey };
