import type { Schemas } from '@solara/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { newIdempotencyKey } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { useStepUp } from '@solara/web-auth';

/* Response types are the generated OpenAPI schemas (backend/src/modules/billing/dto/billing.response.ts). */

export type TaxPolicy = 'to_be_confirmed' | 'gst_exclusive' | 'gst_inclusive' | 'gst_free';

export type BillingBlocker = Schemas['BillingBlocker'];

export type BillingRate = Schemas['BillingRate'];

export type BillingSummary = Schemas['BillingSummary'];

export type FeeEstimateResult = Schemas['FeeEstimateResult'];

export type InvoiceRow = Schemas['InvoiceRow'];

export type InvoicePage = Schemas['InvoicePage'];

export type InvoiceDelivery = Schemas['InvoiceDelivery'];

export type InvoiceDetail = Schemas['InvoiceDetail'];

export type QuoteView = Schemas['QuoteView'];

export type BillingJobRef = Schemas['BillingJobRef'];

export type BillingEventView = Schemas['BillingEventView'];

export type CheckoutResult = Schemas['CheckoutResult'];

export type PaymentStatus = 'created' | 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'expired' | 'refunded' | 'partially_refunded';

export type PaymentStatusView = Schemas['PaymentStatusView'];

export type CreditPurchasePreview = Schemas['CreditPurchasePreview'];

export type CreditPurchaseCreated = Schemas['CreditPurchaseCreated'];

/** Ledger module: `GET /billing/credits/ledger` (company credit statement). */
export type CreditStatement = Schemas['CreditStatement'];

export const billingKeys = {
  all: ['billing'] as const,
  summary: () => ['billing', 'summary'] as const,
  invoices: (page: number) => ['billing', 'invoices', page] as const,
  invoice: (id: string) => ['billing', 'invoice', id] as const,
  event: (id: string) => ['billing', 'event', id] as const,
  payment: (id: string) => ['billing', 'payment', id] as const,
  ledger: (from: string, to: string, page: number) => ['billing', 'ledger', from, to, page] as const,
  preview: (units: number) => ['billing', 'credit-preview', units] as const,
};

export function useBillingSummary() {
  const client = useApiClient();
  return useQuery({ queryKey: billingKeys.summary(), queryFn: () => client.request<BillingSummary>('/billing/summary') });
}

export function useInvoices(page: number) {
  const client = useApiClient();
  return useQuery({
    queryKey: billingKeys.invoices(page),
    queryFn: () => client.request<InvoicePage>('/billing/invoices', { query: { page, pageSize: 20 } }),
    placeholderData: (prev) => prev,
  });
}

export function useCreditLedger(from: string | undefined, to: string | undefined, page: number) {
  const client = useApiClient();
  return useQuery({
    queryKey: billingKeys.ledger(from ?? '', to ?? '', page),
    queryFn: () => client.request<CreditStatement>('/billing/credits/ledger', { query: { from, to, page, pageSize: 10 } }),
    enabled: Boolean(from && to),
    placeholderData: (prev) => prev,
  });
}

export function useInvoice(id: string) {
  const client = useApiClient();
  return useQuery({ queryKey: billingKeys.invoice(id), queryFn: () => client.request<InvoiceDetail>(`/billing/invoices/${id}`) });
}

export function useInvoiceDownload(id: string) {
  const client = useApiClient();
  return useMutation({ mutationFn: () => client.request<{ url: string; expiresAt: string }>(`/billing/invoices/${id}/download-url`, { method: 'POST', body: {} }) });
}

export function useResendReceipt(id: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (recipient?: string) => client.request<{ recipient: string; remaining: number }>(`/billing/invoices/${id}/resend`, { method: 'POST', body: recipient ? { recipient } : {} }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: billingKeys.invoice(id) }),
  });
}

export function useFeeEstimate() {
  const client = useApiClient();
  return useMutation({
    mutationFn: (body: { pvUnits: number; batteryUnits: number; externalValuePerUnitCents?: number }) =>
      client.request<FeeEstimateResult>('/billing/fee-estimate', { method: 'POST', body }),
  });
}

export function useBillingEvent(id: string) {
  const client = useApiClient();
  return useQuery({ queryKey: billingKeys.event(id), queryFn: () => client.request<BillingEventView>(`/billing/events/${id}`) });
}

export function useRequote(id: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => client.request<BillingEventView>(`/billing/events/${id}/quotes`, { method: 'POST', body: {}, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: (view) => qc.setQueryData(billingKeys.event(id), view),
  });
}

export function useAgreeCredit(id: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rowVersion: number) =>
      client.request<BillingEventView>(`/billing/events/${id}/agreement`, { method: 'POST', body: { rowVersion }, headers: { 'Idempotency-Key': newIdempotencyKey() } }),
    onSuccess: (view) => {
      qc.setQueryData(billingKeys.event(id), view);
      void qc.invalidateQueries({ queryKey: billingKeys.summary() });
    },
  });
}

export interface CheckoutInput {
  quoteId: string;
  method: 'hosted' | 'credits';
  billingName: string;
  receiptEmail: string;
  /** One key per quote and method (C22), so a double submit resumes the same payment. */
  idempotencyKey: string;
}

/** Money movement: `billing.checkout` needs a recent step-up. */
export function useCheckout(id: string) {
  const client = useApiClient();
  const stepUp = useStepUp();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ idempotencyKey, ...body }: CheckoutInput) =>
      stepUp(() => client.request<CheckoutResult>(`/billing/events/${id}/checkout`, { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } })),
    onSettled: () => void qc.invalidateQueries({ queryKey: billingKeys.all }),
  });
}

export function usePaymentStatus(id: string, refetchInterval: (view: PaymentStatusView | undefined) => number | false) {
  const client = useApiClient();
  return useQuery({
    queryKey: billingKeys.payment(id),
    queryFn: () => client.request<PaymentStatusView>(`/billing/payments/${id}`),
    refetchInterval: (query) => refetchInterval(query.state.data),
  });
}

export function useRefreshPayment(id: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => client.request<PaymentStatusView>(`/billing/payments/${id}/refresh`, { method: 'POST', body: {} }),
    onSuccess: (view) => qc.setQueryData(billingKeys.payment(id), view),
  });
}

export function useCreditPreview(units: number | null, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: billingKeys.preview(units ?? 0),
    queryFn: () => client.request<CreditPurchasePreview>('/billing/credit-purchases/preview', { method: 'POST', body: { units } }),
    enabled: enabled && units !== null,
    retry: false,
    placeholderData: (prev) => prev,
  });
}

/** Money movement: `billing.credits` needs a recent step-up. */
export function useBuyCredits() {
  const client = useApiClient();
  const stepUp = useStepUp();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ units, idempotencyKey }: { units: number; idempotencyKey: string }) =>
      stepUp(() => client.request<CreditPurchaseCreated>('/billing/credit-purchases', { method: 'POST', body: { units }, headers: { 'Idempotency-Key': idempotencyKey } })),
    onSettled: () => void qc.invalidateQueries({ queryKey: billingKeys.summary() }),
  });
}
