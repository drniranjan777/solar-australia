import type { Schemas } from '@solara/api-client';
/**
 * Payments API (backend module `payments`): S15 payment settings, UI-05 transactions, S16 transaction
 * review, refunds and the reconciliation queue. Response types mirror
 * backend/src/modules/payments/dto/payments.response.ts field for field.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { downloadExport, newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

// ---------------------------------------------------------------- shared refs

export type PersonRef = Schemas['PersonRef'];

export type CompanyRef = Schemas['CompanyRef'];

export type RecordRef = Schemas['RecordRef'];

// ---------------------------------------------------------------- S15 gateway

export type PaymentEnvironment = 'sandbox' | 'live';

export type ProviderOption = Schemas['ProviderOption'];

export type ProviderList = Schemas['ProviderList'];

export type TestResultSummary = Schemas['TestResultSummary'];

export interface GatewayConfig {
  environment: PaymentEnvironment;
  providerKey: string | null;
  providerLabel: string | null;
  merchantId: string | null;
  currency: 'AUD';
  apiKeyLast4: string | null;
  apiKeySource: 'stored' | 'environment' | null;
  webhookSecretLast4: string | null;
  webhookSecretSource: 'stored' | 'environment' | null;
  callbackPath: string;
  callbackUrl: string;
  configStatus: string;
  lastTestAt: string | null;
  lastTestResult: TestResultSummary | null;
  webhookSignature: string;
  isActive: boolean;
  rowVersion: number;
}

export interface GatewayTestResult {
  result: 'passed' | 'failed';
  message: string;
  testedAt: string;
  webhookVerified: boolean | null;
}

export interface LiveGateItem {
  kind: string;
  label: string;
  satisfied: boolean;
  reference: string | null;
  subjectLabel: string | null;
}

export interface LiveGateCheck {
  enforced: boolean;
  satisfied: boolean;
  items: LiveGateItem[];
}

export interface PaymentHealth {
  configured: boolean;
  activeEnvironment: PaymentEnvironment | null;
  providerKey: string | null;
  providerLabel: string | null;
  configStatus: string;
  webhookSignature: string;
  lastWebhookAt: string | null;
  lastTestAt: string | null;
  lastTestResult: TestResultSummary | null;
  unmatchedEvents: number;
  liveEnabled: boolean;
  liveConfigured: boolean;
  liveConfigTested: boolean;
  liveActivatedAt: string | null;
  liveActivatedBy: PersonRef | null;
  liveGate: LiveGateCheck;
}

// ---------------------------------------------------------------- UI-05

export interface TransactionItem {
  id: string;
  kind: 'payment' | 'refund';
  paymentId: string;
  reference: string;
  occurredAt: string;
  company: CompanyRef;
  type: string;
  typeLabel: string;
  subjectLabel: string | null;
  units: number;
  amountCents: number;
  status: string;
  statusLabel: string;
  mode: string;
  providerReference: string | null;
}

export type TransactionTotals = Schemas['TransactionTotals'];

export interface TransactionPage {
  items: TransactionItem[];
  page: number;
  pageSize: number;
  total: number;
  totals: TransactionTotals;
  from: string;
  to: string;
}

export interface AttentionItem {
  kind: 'reconciliation' | 'failed_payment' | 'refund_approval';
  id: string;
  receivedAt: string;
  sourceLabel: string;
  company: CompanyRef | null;
  amountCents: number | null;
  reason: string;
  reasonLabel: string;
  paymentId: string | null;
  reference: string | null;
}

export interface AttentionPage {
  items: AttentionItem[];
  page: number;
  pageSize: number;
  total: number;
}

// ---------------------------------------------------------------- S16

export interface TimelineItem {
  id: string;
  kind: string;
  title: string;
  occurredAt: string;
  reference: string | null;
  status: string;
  statusLabel: string;
  tone: string;
  auditEventId: string | null;
}

export interface RefundableSummary {
  maximumCents: number;
  unitsRemaining: number;
  unusedCreditUnits: number | null;
  refundable: boolean;
  reason: string | null;
}

export interface RefundRequestView {
  id: string;
  reference: string;
  amountCents: number;
  unitsConcerned: number;
  pvUnits: number;
  batteryUnits: number;
  reasonCode: string;
  reasonLabel: string;
  reason: string | null;
  status: string;
  displayStatus: string;
  statusLabel: string;
  requestedBy: PersonRef;
  requestedAt: string;
  approver: PersonRef;
  decidedAt: string | null;
  decisionNote: string | null;
  transactionReference: string | null;
  confirmedAt: string | null;
  failureMessage: string | null;
  rowVersion: number;
}

export type TransactionViewer = Schemas['TransactionViewer'];

export interface TransactionDetail {
  id: string;
  kind: 'payment' | 'refund';
  paymentId: string;
  reference: string;
  eventLabel: string;
  type: string;
  typeLabel: string;
  company: CompanyRef;
  status: string;
  statusLabel: string;
  mode: string;
  provider: string | null;
  providerLabel: string | null;
  providerPaymentId: string | null;
  method: string;
  units: number;
  creditsAppliedUnits: number;
  pvRateCents: number | null;
  batteryRateCents: number | null;
  amountCents: number;
  refundedCents: number;
  refundedUnits: number;
  createdAt: string;
  confirmedAt: string | null;
  verifiedVia: string | null;
  failureCategory: string | null;
  failureLabel: string | null;
  failureMessage: string | null;
  job: RecordRef | null;
  quote: RecordRef | null;
  creditPurchase: RecordRef | null;
  original: RecordRef | null;
  timeline: TimelineItem[];
  refundable: RefundableSummary;
  openRefund: RefundRequestView | null;
  refunds: RefundRequestView[];
  nextLookupAt: string | null;
  viewer: TransactionViewer;
  rowVersion: number;
}

export interface RefundApproverOption {
  id: string;
  name: string;
  title: string | null;
}

export interface RefundApproverList {
  items: RefundApproverOption[];
}

export type CreatedRefundRequest = Schemas['CreatedRefundRequest'];

// ---------------------------------------------------------------- reconciliation

export interface ReconciliationItemDetail {
  id: string;
  reference: string;
  reason: string;
  reasonLabel: string;
  status: string;
  provider: string;
  mode: string | null;
  providerReference: string;
  amountCents: number | null;
  expectedAmountCents: number | null;
  currency: string;
  receivedAt: string;
  signature: 'verified' | null;
  providerEventType: string | null;
  company: CompanyRef | null;
  payment: RecordRef | null;
  note: string | null;
  allowedResolutions: string[];
  resolution: string | null;
  resolutionLabel: string | null;
  resolvedBy: PersonRef | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  rowVersion: number;
}

export interface BillingEventCandidate {
  id: string;
  company: CompanyRef;
  jobNumber: string | null;
  status: string;
  totalUnits: number;
  quoteNumber: string | null;
  quoteTotalCents: number | null;
  amountMatches: boolean;
}

export interface BillingEventCandidateList {
  items: BillingEventCandidate[];
}

/** GET /platform/companies (platform-companies module): the fields the company filter uses. */
export interface CompanyOption {
  id: string;
  code: string;
  tradingName: string;
  status: string;
}

