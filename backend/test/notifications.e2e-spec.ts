/**
 * Notifications inbox API (UI-11 platform inbox, C29 company, M23 field; header bells): list with
 * category/unread filters and pagination, unread count, mark read, mark all read. Users only ever see
 * their own items; another user's or tenant's item is 404; a session of another surface is 403.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Surface } from '../src/common/context/request-context';
import { AccessTokenService } from '../src/core/auth/access-token.service';
import { companies, devices, memberships, notifications, platformMemberships, roles, sessions, users } from '../src/database/schema';
import { NotificationsModule } from '../src/modules/notifications/notifications.module';
import { API, createTestApp, TestApp } from './support/test-app';

interface TestSession {
  token: string;
  userId: string;
  companyId?: string;
}

async function createCompany(t: TestApp, name: string): Promise<string> {
  const id = randomUUID();
  await t.db.systemTx((tx) => tx.insert(companies).values({ id, code: `T-${id.slice(0, 8)}`, legalName: `${name} Pty Ltd`, tradingName: name, status: 'active' }));
  return id;
}

async function createUser(t: TestApp, firstName: string): Promise<string> {
  const id = randomUUID();
  await t.db.systemTx((tx) => tx.insert(users).values({ id, email: `${firstName.toLowerCase()}.${id.slice(0, 6)}@example.test`, firstName, lastName: 'Tester', status: 'active' }));
  return id;
}

/** Creates the membership (or platform membership), device and session, and issues an access token. */
async function signIn(t: TestApp, surface: Surface, userId: string, companyId?: string): Promise<TestSession> {
  const sessionId = randomUUID();
  const base = { id: sessionId, userId, refreshTokenHash: randomBytes(32).toString('hex'), familyId: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) };
  const tokens = t.app.get(AccessTokenService);
  if (surface === 'platform') {
    const roleId = randomUUID();
    await t.db.systemTx(async (tx) => {
      await tx.insert(roles).values({ id: roleId, scope: 'platform', kind: 'system', code: `test_platform_${roleId.slice(0, 8)}`, name: 'Test platform role' });
      await tx.insert(platformMemberships).values({ userId, roleId, status: 'active', mfaRequired: false });
      await tx.insert(sessions).values({ ...base, surface: 'platform', client: 'web', mfaVerifiedAt: new Date() });
    });
    return { token: (await tokens.issue({ sub: userId, sid: sessionId, srf: 'platform' })).accessToken, userId };
  }
  const deviceId = randomUUID();
  const membershipId = await t.db.systemTx(async (tx) => {
    await tx.insert(memberships).values({ companyId: companyId!, userId, status: 'active', webAccess: true, appAccess: true }).onConflictDoNothing();
    const [m] = await tx.select({ id: memberships.id }).from(memberships).where(sql`${memberships.companyId} = ${companyId} and ${memberships.userId} = ${userId}`);
    if (surface === 'field') {
      await tx.insert(devices).values({ id: deviceId, userId, companyId: companyId!, membershipId: m.id, installationId: deviceId, platform: 'android' });
    }
    await tx.insert(sessions).values({ ...base, surface, client: surface === 'field' ? 'android' : 'web', companyId, membershipId: m.id, deviceId: surface === 'field' ? deviceId : null });
    return m.id;
  });
  const issued = await tokens.issue({ sub: userId, sid: sessionId, srf: surface, cid: companyId, mid: membershipId, did: surface === 'field' ? deviceId : undefined });
  return { token: issued.accessToken, userId, companyId };
}

type NotificationSeed = Partial<typeof notifications.$inferInsert> & { userId: string };

async function addNotification(t: TestApp, values: NotificationSeed): Promise<string> {
  const id = randomUUID();
  await t.db.systemTx((tx) => tx.insert(notifications).values({ id, type: 'job.updated', title: 'Item', body: 'SL-1001', companyId: null, ...values }));
  return id;
}

