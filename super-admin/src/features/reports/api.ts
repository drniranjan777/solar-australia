import type { Schemas } from '@solara/api-client';
/**
 * Platform reports API (backend module `platform-reports`, /platform/reports/*). Response types mirror
 * backend/src/modules/platform-reports/dto/platform-reports.response.ts field for field.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { downloadExport } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

export type ReportRange = Schemas['ReportRange'];

export interface ReportSummary {
  range: ReportRange;
  activeCompanies: number;
  regions: number;
  paidStcs: number;
  pvStcs: number;
  batteryStcs: number;
  estimatedStcs: number;
  capturedCents: number;
  refundsCents: number;
  netReceiptsCents: number;
  failedPayments: number;
  needInvestigation: number;
  basis: 'transaction' | 'installation';
  openDiscrepancies: number;
  taxCents: number | null;
  taxPolicy: string;
}

export type PaidUnitsPoint = Schemas['PaidUnitsPoint'];

export type PaidUnitsSeries = Schemas['PaidUnitsSeries'];

export interface CompanyReportRow {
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

export interface CompanyReportPage {
  items: CompanyReportRow[];
  page: number;
  pageSize: number;
  total: number;
}

export interface RateVersionRow {
  planVersionId: string;
  planId: string;
  label: string;
  pvRateCents: number | null;
  batteryRateCents: number | null;
  creditUnitPriceCents: number | null;
  paidUnits: number;
  capturedCents: number;
  refundsCents: number;
  netCents: number;
}

export interface RateVersionList {
  range: ReportRange;
  items: RateVersionRow[];
}

export type PersonName = Schemas['PersonName'];

export interface PilotBaseline {
  id: string;
  measure: string;
  measureLabel: string;
  dimension: string | null;
  companyId: string | null;
  companyName: string | null;
  periodStart: string;
  periodEnd: string;
  value: string;
  unit: string;
  sampleSize: number | null;
  source: string;
  note: string | null;
  status: string;
  recordedBy: PersonName;
  decidedBy: PersonName | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  rowVersion: number;
}

export interface PilotBaselineList {
  items: PilotBaseline[];
}

export interface PilotMeasureRow {
  measure: string;
  label: string;
  unit: string;
  baseline: PilotBaseline | null;
  current: number | null;
  currentSampleSize: number | null;
  currentSource: string;
  proposedCount: number;
}

export interface PilotMeasureList {
  range: ReportRange;
  items: PilotMeasureRow[];
}

/** GET /platform/companies/plan-options and /platform/companies (platform-companies module), fields used here. */
export interface PlanOption {
  planId: string;
  planCode: string;
  planName: string;
}

export interface PlanOptionList {
  on: string;
  items: PlanOption[];
}

export interface CompanyOption {
  id: string;
  code: string;
  tradingName: string;
}

export interface CompanyOptionPage {
  items: CompanyOption[];
  total: number;
}

export const COMPANY_REPORT_SORTS = ['code', 'tradingName', 'paidUnits', 'serviceFees', 'validUntil', 'status'] as const;
export const REPORT_EXPORT_SECTIONS = [
  { id: 'companies', label: 'Company breakdown' },
  { id: 'daily', label: 'Daily paid STCs' },
  { id: 'rate-versions', label: 'Rate versions' },
  { id: 'reconciliation', label: 'Reconciliation summary' },
] as const;
export type ReportExportSection = (typeof REPORT_EXPORT_SECTIONS)[number]['id'];

export const PILOT_UNITS = ['percent', 'ratio', 'count', 'per_job', 'hours', 'units'] as const;
export const PILOT_UNIT_LABELS: Record<(typeof PILOT_UNITS)[number], string> = {
  percent: 'Percent',
  ratio: 'Ratio',
  count: 'Count',
  per_job: 'Per job',
  hours: 'Hours',
  units: 'Units',
};

export const JOB_TYPES = [
  { value: 'PV', label: 'Solar PV' },
  { value: 'PVB', label: 'Solar PV + battery' },
] as const;

export interface ReportFilters {
  from?: string;
  to?: string;
  planId?: string;
  jobType?: string;
  companyId?: string;
  basis?: 'transaction' | 'installation';
}

export const reportKeys = {
  all: ['reports'] as const,
  part: (part: string, f: object) => ['reports', part, f] as const,
  plans: ['reports', 'plans'] as const,
};

function usePart<T>(part: string, path: string, query: object, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: reportKeys.part(part, query),
    queryFn: () => client.request<T>(path, { query: { ...(query as Record<string, string | number | undefined>) } }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export const useReportSummary = (f: ReportFilters) => usePart<ReportSummary>('summary', '/platform/reports/summary', f);
export const useReportDaily = (f: ReportFilters) => usePart<PaidUnitsSeries>('daily', '/platform/reports/paid-units/daily', f);
export const useCompanyReport = (f: ReportFilters & { page: number; pageSize: number; sort: string }) => usePart<CompanyReportPage>('companies', '/platform/reports/companies', f);
export const useRateVersions = (f: ReportFilters) => usePart<RateVersionList>('rate-versions', '/platform/reports/rate-versions', f);
export const usePilotMeasures = (f: Pick<ReportFilters, 'from' | 'to' | 'companyId'>) => usePart<PilotMeasureList>('pilot', '/platform/reports/pilot-measures', f);
export const usePilotBaselines = (status: string | undefined) => usePart<PilotBaselineList>('baselines', '/platform/reports/pilot-baselines', { status });

export function usePlanOptions(enabled: boolean) {
  const client = useApiClient();
  return useQuery({ queryKey: reportKeys.plans, queryFn: () => client.request<PlanOptionList>('/platform/companies/plan-options'), staleTime: 300_000, enabled });
}

export function useCompanyLoader() {
  const client = useApiClient();
  return (q: string) => client.request<CompanyOptionPage>('/platform/companies', { query: { q: q || undefined, pageSize: 20 } }).then((r) => r.items);
}

export function useReportExport() {
  const client = useApiClient();
  return useMutation({
    mutationFn: ({ section, ...filters }: ReportFilters & { section: ReportExportSection }) =>
      downloadExport(client, '/platform/reports/export', { section, ...filters }, `solara-report-${section}.csv`),
  });
}

export interface RecordBaselineInput {
  measure: string;
  dimension?: string;
  companyId?: string;
  periodStart: string;
  periodEnd: string;
  value: number;
  unit: string;
  sampleSize?: number;
  source: string;
  note?: string;
}

export function useBaselineActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['reports', 'pilot'] });
    void queryClient.invalidateQueries({ queryKey: ['reports', 'baselines'] });
  };
  const base = (id: string) => `/platform/reports/pilot-baselines/${encodeURIComponent(id)}`;
  const record = useMutation({
    mutationFn: (body: RecordBaselineInput) => client.request<PilotBaseline>('/platform/reports/pilot-baselines', { method: 'POST', body }),
    onSuccess: refresh,
  });
  const approve = useMutation({
    mutationFn: ({ id, rowVersion, note }: { id: string; rowVersion: number; note?: string }) =>
      stepUp(() => client.request<PilotBaseline>(`${base(id)}/approve`, { method: 'POST', body: note ? { rowVersion, note } : { rowVersion } })),
    onSuccess: refresh,
  });
  const reject = useMutation({
    mutationFn: ({ id, rowVersion, note }: { id: string; rowVersion: number; note: string }) =>
      client.request<PilotBaseline>(`${base(id)}/reject`, { method: 'POST', body: { rowVersion, note } }),
    onSuccess: refresh,
  });
  return { record, approve, reject };
}
