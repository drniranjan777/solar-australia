import { ApiError } from './errors';
import type { Transport } from './transport';

export type QueryValue = string | number | boolean | null | undefined | ReadonlyArray<string | number | boolean>;
export type Query = Record<string, QueryValue>;

export interface RequestOptions {
  method?: string;
  /** JSON-serialised unless it is FormData, Blob, URLSearchParams or a string. */
  body?: unknown;
  query?: Query;
  headers?: HeadersInit;
  signal?: AbortSignal;
}

/** Untyped escape hatch on the authenticated transport: JSON in, JSON out, `ApiError` on failure. */
export type ApiRequest = <T>(path: string, options?: RequestOptions) => Promise<T>;

/** Same as `ApiRequest` but resolves the raw `Response` (any status) for downloads and streaming. */
export type ApiRawRequest = (path: string, options?: RequestOptions) => Promise<Response>;

/** Serialises a query object: empty values are skipped, arrays repeat the key. */
export function toQueryString(query?: Query): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      for (const item of value as ReadonlyArray<string | number | boolean>) params.append(key, String(item));
    } else {
      params.append(key, String(value));
    }
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

function isPassThroughBody(body: unknown): body is BodyInit {
  return (
    typeof body === 'string' ||
    (typeof FormData !== 'undefined' && body instanceof FormData) ||
    (typeof Blob !== 'undefined' && body instanceof Blob) ||
    body instanceof URLSearchParams ||
    body instanceof ArrayBuffer
  );
}

export function createRequesters(baseUrl: string, transport: Transport): { request: ApiRequest; raw: ApiRawRequest } {
  const raw: ApiRawRequest = (path, options = {}) => {
    const url = /^https?:\/\//i.test(path)
      ? `${path}${toQueryString(options.query)}`
      : `${baseUrl}${path.startsWith('/') ? path : `/${path}`}${toQueryString(options.query)}`;
    const headers = new Headers(options.headers);
    let body: BodyInit | undefined;
    if (options.body !== undefined) {
      if (isPassThroughBody(options.body)) {
        body = options.body;
      } else {
        body = JSON.stringify(options.body);
        if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      }
    }
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    const init: RequestInit = { method: options.method ?? 'GET', headers };
    if (body !== undefined) init.body = body;
    if (options.signal) init.signal = options.signal;
    return transport(new Request(url, init));
  };

  const request: ApiRequest = async <T>(path: string, options?: RequestOptions): Promise<T> => {
    const response = await raw(path, options);
    if (!response.ok) throw await ApiError.fromResponse(response);
    // 202/204 and other empty answers resolve `undefined`; a non-JSON body resolves as text.
    const text = await response.text();
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as T;
    }
  };

  return { request, raw };
}