describe('notifications inbox', () => {
  let t: TestApp;
  let companyA: string;
  let companyB: string;
  let ava: TestSession; // company session, company A
  let avaField: TestSession; // field session, same user and company
  let ben: TestSession; // another member of company A
  let carl: TestSession; // company B
  let paula: TestSession; // platform
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestApp({ modules: [NotificationsModule] });
    companyA = await createCompany(t, 'Bayline Solar');
    companyB = await createCompany(t, 'Grove Energy');
    const avaId = await createUser(t, 'Ava');
    ava = await signIn(t, 'company', avaId, companyA);
    avaField = await signIn(t, 'field', avaId, companyA);
    ben = await signIn(t, 'company', await createUser(t, 'Ben'), companyA);
    carl = await signIn(t, 'company', await createUser(t, 'Carl'), companyB);
    paula = await signIn(t, 'platform', await createUser(t, 'Paula'));

    const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
    ids.job1 = await addNotification(t, { userId: ava.userId, companyId: companyA, category: 'job', type: 'evidence.submitted', title: 'Module 06 submitted', createdAt: minutesAgo(1) });
    ids.job2 = await addNotification(t, { userId: ava.userId, companyId: companyA, category: 'job', type: 'evidence.flagged', title: 'Location exception', severity: 'critical', actionState: 'flagged', createdAt: minutesAgo(2) });
    ids.sig = await addNotification(t, { userId: ava.userId, companyId: companyA, category: 'signature', type: 'signature.link_expired', title: 'Signature link expired', createdAt: minutesAgo(3) });
    ids.readSupport = await addNotification(t, { userId: ava.userId, companyId: companyA, category: 'support', title: 'Support access request', reference: 'SUP-081', readAt: minutesAgo(1), createdAt: minutesAgo(4) });
    ids.archived = await addNotification(t, { userId: ava.userId, companyId: companyA, category: 'job', title: 'Archived', archivedAt: minutesAgo(1), createdAt: minutesAgo(5) });
    ids.ben = await addNotification(t, { userId: ben.userId, companyId: companyA, category: 'job', title: 'Ben item' });
    ids.carl = await addNotification(t, { userId: carl.userId, companyId: companyB, category: 'job', title: 'Carl item' });
    ids.platform = await addNotification(t, { userId: paula.userId, companyId: null, category: 'approvals', title: 'Refund awaiting approval', requiresAction: 'approval' });
    // A platform-wide item addressed to Ava's identity stays out of her company inbox.
    ids.avaPlatform = await addNotification(t, { userId: ava.userId, companyId: null, category: 'approvals', title: 'Not for the company inbox' });
  });

  afterAll(async () => {
    await t?.close();
  });

  const get = (s: TestSession, path: string) => t.http.get(`${API}${path}`).set('Authorization', `Bearer ${s.token}`);
  const post = (s: TestSession, path: string, body?: object) => t.http.post(`${API}${path}`).set('Authorization', `Bearer ${s.token}`).send(body ?? {});

  it('lists only the caller’s own, unarchived company items, newest first, with the unread total', async () => {
    const res = await get(ava, '/notifications').expect(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 25, total: 4, unreadCount: 3 });
    expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([ids.job1, ids.job2, ids.sig, ids.readSupport]);
    expect(res.body.items[1]).toMatchObject({ category: 'job', type: 'evidence.flagged', severity: 'critical', actionState: 'flagged', readAt: null });
    expect(res.body.items[3]).toMatchObject({ reference: 'SUP-081', readAt: expect.any(String) });
  });

  it('filters by category, unread and search, and pages', async () => {
    expect((await get(ava, '/notifications?category=job').expect(200)).body.items.map((i: { id: string }) => i.id)).toEqual([ids.job1, ids.job2]);
    expect((await get(ava, '/notifications?unread=true').expect(200)).body.total).toBe(3);
    expect((await get(ava, '/notifications?unread=false').expect(200)).body.items.map((i: { id: string }) => i.id)).toEqual([ids.readSupport]);
    expect((await get(ava, '/notifications?q=sup-081').expect(200)).body.items.map((i: { id: string }) => i.id)).toEqual([ids.readSupport]);
    const page2 = await get(ava, '/notifications?page=2&pageSize=3').expect(200);
    expect(page2.body).toMatchObject({ page: 2, pageSize: 3, total: 4 });
    expect(page2.body.items.map((i: { id: string }) => i.id)).toEqual([ids.readSupport]);
  });

  it('maps the field app tabs (tasks, signatures) onto categories', async () => {
    expect((await get(avaField, '/field/notifications?category=tasks').expect(200)).body.items.map((i: { id: string }) => i.id)).toEqual([ids.job1, ids.job2]);
    expect((await get(avaField, '/field/notifications?category=signatures').expect(200)).body.items.map((i: { id: string }) => i.id)).toEqual([ids.sig]);
  });

  it('counts unread items by category for the bell', async () => {
    const res = await get(ava, '/notifications/unread-count').expect(200);
    expect(res.body).toEqual({ count: 3, total: 3, byCategory: { job: 2, signature: 1 } });
  });

  it('rejects invalid filters with field errors', async () => {
    const res = await get(ava, '/notifications?category=everything&unread=maybe').expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(res.body.fieldErrors)).toEqual(expect.arrayContaining(['category', 'unread']));
    await get(ava, '/notifications?pageSize=500').expect(400);
  });

  it('requires a session and the matching surface', async () => {
    await t.http.get(`${API}/notifications`).expect(401);
    expect((await get(ava, '/platform/notifications').expect(403)).body.code).toBe('WORKSPACE_DENIED');
    expect((await get(paula, '/notifications').expect(403)).body.code).toBe('WORKSPACE_DENIED');
    expect((await get(ava, '/field/notifications').expect(403)).body.code).toBe('WORKSPACE_DENIED');
  });

  it('never reads or acknowledges another user’s or tenant’s item (404)', async () => {
    await post(ava, `/notifications/${ids.ben}/read`).expect(404);
    await post(ava, `/notifications/${ids.carl}/read`).expect(404);
    await post(ava, `/notifications/${ids.avaPlatform}/read`).expect(404);
    await post(ava, `/notifications/not-a-uuid/read`).expect(404);
    await post(ava, `/notifications/${ids.archived}/read`).expect(404);
    const [ben] = await t.db.systemTx((tx) => tx.select().from(notifications).where(sql`${notifications.id} = ${ids.ben}`));
    expect(ben.readAt).toBeNull();
  });

  it('marks one item read; repeating it is harmless', async () => {
    await post(ava, `/notifications/${ids.job1}/read`).expect(204);
    const [row] = await t.db.systemTx((tx) => tx.select().from(notifications).where(sql`${notifications.id} = ${ids.job1}`));
    expect(row.readAt).toBeInstanceOf(Date);
    await post(ava, `/notifications/${ids.job1}/read`).expect(204);
    const [again] = await t.db.systemTx((tx) => tx.select().from(notifications).where(sql`${notifications.id} = ${ids.job1}`));
    expect(again.readAt?.getTime()).toBe(row.readAt?.getTime());
    expect((await get(ava, '/notifications/unread-count').expect(200)).body.count).toBe(2);
  });

  it('marks all items of one category, then everything, read', async () => {
    await post(ava, '/notifications/read-all', { category: 'signature' }).expect(204);
    expect((await get(ava, '/notifications/unread-count').expect(200)).body).toEqual({ count: 1, total: 1, byCategory: { job: 1 } });
    await post(avaField, '/field/notifications/read-all').expect(204);
    expect((await get(ava, '/notifications/unread-count').expect(200)).body.count).toBe(0);
    // Other people's items are untouched.
    expect((await get(ben, '/notifications/unread-count').expect(200)).body.count).toBe(1);
    expect((await get(carl, '/notifications/unread-count').expect(200)).body.count).toBe(1);
    await post(ava, '/notifications/read-all', { category: 'nonsense' }).expect(400);
    await post(ava, '/notifications/read-all', { extra: true }).expect(400);
  });

  it('serves the platform inbox from platform-wide items only', async () => {
    const res = await get(paula, '/platform/notifications').expect(200);
    expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([ids.platform]);
    expect(res.body.items[0]).toMatchObject({ category: 'approvals', requiresAction: 'approval' });
    expect((await get(paula, '/platform/notifications/unread-count').expect(200)).body).toEqual({ count: 1, total: 1, byCategory: { approvals: 1 } });
    await post(paula, `/platform/notifications/${ids.carl}/read`).expect(404);
    await post(paula, `/platform/notifications/${ids.platform}/read`).expect(204);
    expect((await get(paula, '/platform/notifications?unread=true').expect(200)).body.total).toBe(0);
  });
});
