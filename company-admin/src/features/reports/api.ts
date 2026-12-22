import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { Query, Schemas } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

/* Response types are the generated OpenAPI schemas (backend/src/modules/company-reports/dto). */

export type ReasonGroup = 'serial' | 'gps' | 'photo' | 'document' | 'signature' | 'other';

export type CrewRow = Schemas['CrewRow'];

export type PilotBaseline = Schemas['PilotBaseline'];

export type OperationsReport = Schemas['OperationsReport'];

export type InstallationRow = Schemas['InstallationRow'];

export type InstallationPage = Schemas['InstallationPage'];

export function useOperationsReport(query: Query, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: ['reports', 'operations', query],
    queryFn: () => client.request<OperationsReport>('/reports/operations', { query }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useInstallations(query: Query) {
  const client = useApiClient();
  return useQuery({
    queryKey: ['reports', 'installations', query],
    queryFn: () => client.request<InstallationPage>('/reports/installations', { query }),
    placeholderData: keepPreviousData,
  });
}

/** Legend labels and colours of "Reasons for return" (C27). */
export const REASONS: Record<ReasonGroup, { label: string; color: string }> = {
  serial: { label: 'Serial', color: '#08796a' },
  gps: { label: 'GPS', color: '#fdc85c' },
  photo: { label: 'Photo', color: '#6e94cc' },
  document: { label: 'Document', color: '#de6b6b' },
  signature: { label: 'Signature', color: '#9b7fd1' },
  other: { label: 'Other', color: '#9aaab0' },
};

/** Measures shown in the pilot panel, keyed to the platform baseline codes (platform-reports PILOT_MEASURES). */
export const PILOT_ROWS = [
  { measure: 'first_pass_approval_rate', label: 'First-pass approval' },
  { measure: 'returns_by_reason', label: 'Returns' },
  {
    measure: 'median_assignment_to_export_hours',
    label: 'Median assignment to export',
  },
  {
    measure: 'incomplete_serial_sets_per_job',
    label: 'Incomplete serial sets',
  },
  { measure: 'upload_retries', label: 'Upload retries' },
] as const;
