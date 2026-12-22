/**
 * The global AuthGuard behind Nest's real HTTP pipeline (router, execution context,
 * RequestContext middleware and AllExceptionsFilter), without a database: the
 * actor resolver is an in-memory session table and tokens are real HS256 JWTs.
 */
import 'reflect-metadata';
import { Controller, Get, INestApplication, Post } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { Actor } from '../context/request-context';
import { RequestContextMiddleware } from '../context/request-context.middleware';
import { AllExceptionsFilter } from '../errors/all-exceptions.filter';
import { AuthGuard } from './auth.guard';
import { AuthenticatedOnly, CurrentActor, Public, RequirePermissions } from './decorators';
import { ACTOR_RESOLVER, AccessTokenClaims, ActorResolver } from './tokens';

@Public()
@Controller('public-area')
class PublicAreaController {
  @Get('open')
  open() {
    return { ok: true };
  }

  @RequirePermissions('platform.companies.read')
  @Get('companies')
  companies(@CurrentActor() actor: Actor) {
    return { userId: actor.userId };
  }
}

@Controller('jobs')
class JobsTestController {
  @RequirePermissions('jobs.read')
  @Get()
  list(@CurrentActor() actor: Actor) {
    return { companyId: actor.companyId };
  }

  @RequirePermissions('jobs.assign')
  @Post('assign')
  assign() {
    return { assigned: true };
  }

  @AuthenticatedOnly()
  @Get('me')
  me(@CurrentActor() actor: Actor) {
    return { name: actor.name };
  }

  @Get('undecorated')
  undecorated() {
    return { reached: true };
  }
}

const jwt = new JwtService({
  secret: 'http-pipeline-test-secret-0123456789abcdef',
  signOptions: { algorithm: 'HS256' },
  verifyOptions: { algorithms: ['HS256'] },
});

/** Active sessions by session id; a token whose session is absent counts as revoked. */
const sessions = new Map<string, Actor>();

function session(sid: string, actor: Omit<Actor, 'sessionId'>): string {
  sessions.set(sid, { ...actor, sessionId: sid });
  const claims: AccessTokenClaims = { sub: actor.userId, sid, srf: actor.surface, cid: actor.companyId, mid: actor.membershipId, typ: 'access' };
  return jwt.sign({ ...claims }, { expiresIn: 300 });
}

const companyMember = (grants: string[], companyStatus = 'active'): Omit<Actor, 'sessionId'> => ({
  userId: 'user-1',
  surface: 'company',
  email: 'coordinator@example.com.au',
  name: 'Casey Coordinator',
  companyId: 'company-1',
  membershipId: 'membership-1',
  companyStatus,
  permissions: new Map(grants.map((code) => [code, 'company'] as const)),
});

const platformAdmin = (grants: string[]): Omit<Actor, 'sessionId'> => ({
  userId: 'admin-1',
  surface: 'platform',
  email: 'admin@example.com.au',
  name: 'Pat Platform',
  permissions: new Map(grants.map((code) => [code, 'company'] as const)),
  platformRole: 'platform_admin',
});

describe('AuthGuard in the HTTP pipeline', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const actors: ActorResolver = { resolve: async (claims) => sessions.get(claims.sid) ?? null };
    const moduleRef = await Test.createTestingModule({
      controllers: [PublicAreaController, JobsTestController],
      providers: [
        { provide: JwtService, useValue: jwt },
        { provide: ACTOR_RESOLVER, useValue: actors },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    const context = new RequestContextMiddleware();
    app.use((req: Request, res: Response, next: NextFunction) => context.use(req, res, next));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    sessions.clear();
  });

  it('serves a handler of a @Public() controller without a token', async () => {
    await http().get('/public-area/open').expect(200, { ok: true });
  });

  it('does not let a controller-level @Public() open a handler that requires a permission', async () => {
    const res = await http().get('/public-area/companies').set('x-request-id', 'request-0001').expect(401);
    expect(res.body).toEqual({ statusCode: 401, code: 'UNAUTHENTICATED', message: 'Please sign in to continue.', requestId: 'request-0001' });

    const admin = session('session-platform', platformAdmin(['platform.companies.read']));
    await http().get('/public-area/companies').auth(admin, { type: 'bearer' }).expect(200, { userId: 'admin-1' });

    const member = session('session-company', companyMember(['jobs.read']));
    const denied = await http().get('/public-area/companies').auth(member, { type: 'bearer' }).expect(403);
    expect(denied.body.code).toBe('FORBIDDEN');
  });

  it('authenticates, authorises and hands the actor to the handler', async () => {
    const token = session('session-1', companyMember(['jobs.read']));
    await http().get('/jobs').auth(token, { type: 'bearer' }).expect(200, { companyId: 'company-1' });
    await http().get('/jobs/me').auth(token, { type: 'bearer' }).expect(200, { name: 'Casey Coordinator' });
  });

  it('answers a missing permission with 403 FORBIDDEN in the standard error body', async () => {
    const token = session('session-1', companyMember(['customers.read']));
    const res = await http().get('/jobs').auth(token, { type: 'bearer' }).set('x-request-id', 'request-0002').expect(403);
    expect(res.body).toEqual({
      statusCode: 403,
      code: 'FORBIDDEN',
      message: 'You do not have permission to perform this action.',
      requestId: 'request-0002',
    });
  });

  it('never reaches an undecorated handler (403 ROUTE_NOT_AUTHORISED)', async () => {
    const token = session('session-1', companyMember(['jobs.read']));
    const res = await http().get('/jobs/undecorated').auth(token, { type: 'bearer' }).expect(403);
    expect(res.body.code).toBe('ROUTE_NOT_AUTHORISED');
    expect(res.body.reached).toBeUndefined();
  });

  it('pauses assignments for a suspended company while reads continue (BRD p5)', async () => {
    const token = session('session-1', companyMember(['jobs.read', 'jobs.assign'], 'suspended'));
    const res = await http().post('/jobs/assign').auth(token, { type: 'bearer' }).expect(403);
    expect(res.body.code).toBe('COMPANY_RESTRICTED');
    await http().get('/jobs').auth(token, { type: 'bearer' }).expect(200);
  });

  it('rejects an expired token with 401 TOKEN_EXPIRED', async () => {
    sessions.set('session-1', { ...companyMember(['jobs.read']), sessionId: 'session-1' });
    const expired = jwt.sign({ sub: 'user-1', sid: 'session-1', srf: 'company', cid: 'company-1', mid: 'membership-1', typ: 'access', exp: Math.floor(Date.now() / 1000) - 60 });
    const res = await http().get('/jobs').auth(expired, { type: 'bearer' }).expect(401);
    expect(res.body.code).toBe('TOKEN_EXPIRED');
  });

  it('rejects a token whose session has been revoked with 401 SESSION_REVOKED', async () => {
    const token = session('session-1', companyMember(['jobs.read']));
    sessions.delete('session-1');
    const res = await http().get('/jobs').auth(token, { type: 'bearer' }).expect(401);
    expect(res.body.code).toBe('SESSION_REVOKED');
  });
});