export interface CompanyOptionPage {
  items: CompanyOption[];
  total: number;
}

// ---------------------------------------------------------------- vocabularies (mirror payment-labels.ts)

export const TRANSACTION_TYPES = ['export_payment', 'credit_purchase', 'refund'] as const;
export const TRANSACTION_TYPE_LABELS: Record<(typeof TRANSACTION_TYPES)[number], string> = {
  export_payment: 'Export payment',
  credit_purchase: 'Credit purchase',
  refund: 'Refund',
};

export const TRANSACTION_STATUSES = ['paid', 'pending', 'failed', 'refunded', 'partially_refunded', 'cancelled', 'expired', 'processing'] as const;
export const TRANSACTION_STATUS_LABELS: Record<(typeof TRANSACTION_STATUSES)[number], string> = {
  paid: 'Paid',
  pending: 'Pending',
  failed: 'Failed',
  refunded: 'Refunded',
  partially_refunded: 'Part refunded',
  cancelled: 'Cancelled',
  expired: 'Expired',
  processing: 'Processing',
};

export const REFUND_REASONS = ['incorrect_quantity', 'duplicate_charge', 'charged_in_error', 'export_not_delivered', 'goodwill', 'other'] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];
export const REFUND_REASON_LABELS: Record<RefundReason, string> = {
  incorrect_quantity: 'Incorrect quantity',
  duplicate_charge: 'Duplicate charge',
  charged_in_error: 'Charged in error',
  export_not_delivered: 'Export not delivered',
  goodwill: 'Goodwill',
  other: 'Other',
};

