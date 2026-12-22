export const IDEMPOTENT = 'idempotency:options';
/** Request header (lower-case as Node exposes it). */
export const IDEMPOTENCY_HEADER = 'idempotency-key';
/** Response header set on a replayed response. */
export const IDEMPOTENT_REPLAY_HEADER = 'Idempotent-Replayed';

export interface IdempotentOptions {
  /** Reject requests without the header (400 VALIDATION_FAILED). Default false: the header is optional. */
  required?: boolean;
}
