import createClient, { type Client } from 'openapi-fetch';
import { createAuthApi, type AuthApi } from './auth/api';
import type { paths } from './generated/schema';
import { createRequesters, type ApiRawRequest, type ApiRequest } from './request';
import { createSessionManager, type SessionManager } from './session';
import { createTransport, type FetchLike } from './transport';
import type { ClientApp, Surface } from './types';

export interface ApiClientConfig {
  /** Default `import.meta.env.VITE_API_URL ?? '/api/v1'` (Vite proxies `/api` to the API in development). */
  baseUrl?: string;
  /** Which refresh cookie this app uses. */
  surface: Surface;
  clientApp: ClientApp;
  /** Replaces `globalThis.fetch` (tests). */
  fetch?: typeof fetch;
}

export interface ApiClient {
  /** openapi-fetch client typed from `src/generated/schema.d.ts`. */
  http: Client<paths>;
  auth: AuthApi;
  session: SessionManager;
  config: { baseUrl: string; surface: Surface; clientApp: ClientApp };
  /** Untyped JSON call through the same authenticated transport (`ApiError` on failure). */
  request: ApiRequest;
  /** Raw `Response` through the authenticated transport (downloads). Never throws for HTTP statuses. */
  raw: ApiRawRequest;
}

export const DEFAULT_BASE_URL = '/api/v1';

function envBaseUrl(): string | undefined {
  try {
    const value = import.meta.env?.VITE_API_URL;
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** Resolves a relative base URL against the page origin so `Request` objects always carry absolute URLs. */
export function resolveBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const origin = typeof window !== 'undefined' && window.location ? window.location.origin : 'http://localhost';
  return new URL(trimmed || '/', origin).toString().replace(/\/+$/, '');
}

export function createApiClient(config: ApiClientConfig): ApiClient {
  const baseUrl = resolveBaseUrl(config.baseUrl ?? envBaseUrl() ?? DEFAULT_BASE_URL);
  const custom = config.fetch;
  const fetchFn: FetchLike = custom ? (input) => custom(input) : (input) => globalThis.fetch(input);

  const session = createSessionManager({ refreshUrl: `${baseUrl}/auth/refresh`, surface: config.surface, fetch: fetchFn });
  const transport = createTransport({ baseUrl, session, fetch: fetchFn });
  const { request, raw } = createRequesters(baseUrl, transport);
  const http = createClient<paths>({ baseUrl, fetch: transport });

  return {
    http,
    auth: createAuthApi(request, session),
    session,
    config: { baseUrl, surface: config.surface, clientApp: config.clientApp },
    request,
    raw,
  };
}