export const RESOLUTION_LABELS: Record<string, string> = {
  matched_to_billing_event: 'Match to billing event',
  marked_for_refund: 'Mark for refund',
  duplicate_no_action: 'No action — duplicate',
  investigated_no_action: 'Investigated — no action',
};

export const CONFIG_STATUS_LABELS: Record<string, string> = {
  connected: 'Connected',
  untested: 'Not tested',
  error: 'Connection failed',
  disabled: 'Disabled',
  not_configured: 'Not configured',
};

// ---------------------------------------------------------------- keys

export interface TransactionFilters {
  q?: string;
  companyId?: string;
  type?: string;
  status?: string;
  environment?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface AttentionFilters {
  companyId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export const paymentKeys = {
  all: ['payments'] as const,
  providers: ['payments', 'providers'] as const,
  health: ['payments', 'health'] as const,
  gateway: (env: PaymentEnvironment) => ['payments', 'gateway', env] as const,
  transactions: (f: TransactionFilters) => ['payments', 'transactions', f] as const,
  attention: (f: AttentionFilters) => ['payments', 'attention', f] as const,
  detail: (id: string) => ['payments', 'transaction', id] as const,
  approvers: (id: string) => ['payments', 'approvers', id] as const,
  item: (id: string) => ['payments', 'reconciliation-item', id] as const,
  candidates: (id: string, q: string) => ['payments', 'candidates', id, q] as const,
};

const enc = encodeURIComponent;

// ---------------------------------------------------------------- queries

export function useProviders() {
  const client = useApiClient();
  return useQuery({ queryKey: paymentKeys.providers, queryFn: () => client.request<ProviderList>('/platform/payments/providers'), staleTime: 300_000 });
}

export function usePaymentHealth() {
  const client = useApiClient();
  return useQuery({ queryKey: paymentKeys.health, queryFn: () => client.request<PaymentHealth>('/platform/payments/health') });
}

export function useGateway(env: PaymentEnvironment) {
  const client = useApiClient();
  return useQuery({ queryKey: paymentKeys.gateway(env), queryFn: () => client.request<GatewayConfig>(`/platform/payments/gateway/${env}`) });
}

export function useTransactions(filters: TransactionFilters, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: paymentKeys.transactions(filters),
    queryFn: () => client.request<TransactionPage>('/platform/transactions', { query: { ...filters } }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useAttention(filters: AttentionFilters, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: paymentKeys.attention(filters),
    queryFn: () => client.request<AttentionPage>('/platform/transactions/attention', { query: { ...filters } }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useTransaction(id: string | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: paymentKeys.detail(id ?? ''),
    queryFn: () => client.request<TransactionDetail>(`/platform/transactions/${enc(id!)}`),
    enabled: !!id,
  });
}

export function useRefundApprovers(transactionId: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: paymentKeys.approvers(transactionId),
    queryFn: () => client.request<RefundApproverList>(`/platform/transactions/${enc(transactionId)}/refund-approvers`),
    enabled,
  });
}

export function useReconciliationItem(id: string | null) {
  const client = useApiClient();
  return useQuery({
    queryKey: paymentKeys.item(id ?? ''),
    queryFn: () => client.request<ReconciliationItemDetail>(`/platform/reconciliation-items/${enc(id!)}`),
    enabled: !!id,
  });
}

export function useBillingEventCandidates(itemId: string | null, q: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: paymentKeys.candidates(itemId ?? '', q),
    queryFn: () => client.request<BillingEventCandidateList>(`/platform/reconciliation-items/${enc(itemId!)}/billing-events`, { query: { q: q || undefined } }),
    enabled: !!itemId && enabled,
  });
}

/** Company filter options from the platform-companies module. */
export function useCompanyLoader() {
  const client = useApiClient();
  return (q: string) => client.request<CompanyOptionPage>('/platform/companies', { query: { q: q || undefined, pageSize: 20 } }).then((r) => r.items);
}

export function useTransactionExport() {
  const client = useApiClient();
  return useMutation({
    mutationFn: (filters: Omit<TransactionFilters, 'page' | 'pageSize'>) => downloadExport(client, '/platform/transactions/export', { ...filters }, 'solara-transactions.csv'),
  });
}

