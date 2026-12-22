/**
 * Labels of the S14 read model (super-admin-2 S14 "Event / Status by kind") and the company credit
 * statement. Copy only; amounts and units come from the database.
 */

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

/** Read-model statuses (the "ledger" pill domain of @solara/ui). */
export const LEDGER_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  paid: 'Paid',
  failed: 'Failed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  refunded: 'Refunded',
  reserved: 'Reserved',
  used: 'Used',
  released: 'Released',
  awaiting_approval: 'Awaiting approval',
  approved: 'Approved',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
  posted: 'Posted',
};

export function ledgerStatusLabel(status: string): string {
  return LEDGER_STATUS_LABELS[status] ?? status.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

/** Payment status → read-model status. */
export function paymentStatus(status: string): string {
  switch (status) {
    case 'succeeded':
    case 'partially_refunded':
      return 'paid';
    case 'refunded':
      return 'refunded';
    case 'failed':
      return 'failed';
    case 'cancelled':
      return 'cancelled';
    case 'expired':
      return 'expired';
    default:
      return 'pending';
  }
}

/** Refund status → read-model status (Pending · Refunded · Failed). */
export function refundStatus(status: string): string {
  if (status === 'succeeded') return 'refunded';
  if (status === 'failed') return 'failed';
  return 'pending';
}

/** Reservation status → read-model status. */
export function reservationStatus(status: string): string {
  if (status === 'consumed') return 'used';
  if (status === 'released') return 'released';
  return 'reserved';
}

/** Adjustment status → read-model status. */
export function adjustmentStatus(status: string): string {
  return status === 'pending' ? 'awaiting_approval' : status;
}

/** Ledger entry type → company statement label (C21 credit statement). */
export const ENTRY_TYPE_LABELS: Record<string, string> = {
  opening: 'Opening balance',
  purchase: 'Credit purchase',
  grant: 'Credit grant',
  allowance: 'Plan allowance',
  hold: 'Credits reserved',
  release: 'Reservation released',
  usage: 'Credits used',
  paid_usage: 'Paid export',
  reversal: 'Reversal',
  adjustment: 'Credit adjustment',
  expiry: 'Credits expired',
};

export function entryTypeLabel(type: string): string {
  return ENTRY_TYPE_LABELS[type] ?? type;
}

/** "+20 units" / "−20 units" (U+2212 minus). */
export function signedUnits(units: number): string {
  const abs = Math.abs(units).toLocaleString('en-AU');
  return `${units < 0 ? '−' : '+'}${abs} ${Math.abs(units) === 1 ? 'unit' : 'units'}`;
}
