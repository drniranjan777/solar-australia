/**
 * Idempotency-Key semantics (CONVENTIONS §2.1): a replay returns the stored status and body without
 * running the handler again; the same key with a different body is 409 IDEMPOTENCY_KEY_REUSED; a
 * repeat while the first request runs is 409 IDEMPOTENCY_IN_PROGRESS; keys are scoped per actor; a
 * failed request releases its key; keys expire after 24 hours and are purged by a scheduled job.
 */
import { Body, Controller, HttpCode, Module, Post } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { randomBytes, randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { AuthenticatedOnly } from '../src/common/auth/decorators';
import { BusinessRuleError } from '../src/common/errors/app-errors';
import { AccessTokenService } from '../src/core/auth/access-token.service';
import { IdempotencyPurgeJob } from '../src/core/idempotency/idempotency-purge.job';
import { IdempotencyService } from '../src/core/idempotency/idempotency.service';
import { Idempotent } from '../src/core/idempotency/idempotent.decorator';
import { companies, idempotencyKeys, jobRuns, memberships, platformMemberships, roles, sessions, users } from '../src/database/schema';
import { API, createTestApp, TestApp } from './support/test-app';

class CreateThingDto {
  @IsString()
  @MaxLength(50)
  name!: string;

  @IsOptional()
  @IsBoolean()
  fail?: boolean;
}

/** Test-only controller: counts how often each handler really runs. */
const calls = { create: 0, accept: 0, slow: 0 };
let releaseSlow: () => void = () => undefined;
let slowStarted: () => void = () => undefined;

@Controller('idempotency-test')
class IdempotencyTestController {
  @Post('things')
  @AuthenticatedOnly()
  @Idempotent()
  create(@Body() body: CreateThingDto) {
    calls.create++;
    if (body.fail) throw new BusinessRuleError('THING_REJECTED', 'This thing cannot be created.');
    return { id: randomUUID(), name: body.name, number: calls.create, createdAt: new Date() };
  }

  @Post('things/accept')
  @AuthenticatedOnly()
  @Idempotent({ required: true })
  @HttpCode(204)
  accept(): void {
    calls.accept++;
  }

  @Post('slow')
  @AuthenticatedOnly()
  @Idempotent()
  async slow() {
    calls.slow++;
    slowStarted();
    await new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    return { done: true };
  }
}

@Module({ controllers: [IdempotencyTestController] })
class IdempotencyTestModule {}

interface TestSession {
  token: string;
  userId: string;
}

async function companySession(t: TestApp, companyId: string): Promise<TestSession> {
  const userId = randomUUID();
  const sessionId = randomUUID();
  const membershipId = randomUUID();
  await t.db.systemTx(async (tx) => {
    await tx.insert(users).values({ id: userId, email: `user.${userId.slice(0, 8)}@example.test`, firstName: 'Test', lastName: 'User', status: 'active' });
    await tx.insert(memberships).values({ id: membershipId, companyId, userId, status: 'active', webAccess: true });
    await tx.insert(sessions).values({
      id: sessionId,
      userId,
      surface: 'company',
      client: 'web',
      companyId,
      membershipId,
      refreshTokenHash: randomBytes(32).toString('hex'),
      familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 3_600_000),
    });
  });
  const { accessToken } = await t.app.get(AccessTokenService).issue({ sub: userId, sid: sessionId, srf: 'company', cid: companyId, mid: membershipId });
  return { token: accessToken, userId };
}

async function platformSession(t: TestApp): Promise<TestSession> {
  const userId = randomUUID();
  const sessionId = randomUUID();
  const roleId = randomUUID();
  await t.db.systemTx(async (tx) => {
    await tx.insert(users).values({ id: userId, email: `platform.${userId.slice(0, 8)}@example.test`, firstName: 'Platform', lastName: 'User', status: 'active' });
    await tx.insert(roles).values({ id: roleId, scope: 'platform', kind: 'system', code: `test_platform_${roleId.slice(0, 8)}`, name: 'Test platform role' });
    await tx.insert(platformMemberships).values({ userId, roleId, status: 'active', mfaRequired: false });
    await tx.insert(sessions).values({
      id: sessionId,
      userId,
      surface: 'platform',
      client: 'web',
      mfaVerifiedAt: new Date(),
      refreshTokenHash: randomBytes(32).toString('hex'),
      familyId: randomUUID(),
      expiresAt: new Date(Date.now() + 3_600_000),
    });
  });
  const { accessToken } = await t.app.get(AccessTokenService).issue({ sub: userId, sid: sessionId, srf: 'platform' });
  return { token: accessToken, userId };
}

