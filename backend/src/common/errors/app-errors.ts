import { HttpStatus } from '@nestjs/common';

/**
 * Domain errors. Services throw these; the global filter renders a stable JSON
 * shape (BRD p15: field errors for invalid input, a conflict for stale data and
 * a retry reference for temporary outages; never disclose other tenants' ids).
 */
export type FieldErrors = Record<string, string[]>;

export abstract class AppError extends Error {
  abstract readonly status: number;
  abstract readonly code: string;
  details?: Record<string, unknown>;

  protected constructor(message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = new.target.name;
    this.details = details;
  }
}

/** 400 — input failed validation; fieldErrors maps dotted field paths to messages. */
export class ValidationFailedError extends AppError {
  readonly status = HttpStatus.BAD_REQUEST;
  readonly code = 'VALIDATION_FAILED';
  constructor(
    public readonly fieldErrors: FieldErrors,
    message = 'Some details need attention.',
  ) {
    super(message, { fieldErrors });
  }

  static field(field: string, message: string): ValidationFailedError {
    return new ValidationFailedError({ [field]: [message] }, message);
  }
}

/** 401 — missing, expired or revoked credentials. */
export class UnauthenticatedError extends AppError {
  readonly status = HttpStatus.UNAUTHORIZED;
  readonly code: string;
  constructor(message = 'Please sign in to continue.', code = 'UNAUTHENTICATED') {
    super(message);
    this.code = code;
  }
}

/** 403 — authenticated but not allowed (permission, surface, suspended tenant, role boundary). */
export class ForbiddenError extends AppError {
  readonly status = HttpStatus.FORBIDDEN;
  readonly code: string;
  constructor(message = 'You do not have permission to perform this action.', code = 'FORBIDDEN', details?: Record<string, unknown>) {
    super(message, details);
    this.code = code;
  }
}

/** 404 — also used for records owned by another tenant so their existence is not disclosed. */
export class NotFoundError extends AppError {
  readonly status = HttpStatus.NOT_FOUND;
  readonly code = 'NOT_FOUND';
  constructor(entity = 'Record', message?: string) {
    super(message ?? `${entity} was not found.`, { entity });
  }
}

/** 409 — stale record version, duplicate, or state conflict. */
export class ConflictError extends AppError {
  readonly status = HttpStatus.CONFLICT;
  readonly code: string;
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message, details);
    this.code = code;
  }

  static stale(entity = 'record'): ConflictError {
    return new ConflictError('STALE_VERSION', `This ${entity} was changed by someone else. Reload to see the latest version.`);
  }
}

/** 422 — the request is well formed but a business rule blocks it (e.g. missing serials block approval). */
export class BusinessRuleError extends AppError {
  readonly status = HttpStatus.UNPROCESSABLE_ENTITY;
  readonly code: string;
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message, details);
    this.code = code;
  }
}

/** 503 — a dependency (payment provider, storage, mail) is temporarily unavailable. */
export class ServiceUnavailableError extends AppError {
  readonly status = HttpStatus.SERVICE_UNAVAILABLE;
  readonly code: string;
  constructor(
    message: string,
    public readonly retryReference: string,
    code = 'SERVICE_UNAVAILABLE',
  ) {
    super(message, { retryReference });
    this.code = code;
  }
}

/** 429 — too many attempts (login, signing link, OTP). */
export class TooManyRequestsError extends AppError {
  readonly status = HttpStatus.TOO_MANY_REQUESTS;
  readonly code = 'TOO_MANY_REQUESTS';
  constructor(message = 'Too many attempts. Please wait and try again.') {
    super(message);
  }
}

/** Shape of every error response body (documented in Swagger as ErrorResponse). */
export interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  fieldErrors?: FieldErrors;
  details?: Record<string, unknown>;
  requestId?: string;
  retryReference?: string;
}
