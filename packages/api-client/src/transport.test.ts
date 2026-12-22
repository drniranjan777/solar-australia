import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from './client';
import type { SessionEndedEvent } from './session';
import { apiError, authenticated, BASE, deferred, json, mockFetch } from './test/mock-fetch';

function setup(handler: Parameters<typeof mockFetch>[0]) {
  const mock = mockFetch(handler);
  const client = createApiClient({ baseUrl: BASE, surface: 'company', clientApp: 'company-admin', fetch: mock.fetch });
  const events: SessionEndedEvent[] = [];
  client.session.subscribe((e) => events.push(e));
  return { ...mock, client, events };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('request middleware', () => {
  it('sends credentials, X-Requested-With and the bearer token on typed calls', async () => {
    const { client, calls } = setup(() => json(200, { status: 'ok' }));
    client.session.setAccessToken('tok-1', 900);

    const { data } = await client.http.GET('/api/v1/health');

    expect(data).toEqual({ status: 'ok' });
    expect(calls).toHaveLength(1);
    // The generated path carries the global prefix; it is not doubled with the base URL.
    expect(calls[0]!.url).toBe('http://api.test/api/v1/health');
    expect(calls[0]!.credentials).toBe('include');
    expect(calls[0]!.headers.get('X-Requested-With')).toBe('solara');
    expect(calls[0]!.headers.get('Authorization')).toBe('Bearer tok-1');
  });

  it('omits Authorization without a token', async () => {
    const { client, calls } = setup(() => json(200, {}));
    await client.request('/jobs');
    expect(calls[0]!.headers.get('Authorization')).toBeNull();
    expect(calls[0]!.headers.get('X-Requested-With')).toBe('solara');
  });

  it('never sends the token, cookies or CSRF header to a URL outside the API', async () => {
    const { client, calls } = setup(() => json(200, {}));
    client.session.setAccessToken('tok-1', 900);
    await client.raw('https://bucket.s3.example.test/file.pdf?X-Amz-Signature=abc');
    await client.raw('http://api.test/other/path');
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.headers.get('Authorization')).toBeNull();
      expect(call.headers.get('X-Requested-With')).toBeNull();
      expect(call.credentials).toBe('omit');
    }
  });

  it('serialises query values and JSON bodies', async () => {
    const { client, calls } = setup(() => json(201, { id: 'x' }));
    client.session.setAccessToken('tok-1', 900);
    await client.request('/jobs', { method: 'POST', body: { name: 'A' }, query: { page: 2, q: '', status: ['a', 'b'] } });
    expect(calls[0]!.path).toBe('/jobs?page=2&status=a&status=b');
    expect(calls[0]!.body).toBe('{"name":"A"}');
    expect(calls[0]!.headers.get('Content-Type')).toBe('application/json');
  });
});

