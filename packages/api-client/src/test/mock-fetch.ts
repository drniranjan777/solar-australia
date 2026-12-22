import { vi } from 'vitest';
import type { AuthenticatedResult, Me } from '../auth/types';

export const BASE = 'http://api.test/api/v1';

export interface RecordedCall {
  method: string;
  url: string;
  path: string;
  headers: Headers;
  credentials: RequestCredentials;
  body: string;
}

export type Handler = (call: RecordedCall) => Response | Promise<Response>;

export function json(status: number, body?: unknown, headers: Record<string, string> = {}): Response {
  if (body === undefined) return new Response(null, { status, headers });
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export function apiError(status: number, code: string, message = `${code} message`, extra: Record<string, unknown> = {}) {
  return json(status, { statusCode: status, code, message, requestId: 'req-1', ...extra });
}

/** A fetch mock that records every request (body read as text) and answers through `handler`. */
export function mockFetch(handler: Handler) {
  const calls: RecordedCall[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    const call: RecordedCall = {
      method: request.method,
      url: request.url,
      path: url.pathname.replace(/^\/api\/v1/, '') + url.search,
      headers: request.headers,
      credentials: request.credentials,
      body: request.body ? await request.text() : '',
    };
    calls.push(call);
    return handler(call);
  });
  return { fetch: fn as unknown as typeof fetch, calls, callsTo: (path: string) => calls.filter((c) => c.path === path) };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function makeMe(overrides: Partial<Me> = {}): Me {
  return {
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'ava@example.test',
      firstName: 'Ava',
      lastName: 'Cooper',
      initials: 'AC',
      mobile: null,
      mfaEnabled: true,
    },
    surface: 'company',
    company: {
      id: '00000000-0000-4000-8000-0000000000c1',
      code: 'AU-001',
      tradingName: 'Test Company',
      legalName: 'Test Company Pty Ltd',
      status: 'active',
      timezone: 'Australia/Melbourne',
      restricted: false,
      subscriptionEndedOn: null,
    },
    membership: { id: '00000000-0000-4000-8000-0000000000m1', jobTitle: null, roles: [] },
    platformRole: null,
    permissions: [
      { code: 'jobs.read', scope: 'company' },
      { code: 'jobs.create', scope: 'company' },
    ],
    companies: [],
    session: { id: 'sess-1', expiresAt: '2030-01-01T00:00:00.000Z', stepUpUntil: null, idleMinutes: 30, webMfaEnabled: true },
    environment: 'development',
    timezone: 'Australia/Melbourne',
    terms: { required: false, pending: [] },
    ...overrides,
  };
}

export function authenticated(me: Me = makeMe(), accessToken = 'access-1'): AuthenticatedResult {
  return { status: 'authenticated', accessToken, expiresIn: 900, me };
}
