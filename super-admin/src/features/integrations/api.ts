import type { Schemas } from '@solara/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@solara/api-client/react';

// Response types mirror backend/src/modules/platform-settings/integrations/dto/integrations.response.ts field for field.

export type IntegrationDisplayStatus = 'not_connected' | 'sandbox' | 'untested' | 'connected' | 'degraded' | 'outage';

export type IntegrationOption = Schemas['IntegrationOption'];

export interface IntegrationSummary {
  key: string;
  name: string;
  description: string;
  icon: string;
  target: string;
  status: IntegrationDisplayStatus | string;
  environment: string | null;
  lastCheckAt: string | null;
  lastError: string | null;
  outageSince: string | null;
  consequence: string;
}

export interface IntegrationList {
  items: IntegrationSummary[];
  connectedCount: number;
}

export interface IntegrationSecretState {
  name: string;
  label: string;
  configured: boolean;
  last4: string | null;
  required: boolean;
}

export interface IntegrationTestResultView {
  ok: boolean;
  message: string;
  latencyMs: number | null;
}

export interface IntegrationEnvironmentView {
  environment: string;
  provider: string;
  enabled: boolean;
  isActive: boolean;
  configStatus: string;
  settings: Record<string, unknown>;
  secrets: IntegrationSecretState[];
  lastTestedAt: string | null;
  lastTestResult: IntegrationTestResultView | null;
  healthStatus: string;
  updatedAt: string;
  rowVersion: number;
}

export interface IntegrationDetail extends IntegrationSummary {
  providers: IntegrationOption[];
  secretFields: IntegrationOption[];
  regions: IntegrationOption[];
  environments: IntegrationEnvironmentView[];
  consecutiveFailures: number;
  canManage: boolean;
}

export interface IntegrationEvent {
  id: string;
  occurredAt: string;
  service: string;
  action: string;
  event: string;
  actorName: string | null;
  result: string;
}

export interface IntegrationEventList {
  items: IntegrationEvent[];
}

export interface IntegrationTestResponse extends IntegrationTestResultView {
  testedAt: string;
  status: string;
}

export interface ProductDataLicenceView {
  id: string;
  sourceName: string;
  licensor: string;
  holder: string;
  licenceReference: string;
  scope: string;
  usageRights: boolean;
  updateRights: boolean;
  startsOn: string;
  expiresOn: string | null;
  evidenceReference: string;
  notes: string | null;
  status: 'pending' | 'active' | 'revoked' | string;
  inForce: boolean;
  recordedByName: string | null;
  activatedByName: string | null;
  activatedAt: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
  rowVersion: number;
}

export interface ProductDataLicenceList {
  items: ProductDataLicenceView[];
}

export interface UpdateIntegrationInput {
  environment: string;
  provider: string;
  enabled?: boolean;
  settings: Record<string, unknown>;
  secrets?: Record<string, string>;
  rowVersion: number;
}

export interface LicenceInput {
  sourceName: string;
  licensor: string;
  holder: string;
  licenceReference: string;
  scope: string;
  usageRights: boolean;
  updateRights: boolean;
  startsOn: string;
  expiresOn?: string | null;
  evidenceReference: string;
  notes?: string | null;
}

export const integrationKeys = {
  all: ['integrations'] as const,
  list: () => ['integrations', 'list'] as const,
  events: () => ['integrations', 'events'] as const,
  detail: (key: string) => ['integrations', 'detail', key] as const,
  detailEvents: (key: string) => ['integrations', 'detail', key, 'events'] as const,
  licences: () => ['integrations', 'licences'] as const,
};

const BASE = '/platform/integrations';

export function useIntegrations() {
  const client = useApiClient();
  return useQuery({ queryKey: integrationKeys.list(), queryFn: () => client.request<IntegrationList>(BASE) });
}

export function useIntegrationEvents(key?: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: key ? integrationKeys.detailEvents(key) : integrationKeys.events(),
    queryFn: () => client.request<IntegrationEventList>(key ? `${BASE}/${encodeURIComponent(key)}/events` : `${BASE}/events`, { query: { limit: 20 } }),
  });
}

export function useIntegration(key: string, enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: integrationKeys.detail(key), queryFn: () => client.request<IntegrationDetail>(`${BASE}/${encodeURIComponent(key)}`), enabled });
}

export function useLicences(enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: integrationKeys.licences(), queryFn: () => client.request<ProductDataLicenceList>(`${BASE}/equipment-data/licences`), enabled });
}

export function useIntegrationActions(key: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: integrationKeys.all });
  const save = useMutation({
    mutationFn: (body: UpdateIntegrationInput) => client.request<IntegrationDetail>(`${BASE}/${encodeURIComponent(key)}`, { method: 'PUT', body }),
    onSuccess: (data) => {
      queryClient.setQueryData(integrationKeys.detail(key), data);
      void invalidate();
    },
  });
  const test = useMutation({
    mutationFn: () => client.request<IntegrationTestResponse>(`${BASE}/${encodeURIComponent(key)}/test`, { method: 'POST' }),
    onSettled: invalidate,
  });
  return { save, test };
}

export function useLicenceActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: integrationKeys.all });
  const path = (id: string, suffix = '') => `${BASE}/equipment-data/licences/${encodeURIComponent(id)}${suffix}`;
  const create = useMutation({
    mutationFn: (body: LicenceInput) => client.request<ProductDataLicenceView>(`${BASE}/equipment-data/licences`, { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: LicenceInput & { id: string; rowVersion: number }) => client.request<ProductDataLicenceView>(path(id), { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
  const activate = useMutation({
    mutationFn: ({ id, rowVersion }: { id: string; rowVersion: number }) => client.request<ProductDataLicenceView>(path(id, '/activate'), { method: 'POST', body: { rowVersion } }),
    onSuccess: invalidate,
  });
  const revoke = useMutation({
    mutationFn: ({ id, rowVersion, reason }: { id: string; rowVersion: number; reason: string }) =>
      client.request<ProductDataLicenceView>(path(id, '/revoke'), { method: 'POST', body: { rowVersion, reason } }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: ({ id, rowVersion }: { id: string; rowVersion: number }) => client.request<void>(path(id), { method: 'DELETE', query: { rowVersion } }),
    onSuccess: invalidate,
  });
  return { create, update, activate, revoke, remove };
}
