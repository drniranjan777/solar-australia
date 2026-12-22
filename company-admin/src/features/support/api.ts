import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@solara/api-client/react';

// Types mirror backend/src/modules/support-access/dto/support-access.response.ts (Company* classes) field for field.

export type CompanySupportStatus = 'pending' | 'granted' | 'declined' | 'expired' | 'revoked' | 'ended' | 'withdrawn';

export interface SupportJobRef {
  id: string;
  number: string;
}

export interface SupportPersonRef {
  id: string;
  name: string;
}

export interface CompanySupportRequestSummary {
  id: string;
  number: string;
  status: CompanySupportStatus | (string & {});
  expiredBeforeDecision: boolean;
  requesterLabel: string;
  scopeLabel: string;
  job: SupportJobRef | null;
  durationMinutes: number;
  createdAt: string;
  requestExpiresAt: string;
  grantedUntil: string | null;
}

export interface CompanySupportRequestPage {
  items: CompanySupportRequestSummary[];
  page: number;
  pageSize: number;
  total: number;
}

export interface PriorSupportRequest {
  number: string;
  purpose: string;
  durationMinutes: number;
  result: string;
}

export interface SupportAccessEventView {
  id: string;
  occurredAt: string;
  actorName: string;
  action: string;
  objectType: string;
  objectId: string | null;
  result: 'allowed' | 'denied' | (string & {});
  denialCode: string | null;
}

export interface CompanySupportRequestDetail extends CompanySupportRequestSummary {
  reasonLabel: string;
  reasonDetail: string;
  requesterName: string;
  evidenceDownloadAllowed: boolean;
  decidedBy: SupportPersonRef | null;
  decidedAt: string | null;
  priorRequest: PriorSupportRequest | null;
  accessLog: SupportAccessEventView[];
}

export interface SupportDecisionResult {
  id: string;
  number: string;
  status: string;
  grantedUntil: string | null;
  jobId: string | null;
}

export interface SupportListFilters {
  status?: string;
  page: number;
  pageSize: number;
}

export const supportKeys = {
  all: ['support-requests'] as const,
  list: (filters: SupportListFilters) => ['support-requests', 'list', filters] as const,
  detail: (id: string) => ['support-requests', 'detail', id] as const,
};

export function useSupportRequests(filters: SupportListFilters) {
  const client = useApiClient();
  return useQuery({
    queryKey: supportKeys.list(filters),
    queryFn: () =>
      client.request<CompanySupportRequestPage>('/support-requests', {
        query: { page: filters.page, pageSize: filters.pageSize, ...(filters.status ? { status: filters.status } : {}) },
      }),
    placeholderData: keepPreviousData,
  });
}

export function useSupportRequest(id: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: supportKeys.detail(id),
    queryFn: () => client.request<CompanySupportRequestDetail>(`/support-requests/${encodeURIComponent(id)}`),
    enabled: !!id,
  });
}

export function useSupportDecisions(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const settle = () =>
    Promise.all([queryClient.invalidateQueries({ queryKey: supportKeys.all }), queryClient.invalidateQueries({ queryKey: ['notifications'] })]);
  const path = (action: string) => `/support-requests/${encodeURIComponent(id)}/${action}`;
  const grant = useMutation({
    mutationFn: () => client.request<SupportDecisionResult>(path('grant'), { method: 'POST' }),
    onSettled: settle,
  });
  const decline = useMutation({
    mutationFn: (reason?: string) => client.request<SupportDecisionResult>(path('decline'), { method: 'POST', body: reason ? { reason } : {} }),
    onSettled: settle,
  });
  const revoke = useMutation({
    mutationFn: (reason?: string) => client.request<SupportDecisionResult>(path('revoke'), { method: 'POST', body: reason ? { reason } : {} }),
    onSettled: settle,
  });
  return { grant, decline, revoke };
}
