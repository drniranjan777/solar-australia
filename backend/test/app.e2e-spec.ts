import { API, createTestApp, TestApp } from './support/test-app';

describe('application shell', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('reports health without authentication', async () => {
    const res = await t.http.get(`${API}/health`).expect(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'ok' });
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('echoes a well-formed request id', async () => {
    const res = await t.http.get(`${API}/health`).set('x-request-id', 'test-req-0001').expect(200);
    expect(res.headers['x-request-id']).toBe('test-req-0001');
  });

  it('rejects unauthenticated access with the standard error body', async () => {
    const res = await t.http.get(`${API}/files/not-a-real-token`).expect(404);
    expect(res.body).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    expect(res.body.requestId).toBeDefined();
  });

  it('sends security headers', async () => {
    const res = await t.http.get(`${API}/health`).expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
