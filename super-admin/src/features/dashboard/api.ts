import type { Schemas } from '@solara/api-client';
/**
 * Platform overview API (backend module `platform-reports`, /platform/dashboard/*). Response types
 * mirror backend/src/modules/platform-reports/dto/platform-reports.response.ts field for field.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useApiClient } from '@solara/api-client/react';

export type ReportRange = Schemas['ReportRange'];

export type DashboardSummary = Schemas['DashboardSummary'];

export type PaidUnitsPoint = Schemas['PaidUnitsPoint'];

export type PaidUnitsSeries = Schemas['PaidUnitsSeries'];

export interface PlanShare {
  planId: string | null;
  planName: string;
  companies: number;
}

export interface CompaniesByPlan {
  total: number;
  items: PlanShare[];
}

export interface JobStatusCount {
  state: string;
  label: string;
  count: number;
}

export interface JobsByStatus {
  items: JobStatusCount[];
}

export interface CompanyActivityRow {
  companyId: string;
  tradingName: string;
  state: string | null;
  code: string;
  planName: string | null;
  validUntil: string | null;
  paidStcs: number;
  serviceFeesCents: number;
  estimatedStcs: number;
  displayStatus: string;
  lastActivityAt: string | null;
}

export interface CompanyActivityList {
  items: CompanyActivityRow[];
}

/** GET /platform/companies/plan-options (platform-companies module): the fields the plan filter uses. */
export interface PlanOption {
  planId: string;
  planCode: string;
  planName: string;
}

export interface PlanOptionList {
  on: string;
  items: PlanOption[];
}

export interface DashboardFilters {
  from?: string;
  to?: string;
  planId?: string;
  jobType?: string;
}

export const JOB_TYPES = [
  { value: 'PV', label: 'Solar PV' },
  { value: 'PVB', label: 'Solar PV + battery' },
] as const;

export const dashboardKeys = {
  all: ['dashboard'] as const,
  part: (part: string, f: DashboardFilters) => ['dashboard', part, f] as const,
  plans: ['dashboard', 'plans'] as const,
};

function useDashboardPart<T>(part: string, path: string, filters: DashboardFilters, extra: Record<string, string | number | undefined> = {}) {
  const client = useApiClient();
  return useQuery({
    queryKey: dashboardKeys.part(part, { ...filters, ...extra } as DashboardFilters),
    queryFn: () => client.request<T>(path, { query: { ...filters, ...extra } }),
    placeholderData: keepPreviousData,
  });
}

export const useDashboardSummary = (f: DashboardFilters) => useDashboardPart<DashboardSummary>('summary', '/platform/dashboard/summary', f);
export const usePaidUnitsSeries = (f: DashboardFilters) => useDashboardPart<PaidUnitsSeries>('series', '/platform/dashboard/paid-units-series', f);
export const useCompaniesByPlan = (f: DashboardFilters) => useDashboardPart<CompaniesByPlan>('plans-share', '/platform/dashboard/companies-by-plan', f);
export const useJobsByStatus = (f: DashboardFilters) => useDashboardPart<JobsByStatus>('jobs', '/platform/dashboard/jobs-by-status', f);
export const useCompanyActivity = (f: DashboardFilters) => useDashboardPart<CompanyActivityList>('activity', '/platform/dashboard/company-activity', f, { limit: 6 });

export function usePlanOptions(enabled: boolean) {
  const client = useApiClient();
  return useQuery({ queryKey: dashboardKeys.plans, queryFn: () => client.request<PlanOptionList>('/platform/companies/plan-options'), staleTime: 300_000, enabled });
}
