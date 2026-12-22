/** Public website: sign-up, ABN lookup, sign-in link, demo and contact requests, and the Super Admin lists. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import { unsealVariables } from '../src/core/notifications/message-secrets';
import { rowsOf } from '../src/database/rows';
import { WebsiteService } from '../src/modules/website/website.service';
import { authHeader, createCompanyWithAdmin, createPlatformAdmin, strongPassword, uniqueIp } from './support/auth';
import { API, createTestApp, TestApp } from './support/test-app';

const PASSWORD = 'violet-Harbour-42-kettle';

describe('Website (e2e)', () => {
  let t: TestApp;
  let abr: Server;
  let abrAnswer: Record<string, unknown> | null = null;
  let ownerToken: string;
  const post = (path: string) => t.http.post(`${API}${path}`).set('X-Forwarded-For', uniqueIp());
  const get = (path: string) => t.http.get(`${API}${path}`).set('X-Forwarded-For', uniqueIp());

  beforeAll(async () => {
    abr = createServer((_req, res) => {
      if (!abrAnswer) return void res.writeHead(500).end();
      res.end(`callback(${JSON.stringify(abrAnswer)})`);
    });
    await new Promise<void>((resolve) => abr.listen(0, '127.0.0.1', resolve));
    t = await createTestApp({
      env: { WEB_MFA_ENABLED: 'false', ABR_GUID: 'test-guid', ABR_API_BASE_URL: `http://127.0.0.1:${(abr.address() as AddressInfo).port}`, WEBSITE_URL: 'https://www.example.test', COMPANY_ADMIN_URL: 'https://company.example.test' },
    });
    const owner = await createPlatformAdmin(t);
    const res = await post('/auth/login').send({ login: owner.email, password: owner.password, surface: 'platform', clientApp: 'super-admin' });
    ownerToken = res.body.accessToken;
  });
  afterAll(async () => {
    await t.close();
    await new Promise((resolve) => abr.close(resolve));
  });

  /** Variables of the newest queued message with this template and recipient. */
  async function message(templateKey: string, email: string): Promise<Record<string, string> | null> {
    const [row] = await t.db.systemTx(async (tx) =>
      rowsOf<{ payload: any }>(
        await tx.execute(sql`select payload from outbox_events where topic = 'message.send' and payload->>'templateKey' = ${templateKey} and payload::text like ${`%${email}%`} order by created_at desc limit 1`),
      ),
    );
    return row ? (unsealVariables(row.payload.variables, row.payload.sealedVariables) as Record<string, string>) : null;
  }
  const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;

  const form = (over: object = {}) => ({
    abn: '51 824 753 556', legalName: 'Typed Name Pty Ltd', tradingName: 'Coastline Solar', businessAddress: '12 Smith St, Fremantle WA 6160', businessType: 'installer',
    jobsPerMonth: '20_50', installs: ['solar_pv', 'batteries'], firstName: 'Mia', lastName: 'Tran', email: 'mia@coastline.example', mobile: '0412 345 678', role: 'owner',
    password: PASSWORD, authorised: true, acceptTerms: true, ...over,
  });

  it('describes itself without exposing plans unless switched on', async () => {
    const res = await get('/website/config');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ signupEnabled: true, abnLookup: true, passwordResetLinkMinutes: 30, signInLinkMinutes: 15, plans: null });
    expect((await get('/website/legal/terms_of_use')).status).toBe(404);
    expect((await get('/website/legal/other')).status).toBe(400);
  });

  it('looks an ABN up and never claims a result it does not have', async () => {
    abrAnswer = { Abn: '51824753556', AbnStatus: 'Active', EntityName: 'COASTLINE ENERGY PTY LTD', Gst: '2010-07-01', AddressState: 'WA', AddressPostcode: '6160', BusinessName: ['Coastline Solar'], Message: '' };
    expect((await get('/website/abn/51824753556')).body).toMatchObject({ status: 'active', legalName: 'COASTLINE ENERGY PTY LTD', gstRegistered: true });
    abrAnswer = { Abn: '', AbnStatus: '', Message: 'No record found' };
    expect((await get('/website/abn/51824753556')).body.status).toBe('not_found');
    abrAnswer = { Abn: '', AbnStatus: '', Message: 'The GUID entered is not recognised as a Registered Party' };
    expect((await get('/website/abn/51824753556')).body.status).toBe('unavailable');
    abrAnswer = null;
    expect((await get('/website/abn/51824753556')).body).toMatchObject({ status: 'unavailable', legalName: null, gstRegistered: null });
    expect((await get('/website/abn/51824753557')).status).toBe(400);
  });

  it('checks the form on the server', async () => {
    const res = await post('/website/signups').send(form({ authorised: false, acceptTerms: false, installs: [], mobile: '123' }));
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fieldErrors ?? res.body.details?.fieldErrors ?? {})).toEqual(expect.arrayContaining(['authorised', 'acceptTerms', 'installs', 'mobile']));
    expect((await post('/website/signups').send(form({ businessAddress: 'Fremantle' }))).status).toBe(400);
    expect((await post('/website/signups').send(form({ password: 'short' }))).body.code).toBe('PASSWORD_POLICY');
    abrAnswer = { Abn: '51824753556', AbnStatus: 'Cancelled', EntityName: 'X', Message: '' };
    expect((await post('/website/signups').send(form())).status).toBe(400);
  });

  it('creates the company only after the link and the password are confirmed', async () => {
    abrAnswer = { Abn: '51824753556', AbnStatus: 'Active', EntityName: 'COASTLINE ENERGY PTY LTD', Gst: '2010-07-01', Message: '' };
    const res = await post('/website/signups').send(form());
    expect(res.status).toBe(202);
    const mail = await message('website.signup_confirm', 'mia@coastline.example');
    expect(mail!.confirmUrl).toMatch(/^https:\/\/company\.example\.test\/sign-up\/confirm\?token=su_/);
    const token = tokenOf(mail!.confirmUrl);
    const before = await post('/auth/login').send({ login: 'mia@coastline.example', password: PASSWORD, surface: 'company', clientApp: 'website' });
    expect(before.status).toBe(401);

    expect((await post('/website/signups/confirm').send({ token, password: 'someone-elses-password' })).status).toBe(400);
    const ok = await post('/website/signups/confirm').send({ token, password: PASSWORD });
    expect(ok.status).toBe(201);
    expect(ok.body).toEqual({ email: 'mia@coastline.example', tradingName: 'Coastline Solar' });
    expect((await post('/website/signups/confirm').send({ token, password: PASSWORD })).status).toBe(410);

    // The website never holds a session: the sign-in is handed to Company Admin.
    const login = await post('/auth/login').send({ login: 'mia@coastline.example', password: PASSWORD, surface: 'company', clientApp: 'website', rememberMe: false });
    expect(login.body.status).toBe('handoff');
    expect(login.headers['set-cookie']).toBeUndefined();
    const code = new URL(login.body.redirectUrl).searchParams.get('code');
    const session = await post('/auth/handoff').send({ code });
    expect(session.body.status).toBe('authenticated');
    expect(session.body.me.company).toMatchObject({ tradingName: 'Coastline Solar', status: 'active' });
    const [cookie] = session.headers['set-cookie'] as unknown as string[];
    expect(cookie).not.toMatch(/expires=/i);
    const plan = await t.http.get(`${API}/billing/summary`).set(authHeader(session.body.accessToken));
    expect(plan.status).toBeLessThan(500);

    const list = await t.http.get(`${API}/platform/website/signups`).set(authHeader(ownerToken));
    expect(list.body.items[0]).toMatchObject({ status: 'confirmed', legalName: 'COASTLINE ENERGY PTY LTD', abnVerified: true, needsPlan: true, address: '12 Smith St, Fremantle WA 6160' });
    const [row] = await t.db.systemTx(async (tx) => rowsOf<any>(await tx.execute(sql`select c.timezone, s.password_hash from companies c join company_signups s on s.created_company_id = c.id`)));
    expect(row).toEqual({ timezone: 'Australia/Perth', password_hash: null });
    const notes = await t.http.get(`${API}/platform/notifications`).set(authHeader(ownerToken));
    expect(notes.body.items.map((n: { type: string }) => n.type)).toContain('companies.signed_up');

    const again = await post('/website/signups').send(form({ email: 'other@coastline.example' }));
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('ABN_IN_USE');
    expect(JSON.stringify(again.body)).not.toContain('AU-');
  });

  it('answers the same for a known email and tells only its owner', async () => {
    abrAnswer = null;
    const { admin } = await createCompanyWithAdmin(t);
    const res = await post('/website/signups').send(form({ abn: '53 004 085 616', tradingName: 'Second Solar', email: admin.email }));
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ email: admin.email, linkHours: 24 });
    expect(await message('website.signup_existing', admin.email!)).toBeTruthy();
    expect(await message('website.signup_confirm', admin.email!)).toBeNull();
  });

  it('signs in once with an emailed link and stays silent for unknown addresses', async () => {
    const { admin } = await createCompanyWithAdmin(t);
    expect((await post('/auth/sign-in-link').send({ email: 'nobody@example.test' })).status).toBe(202);
    expect(await message('auth.sign_in_link', 'nobody@example.test')).toBeNull();
    expect((await post('/auth/sign-in-link').send({ email: admin.email, rememberMe: true })).status).toBe(202);
    const token = tokenOf((await message('auth.sign_in_link', admin.email!))!.signInUrl);
    const first = await post('/auth/sign-in-link/exchange').send({ token });
    expect(first.status).toBe(200);
    expect(first.body.status).toBe('handoff');
    expect((await post('/auth/sign-in-link/exchange').send({ token })).status).toBe(410);
  });

  it('opens the website reset page when the reset was asked for there', async () => {
    const { admin } = await createCompanyWithAdmin(t);
    await post('/auth/password/forgot').send({ login: admin.email, delivery: 'link', clientApp: 'website' });
    const { resetUrl } = (await message('auth.password_reset_link', admin.email!))!;
    expect(resetUrl).toMatch(/^https:\/\/company\.example\.test\/reset-password\?token=/);
    const token = tokenOf(resetUrl);
    expect((await post('/auth/password/reset/check').send({ token })).body).toEqual({ email: admin.email });
    expect((await post('/auth/password/reset/check').send({ token: 'nope' })).status).toBeGreaterThanOrEqual(400);
    expect((await post('/auth/password/reset').send({ token, newPassword: strongPassword() })).status).toBe(204);
  });

  it('stores demo and contact requests for the platform team only', async () => {
    expect((await post('/website/enquiries').send({ kind: 'demo', fullName: 'Kim Lee', email: 'kim@example.test' })).status).toBe(400);
    expect((await post('/website/enquiries').send({ kind: 'demo', fullName: 'Kim Lee', email: 'kim@example.test', phone: '0412 345 678' })).status).toBe(202);
    expect((await get('/platform/website/enquiries')).status).toBe(401);
    const { admin } = await createCompanyWithAdmin(t);
    const company = await post('/auth/login').send({ login: admin.email, password: admin.password, surface: 'company', clientApp: 'company-admin' });
    expect((await t.http.get(`${API}/platform/website/enquiries`).set(authHeader(company.body.accessToken))).status).toBe(403);

    const list = await t.http.get(`${API}/platform/website/enquiries?status=new&q=kim`).set(authHeader(ownerToken));
    expect(list.body).toMatchObject({ total: 1, items: [{ fullName: 'Kim Lee', phone: '+61412345678', status: 'new' }] });
    const { id, rowVersion } = list.body.items[0];
    const patch = () => t.http.patch(`${API}/platform/website/enquiries/${id}`).set(authHeader(ownerToken)).send({ status: 'handled', note: 'Called back', rowVersion });
    expect((await patch()).body).toMatchObject({ status: 'handled', note: 'Called back', handledByName: expect.any(String) });
    expect((await patch()).status).toBe(409);
  });

  it('limits forms per visitor and removes abandoned sign-ups', async () => {
    const ip = uniqueIp();
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await t.http.post(`${API}/website/enquiries`).set('X-Forwarded-For', ip).send({ kind: 'contact', fullName: 'Kim Lee', email: 'kim@example.test', message: 'Hello' })).status);
    expect(statuses[29]).toBe(202);
    expect(statuses[30]).toBe(429);

    abrAnswer = null;
    await post('/website/signups').send(form({ abn: '53 004 085 616', tradingName: 'Never Confirmed', email: 'never@example.test' }));
    const service = t.app.get(WebsiteService);
    expect(await service.purgeAbandonedSignups()).toBe(0);
    expect(await service.purgeAbandonedSignups(new Date(Date.now() + 40 * 86_400_000))).toBe(1);
  });

  it('delivers every email that links to the website', async () => {
    await t.drainOutbox();
    const rows = await t.db.systemTx(async (tx) =>
      rowsOf<{ template_key: string; status: string; last_error_code: string | null }>(
        await tx.execute(sql`select template_key, status, last_error_code from message_deliveries where channel = 'email' and (template_key like 'website.%' or template_key in ('auth.sign_in_link', 'auth.password_reset_link'))`),
      ),
    );
    expect(new Set(rows.map((r) => r.template_key))).toEqual(new Set(['website.signup_confirm', 'website.signup_existing', 'auth.sign_in_link', 'auth.password_reset_link']));
    expect(rows.filter((r) => r.last_error_code !== null)).toEqual([]);
  });
});
