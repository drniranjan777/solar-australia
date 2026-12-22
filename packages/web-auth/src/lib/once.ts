/**
 * Single-flight for one-shot requests started from effects (handoff codes, verification links, invitation MFA
 * enrolment): React StrictMode runs effects twice, and the second call of a single-use token would fail.
 */
const inflight = new Map<string, Promise<unknown>>();

export function once<T>(key: string, run: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;
  const promise = run();
  inflight.set(key, promise);
  // Keep successful results (single-use tokens can't be replayed); let failures be retried.
  promise.catch(() => inflight.delete(key));
  return promise;
}

/** Test helper: forget remembered one-shot requests. */
export function resetOnceCache(): void {
  inflight.clear();
}
