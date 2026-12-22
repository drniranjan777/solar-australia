import { Injectable } from '@nestjs/common';
import { ReferenceService } from '../../core/references/reference.service';
import type { Tx } from '../../database/db.types';
import { reconciliationItems, RECONCILIATION_REASONS, type ReconciliationDetails } from '../../database/schema';

export type ReconciliationReason = (typeof RECONCILIATION_REASONS)[number];

export interface OpenItemInput {
  provider: string;
  mode: 'sandbox' | 'live' | null;
  providerReference: string;
  reason: ReconciliationReason;
  companyId?: string | null;
  paymentId?: string | null;
  refundId?: string | null;
  billingEventId?: string | null;
  webhookEventId?: string | null;
  runId?: string | null;
  amountCents?: number | null;
  details?: ReconciliationDetails;
}

/** Counter of REC-#### references. */
export const RECONCILIATION_COUNTER = 'reconciliation_item';

/**
 * Opens reconciliation queue items (UI-05 "Needs attention"). Idempotent: the database allows one open
 * item per webhook event and per (payment, reason), so a repeated delivery or run adds nothing.
 */
@Injectable()
export class ReconciliationItems {
  constructor(private readonly refs: ReferenceService) {}

  async open(input: OpenItemInput, tx: Tx): Promise<string | null> {
    const reference = await this.refs.next(RECONCILIATION_COUNTER, 'REC', { pad: 4 }, tx);
    const [row] = await tx
      .insert(reconciliationItems)
      .values({
        reference,
        provider: input.provider,
        mode: input.mode,
        providerReference: input.providerReference.slice(0, 200),
        reason: input.reason,
        companyId: input.companyId ?? null,
        paymentId: input.paymentId ?? null,
        refundId: input.refundId ?? null,
        billingEventId: input.billingEventId ?? null,
        webhookEventId: input.webhookEventId ?? null,
        runId: input.runId ?? null,
        amountCents: input.amountCents ?? null,
        currency: 'AUD',
        details: input.details ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: reconciliationItems.id });
    return row?.id ?? null;
  }
}
