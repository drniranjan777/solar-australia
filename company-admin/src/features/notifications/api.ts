import type { Schemas } from '@solara/api-client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@solara/api-client/react';

// Inbox types mirror backend/src/modules/notifications/dto/notification.response.ts field for field;
// PlatformContact mirrors backend/src/modules/company-settings/dto/company-settings.response.ts.

export type NotificationItem = Schemas['NotificationItem'];

export type NotificationPage = Schemas['NotificationPage'];

export interface NotificationUnreadCount {
  count: number;
  total: number;
  byCategory: Record<string, number>;
}

export interface PlatformContact {
  supportEmail: string | null;
  platformName: string;
  companyName: string;
}

export interface InboxFilters {
  category?: string;
  page?: number;
  pageSize?: number;
}

export const notificationKeys = {
  all: ['notifications'] as const,
  inbox: (filters: InboxFilters) => ['notifications', 'inbox', filters] as const,
  counts: () => ['notifications', 'counts'] as const,
  platformContact: ['company', 'platform-contact'] as const,
};

export const INBOX_PAGE_SIZE = 30;

/** The feed of one tab; "Load earlier" fetches the next page and appends it. */
export function useInbox(category: string) {
  const client = useApiClient();
  return useInfiniteQuery({
    queryKey: notificationKeys.inbox({ category }),
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      client.request<NotificationPage>('/notifications', {
        query: { page: pageParam, pageSize: INBOX_PAGE_SIZE, ...(category !== 'all' ? { category } : {}) },
      }),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
}

export function useUnreadCounts() {
  const client = useApiClient();
  return useQuery({ queryKey: notificationKeys.counts(), queryFn: () => client.request<NotificationUnreadCount>('/notifications/unread-count') });
}

/** The operator's support address for "Model not listed?" (any member; GET /company/platform-contact). */
export function usePlatformContact() {
  const client = useApiClient();
  return useQuery({
    queryKey: notificationKeys.platformContact,
    queryFn: () => client.request<PlatformContact>('/company/platform-contact'),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useInboxActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  // Invalidate every ['notifications', …] query, including the shell bell (['notifications', 'unread-count']).
  const invalidate = () => queryClient.invalidateQueries({ queryKey: notificationKeys.all });
  const markRead = useMutation({
    mutationFn: (id: string) => client.request<void>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
    onSuccess: invalidate,
  });
  const readAll = useMutation({
    mutationFn: (category?: string) => client.request<void>('/notifications/read-all', { method: 'POST', body: category && category !== 'all' ? { category } : {} }),
    onSuccess: invalidate,
  });
  return { markRead, readAll };
}
