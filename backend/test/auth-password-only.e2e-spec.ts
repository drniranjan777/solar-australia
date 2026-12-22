/** WEB_MFA_ENABLED=false (the default): the web portals sign in with a password only (docs/contracts/auth.md). */
import { authHeader, createCompanyWithAdmin, createInvitedMember, createPlatformAdmin, strongPassword, uniqueIp } from './support/auth';
import { API, createTestApp, TestApp } from './support/test-app';

describe('Auth: web portals without a second factor (e2e)', () => {
  let t: TestApp;
  const post = (path: string) => t.http.post(`${API}${path}`).set('X-Forwarded-For', uniqueIp());

  beforeAll(async () => {
    t = await createTestApp({ env: { WEB_MFA_ENABLED: 'false' } });
  });
  afterAll(async () => {
    await t.close();
  });

  it('signs users with an authenticator in to both portals with the password alone', async () => {
    const owner = await createPlatformAdmin(t);
    const { admin } = await createCompanyWithAdmin(t);
    for (const [user, surface, clientApp] of [[owner, 'platform', 'super-admin'], [admin, 'company', 'company-admin']] as const) {
      const res = await post('/auth/login').send({ login: user.email, password: user.password, surface, clientApp });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('authenticated');
      expect(res.body.me.session.webMfaEnabled).toBe(false);
      // The session works afterwards (the platform guard does not ask for a verified factor).
      const me = await t.http.get(`${API}/auth/me`).set(authHeader(res.body.accessToken));
      expect(me.status).toBe(200);
    }
    const wrong = await post('/auth/login').send({ login: owner.email, password: 'not the password', surface: 'platform', clientApp: 'super-admin' });
    expect(wrong.status).toBe(401);
  });

  it('confirms sensitive actions with the password and locks after repeated wrong ones', async () => {
    const owner = await createPlatformAdmin(t);
    const { body } = await post('/auth/login').send({ login: owner.email, password: owner.password, surface: 'platform', clientApp: 'super-admin' });
    const stepUp = (payload: object) => t.http.post(`${API}/auth/step-up`).set(authHeader(body.accessToken)).send(payload);

    expect((await stepUp({})).status).toBe(400);
    expect((await stepUp({ otp: '123456' })).status).toBe(400);
    const ok = await stepUp({ password: owner.password });
    expect(ok.status).toBe(200);
    expect(ok.body.stepUpUntil).toEqual(expect.any(String));

    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await stepUp({ password: 'wrong password' })).status);
    expect(statuses[0]).toBe(401);
    expect(statuses[5]).toBe(429);
    expect((await stepUp({ password: owner.password })).status).toBe(429);
  });

  it('activates a web invitation without setting up an authenticator', async () => {
    const { company } = await createCompanyWithAdmin(t);
    const { invitation } = await createInvitedMember(t, company.id, ['operations_coordinator'], { webAccess: true });
    const summary = await t.http.get(`${API}/auth/invitations/${invitation.token}`).set('X-Forwarded-For', uniqueIp());
    expect(summary.body).toMatchObject({ requiresMfa: false, webMfaEnabled: false });
    const res = await post('/auth/invitations/accept').send({
      token: invitation.token, code: invitation.code, mode: 'activate', password: strongPassword(), surface: 'company', clientApp: 'company-admin',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('authenticated');
  });
});
