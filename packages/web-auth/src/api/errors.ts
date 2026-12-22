/**
 * Reads anything thrown by @solara/api-client (an ApiError) into a plain shape the pages branch on. Duck-typed so
 * the pages work with any error carrying the standard body fields.
 */
export interface AuthError {
  status: number;
  code: string;
  message: string;
  fieldErrors: Record<string, string[]>;
  details?: Record<string, unknown>;
  requestId?: string;
  retryReference?: string;
}

export const NETWORK_MESSAGE = "We couldn’t reach Solara. Check your connection and try again.";
export const GENERIC_MESSAGE = 'Something went wrong. Try again.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function readError(error: unknown): AuthError {
  if (isRecord(error) && typeof error.code === 'string' && typeof error.status === 'number') {
    const fieldErrors = isRecord(error.fieldErrors) ? (error.fieldErrors as Record<string, string[]>) : {};
    const result: AuthError = {
      status: error.status,
      code: error.code,
      message: typeof error.message === 'string' && error.message ? error.message : GENERIC_MESSAGE,
      fieldErrors,
    };
    if (isRecord(error.details)) result.details = error.details as Record<string, unknown>;
    if (typeof error.requestId === 'string') result.requestId = error.requestId;
    if (typeof error.retryReference === 'string') result.retryReference = error.retryReference;
    return result;
  }
  if (error instanceof TypeError) return { status: 0, code: 'NETWORK_ERROR', message: NETWORK_MESSAGE, fieldErrors: {} };
  return { status: 0, code: 'UNEXPECTED_ERROR', message: GENERIC_MESSAGE, fieldErrors: {} };
}

export function hasCode(error: unknown, ...codes: string[]): boolean {
  return codes.includes(readError(error).code);
}

/** First message for a field, also checking alternative names the API may use (e.g. login for email). */
export function fieldMessage(error: AuthError, ...names: string[]): string | undefined {
  for (const name of names) {
    const messages = error.fieldErrors[name];
    if (messages && messages.length > 0) return messages[0];
  }
  return undefined;
}

/** "Reference {requestId}" text for error alerts (BRD p.15 retry reference). */
export function referenceText(error: AuthError): string | null {
  const reference = error.status === 503 ? (error.retryReference ?? error.requestId) : error.requestId;
  return reference ? `Reference ${reference}` : null;
}
