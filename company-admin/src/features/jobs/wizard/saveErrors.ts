import { isApiError } from '@solara/api-client';

export interface SaveProblem {
  fieldErrors: Record<string, string[]>;
  message: string | null;
  /** 409: the job changed since it was loaded. */
  stale: boolean;
}

/** Maps a failed save to field errors (400) or a banner message (409, 422, 403, network). */
export function saveProblem(e: unknown, thing = 'job'): SaveProblem {
  if (isApiError(e)) {
    if (e.code === 'STALE_VERSION' || e.status === 409) {
      return { fieldErrors: {}, message: `Someone else saved this ${thing} while you were editing. Reload to see their changes, then make yours again.`, stale: true };
    }
    if (Object.keys(e.fieldErrors).length) return { fieldErrors: e.fieldErrors, message: 'Fix the highlighted fields.', stale: false };
    return { fieldErrors: {}, message: e.message, stale: false };
  }
  return { fieldErrors: {}, message: `The ${thing} couldn’t be saved. Check your connection and try again.`, stale: false };
}

/** First error of a field, accepting the API's "customer."/"site." prefixes. */
export function fieldError(errors: Record<string, string[]>, field: string): string | undefined {
  return (errors[field] ?? errors[`site.${field}`] ?? errors[`customer.${field}`])?.join(' ') || undefined;
}
