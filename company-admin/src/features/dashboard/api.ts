import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { Query } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

/* Response types are the generated OpenAPI schemas (backend/src/modules/dashboard/dto). */

export type DashboardRange = Schemas['DashboardRange'];

export type ActionCategory = 'missing_serials' | 'location_flags' | 'document_requests' | 'signature_issues';

export type DashboardSummary = Schemas['CompanyDashboardSummary'];

export type DailyCount = Schemas['DailyCount'];

export type JobsCreatedSeries = Schemas['JobsCreatedSeries'];

export type AttentionType = 'missing_unit' | 'location' | 'document' | 'signature_expired' | 'overdue_task';

export type AttentionItem = Schemas['CompanyAttentionItem'];

export type AttentionList = Schemas['CompanyAttentionList'];

export const dashboardKeys = {
  all: ['dashboard'] as const,
  summary: (q: Query) => ['dashboard', 'summary', q] as const,
  created: (q: Query) => ['dashboard', 'jobs-created', q] as const,
  attention: (limit: number) => ['dashboard', 'attention', limit] as const,
};

export function useDashboardSummary(query: Query) {
  const client = useApiClient();
  return useQuery({
    queryKey: dashboardKeys.summary(query),
    queryFn: () => client.request<DashboardSummary>('/dashboard/summary', { query }),
    placeholderData: keepPreviousData,
  });
}

export function useJobsCreated(query: Query) {
  const client = useApiClient();
  return useQuery({
    queryKey: dashboardKeys.created(query),
    queryFn: () => client.request<JobsCreatedSeries>('/dashboard/jobs-created', { query }),
    placeholderData: keepPreviousData,
  });
}

export function useAttention(limit = 4) {
  const client = useApiClient();
  return useQuery({
    queryKey: dashboardKeys.attention(limit),
    queryFn: () =>
      client.request<AttentionList>('/dashboard/attention', {
        query: { limit },
      }),
  });
}

export const CATEGORY_TEXT: Record<ActionCategory, [singular: string, plural: string]> = {
  missing_serials: ['missing serial', 'missing serials'],
  location_flags: ['location flag', 'location flags'],
  document_requests: ['document request', 'document requests'],
  signature_issues: ['signature issue', 'signature issues'],
};