describe('proactive refresh', () => {
  it('refreshes a token that expires within 60 seconds before sending', async () => {
    const { client, calls } = setup((c) =>
      c.path === '/auth/refresh' ? json(200, { accessToken: 'tok-new', expiresIn: 900 }) : json(200, { ok: true }),
    );
    client.session.setAccessToken('tok-old', 30);

    await client.request('/jobs');

    expect(calls.map((c) => c.path)).toEqual(['/auth/refresh', '/jobs']);
    expect(calls[0]!.method).toBe('POST');
    expect(JSON.parse(calls[0]!.body)).toEqual({ surface: 'company' });
    expect(calls[0]!.credentials).toBe('include');
    expect(calls[0]!.headers.get('X-Requested-With')).toBe('solara');
    expect(calls[1]!.headers.get('Authorization')).toBe('Bearer tok-new');
  });

  it('does not refresh a token with more than 60 seconds left', async () => {
    const { client, calls } = setup(() => json(200, {}));
    client.session.setAccessToken('tok', 900);
    await client.request('/jobs');
    expect(calls.map((c) => c.path)).toEqual(['/jobs']);
  });

  it('never refreshes for public auth endpoints', async () => {
    const { client, calls } = setup(() => apiError(401, 'INVALID_CREDENTIALS'));
    client.session.setAccessToken('tok-old', 10);
    await expect(
      client.auth.login({ login: 'a@b.test', password: 'x', surface: 'company' }),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(calls.map((c) => c.path)).toEqual(['/auth/login']);
    expect(calls[0]!.headers.get('Authorization')).toBeNull();
    // A wrong password is not a session end.
    expect(client.session.getAccessToken()).toBe('tok-old');
  });
});

describe('401 TOKEN_EXPIRED', () => {
  it('refreshes once and replays the request with its body', async () => {
    let jobCalls = 0;
    const { client, calls } = setup((c) => {
      if (c.path === '/auth/refresh') return json(200, { accessToken: 'tok-2', expiresIn: 900 });
      jobCalls += 1;
      return jobCalls === 1 ? apiError(401, 'TOKEN_EXPIRED') : json(201, { id: 'job-1' });
    });
    client.session.setAccessToken('tok-1', 900);

    const result = await client.request<{ id: string }>('/jobs', { method: 'POST', body: { customer: 'Lee' } });

    expect(result).toEqual({ id: 'job-1' });
    expect(calls.map((c) => c.path)).toEqual(['/jobs', '/auth/refresh', '/jobs']);
    expect(calls[2]!.headers.get('Authorization')).toBe('Bearer tok-2');
    expect(calls[2]!.body).toBe('{"customer":"Lee"}');
  });

  it('refreshes only once for concurrent requests (single flight)', async () => {
    const refreshGate = deferred<void>();
    const { client, callsTo } = setup(async (c) => {
      if (c.path === '/auth/refresh') {
        await refreshGate.promise;
        return json(200, { accessToken: 'tok-2', expiresIn: 900 });
      }
      return c.headers.get('Authorization') === 'Bearer tok-2' ? json(200, { path: c.path }) : apiError(401, 'TOKEN_EXPIRED');
    });
    client.session.setAccessToken('tok-1', 900);

    const pending = Promise.all([client.request('/a'), client.request('/b'), client.http.GET('/api/v1/health')]);
    await vi.waitFor(() => expect(callsTo('/auth/refresh')).toHaveLength(1));
    refreshGate.resolve();
    const [a, b, health] = await pending;

    expect(a).toEqual({ path: '/a' });
    expect(b).toEqual({ path: '/b' });
    expect(health.data).toEqual({ path: '/health' });
    expect(callsTo('/auth/refresh')).toHaveLength(1);
  });

  it('replays without refreshing again when the token was already rotated', async () => {
    const { client, callsTo, calls } = setup((c) => {
      if (c.path === '/auth/refresh') return json(200, { accessToken: 'tok-2', expiresIn: 900 });
      return c.headers.get('Authorization') === 'Bearer tok-2' ? json(200, {}) : apiError(401, 'TOKEN_EXPIRED');
    });
    client.session.setAccessToken('tok-1', 900);
    // First request sends with tok-1; rotate before its 401 is handled.
    const first = client.request('/a');
    client.session.setAccessToken('tok-2', 900);
    await first;
    expect(callsTo('/auth/refresh')).toHaveLength(0);
    expect(calls.map((c) => c.path)).toEqual(['/a', '/a']);
  });

  it('returns the 401 and ends the session when the refresh is rejected', async () => {
    const { client, events } = setup((c) =>
      c.path === '/auth/refresh' ? apiError(401, 'REFRESH_INVALID') : apiError(401, 'TOKEN_EXPIRED'),
    );
    client.session.setAccessToken('tok-1', 900);

    await expect(client.request('/jobs')).rejects.toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
    expect(events).toEqual([{ type: 'ended', reason: 'revoked' }]);
    expect(client.session.getAccessToken()).toBeNull();
  });

  it('does not loop when the replay is also TOKEN_EXPIRED', async () => {
    const { client, calls } = setup((c) =>
      c.path === '/auth/refresh' ? json(200, { accessToken: 'tok-2', expiresIn: 900 }) : apiError(401, 'TOKEN_EXPIRED'),
    );
    client.session.setAccessToken('tok-1', 900);
    await expect(client.request('/jobs')).rejects.toMatchObject({ code: 'TOKEN_EXPIRED' });
    expect(calls.map((c) => c.path)).toEqual(['/jobs', '/auth/refresh', '/jobs']);
  });
});

describe('session end', () => {
  it.each([
    ['SESSION_EXPIRED', 'expired'],
    ['SESSION_REVOKED', 'revoked'],
    ['REFRESH_INVALID', 'revoked'],
    ['DEVICE_REVOKED', 'revoked'],
  ] as const)('%s clears the session and notifies subscribers with "%s"', async (code, reason) => {
    const { client, events, calls } = setup(() => apiError(401, code));
    client.session.setAccessToken('tok-1', 900);

    await expect(client.request('/jobs')).rejects.toMatchObject({ status: 401, code });

    expect(events).toEqual([{ type: 'ended', reason }]);
    expect(client.session.getAccessToken()).toBeNull();
    expect(calls.map((c) => c.path)).toEqual(['/jobs']);
  });

  it('notifies once even when several requests fail together', async () => {
    const { client, events } = setup(() => apiError(401, 'SESSION_REVOKED'));
    client.session.setAccessToken('tok-1', 900);
    await Promise.allSettled([client.request('/a'), client.request('/b')]);
    expect(events).toHaveLength(1);
  });

  it('keeps the session for a 401 that is a credential check (step-up)', async () => {
    const { client, events } = setup(() => apiError(401, 'MFA_CODE_INVALID'));
    client.session.setAccessToken('tok-1', 900);
    await expect(client.auth.stepUp({ otp: '000000' })).rejects.toMatchObject({ code: 'MFA_CODE_INVALID' });
    expect(events).toEqual([]);
    expect(client.session.getAccessToken()).toBe('tok-1');
  });

  it('keeps the session when the refresh endpoint is unreachable or failing', async () => {
    const { client, events } = setup((c) => {
      if (c.path === '/auth/refresh') return json(503, { code: 'SERVICE_UNAVAILABLE', message: 'Down' });
      return apiError(401, 'TOKEN_EXPIRED');
    });
    client.session.setAccessToken('tok-1', 900);
    await expect(client.request('/jobs')).rejects.toMatchObject({ code: 'TOKEN_EXPIRED' });
    expect(events).toEqual([]);
    expect(client.session.getAccessToken()).toBe('tok-1');
  });

  it('a bootstrap refresh without a cookie fails quietly', async () => {
    const { client, events } = setup(() => apiError(401, 'REFRESH_INVALID'));
    await expect(client.session.refresh()).resolves.toBe(false);
    expect(events).toEqual([]);
  });

  it('clear() with a reason notifies, clear() without one does not', () => {
    const { client, events } = setup(() => json(200, {}));
    client.session.setAccessToken('t', 900);
    client.session.clear();
    expect(events).toEqual([]);
    client.session.setAccessToken('t', 900);
    client.session.clear('signed_out');
    expect(events).toEqual([{ type: 'ended', reason: 'signed_out' }]);
  });
});

describe('AuthApi', () => {
  it('stores the access token from an authenticated result', async () => {
    const { client, calls } = setup(() => json(200, authenticated(undefined, 'tok-login')));
    const result = await client.auth.login({ login: 'ava@example.test', password: 'pw', otp: '123456', surface: 'company', clientApp: 'company-admin' });
    expect(result.status).toBe('authenticated');
    expect(client.session.getAccessToken()).toBe('tok-login');
    expect(JSON.parse(calls[0]!.body)).toMatchObject({ login: 'ava@example.test', surface: 'company', clientApp: 'company-admin' });
  });

  it('encodes path parameters and resolves undefined for 204', async () => {
    const { client, calls } = setup(() => json(204));
    client.session.setAccessToken('t', 900);
    await expect(client.auth.revokeSession('a/b')).resolves.toBeUndefined();
    expect(calls[0]!.path).toBe('/auth/sessions/a%2Fb/revoke');
  });
});
