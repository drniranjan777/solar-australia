import { RefreshCw } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { Alert, Button } from '@solara/ui';

/** First message per field of a 400/422 response. */
export function fieldErrorsOf(err: unknown): Record<string, string> {
  if (!isApiError(err)) return {};
  const out: Record<string, string> = {};
  for (const [key, messages] of Object.entries(err.fieldErrors)) if (messages?.length) out[key] = messages[0]!;
  return out;
}

export function isStale(err: unknown): boolean {
  return isApiError(err) && err.status === 409 && (err.code === 'STALE_VERSION' || err.code === 'STALE_RECORD');
}

export function errorMessage(err: unknown): string {
  return isApiError(err) ? err.message : 'Something went wrong. Try again.';
}

/** Section 0.5: the record changed since it was opened. */
export function StaleAlert({ onReload, reloading }: { onReload: () => void; reloading?: boolean }) {
  return (
    <Alert
      tone="y"
      title="Someone else saved changes"
      actions={
        <Button icon={RefreshCw} onClick={onReload} pending={reloading}>
          Reload latest
        </Button>
      }
    >
      This record changed since you opened it. Reload to see the latest version, then make your change again.
    </Alert>
  );
}

/** Blank text becomes null (the API clears the field). */
export function nullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
