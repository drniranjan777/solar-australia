import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { Query } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

// Types mirror backend/src/modules/audit/dto/audit.response.ts (ActivityItem, ActivityPage, LocationAccessItem,
// LocationAccessPage) field for field. Team options mirror backend/src/modules/team/dto (TeamMemberItem subset).

export type ActivityItem = Schemas['ActivityItem'];

export type ActivityPage = Schemas['ActivityPage'];

export type LocationAccessItem = Schemas['LocationAccessItem'];

export type LocationAccessPage = Schemas['LocationAccessPage'];

export interface TeamOption {
  id: string;
  userId: string;
  fullName: string;
}

export interface ActivityFilters {
  q?: string;
  eventType?: string;
  actorId?: string;
  jobId?: string;
  assetId?: string;
  issueId?: string;
  attemptId?: string;
  taskId?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}

export interface LocationFilters {
  q?: string;
  dataKind?: string;
  actorUserId?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}

export const activityKeys = {
  list: (f: ActivityFilters) => ['activity', 'list', f] as const,
  location: (f: LocationFilters) => ['activity', 'location', f] as const,
  team: ['activity', 'team-options'] as const,
};

/** Filters without paging and empty values (also the export query). */
export function cleanQuery(filters: object, dropPaging = false): Query {
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === '') continue;
    if (dropPaging && (key === 'page' || key === 'pageSize')) continue;
    out[key] = value as string | number;
  }
  return out as Query;
}

export function useActivity(filters: ActivityFilters) {
  const client = useApiClient();
  return useQuery({
    queryKey: activityKeys.list(filters),
    queryFn: () => client.request<ActivityPage>('/activity', { query: cleanQuery(filters) }),
    placeholderData: keepPreviousData,
  });
}

export function useLocationAccess(filters: LocationFilters) {
  const client = useApiClient();
  return useQuery({
    queryKey: activityKeys.location(filters),
    queryFn: () => client.request<LocationAccessPage>('/activity/location-access', { query: cleanQuery(filters) }),
    placeholderData: keepPreviousData,
  });
}

/** Team filter options (needs team.read; without it the filter only shows a deep-linked person). */
export function useTeamOptions(enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: activityKeys.team,
    queryFn: async () => {
      const page = await client.request<{ items: TeamOption[] }>('/team/members', { query: { page: 1, pageSize: 100 } });
      return page.items.map((m) => ({ id: m.id, userId: m.userId, fullName: m.fullName }));
    },
    enabled,
    staleTime: 5 * 60_000,
  });
}
