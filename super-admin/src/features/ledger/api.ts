import type { Schemas } from '@solara/api-client';
/**
 * Usage ledger and credit adjustments API (backend module `ledger`). Response types mirror
 * backend/src/modules/ledger/dto/ledger.response.ts field for field.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { downloadExport, newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

// ---------------------------------------------------------------- response types

export type LedgerPersonRef = Schemas['LedgerPersonRef'];

export type LedgerCompanyRef = Schemas['LedgerCompanyRef'];

export interface LedgerSummary {
  paidUnits: number;
  reservedUnits: number;
  reservedJobCount: number;
  reversedUnits: number;
  availableCredits: number;
  estimatedUnits: number;
  from: string;
  to: string;
  company: LedgerCompanyRef | null;
}

export type LedgerTarget = Schemas['LedgerTarget'];

export interface LedgerEntryItem {
  rowType: 'payment' | 'refund' | 'reservation' | 'adjustment' | 'ledger_entry';
  id: string;
  reference: string;
  occurredAt: string;
  company: LedgerCompanyRef;
  eventType: LedgerEventType;
  eventLabel: string;
  units: number;
  amountCents: number | null;
  status: string;
  statusLabel: string;
  target: LedgerTarget | null;
  jobNumber: string | null;
}

export interface LedgerEntryPage {
  items: LedgerEntryItem[];
  page: number;
  pageSize: number;
  total: number;
}

export type LedgerCompanyOptionList = Schemas['LedgerCompanyOptionList'];

export type PendingAdjustmentRef = Schemas['PendingAdjustmentRef'];

export type CompanyCredits = Schemas['CompanyCredits'];

export interface ReviewerOption {
  id: string;
  name: string;
  title: string | null;
}

export interface ReviewerList {
  items: ReviewerOption[];
}

export type AdjustmentViewer = Schemas['AdjustmentViewer'];

export interface CreditAdjustmentDetail {
  id: string;
  reference: string;
  company: LedgerCompanyRef;
  direction: 'add' | 'remove';
  units: number;
  reasonCode: string | null;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  displayStatus: string;
  statusLabel: string;
  requestedBy: LedgerPersonRef;
  requestedAt: string;
  secondReviewer: LedgerPersonRef;
  decidedBy: LedgerPersonRef | null;
  decidedAt: string | null;
  decisionNote: string | null;
  withdrawnAt: string | null;
  availableBefore: number | null;
  availableAfter: number | null;
  currentAvailableUnits: number;
  projectedAvailableUnits: number;
  ledgerEntry: { id: string; reference: string } | null;
  viewer: AdjustmentViewer;
  rowVersion: number;
}

export type CreatedCreditAdjustment = Schemas['CreatedCreditAdjustment'];

export const LEDGER_EVENT_TYPES = [
  'checkout',
  'export_paid',
  'credit_purchase',
  'reversal',
  'reservation',
  'credit_adjustment',
  'opening_balance',
  'credit_grant',
  'plan_allowance',
  'credit_expiry',
] as const;
export type LedgerEventType = (typeof LEDGER_EVENT_TYPES)[number];

export const LEDGER_EVENT_LABELS: Record<LedgerEventType, string> = {
  checkout: 'Checkout',
  export_paid: 'Export paid',
  credit_purchase: 'Credit purchase',
  reversal: 'Reversal',
  reservation: 'Reservation',
  credit_adjustment: 'Credit adjustment',
  opening_balance: 'Opening balance',
  credit_grant: 'Credit grant',
  plan_allowance: 'Plan allowance',
  credit_expiry: 'Credit expiry',
};

// ---------------------------------------------------------------- queries

export interface LedgerFilters {
  q?: string;
  eventType?: string;
  companyId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export const ledgerKeys = {
  all: ['ledger'] as const,
  summary: (f: Pick<LedgerFilters, 'companyId' | 'from' | 'to'>) => ['ledger', 'summary', f] as const,
  entries: (f: LedgerFilters) => ['ledger', 'entries', f] as const,
  companies: (q: string, activeOnly: boolean) => ['ledger', 'companies', q, activeOnly] as const,
  credits: (companyId: string) => ['ledger', 'credits', companyId] as const,
  reviewers: ['ledger', 'reviewers'] as const,
  adjustment: (id: string) => ['ledger', 'adjustment', id] as const,
};

export function useLedgerSummary(filters: Pick<LedgerFilters, 'companyId' | 'from' | 'to'>) {
  const client = useApiClient();
  return useQuery({
    queryKey: ledgerKeys.summary(filters),
    queryFn: () => client.request<LedgerSummary>('/platform/ledger/summary', { query: { ...filters } }),
    placeholderData: keepPreviousData,
  });
}

export function useLedgerEntries(filters: LedgerFilters) {
  const client = useApiClient();
  return useQuery({
    queryKey: ledgerKeys.entries(filters),
    queryFn: () => client.request<LedgerEntryPage>('/platform/ledger/entries', { query: { ...filters } }),
    placeholderData: keepPreviousData,
  });
}

export function useLedgerCompanyLoader() {
  const client = useApiClient();
  return (q: string, activeOnly = false) =>
    client.request<LedgerCompanyOptionList>('/platform/ledger/companies', { query: { q, activeOnly: activeOnly ? 'true' : undefined } }).then((r) => r.items);
}

export function useLedgerCompanies(q: string, activeOnly = false) {
  const client = useApiClient();
  return useQuery({
    queryKey: ledgerKeys.companies(q, activeOnly),
    queryFn: () => client.request<LedgerCompanyOptionList>('/platform/ledger/companies', { query: { q: q || undefined, activeOnly: activeOnly ? 'true' : undefined } }),
    staleTime: 60_000,
  });
}

export function useCompanyCredits(companyId: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: ledgerKeys.credits(companyId ?? ''),
    queryFn: () => client.request<CompanyCredits>(`/platform/companies/${encodeURIComponent(companyId!)}/credits`),
    enabled: !!companyId,
  });
}

export function useReviewers(enabled = true) {
  const client = useApiClient();
  return useQuery({ queryKey: ledgerKeys.reviewers, queryFn: () => client.request<ReviewerList>('/platform/credit-adjustments/reviewers'), enabled });
}

export function useAdjustment(id: string | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: ledgerKeys.adjustment(id ?? ''),
    queryFn: () => client.request<CreditAdjustmentDetail>(`/platform/credit-adjustments/${encodeURIComponent(id!)}`),
    enabled: !!id,
  });
}

export function useLedgerExport() {
  const client = useApiClient();
  return useMutation({
    mutationFn: (filters: Omit<LedgerFilters, 'page' | 'pageSize'>) =>
      downloadExport(client, '/platform/ledger/entries/export', { ...filters }, 'solara-usage-ledger.csv'),
  });
}

// ---------------------------------------------------------------- mutations

export interface AdjustmentRequestInput {
  companyId: string;
  direction: 'add' | 'remove';
  units: number;
  reference: string;
  reason: string;
  secondReviewerId: string;
  idempotencyKey: string;
}

export function useAdjustmentActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ledgerKeys.all });
  const base = (id: string) => `/platform/credit-adjustments/${encodeURIComponent(id)}`;
  const setDetail = (detail: CreditAdjustmentDetail) => {
    queryClient.setQueryData(ledgerKeys.adjustment(detail.id), detail);
    void invalidate();
  };

  const request = useMutation({
    mutationFn: ({ companyId, idempotencyKey, ...body }: AdjustmentRequestInput) =>
      client.request<CreatedCreditAdjustment>(`/platform/companies/${encodeURIComponent(companyId)}/credit-adjustments`, {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': idempotencyKey },
      }),
    onSuccess: invalidate,
  });
  const approve = useMutation({
    mutationFn: ({ id, rowVersion, note }: { id: string; rowVersion: number; note?: string }) =>
      stepUp(() =>
        client.request<CreditAdjustmentDetail>(`${base(id)}/approve`, {
          method: 'POST',
          body: note ? { rowVersion, note } : { rowVersion },
          headers: { 'Idempotency-Key': newIdempotencyKey() },
        }),
      ),
    onSuccess: setDetail,
  });
  const reject = useMutation({
    mutationFn: ({ id, rowVersion, note }: { id: string; rowVersion: number; note: string }) =>
      client.request<CreditAdjustmentDetail>(`${base(id)}/reject`, { method: 'POST', body: { rowVersion, note } }),
    onSuccess: setDetail,
  });
  const withdraw = useMutation({
    mutationFn: ({ id, rowVersion }: { id: string; rowVersion: number }) =>
      client.request<CreditAdjustmentDetail>(`${base(id)}/withdraw`, { method: 'POST', body: { rowVersion } }),
    onSuccess: setDetail,
  });
  return { request, approve, reject, withdraw };
}
