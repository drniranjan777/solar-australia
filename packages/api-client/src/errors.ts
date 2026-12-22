export const NETWORK_ERROR_MESSAGE = "We couldn't reach Solara. Check your connection and try again.";
export const UNEXPECTED_ERROR_MESSAGE = 'Something went wrong. Try again.';

export interface ApiErrorInit {
  status: number;
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
  details?: Record<string, unknown>;
  requestId?: string;
  retryReference?: string;
  cause?: unknown;
}

const STATUS_DEFAULTS: Record<number, { code: string; message: string }> = {
  400: { code: 'BAD_REQUEST', message: 'Check the details you entered and try again.' },
  401: { code: 'UNAUTHENTICATED', message: 'Please sign in to continue.' },
  403: { code: 'FORBIDDEN', message: "You don't have permission to do that." },
  404: { code: 'NOT_FOUND', message: "We couldn't find what you were looking for." },
  409: { code: 'CONFLICT', message: 'This was changed by someone else. Reload and try again.' },
  410: { code: 'GONE', message: 'This link is no longer available.' },
  413: { code: 'PAYLOAD_TOO_LARGE', message: 'That file is too large to upload.' },
  422: { code: 'BUSINESS_RULE', message: "This action can't be completed right now." },
  423: { code: 'LOCKED', message: 'This is locked for now. Try again later.' },
  429: { code: 'RATE_LIMITED', message: 'Too many attempts. Wait a minute and try again.' },
};

function defaultsFor(status: number): { code: string; message: string } {
  const known = STATUS_DEFAULTS[status];
  if (known) return known;
  if (status === 503) return { code: 'SERVICE_UNAVAILABLE', message: 'Solara is temporarily unavailable. Try again in a moment.' };
  if (status >= 500) return { code: 'SERVER_ERROR', message: 'Something went wrong on our side. Try again in a moment.' };
  return { code: 'UNKNOWN_ERROR', message: UNEXPECTED_ERROR_MESSAGE };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function normaliseFieldErrors(value: unknown): Record<string, string[]> {
  if (!isRecord(value)) return {};
  const out: Record<string, string[]> = {};
  for (const [field, messages] of Object.entries(value)) {
    if (Array.isArray(messages)) {
      const list = messages.filter((m): m is string => typeof m === 'string' && m !== '');
      if (list.length) out[field] = list;
    } else if (typeof messages === 'string' && messages !== '') {
      out[field] = [messages];
    }
  }
  return out;
}

/** Every failed API call surfaces as an `ApiError` (`status` 0 for network failures). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors: Record<string, string[]>;
  readonly details?: Record<string, unknown>;
  readonly requestId?: string;
  readonly retryReference?: string;

  constructor(init: ApiErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.fieldErrors = init.fieldErrors ?? {};
    if (init.details !== undefined) this.details = init.details;
    if (init.requestId !== undefined) this.requestId = init.requestId;
    if (init.retryReference !== undefined) this.retryReference = init.retryReference;
  }

  /** The request never reached the API (offline, DNS, CORS, connection reset). */
  static network(cause?: unknown): ApiError {
    return new ApiError({ status: 0, code: 'NETWORK_ERROR', message: NETWORK_ERROR_MESSAGE, cause });
  }

  /** Maps the standard error body `{ statusCode, code, message, fieldErrors?, details?, requestId, retryReference? }`. */
  static fromBody(status: number, body: unknown, headers?: Headers): ApiError {
    const fallback = defaultsFor(status);
    const b = isRecord(body) ? body : {};
    const requestId = nonEmptyString(b.requestId) ?? nonEmptyString(headers?.get('x-request-id'));
    const retryReference = nonEmptyString(b.retryReference);
    const init: ApiErrorInit = {
      status,
      code: nonEmptyString(b.code) ?? fallback.code,
      message: nonEmptyString(b.message) ?? fallback.message,
      fieldErrors: normaliseFieldErrors(b.fieldErrors),
    };
    if (isRecord(b.details)) init.details = b.details;
    if (requestId) init.requestId = requestId;
    if (retryReference) init.retryReference = retryReference;
    return new ApiError(init);
  }

  /** Reads a failed `Response` (JSON or not) into an `ApiError`. Does not consume the original body. */
  static async fromResponse(response: Response): Promise<ApiError> {
    let body: unknown = undefined;
    try {
      const text = await response.clone().text();
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = undefined;
    }
    return ApiError.fromBody(response.status, body, response.headers);
  }

  get isNetworkError(): boolean {
    return this.status === 0 && this.code === 'NETWORK_ERROR';
  }

  /** Network failures and 5xx answers are worth retrying; 4xx answers are not. */
  get isRetryable(): boolean {
    return this.status === 0 ? this.code === 'NETWORK_ERROR' : this.status >= 500;
  }
}

export function isApiError(e: unknown, code?: string): e is ApiError {
  return e instanceof ApiError && (code === undefined || e.code === code);
}

export function isAbortError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError';
}

/**
 * Turns anything thrown during a call into an `ApiError`. Fetch failures are already mapped to `NETWORK_ERROR` by
 * the transport; anything else is an unexpected client-side failure.
 */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  return new ApiError({ status: 0, code: 'UNEXPECTED_ERROR', message: UNEXPECTED_ERROR_MESSAGE, cause: e });
}
