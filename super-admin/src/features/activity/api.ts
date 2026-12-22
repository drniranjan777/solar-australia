import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import type { Query } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

// Response types mirror backend/src/modules/audit/dto/audit.response.ts field for field.

export type ActorKind = 'platform_user' | 'company_user' | 'support' | 'system' | 'provider' | 'signer';
export type ActivityResult =
  | 'processed'
  | 'published'
  | 'approved'
  | 'saved'
  | 'sent'
  | 'draft'
  | 'pending'
  | 'failed'
  | 'rejected'
  | 'denied'
  | 'closed'
  | 'revoked'
  | 'expired';

export interface AuditEventItem {
  id: string;
  seq: number;
  occurredAt: string;
  actorKind: ActorKind;
  actorDisplay: string;
  actorUserId: string | null;
  companyId: string | null;
  companyCode: string | null;
  companyName: string | null;
  module: string | null;
  action: string;
  actionLabel: string;
  entityType: string;
  entityId: string | null;
  reference: string | null;
  result: ActivityResult;
  reason: string | null;
  source: string | null;
  correlationId: string | null;
  hasChanges: boolean;
}

export interface FailedDeliveryItem {
  id: string;
  reference: string;
  channel: 'email' | 'sms' | 'push';
  failedAt: string | null;
  companyName: string | null;
}

export interface AuditEventPage {
  items: AuditEventItem[];
  page: number;
  pageSize: number;
  total: number;
  timezone: string;
  failedDeliveries: FailedDeliveryItem[];
  failedDeliveriesTotal: number;
}

export interface AuditChange {
  field: string;
  previous: string | null;
  new: string | null;
  hidden: boolean;
}

export interface AuditIntegrity {
  status: 'verified' | 'broken';
  hashMatches: boolean;
  linkMatches: boolean;
  hash: string | null;
  prevHash: string | null;
}

export interface AuditProviderEvent {
  id: string;
  provider: string;
  providerEventId: string;
  eventType: string;
  amountCents: number | null;
  currency: string | null;
  merchantId: string | null;
  signatureValid: boolean;
  status: string;
  paymentId: string | null;
  paymentReference: string | null;
}

export interface AuditMessage {
  id: string;
  reference: string;
  channel: 'email' | 'sms' | 'push';
  status: string;
  recipientMasked: string;
  failedAt: string | null;
  lastErrorCode: string | null;
  retryable: boolean;
}

export interface AuditEventDetail extends AuditEventItem {
  changes: AuditChange[];
  changesWithheld: boolean;
  summary: string | null;
  requestId: string | null;
  ip: string | null;
  supportGrantId: string | null;
  relatedCount: number;
  integrity: AuditIntegrity;
  providerEvent: AuditProviderEvent | null;
  message: AuditMessage | null;
  timezone: string;
}

export interface AuditChainIntegrity {
  status: 'verified' | 'broken' | 'empty';
  entries: number;
  lastSeq: number | null;
  firstBrokenSeq: number | null;
  firstBrokenEventId: string | null;
  checkedAt: string;
}

export interface LocationAccessItem {
  id: string;
  occurredAt: string;
  companyId: string;
  companyCode: string | null;
  companyName: string | null;
  actorType: 'user' | 'support' | 'signer' | 'system';
  actorDisplay: string;
  actorUserId: string | null;
  subjectType: string;
  subjectId: string | null;
  itemCount: number;
  dataKinds: Array<'coordinates' | 'map' | 'distance'>;
  purpose: string;
  source: string | null;
  endpoint: string | null;
  jobId: string | null;
  jobNumber: string | null;
  supportGrantId: string | null;
  correlationId: string | null;
}

export interface LocationAccessPage {
  items: LocationAccessItem[];
  page: number;
  pageSize: number;
  total: number;
  timezone: string;
}

export interface ActivityFilters {
  q?: string;
  module?: string;
  result?: string;
  from?: string;
  to?: string;
  ref?: string;
  correlationId?: string;
  /** Deep links from other screens (S07 Review history, S09 product history). */
  entityType?: string;
  entityId?: string;
  page: number;
  pageSize: number;
}

export interface LocationFilters {
  q?: string;
  dataKind?: string;
  companyId?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}

export const activityKeys = {
  all: ['platform-activity'] as const,
  list: (filters: ActivityFilters) => ['platform-activity', 'list', filters] as const,
  detail: (eventId: string) => ['platform-activity', 'detail', eventId] as const,
  location: (filters: LocationFilters) => ['platform-activity', 'location', filters] as const,
};

/** Drops the paging fields so exports use the list's filters only. */
export function exportQuery(filters: ActivityFilters | LocationFilters): Query {
  const { page: _page, pageSize: _pageSize, ...rest } = filters;
  return { ...rest };
}

export function useActivity(filters: ActivityFilters) {
  const client = useApiClient();
  return useQuery({
    queryKey: activityKeys.list(filters),
    queryFn: () => client.request<AuditEventPage>('/platform/audit-events', { query: { ...filters } }),
    placeholderData: keepPreviousData,
  });
}

export function useActivityEvent(eventId: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: activityKeys.detail(eventId),
    queryFn: () => client.request<AuditEventDetail>(`/platform/audit-events/${encodeURIComponent(eventId)}`),
    retry: false,
  });
}

export function useLocationAccess(filters: LocationFilters, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: activityKeys.location(filters),
    queryFn: () => client.request<LocationAccessPage>('/platform/location-access', { query: { ...filters } }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useVerifyChain() {
  const client = useApiClient();
  return useMutation({ mutationFn: () => client.request<AuditChainIntegrity>('/platform/audit-events/integrity') });
}
