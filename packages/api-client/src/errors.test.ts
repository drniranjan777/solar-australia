import { describe, expect, it } from 'vitest';
import { createApiClient } from './client';
import { ApiError, isApiError, NETWORK_ERROR_MESSAGE, toApiError } from './errors';
import { newIdempotencyKey, unwrap } from './helpers';
import { BASE, json, mockFetch } from './test/mock-fetch';

function clientWith(handler: Parameters<typeof mockFetch>[0]) {
  const mock = mockFetch(handler);
  return createApiClient({ baseUrl: BASE, surface: 'platform', clientApp: 'super-admin', fetch: mock.fetch });
}

describe('ApiError mapping', () => {
  it('maps the standard error body', () => {
    const err = ApiError.fromBody(400, {
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      message: 'Check the highlighted fields.',
      fieldErrors: { email: ['Enter a valid email.'], abn: 'ABN is invalid.' },
      details: { attemptsLeft: 2 },
      requestId: 'req-42',
      retryReference: 'RR-1',
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toBeInstanceOf(Error);
    expect(err).toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      message: 'Check the highlighted fields.',
      fieldErrors: { email: ['Enter a valid email.'], abn: ['ABN is invalid.'] },
      details: { attemptsLeft: 2 },
      requestId: 'req-42',
      retryReference: 'RR-1',
    });
  });

  it('falls back to status defaults and the x-request-id header for non-JSON bodies', async () => {
    const response = new Response('<html>Bad gateway</html>', { status: 502, headers: { 'x-request-id': 'req-h' } });
    const err = await ApiError.fromResponse(response);
    expect(err).toMatchObject({ status: 502, code: 'SERVER_ERROR', requestId: 'req-h', fieldErrors: {} });
    expect(err.message).toMatch(/Try again/);
    expect(err.isRetryable).toBe(true);
    // The original body is still readable.
    await expect(response.text()).resolves.toContain('Bad gateway');
  });

  it('marks 4xx as not retryable', () => {
    expect(ApiError.fromBody(404, {}).isRetryable).toBe(false);
    expect(ApiError.fromBody(404, {}).code).toBe('NOT_FOUND');
  });

  it('isApiError checks the type and optionally the code', () => {
    const err = ApiError.fromBody(409, { code: 'STALE_VERSION', message: 'Updated by someone else' });
    expect(isApiError(err)).toBe(true);
    expect(isApiError(err, 'STALE_VERSION')).toBe(true);
    expect(isApiError(err, 'DUPLICATE')).toBe(false);
    expect(isApiError(new Error('x'))).toBe(false);
    expect(isApiError(null)).toBe(false);
  });

  it('toApiError wraps unexpected errors', () => {
    const err = toApiError(new RangeError('boom'));
    expect(err).toMatchObject({ status: 0, code: 'UNEXPECTED_ERROR' });
    const same = ApiError.network();
    expect(toApiError(same)).toBe(same);
  });
});

describe('network errors', () => {
  it('maps a rejected fetch to NETWORK_ERROR with status 0', async () => {
    const client = clientWith(() => {
      throw new TypeError('Failed to fetch');
    });
    const err = await client.request('/jobs').catch((e: unknown) => e);
    expect(isApiError(err, 'NETWORK_ERROR')).toBe(true);
    expect(err).toMatchObject({ status: 0, message: NETWORK_ERROR_MESSAGE });
    expect((err as ApiError).isNetworkError).toBe(true);
  });

  it('unwrap maps a network failure of a typed call', async () => {
    const client = clientWith(() => {
      throw new TypeError('NetworkError when attempting to fetch resource.');
    });
    await expect(unwrap(client.http.GET('/api/v1/health'))).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
      message: "We couldn't reach Solara. Check your connection and try again.",
    });
  });
});

describe('unwrap', () => {
  it('resolves data', async () => {
    const client = clientWith(() => json(200, { status: 'ok' }));
    await expect(unwrap(client.http.GET('/api/v1/health'))).resolves.toEqual({ status: 'ok' });
  });

  it('throws ApiError with the body fields', async () => {
    const client = clientWith(() =>
      json(503, { statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Try again shortly.', requestId: 'r1', retryReference: 'RR-9' }),
    );
    const err = await unwrap(client.http.GET('/api/v1/health')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Try again shortly.', requestId: 'r1', retryReference: 'RR-9' });
  });

  it('works with plain result objects', async () => {
    await expect(unwrap(Promise.resolve({ data: 5, response: new Response(null, { status: 200 }) }))).resolves.toBe(5);
    await expect(
      unwrap(Promise.resolve({ error: { code: 'X', message: 'Nope' }, response: new Response(null, { status: 422 }) })),
    ).rejects.toMatchObject({ status: 422, code: 'X', message: 'Nope' });
  });
});

describe('newIdempotencyKey', () => {
  it('returns distinct UUIDs', () => {
    const a = newIdempotencyKey();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newIdempotencyKey()).not.toBe(a);
  });
});
