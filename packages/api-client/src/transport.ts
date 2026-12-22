import { ApiError, isAbortError } from './errors';
import { SESSION_END_CODES, type SessionManager } from './session';

export type FetchLike = (input: Request) => Promise<Response>;

/**
 * Auth endpoints that work without a session (docs/contracts/auth.md). They never trigger a refresh, never replay
 * and never end the session: a 401 there means wrong credentials, not an expired token.
 */
const PUBLIC_AUTH_PATTERNS: RegExp[] = [
  /^\/auth\/login$/,
  /^\/auth\/refresh$/,
  /^\/auth\/mfa\/verify$/,
  /^\/auth\/select-company$/,
  /^\/auth\/handoff$/,
  /^\/auth\/password\/(forgot|reset)$/,
  /^\/auth\/invitations\/.+$/,
  /^\/auth\/security\/recovery-email\/verify$/,
];

export function isPublicPath(apiPath: string): boolean {
  if (apiPath.startsWith('/signing/')) return true;
  return PUBLIC_AUTH_PATTERNS.some((re) => re.test(apiPath));
}

export interface TransportOptions {
  /** Absolute base URL, e.g. `https://app.example.com/api/v1`. */
  baseUrl: string;
  session: SessionManager;
  fetch: FetchLike;
}

export interface Transport {
  (input: Request): Promise<Response>;
  /** Path of a request relative to the base URL (`/auth/login`), used for the public-endpoint check. */
  apiPathOf(url: string): string;
}

async function peekCode(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.clone().json();
    if (typeof body === 'object' && body !== null) {
      const code = (body as { code?: unknown }).code;
      return typeof code === 'string' ? code : undefined;
    }
  } catch {
    // Non-JSON body.
  }
  return undefined;
}

/**
 * The fetch every API call goes through (openapi-fetch, AuthApi, downloads):
 * - `credentials: 'include'`, `X-Requested-With: solara`, `Authorization: Bearer` when a token is held, only for
 *   URLs under the API base URL (other absolute URLs are sent without credentials);
 * - refreshes a token that expires within 60 s before sending;
 * - on 401 `TOKEN_EXPIRED` refreshes once (single-flight) and replays a clone of the request once;
 * - on a session-ending 401 clears the session, which notifies subscribers;
 * - maps fetch rejections to `ApiError` `NETWORK_ERROR` (status 0).
 */
async function withUrl(input: Request, url: string): Promise<Request> {
  const body = input.body === null ? undefined : await input.arrayBuffer();
  return new Request(url, {
    method: input.method,
    headers: input.headers,
    body,
    credentials: input.credentials,
    redirect: input.redirect,
    signal: input.signal,
  });
}

export function createTransport(options: TransportOptions): Transport {
  const base = new URL(options.baseUrl);
  const basePath = base.pathname.replace(/\/+$/, '');
  const { session } = options;

  /** Generated OpenAPI paths carry the global prefix (`/api/v1/...`); collapse it when the base URL has it too. */
  function normaliseUrl(url: string): string {
    if (!basePath) return url;
    const parsed = new URL(url);
    const doubled = `${basePath}${basePath}`;
    if (parsed.pathname === doubled || parsed.pathname.startsWith(`${doubled}/`)) {
      parsed.pathname = parsed.pathname.slice(basePath.length);
      return parsed.toString();
    }
    return url;
  }

  /** Same origin and under the API base path: only such requests carry the bearer token and cookies. */
  function isApiUrl(url: string): boolean {
    const parsed = new URL(url, base);
    if (parsed.origin !== base.origin) return false;
    return !basePath || parsed.pathname === basePath || parsed.pathname.startsWith(`${basePath}/`);
  }

  /** A URL outside the API (e.g. a signed storage URL): no Authorization, no cookies, no CSRF header. */
  async function sendForeign(request: Request): Promise<Response> {
    const headers = new Headers(request.headers);
    headers.delete('Authorization');
    headers.delete('X-Requested-With');
    try {
      return await options.fetch(new Request(request, { headers, credentials: 'omit' }));
    } catch (e) {
      if (isAbortError(e)) throw e;
      throw ApiError.network(e);
    }
  }

  function apiPathOf(url: string): string {
    const { pathname } = new URL(url, base);
    return basePath && pathname.startsWith(`${basePath}/`) ? pathname.slice(basePath.length) : pathname;
  }

  async function send(request: Request, token: string | null): Promise<Response> {
    const headers = new Headers(request.headers);
    headers.set('X-Requested-With', 'solara');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    else headers.delete('Authorization');
    const prepared = new Request(request, { headers, credentials: 'include' });
    try {
      return await options.fetch(prepared);
    } catch (e) {
      if (isAbortError(e)) throw e;
      throw ApiError.network(e);
    }
  }

  function endSessionFor(code: string | undefined): void {
    const reason = code ? SESSION_END_CODES[code] : undefined;
    if (reason) session.clear(reason);
  }

  const transport = async (input: Request): Promise<Response> => {
    const url = normaliseUrl(input.url);
    const request = url === input.url ? input : await withUrl(input, url);
    if (!isApiUrl(url)) return sendForeign(request);
    if (isPublicPath(apiPathOf(url))) return send(request, null);

    if (session.expiresSoon()) await session.refresh();

    // Keep an unread copy so the request can be replayed after a refresh.
    const replay = request.clone();
    const tokenUsed = session.getAccessToken();
    const response = await send(request, tokenUsed);
    if (response.status !== 401) return response;

    const code = await peekCode(response);
    if (code !== 'TOKEN_EXPIRED') {
      endSessionFor(code);
      return response;
    }

    // Another request may already have rotated the token while this one was in flight.
    const current = session.getAccessToken();
    const refreshed = current !== null && current !== tokenUsed ? true : await session.refresh();
    if (!refreshed) return response;

    const retried = await send(replay, session.getAccessToken());
    if (retried.status === 401) {
      const retryCode = await peekCode(retried);
      if (retryCode !== 'TOKEN_EXPIRED') endSessionFor(retryCode);
    }
    return retried;
  };

  return Object.assign(transport, { apiPathOf });
}