describe('Idempotency-Key', () => {
  let t: TestApp;
  let ava: TestSession;
  let ben: TestSession;
  let paula: TestSession;

  beforeAll(async () => {
    t = await createTestApp({ modules: [IdempotencyTestModule] });
    const companyId = randomUUID();
    await t.db.systemTx((tx) => tx.insert(companies).values({ id: companyId, code: 'T-IDEM', legalName: 'Bayline Solar Pty Ltd', tradingName: 'Bayline Solar', status: 'active' }));
    ava = await companySession(t, companyId);
    ben = await companySession(t, companyId);
    paula = await platformSession(t);
  });

  afterAll(async () => {
    await t?.close();
  });

  const create = (s: TestSession, body: object, key?: string) => {
    const req = t.http.post(`${API}/idempotency-test/things`).set('Authorization', `Bearer ${s.token}`);
    return (key ? req.set('Idempotency-Key', key) : req).send(body);
  };

  it('replays the stored status and body without running the handler again', async () => {
    const key = randomUUID();
    const before = calls.create;
    const first = await create(ava, { name: 'Panel batch' }, key).expect(201);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    const second = await create(ava, { name: 'Panel batch' }, key).expect(201);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body).toEqual(first.body);
    expect(calls.create).toBe(before + 1);

    const [row] = await t.db.systemTx((tx) => tx.select().from(idempotencyKeys).where(eq(idempotencyKeys.key, key)));
    expect(row).toMatchObject({ status: 'completed', responseStatus: 201, method: 'POST', scope: `user:${ava.userId}:company:${row.companyId}` });
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeGreaterThanOrEqual(24 * 3600 * 1000 - 5000);
  });

  it('treats the same body with keys in a different order as the same request', async () => {
    const key = randomUUID();
    await create(ava, { name: 'Order', fail: false }, key).expect(201);
    const replay = await t.http
      .post(`${API}/idempotency-test/things`)
      .set('Authorization', `Bearer ${ava.token}`)
      .set('Idempotency-Key', key)
      .set('Content-Type', 'application/json')
      .send('{"fail":false,"name":"Order"}')
      .expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
  });

  it('rejects the same key with a different body (409 IDEMPOTENCY_KEY_REUSED)', async () => {
    const key = randomUUID();
    await create(ava, { name: 'First' }, key).expect(201);
    const res = await create(ava, { name: 'Second' }, key).expect(409);
    expect(res.body).toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(res.body.requestId).toBeDefined();
  });

  it('scopes keys per actor: another user or the platform may use the same key', async () => {
    const key = randomUUID();
    const before = calls.create;
    const a = await create(ava, { name: 'Shared' }, key).expect(201);
    const b = await create(ben, { name: 'Shared' }, key).expect(201);
    const p = await create(paula, { name: 'Shared' }, key).expect(201);
    expect(new Set([a.body.id, b.body.id, p.body.id]).size).toBe(3);
    expect(calls.create).toBe(before + 3);
    const [platformRow] = await t.db.systemTx((tx) => tx.select().from(idempotencyKeys).where(sql`${idempotencyKeys.key} = ${key} and ${idempotencyKeys.companyId} is null`));
    expect(platformRow.scope).toBe(`user:${paula.userId}:platform`);
  });

  it('releases the key when the request fails, so a retry runs again', async () => {
    const key = randomUUID();
    const before = calls.create;
    const failed = await create(ava, { name: 'Broken', fail: true }, key).expect(422);
    expect(failed.body.code).toBe('THING_REJECTED');
    expect(await t.db.systemTx((tx) => tx.select().from(idempotencyKeys).where(eq(idempotencyKeys.key, key)))).toHaveLength(0);
    await create(ava, { name: 'Broken', fail: true }, key).expect(422);
    expect(calls.create).toBe(before + 2);
  });

  it('does not reserve a key for a request that fails validation', async () => {
    const key = randomUUID();
    await create(ava, { name: 'x'.repeat(60) }, key).expect(400);
    await create(ava, { name: 'Valid now' }, key).expect(201);
  });

  it('answers a repeat while the first request is still running with 409 IDEMPOTENCY_IN_PROGRESS', async () => {
    const key = randomUUID();
    const started = new Promise<void>((resolve) => {
      slowStarted = resolve;
    });
    const first = t.http.post(`${API}/idempotency-test/slow`).set('Authorization', `Bearer ${ava.token}`).set('Idempotency-Key', key).send({});
    const firstDone = first.then((r) => r);
    await started;
    const second = await t.http.post(`${API}/idempotency-test/slow`).set('Authorization', `Bearer ${ava.token}`).set('Idempotency-Key', key).send({}).expect(409);
    expect(second.body.code).toBe('IDEMPOTENCY_IN_PROGRESS');
    releaseSlow();
    expect((await firstDone).status).toBe(201);
    expect(calls.slow).toBe(1);
    const replay = await t.http.post(`${API}/idempotency-test/slow`).set('Authorization', `Bearer ${ava.token}`).set('Idempotency-Key', key).send({}).expect(201);
    expect(replay.body).toEqual({ done: true });
  });

  it('takes over a reservation abandoned by a crashed request', async () => {
    const key = randomUUID();
    await create(ava, { name: 'Crash' }, key).expect(201);
    await t.db.systemTx((tx) =>
      tx.update(idempotencyKeys).set({ status: 'in_progress', completedAt: null, responseStatus: null, lockedUntil: new Date(Date.now() - 1000) }).where(eq(idempotencyKeys.key, key)),
    );
    const res = await create(ava, { name: 'Crash' }, key).expect(201);
    expect(res.headers['idempotent-replayed']).toBeUndefined();
  });

  it('replays empty 204 responses and enforces a required header', async () => {
    const key = randomUUID();
    const accept = () => t.http.post(`${API}/idempotency-test/things/accept`).set('Authorization', `Bearer ${ava.token}`);
    const before = calls.accept;
    await accept().set('Idempotency-Key', key).send({}).expect(204);
    const replay = await accept().set('Idempotency-Key', key).send({}).expect(204);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(calls.accept).toBe(before + 1);
    const missing = await accept().send({}).expect(400);
    expect(missing.body).toMatchObject({ code: 'VALIDATION_FAILED', fieldErrors: { 'Idempotency-Key': [expect.any(String)] } });
  });

  it('rejects a key that is not a UUID and runs normally without a key', async () => {
    const bad = await create(ava, { name: 'Bad key' }, 'not-a-uuid').expect(400);
    expect(bad.body.fieldErrors['Idempotency-Key']).toBeDefined();
    const before = calls.create;
    await create(ava, { name: 'No key' }).expect(201);
    await create(ava, { name: 'No key' }).expect(201);
    expect(calls.create).toBe(before + 2);
  });

  it('treats an expired key as new and purges expired keys through the scheduled job', async () => {
    const key = randomUUID();
    await create(ava, { name: 'Old' }, key).expect(201);
    const past = new Date(Date.now() - 25 * 3600 * 1000);
    await t.db.systemTx((tx) => tx.update(idempotencyKeys).set({ createdAt: past, expiresAt: new Date(Date.now() - 3600 * 1000) }).where(eq(idempotencyKeys.key, key)));
    const fresh = await create(ava, { name: 'New body after expiry' }, key).expect(201);
    expect(fresh.headers['idempotent-replayed']).toBeUndefined();

    await t.db.systemTx((tx) => tx.update(idempotencyKeys).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(idempotencyKeys.key, key)));
    const live = await t.db.systemTx((tx) => tx.select({ n: sql<number>`count(*)::int` }).from(idempotencyKeys));
    await t.app.get(IdempotencyPurgeJob).run();
    const after = await t.db.systemTx((tx) => tx.select({ n: sql<number>`count(*)::int` }).from(idempotencyKeys));
    expect(Number(after[0].n)).toBe(Number(live[0].n) - 1);
    const [run] = await t.db.systemTx((tx) => tx.select().from(jobRuns).where(eq(jobRuns.name, 'idempotency.purge')));
    expect(run).toMatchObject({ status: 'succeeded', summary: { purged: 1 } });
    await expect(t.app.get(IdempotencyService).purgeExpired()).resolves.toBe(0);
  });

  it('keeps one tenant’s keys out of another tenant’s scope (RLS)', async () => {
    const otherCompany = randomUUID();
    await t.db.systemTx((tx) => tx.insert(companies).values({ id: otherCompany, code: 'T-IDEM2', legalName: 'Grove Energy Pty Ltd', tradingName: 'Grove Energy', status: 'active' }));
    const visible = await t.db.tenantTx(otherCompany, (tx) => tx.select().from(idempotencyKeys));
    expect(visible).toHaveLength(0);
  });
});
