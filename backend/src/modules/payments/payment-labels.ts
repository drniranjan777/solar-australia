/** Display vocabularies of S15, S16 and UI-05 (super-admin-1 §0.5 "Payment transaction"). */

export const TRANSACTION_TYPES = ['export_payment', 'credit_purchase', 'refund'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  export_payment: 'Export payment',
  credit_purchase: 'Credit purchase',
  refund: 'Refund',
};

/** UI-05 status filter values (display statuses of payments and refunds). */
export const TRANSACTION_STATUSES = ['paid', 'pending', 'failed', 'refunded', 'partially_refunded', 'cancelled', 'expired', 'processing'] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export const TRANSACTION_STATUS_LABELS: Record<TransactionStatus, string> = {
  paid: 'Paid',
  pending: 'Pending',
  failed: 'Failed',
  refunded: 'Refunded',
  partially_refunded: 'Part refunded',
  cancelled: 'Cancelled',
  expired: 'Expired',
  processing: 'Processing',
};

/** Payment row status → display status. */
export function paymentDisplayStatus(status: string): TransactionStatus {
  switch (status) {
    case 'succeeded':
      return 'paid';
    case 'created':
    case 'pending':
      return 'pending';
    case 'failed':
    case 'refunded':
    case 'partially_refunded':
    case 'cancelled':
    case 'expired':
      return status;
    default:
      return 'pending';
  }
}

/** Refund row status → transaction display status (as a "Refund" transaction). */
export function refundTransactionStatus(status: string): TransactionStatus {
  if (status === 'succeeded') return 'refunded';
  if (status === 'failed') return 'failed';
  return 'processing';
}

/** Refund request status → S16 pill value (statusPill domain "refund"). */
export function refundDisplayStatus(status: string): string {
  switch (status) {
    case 'pending_approval':
      return 'awaiting_approval';
    case 'approved':
    case 'processing':
      return 'processing';
    case 'succeeded':
      return 'refunded';
    default:
      return status;
  }
}

export const REFUND_STATUS_LABELS: Record<string, string> = {
  awaiting_approval: 'Awaiting approval',
  processing: 'Processing',
  refunded: 'Refunded',
  rejected: 'Rejected',
  failed: 'Failed',
  withdrawn: 'Withdrawn',
};

export const REFUND_REASON_LABELS: Record<string, string> = {
  incorrect_quantity: 'Incorrect quantity',
  duplicate_charge: 'Duplicate charge',
  charged_in_error: 'Charged in error',
  export_not_delivered: 'Export not delivered',
  goodwill: 'Goodwill',
  other: 'Other',
};

export const FAILURE_CATEGORY_LABELS: Record<string, string> = {
  card_declined: 'Card declined',
  insufficient_funds: 'Insufficient funds',
  authentication_failed: 'Authentication failed',
  cancelled_by_user: 'Cancelled by the payer',
  session_expired: 'Checkout expired',
  processing_error: 'Processing error',
  amount_mismatch: 'Amount mismatch',
};

/** UI-05 "Reason" column for reconciliation items. */
export const RECONCILIATION_REASON_LABELS: Record<string, string> = {
  unmatched: 'No matching billing event',
  amount_mismatch: 'Amount mismatch',
  duplicate: 'Duplicate charge',
  late_success: 'Success after the attempt closed',
  missing_locally: 'Captured at the provider, not recorded',
  missing_at_provider: 'Recorded, not found at the provider',
  failed_payment: 'Failed payment',
  refund_failed: 'Refund failed',
  daily_difference: 'Daily totals differ',
};

export const RESOLUTION_LABELS: Record<string, string> = {
  matched_to_billing_event: 'Match to billing event',
  marked_for_refund: 'Mark for refund',
  duplicate_no_action: 'No action — duplicate',
  investigated_no_action: 'Investigated — no action',
};

export const WEBHOOK_STATUS_LABELS: Record<string, string> = {
  received: 'Received',
  processed: 'Processed',
  ignored: 'Ignored',
  duplicate: 'Duplicate',
  out_of_order: 'Out of order',
  unmatched: 'Unmatched',
  rejected: 'Rejected',
  failed: 'Failed',
};

/** S14 / S16 heading event label of a payment. */
export function paymentEventLabel(purpose: string, status: string): string {
  if (purpose === 'credit_purchase') return 'Credit purchase';
  if (status === 'succeeded' || status === 'refunded' || status === 'partially_refunded') return 'Export paid';
  return 'Checkout';
}

/** "−A$42.00" style AUD for summaries (U+2212 minus). */
export function aud(cents: number): string {
  const sign = cents < 0 ? '−' : '';
  const abs = Math.abs(cents);
  return `${sign}A$${Math.floor(abs / 100).toLocaleString('en-AU')}.${String(abs % 100).padStart(2, '0')}`;
}
