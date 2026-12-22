/** Default landing page after sign-in: `/` redirects to the first visible nav entry (web-client contract §3). */
export const DEFAULT_HOME = '/';

/**
 * Accepts only same-app absolute paths for `?next=` (no protocol-relative or external URLs, no auth pages), so the
 * sign-in page can't be used as an open redirect.
 */
export function safeNext(value: string | null | undefined, fallback: string = DEFAULT_HOME): string {
  if (!value) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  if (/^\/(sign-in|auth\/handoff|recover-access|reset-password|invitations\/)/.test(value)) return fallback;
  return value;
}

/** Full-page navigation for cross-portal handoffs (wrapped so tests can observe it). */
export const browser = {
  assign(url: string): void {
    window.location.assign(url);
  },
  reload(): void {
    window.location.reload();
  },
};
