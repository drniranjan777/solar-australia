import type { ReferenceService } from '../../core/references/reference.service';
import type { Tx } from '../../database/db.types';

/**
 * Counter of TX-#### transaction references, shared by payments and confirmed refunds (UI-05 lists both
 * in one sequence). Billing must create payment rows with nextTransactionReference().
 */
export const TRANSACTION_COUNTER = 'payment_transaction';
export const TRANSACTION_PREFIX = 'TX';

export function nextTransactionReference(refs: ReferenceService, tx?: Tx): Promise<string> {
  return refs.next(TRANSACTION_COUNTER, TRANSACTION_PREFIX, { pad: 4, start: 1000 }, tx);
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
