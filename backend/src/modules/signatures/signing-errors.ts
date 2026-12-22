import { HttpStatus } from '@nestjs/common';
import { AppError } from '../../common/errors/app-errors';

/**
 * 410 — the signing link can no longer be used (already used, locked after too many codes, or
 * closed). The signing page shows M54 for every 410 and for 401 SIGNING_* (field-app-1 §M19 states).
 * The shared error catalogue has no 410 class, so the module defines its own (reported in sharedChangesNeeded).
 */
export class SigningGoneError extends AppError {
  readonly status = HttpStatus.GONE;
  constructor(
    readonly code: 'LINK_USED' | 'LINK_LOCKED' | 'LINK_CLOSED' | 'LINK_EXPIRED',
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message, details);
  }
}

/** 401 — the restricted signing session (cookie) is missing or has timed out; the page asks for a new code. */
export class SigningSessionError extends AppError {
  readonly status = HttpStatus.UNAUTHORIZED;
  readonly code = 'SIGNING_SESSION_REQUIRED';
  constructor(message = 'Verify your identity to continue.') {
    super(message);
  }
}
