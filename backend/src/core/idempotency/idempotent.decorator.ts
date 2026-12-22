import { applyDecorators, SetMetadata, UseInterceptors } from '@nestjs/common';
import { ApiConflictResponse, ApiHeader } from '@nestjs/swagger';
import { IDEMPOTENT, IdempotentOptions } from './idempotency.constants';
import { IdempotencyInterceptor } from './idempotency.interceptor';

export { IDEMPOTENCY_HEADER, IDEMPOTENT, IDEMPOTENT_REPLAY_HEADER, type IdempotentOptions } from './idempotency.constants';

/**
 * Marks a POST handler as idempotent (CONVENTIONS §2.1): create, commit, publish, schedule and every
 * payment POST. A repeat with the same Idempotency-Key and body returns the stored status and body;
 * the same key with a different body is 409 IDEMPOTENCY_KEY_REUSED; a repeat while the first request
 * is still running is 409 IDEMPOTENCY_IN_PROGRESS. Keys are scoped per actor and kept for 24 hours.
 */
export const Idempotent = (options: IdempotentOptions = {}) =>
  applyDecorators(
    SetMetadata(IDEMPOTENT, { required: options.required ?? false } satisfies IdempotentOptions),
    UseInterceptors(IdempotencyInterceptor),
    ApiHeader({
      name: 'Idempotency-Key',
      required: options.required ?? false,
      description: 'UUID generated once per user intent and reused on retry. A repeat returns the first response.',
      schema: { type: 'string', format: 'uuid' },
    }),
    ApiConflictResponse({ description: 'IDEMPOTENCY_KEY_REUSED (same key, different request) or IDEMPOTENCY_IN_PROGRESS.' }),
  );