// ---------------------------------------------------------------- mutations

export interface SaveGatewayInput {
  environment: PaymentEnvironment;
  providerKey: string;
  merchantId: string;
  currency: 'AUD';
  apiKey?: string;
  webhookSigningKey?: string;
  rowVersion: number;
}

export function useGatewayActions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const refresh = () => queryClient.invalidateQueries({ queryKey: paymentKeys.all });

  const save = useMutation({
    mutationFn: ({ environment, ...body }: SaveGatewayInput) =>
      stepUp(() => client.request<GatewayConfig>(`/platform/payments/gateway/${environment}`, { method: 'PUT', body })),
    onSuccess: (config) => {
      queryClient.setQueryData(paymentKeys.gateway(config.environment), config);
      void refresh();
    },
  });
  const test = useMutation({
    mutationFn: (environment: PaymentEnvironment) => client.request<GatewayTestResult>(`/platform/payments/gateway/${environment}/test`, { method: 'POST' }),
    onSuccess: refresh,
  });
  const liveMode = useMutation({
    mutationFn: (body: { enabled: boolean; reason: string; releaseGateConfirmed?: boolean }) =>
      stepUp(() => client.request<PaymentHealth>('/platform/payments/live-mode', { method: 'POST', body })),
    onSuccess: (health) => {
      queryClient.setQueryData(paymentKeys.health, health);
      void refresh();
    },
  });
  return { save, test, liveMode };
}

export interface RefundRequestInput {
  transactionId: string;
  amountCents: number;
  unitsConcerned?: number;
  reasonCode: RefundReason;
  reason?: string;
  approverId: string;
  reference: string;
  idempotencyKey: string;
}

export function useTransactionActions(transactionId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const stepUp = useStepUp();
  const setDetail = (detail: TransactionDetail) => {
    queryClient.setQueryData(paymentKeys.detail(transactionId), detail);
    void queryClient.invalidateQueries({ queryKey: ['payments', 'transactions'] });
    void queryClient.invalidateQueries({ queryKey: ['payments', 'attention'] });
  };
  const refund = (id: string) => `/platform/refund-requests/${enc(id)}`;

  const verify = useMutation({
    mutationFn: () => client.request<TransactionDetail>(`/platform/transactions/${enc(transactionId)}/verify`, { method: 'POST' }),
    onSuccess: setDetail,
  });
  const request = useMutation({
    mutationFn: ({ transactionId: id, idempotencyKey, ...body }: RefundRequestInput) =>
      client.request<CreatedRefundRequest>(`/platform/transactions/${enc(id)}/refund-requests`, { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: paymentKeys.all }),
  });
  const approve = useMutation({
    mutationFn: ({ refundId, rowVersion, note }: { refundId: string; rowVersion: number; note?: string }) =>
      stepUp(() =>
        client.request<TransactionDetail>(`${refund(refundId)}/approve`, {
          method: 'POST',
          body: note ? { rowVersion, note } : { rowVersion },
          headers: { 'Idempotency-Key': newIdempotencyKey() },
        }),
      ),
    onSuccess: setDetail,
  });
  const reject = useMutation({
    mutationFn: ({ refundId, rowVersion, note }: { refundId: string; rowVersion: number; note: string }) =>
      client.request<TransactionDetail>(`${refund(refundId)}/reject`, { method: 'POST', body: { rowVersion, note } }),
    onSuccess: setDetail,
  });
  const withdraw = useMutation({
    mutationFn: ({ refundId, rowVersion }: { refundId: string; rowVersion: number }) =>
      client.request<TransactionDetail>(`${refund(refundId)}/withdraw`, { method: 'POST', body: { rowVersion } }),
    onSuccess: setDetail,
  });
  return { verify, request, approve, reject, withdraw };
}

export interface ResolveInput {
  itemId: string;
  resolution: string;
  billingEventId?: string;
  reason: string;
  rowVersion: number;
  idempotencyKey: string;
}

export function useResolveItem() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, idempotencyKey, ...body }: ResolveInput) =>
      client.request<ReconciliationItemDetail>(`/platform/reconciliation-items/${enc(itemId)}/resolve`, {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': idempotencyKey },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: paymentKeys.all }),
  });
}
