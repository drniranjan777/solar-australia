jest.mock('../../database/db.service', () => ({ DbService: class DbService {} }));

import { RequestContext } from '../../common/context/request-context';
import { currentPrincipal } from './idempotency.interceptor';
import { canonicalJson, requestFingerprint, toStoredBody } from './idempotency.service';

describe('canonicalJson', () => {
  it('sorts object keys at every depth so key order never changes the fingerprint', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { z: 1, y: 2 }], c: null } })).toBe('{"a":{"c":null,"d":[1,{"y":2,"z":1}]},"b":1}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });

  it('drops undefined properties and renders dates as ISO strings', () => {
    expect(canonicalJson({ a: undefined, b: new Date('2026-12-18T00:00:00.000Z') })).toBe('{"b":"2026-12-18T00:00:00.000Z"}');
    expect(canonicalJson(undefined)).toBe('null');
  });
});

describe('requestFingerprint', () => {
  it('is a sha256 hex digest that changes with the method, path or body', () => {
    const base = requestFingerprint('POST', '/api/v1/jobs', { jobType: 'PV' });
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(requestFingerprint('post', '/api/v1/jobs', { jobType: 'PV' })).toBe(base);
    expect(requestFingerprint('POST', '/api/v1/jobs', { jobType: 'PVB' })).not.toBe(base);
    expect(requestFingerprint('POST', '/api/v1/customers', { jobType: 'PV' })).not.toBe(base);
    expect(requestFingerprint('PUT', '/api/v1/jobs', { jobType: 'PV' })).not.toBe(base);
  });

  it('treats a missing body like an empty JSON null', () => {
    expect(requestFingerprint('POST', '/x', undefined)).toBe(requestFingerprint('POST', '/x', null));
  });
});

describe('toStoredBody', () => {
  it('stores what the client receives (JSON round trip)', () => {
    expect(toStoredBody({ at: new Date('2026-01-01T00:00:00.000Z'), n: 1, skip: undefined })).toEqual({ at: '2026-01-01T00:00:00.000Z', n: 1 });
    expect(toStoredBody(undefined)).toBeNull();
  });

  it('does not store buffers or streams', () => {
    expect(toStoredBody(Buffer.from('x'))).toBeNull();
    expect(toStoredBody({ pipe: () => undefined })).toBeNull();
  });
});

describe('currentPrincipal', () => {
  const actor = { userId: 'u1', sessionId: 's1', email: null, name: 'A', permissions: new Map() };

  it('scopes company and field sessions to user + company', () => {
    const p = RequestContext.run({ actor: { ...actor, surface: 'company', companyId: 'c1' } }, () => currentPrincipal());
    expect(p).toEqual({ scope: 'user:u1:company:c1', companyId: 'c1', userId: 'u1', signingTokenId: null });
  });

  it('scopes platform sessions to the user on the platform', () => {
    const p = RequestContext.run({ actor: { ...actor, surface: 'platform' } }, () => currentPrincipal());
    expect(p).toEqual({ scope: 'user:u1:platform', companyId: null, userId: 'u1', signingTokenId: null });
  });

  it('scopes customer signing requests to the signing token', () => {
    const p = RequestContext.run({ signing: { signatureRequestId: 'r1', tokenId: 't1', companyId: 'c1', jobId: 'j1' } }, () => currentPrincipal());
    expect(p).toEqual({ scope: 'signing:t1', companyId: 'c1', userId: null, signingTokenId: 't1' });
  });

  it('has no principal on public routes', () => {
    expect(RequestContext.run({}, () => currentPrincipal())).toBeNull();
  });
});
