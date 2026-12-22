import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { downloadExport } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

// Inbox types mirror backend/src/modules/notifications/dto/notification.response.ts; message log types mirror
// backend/src/modules/communications/platform/dto/communications.response.ts field for field.

export interface NotificationItem {
  id: string;
  type: string;
  category: string;
  title: string;
  body: string;
  severity: 'info' | 'success' | 'warning' | 'critical' | 'neutral' | string;
  icon: string | null;
  reference: string | null;
  link: string | null;
  entityType: string | null;
  entityId: string | null;
  jobId: string | null;
  requiresAction: 'none' | 'approval' | 'response' | string;
  actionState: string;
  readAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface NotificationPage {
  items: NotificationItem[];
  page: number;
  pageSize: number;
  total: number;
  unreadCount: number;
}

export type NotificationUnreadCount = Schemas['NotificationUnreadCount'];

export interface MessageLogItem {
  id: string;
  reference: string;
  queuedAt: string;
  subject: string | null;
  templateKey: string;
  triggerName: string | null;
  companyId: string | null;
  companyName: string | null;
  channel: 'email' | 'sms' | 'push' | string;
  recipientType: string;
  recipientMasked: string;
  attempts: number;
  maxAttempts: number;
  status: string;
  lastErrorCode: string | null;
  lastError: string | null;
  nextAttemptAt: string | null;
  sentAt: string | null;
  failedAt: string | null;
  isTest: boolean;
  carriesSigningLink: boolean;
  manualRetryCount: number;
  canRetry: boolean;
}

export interface MessageLogPage {
  items: MessageLogItem[];
  page: number;
  pageSize: number;
  total: number;
}

export type MessageCompanyOption = Schemas['MessageCompanyOption'];

export type MessageLogOptions = Schemas['MessageLogOptions'];

export interface MessageRetryQueued {
  id: string;
  reference: string;
  status: string;
  manualRetryCount: number;
}

export interface InboxFilters {
  category?: string;
  unread?: boolean;
  page?: number;
  pageSize?: number;
}

export interface MessageLogFilters {
  q?: string;
  status?: string;
  channel?: string;
  companyId?: string;
  period?: string;
  includeTests?: boolean;
  page?: number;
  pageSize?: number;
}

export const notificationKeys = {
  all: ['notifications'] as const,
  inbox: (filters: InboxFilters) => ['notifications', 'inbox', filters] as const,
  unread: () => ['notifications', 'unread'] as const,
  messages: (filters: MessageLogFilters) => ['notifications', 'messages', filters] as const,
  messageOptions: () => ['notifications', 'messages', 'options'] as const,
};

function cleanQuery(filters: object): Record<string, string | number | boolean> {
  const query: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '' && value !== false) query[key] = value as string | number | boolean;
  return query;
}

export function useInbox(filters: InboxFilters) {
  const client = useApiClient();
  return useQuery({
    queryKey: notificationKeys.inbox(filters),
    queryFn: () => client.request<NotificationPage>('/platform/notifications', { query: cleanQuery(filters) }),
    placeholderData: keepPreviousData,
  });
}

export function useUnreadCount() {
  const client = useApiClient();
  return useQuery({ queryKey: notificationKeys.unread(), queryFn: () => client.request<NotificationUnreadCount>('/platform/notifications/unread-count') });
}

export function useInboxActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: notificationKeys.all });
  const markRead = useMutation({
    mutationFn: (id: string) => client.request<void>(`/platform/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
    onSuccess: invalidate,
  });
  const readAll = useMutation({
    mutationFn: (category?: string) => client.request<void>('/platform/notifications/read-all', { method: 'POST', body: category && category !== 'all' ? { category } : {} }),
    onSuccess: invalidate,
  });
  return { markRead, readAll };
}

export function useMessageLog(filters: MessageLogFilters, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: notificationKeys.messages(filters),
    queryFn: () => client.request<MessageLogPage>('/platform/notification-messages', { query: cleanQuery(filters) }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useMessageLogOptions(enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: notificationKeys.messageOptions(),
    queryFn: () => client.request<MessageLogOptions>('/platform/notification-messages/options'),
    enabled,
    staleTime: 60_000,
  });
}

export function useMessageActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const retry = useMutation({
    mutationFn: (id: string) =>
      client.request<MessageRetryQueued>(`/platform/notification-messages/${encodeURIComponent(id)}/retry`, { method: 'POST', body: { channelConfirmed: true } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications', 'messages'] }),
  });
  const exportCsv = useMutation({
    mutationFn: (filters: MessageLogFilters) => {
      const { page: _page, pageSize: _pageSize, ...rest } = filters;
      return downloadExport(client, '/platform/notification-messages/export', cleanQuery(rest), 'message-log.csv');
    },
  });
  return { retry, exportCsv };
}
