import type { Schemas } from '@solara/api-client';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { downloadExport, newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

// Response types mirror backend/src/modules/platform-companies/dto/companies.response.ts field for field.

export type CompanyDisplayStatus = 'active' | 'expiring' | 'invited' | 'suspended' | 'expired' | 'archived';

export type CompanyPlanRef = Schemas['CompanyPlanRef'];

export type CompanyAdminRef = Schemas['CompanyAdminRef'];

export type CompanyListItem = Schemas['CompanyListItem'];

export type CompanyPage = Schemas['CompanyPage'];

export type InvitationStateView = Schemas['InvitationStateView'];

export type CompanyPrimaryAdmin = Schemas['CompanyPrimaryAdmin'];

export type CompanySubscriptionView = Schemas['CompanySubscriptionView'];

export type CompanySuspensionView = Schemas['CompanySuspensionView'];

export type CompanyLifecycleView = Schemas['CompanyLifecycleView'];

export type CompanyDetail = Schemas['CompanyDetail'];

export type CreatedCompany = Schemas['CreatedCompany'];

export type UsageRateView = Schemas['UsageRateView'];

export type CompanyUsage = Schemas['CompanyUsage'];

export type StatusHistoryEntry = Schemas['StatusHistoryEntry'];

export type StatusHistoryList = Schemas['StatusHistoryList'];

export type ResentInvitation = Schemas['ResentInvitation'];

export interface SuspensionImpact {
  activeUsers: number;
  openJobs: number;
  unsyncedDevices: number;
  recoveryContact: (CompanyAdminRef & { id: string }) | null;
  currentStatus: CompanyDisplayStatus;
  suspendedAt: string | null;
  tradingName: string;
  code: string;
}

export type CompanyStatusChanged = Schemas['CompanyStatusChanged'];

export type PlanOption = Schemas['PlanOption'];

export type PlanOptionList = Schemas['PlanOptionList'];

// ------------------------------------------------------------------ requests

export interface CompanyFilters {
  q?: string;
  plan?: string;
  state?: string;
  status?: string;
  sort?: string;
  page: number;
  pageSize: number;
}

export interface CompanyProfileInput {
  legalName: string;
  tradingName: string;
  abn?: string;
  state: string;
  timezone: string;
}

export interface CreateCompanyInput extends CompanyProfileInput {
  admin: { fullName: string; email: string };
  planId: string;
  validFrom: string;
  validUntil: string;
  reasonCode: 'new_company' | 'customer_request' | 'correction' | 'other';
  reasonNote?: string;
  confirmDuplicate?: boolean;
}

export type ChangeReasonCode = 'renewal' | 'plan_change' | 'correction' | 'customer_request' | 'security' | 'other';

export interface ChangeReason {
  code: ChangeReasonCode;
  note?: string;
}

export interface UpdateCompanyInput {
  company: CompanyProfileInput;
  subscription?: { planId: string; validFrom: string; validUntil: string };
  primaryAdmin?: { fullName: string; email: string };
  reason?: ChangeReason;
  rowVersion: number;
}

export interface SuspendInput {
  reason: string;
  note?: string;
  reviewOn?: string;
  revokeSessions?: boolean;
}

export const companyKeys = {
  all: ['companies'] as const,
  list: (filters: CompanyFilters) => ['companies', 'list', filters] as const,
  detail: (id: string) => ['companies', 'detail', id] as const,
  usage: (id: string, month: string) => ['companies', 'usage', id, month] as const,
  history: (id: string) => ['companies', 'history', id] as const,
  impact: (id: string) => ['companies', 'impact', id] as const,
  planOptions: (on: string) => ['companies', 'plan-options', on] as const,
};

const base = (id: string) => `/platform/companies/${encodeURIComponent(id)}`;

function listQuery(filters: Omit<CompanyFilters, 'page' | 'pageSize'> & Partial<Pick<CompanyFilters, 'page' | 'pageSize'>>) {
  const query: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') query[key] = value;
  return query;
}

export function useCompanies(filters: CompanyFilters) {
  const client = useApiClient();
  return useQuery({
    queryKey: companyKeys.list(filters),
    queryFn: () => client.request<CompanyPage>('/platform/companies', { query: listQuery(filters) }),
    placeholderData: keepPreviousData,
  });
}

export function useExportCompanies() {
  const client = useApiClient();
  return useMutation({
    mutationFn: (filters: Omit<CompanyFilters, 'page' | 'pageSize'>) => downloadExport(client, '/platform/companies/export', listQuery(filters), 'companies.csv'),
  });
}

export function useCompany(id: string) {
  const client = useApiClient();
  return useQuery({ queryKey: companyKeys.detail(id), queryFn: () => client.request<CompanyDetail>(base(id)) });
}

export function useCompanyUsage(id: string, month: string) {
  const client = useApiClient();
  return useQuery({ queryKey: companyKeys.usage(id, month), queryFn: () => client.request<CompanyUsage>(`${base(id)}/usage`, { query: { month } }) });
}

export function useStatusHistory(id: string) {
  const client = useApiClient();
  return useQuery({ queryKey: companyKeys.history(id), queryFn: () => client.request<StatusHistoryList>(`${base(id)}/status-history`) });
}

export function useSuspensionImpact(id: string) {
  const client = useApiClient();
  return useQuery({ queryKey: companyKeys.impact(id), queryFn: () => client.request<SuspensionImpact>(`${base(id)}/suspension-impact`) });
}

export function usePlanOptions(on: string | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: companyKeys.planOptions(on ?? ''),
    queryFn: () => client.request<PlanOptionList>('/platform/companies/plan-options', { query: on ? { on } : {} }),
    staleTime: 60_000,
  });
}

export function useCompanyActions(id?: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: companyKeys.all });

  const create = useMutation({
    mutationFn: ({ idempotencyKey, ...body }: CreateCompanyInput & { idempotencyKey: string }) =>
      client.request<CreatedCompany>('/platform/companies', { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: (body: UpdateCompanyInput) => client.request<{ id: string; tradingName: string; rowVersion: number }>(base(id!), { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
  const resend = useMutation({
    mutationFn: () => client.request<ResentInvitation>(`${base(id!)}/invitations/resend`, { method: 'POST' }),
    onSuccess: invalidate,
  });
  const suspend = useMutation({
    mutationFn: (body: SuspendInput) => stepUp(() => client.request<CompanyStatusChanged>(`${base(id!)}/suspend`, { method: 'POST', body })),
    onSuccess: invalidate,
  });
  const reactivate = useMutation({
    mutationFn: (reason: ChangeReason) => stepUp(() => client.request<CompanyStatusChanged>(`${base(id!)}/reactivate`, { method: 'POST', body: { reason } })),
    onSuccess: invalidate,
  });
  const renew = useMutation({
    mutationFn: (body: { planId: string; validUntil: string; reason: ChangeReason }) => client.request<CompanyStatusChanged>(`${base(id!)}/renew`, { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const archive = useMutation({
    mutationFn: (reason: string) => stepUp(() => client.request<CompanyStatusChanged>(`${base(id!)}/archive`, { method: 'POST', body: { reason } })),
    onSuccess: invalidate,
  });
  return { create, update, resend, suspend, reactivate, renew, archive };
}

export { newIdempotencyKey };
