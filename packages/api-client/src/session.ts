import type { Surface } from './types';

export type SessionEndReason = 'expired' | 'revoked' | 'signed_out';
export interface SessionEndedEvent {
  type: 'ended';
  reason: SessionEndReason;
}
export type SessionListener = (e: SessionEndedEvent) => void;

export interface SessionManager {
  getAccessToken(): string | null;
  setAccessToken(token: string, expiresIn: number): void;
  /** Single-flight `POST /auth/refresh { surface }` with the refresh cookie. Resolves `true` when a new token is set. */
  refresh(): Promise<boolean>;
  /** Drops the access token. With a reason, subscribers are told the session ended (once per session). */
  clear(reason?: SessionEndReason): void;
  subscribe(listener: SessionListener): () => void;
  /** Epoch milliseconds at which the access token expires, or `null` without a token. */
  getExpiresAt(): number | null;
  /** True when a token is held and it expires within `withinMs` (default 60 s). */
  expiresSoon(withinMs?: number): boolean;
}

/** Proactive refresh window: a token expiring within this many milliseconds is refreshed before a request. */
export const REFRESH_LEEWAY_MS = 60_000;

/** Codes that end a session, and the reason reported to subscribers. */
export const SESSION_END_CODES: Readonly<Record<string, SessionEndReason>> = {
  SESSION_EXPIRED: 'expired',
  UNAUTHENTICATED: 'expired',
  SESSION_REVOKED: 'revoked',
  REFRESH_INVALID: 'revoked',
  DEVICE_REVOKED: 'revoked',
};

export interface SessionManagerOptions {
  /** Absolute URL of `POST /auth/refresh`. */
  refreshUrl: string;
  surface: Surface;
  fetch: (input: Request) => Promise<Response>;
  now?: () => number;
}

async function readCode(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && typeof (body as { code?: unknown }).code === 'string') {
      return (body as { code: string }).code;
    }
  } catch {
    // Non-JSON error body.
  }
  return undefined;
}

interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

/**
 * Serialises refreshes across the tabs of one portal (they share the httpOnly refresh cookie) with the Web
 * Locks API, so two tabs never rotate the same token at once. Without the API (older browsers, tests) the
 * call runs directly; the server's short grace for the previous web token covers that case.
 */
function withRefreshLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? ((navigator as unknown as { locks?: LockManagerLike }).locks ?? null) : null;
  if (!locks || typeof locks.request !== 'function') return fn();
  return locks.request<T>(name, fn);
}

export function createSessionManager(options: SessionManagerOptions): SessionManager {
  const now = options.now ?? Date.now;
  const listeners = new Set<SessionListener>();
  let token: string | null = null;
  let expiresAt: number | null = null;
  /** True between a successful sign-in/refresh and the next clear(); only active sessions emit `ended`. */
  let active = false;
  let inflight: Promise<boolean> | null = null;

  const manager: SessionManager = {
    getAccessToken: () => token,
    getExpiresAt: () => expiresAt,

    setAccessToken(next, expiresIn) {
      token = next;
      expiresAt = now() + Math.max(0, expiresIn) * 1000;
      active = true;
    },

    expiresSoon(withinMs = REFRESH_LEEWAY_MS) {
      return token !== null && expiresAt !== null && expiresAt - now() <= withinMs;
    },

    clear(reason) {
      const wasActive = active;
      token = null;
      expiresAt = null;
      active = false;
      if (reason && wasActive) {
        const event: SessionEndedEvent = { type: 'ended', reason };
        for (const listener of [...listeners]) listener(event);
      }
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    refresh() {
      if (inflight) return inflight;
      const run = async (): Promise<boolean> => {
        const before = token;
        let response: Response;
        try {
          response = await options.fetch(
            new Request(options.refreshUrl, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'solara' },
              body: JSON.stringify({ surface: options.surface }),
            }),
          );
        } catch {
          // Offline: keep the session; the caller's own request reports the network failure.
          return false;
        }
        // A sign-in, handoff or sign-out finished while this was in flight: the answer is about the old session.
        if (token !== before) return token !== null;
        if (response.ok) {
          try {
            const body = (await response.json()) as { accessToken?: unknown; expiresIn?: unknown };
            if (typeof body.accessToken === 'string' && body.accessToken !== '') {
              manager.setAccessToken(body.accessToken, typeof body.expiresIn === 'number' ? body.expiresIn : 900);
              return true;
            }
          } catch {
            // Fall through: an unreadable success is treated as a failed refresh.
          }
          manager.clear('revoked');
          return false;
        }
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          // The API rejected the refresh cookie: the session is over.
          const code = await readCode(response);
          manager.clear((code && SESSION_END_CODES[code]) || 'revoked');
        }
        // 429 and 5xx are transient: keep the session so a later request can try again.
        return false;
      };
      const p = withRefreshLock(`solara-refresh-${options.surface}`, run).finally(() => {
        if (inflight === p) inflight = null;
      });
      inflight = p;
      return p;
    },
  };
  return manager;
}
