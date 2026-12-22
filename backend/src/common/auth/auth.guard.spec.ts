import 'reflect-metadata';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Actor, RequestContext, RequestContextStore, SigningPrincipal } from '../context/request-context';
import { AppError, ForbiddenError, UnauthenticatedError } from '../errors/app-errors';
import { AuthGuard } from './auth.guard';
import { AuthenticatedOnly, Public, RequireAnyPermission, RequirePermissions, SigningRoute } from './decorators';
import { AccessTokenClaims, ActorResolver, SigningTokenResolver } from './tokens';

/* ------------------------------------------------------------------ fixtures */

class JobsController {
  @Public() health() {}
  @SigningRoute() viewDeclaration() {}
  @AuthenticatedOnly() me() {}
  undecorated() {}
  @RequirePermissions() emptyRequirement() {}
  @RequirePermissions('jobs.read') list() {}
  @RequirePermissions('jobs.assign') assign() {}
  @RequirePermissions('jobs.read', 'jobs.edit') edit() {}
  @RequirePermissions('dashboard.read') dashboard() {}
  @RequirePermissions('evidence.capture') capture() {}
  @RequirePermissions('catalogue.read') catalogue() {}
  @RequirePermissions('platform.companies.read') platformCompanies() {}
  @RequirePermissions('jobs.unknown') unknownCode() {}
  @RequirePermissions('billing.checkout') checkout() {}
  @RequirePermissions('billing.credits') buyCredits() {}
  @RequirePermissions('reports.generate') generatePack() {}
  @RequireAnyPermission('evidence.review', 'jobs.approve') reviewOrApprove() {}
  @RequireAnyPermission('dashboard.read', 'evidence.capture') dashboardOrCapture() {}
  @RequireAnyPermission('jobs.assign', 'billing.checkout') assignOrPay() {}
  @RequireAnyPermission('jobs.assign', 'jobs.read') assignOrRead() {}
}

@Public()
class PublicController {
  open() {}
  @RequirePermissions('platform.companies.read') companies() {}
  @AuthenticatedOnly() me() {}
  @SigningRoute() sign() {}
}

@RequirePermissions('jobs.read')
class ProtectedController {
  inherited() {}
  @Public() open() {}
  @RequirePermissions('jobs.assign') assign() {}
  @AuthenticatedOnly() lookup() {}
}

@SigningRoute()
class SigningController {
  view() {}
  @RequirePermissions('signatures.request') resend() {}
}

type Controller = { prototype: object; name: string };

interface FakeRequest {
  headers: Record<string, string | undefined>;
  params: Record<string, string | undefined>;
}

function httpContext(controller: Controller, method: string, req: Partial<FakeRequest> = {}, type = 'http'): ExecutionContext {
  const handler = (controller.prototype as Record<string, unknown>)[method];
  if (typeof handler !== 'function') throw new Error(`${controller.name}.${method} is not a handler`);
  const request: FakeRequest = { headers: {}, params: {}, ...req };
  return {
    getType: () => type,
    getClass: () => controller,
    getHandler: () => handler,
    getArgs: () => [request],
    getArgByIndex: (index: number) => [request][index],
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}), getNext: () => undefined }),
    switchToRpc: () => {
      throw new Error('not an RPC context');
    },
    switchToWs: () => {
      throw new Error('not a WebSocket context');
    },
  } as unknown as ExecutionContext;
}

const withBearer = (token = 'access-token'): Partial<FakeRequest> => ({ headers: { authorization: `Bearer ${token}` } });

function companyActor(grants: string[], extra: Partial<Actor> = {}): Actor {
  return {
    userId: 'user-1',
    sessionId: 'session-1',
    surface: 'company',
    email: 'coordinator@example.com.au',
    name: 'Casey Coordinator',
    companyId: 'company-1',
    membershipId: 'membership-1',
    companyStatus: 'active',
    companyTimezone: 'Australia/Melbourne',
    permissions: new Map(grants.map((code) => [code, 'company'] as const)),
    ...extra,
  };
}

const fieldActor = (grants: string[], extra: Partial<Actor> = {}): Actor =>
  companyActor(grants, { surface: 'field', deviceId: 'device-1', email: 'installer@example.com.au', name: 'Ira Installer', ...extra });

function platformActor(grants: string[], extra: Partial<Actor> = {}): Actor {
  return {
    userId: 'admin-1',
    sessionId: 'session-9',
    surface: 'platform',
    email: 'admin@example.com.au',
    name: 'Pat Platform',
    permissions: new Map(grants.map((code) => [code, 'company'] as const)),
    platformRole: 'platform_admin',
    ...extra,
  };
}

const CLAIMS: AccessTokenClaims = { sub: 'user-1', sid: 'session-1', srf: 'company', cid: 'company-1', mid: 'membership-1', typ: 'access' };
const PRINCIPAL: SigningPrincipal = { signatureRequestId: 'request-1', tokenId: 'token-1', companyId: 'company-1', jobId: 'job-1' };

interface SetupOptions {
  /** Actor returned by the resolver; null simulates a revoked session. */
  actor?: Actor | null;
  claims?: Partial<AccessTokenClaims>;
  /** Replaces JwtService.verifyAsync. */
  verify?: jest.Mock;
  /** null = no signing resolver registered. */
  signing?: SigningTokenResolver | null;
  jwt?: JwtService;
}

function setup(options: SetupOptions = {}) {
  const verifyAsync = options.verify ?? jest.fn().mockResolvedValue({ ...CLAIMS, ...options.claims });
  const jwt = options.jwt ?? ({ verifyAsync } as unknown as JwtService);
  const resolve = jest.fn<Promise<Actor | null>, [AccessTokenClaims]>().mockResolvedValue(options.actor === undefined ? companyActor([]) : options.actor);
  const actors: ActorResolver = { resolve };
  const signingResolve = jest.fn<Promise<SigningPrincipal>, [string]>().mockResolvedValue(PRINCIPAL);
  const signing: SigningTokenResolver | undefined = options.signing === null ? undefined : (options.signing ?? { resolve: signingResolve });
  const guard = new AuthGuard(new Reflector(), jwt, actors, signing);
  return { guard, verifyAsync, resolve, signingResolve };
}

/** Runs the guard inside a request context, as the RequestContext middleware does. */
async function run(guard: AuthGuard, context: ExecutionContext): Promise<{ allowed: boolean; store: RequestContextStore }> {
  return RequestContext.run({ requestId: 'request-under-test' }, async () => {
    const allowed = await guard.canActivate(context);
    return { allowed, store: RequestContext.current() as RequestContextStore };
  });
}

/** Runs the guard and returns the error it rejected with. */
async function denial(guard: AuthGuard, context: ExecutionContext): Promise<AppError> {
  try {
    await run(guard, context);
  } catch (err) {
    return err as AppError;
  }
  throw new Error('Expected the guard to reject the request');
}

async function expectAllowed(actor: Actor, controller: Controller, method: string): Promise<void> {
  const { guard } = setup({ actor });
  await expect(run(guard, httpContext(controller, method, withBearer()))).resolves.toMatchObject({ allowed: true });
}

async function expectForbidden(actor: Actor, controller: Controller, method: string, code = 'FORBIDDEN'): Promise<ForbiddenError> {
  const { guard } = setup({ actor });
  const err = await denial(guard, httpContext(controller, method, withBearer()));
  expect(err).toBeInstanceOf(ForbiddenError);
  expect(err.status).toBe(403);
  expect(err.code).toBe(code);
  return err as ForbiddenError;
}

/* ------------------------------------------------------------------ tests */

describe('AuthGuard', () => {
  it('lets non-HTTP execution contexts through without authenticating', async () => {
    const { guard, verifyAsync } = setup();
    await expect(guard.canActivate(httpContext(JobsController, 'list', {}, 'rpc'))).resolves.toBe(true);
    expect(verifyAsync).not.toHaveBeenCalled();
  });

  describe('@Public()', () => {
    it('admits the request without a token and resolves no actor', async () => {
      const { guard, verifyAsync, resolve } = setup();
      const { allowed, store } = await run(guard, httpContext(JobsController, 'health'));
      expect(allowed).toBe(true);
      expect(store.actor).toBeUndefined();
      expect(verifyAsync).not.toHaveBeenCalled();
      expect(resolve).not.toHaveBeenCalled();
    });
  });

  describe('@SigningRoute()', () => {
    it('resolves the token from the route parameter and stores the restricted signing principal', async () => {
      const { guard, signingResolve, verifyAsync } = setup();
      const { allowed, store } = await run(guard, httpContext(JobsController, 'viewDeclaration', { params: { token: 'link-token' } }));
      expect(allowed).toBe(true);
      expect(signingResolve).toHaveBeenCalledWith('link-token');
      expect(store.signing).toEqual(PRINCIPAL);
      expect(store.actor).toBeUndefined();
      expect(verifyAsync).not.toHaveBeenCalled();
    });

    it('accepts the token from the X-Signing-Token header', async () => {
      const { guard, signingResolve } = setup();
      await run(guard, httpContext(JobsController, 'viewDeclaration', { headers: { 'x-signing-token': 'header-token' } }));
      expect(signingResolve).toHaveBeenCalledWith('header-token');
    });

    it('prefers the route parameter over the header', async () => {
      const { guard, signingResolve } = setup();
      await run(guard, httpContext(JobsController, 'viewDeclaration', { params: { token: 'path-token' }, headers: { 'x-signing-token': 'header-token' } }));
      expect(signingResolve).toHaveBeenCalledWith('path-token');
    });

    it('ignores any bearer token: a signing route never becomes a user session', async () => {
      const { guard, verifyAsync, resolve } = setup({ actor: companyActor(['signatures.request']) });
      const { store } = await run(guard, httpContext(JobsController, 'viewDeclaration', { params: { token: 'link-token' }, ...withBearer() }));
      expect(store.actor).toBeUndefined();
      expect(verifyAsync).not.toHaveBeenCalled();
      expect(resolve).not.toHaveBeenCalled();
    });

    it('rejects a request without a token with 401 SIGNING_TOKEN_INVALID', async () => {
      const { guard, signingResolve } = setup();
      const err = await denial(guard, httpContext(JobsController, 'viewDeclaration'));
      expect(err).toBeInstanceOf(UnauthenticatedError);
      expect(err.status).toBe(401);
      expect(err.code).toBe('SIGNING_TOKEN_INVALID');
      expect(signingResolve).not.toHaveBeenCalled();
    });

    it('passes the resolver’s rejection through (expired, replaced or unknown link)', async () => {
      const expired = new UnauthenticatedError('This signing link has expired. Ask your installer to send a new link.', 'SIGNING_LINK_EXPIRED');
      const { guard } = setup({ signing: { resolve: jest.fn().mockRejectedValue(expired) } });
      const err = await denial(guard, httpContext(JobsController, 'viewDeclaration', { params: { token: 'old-token' } }));
      expect(err).toBe(expired);
    });

    it('fails closed when no signing resolver is registered', async () => {
      const { guard } = setup({ signing: null });
      const err = await denial(guard, httpContext(JobsController, 'viewDeclaration', { params: { token: 'link-token' } }));
      expect(err).toBeInstanceOf(UnauthenticatedError);
      expect(err.message).toBe('Signing is not available.');
    });
  });

  describe('session authentication', () => {
    it.each([
      ['no Authorization header', {}],
      ['a Basic credential', { headers: { authorization: 'Basic dXNlcjpwYXNz' } }],
      ['an empty bearer token', { headers: { authorization: 'Bearer    ' } }],
      ['a bare token without the Bearer scheme', { headers: { authorization: 'access-token' } }],
    ] as Array<[string, Partial<FakeRequest>]>)('rejects %s with 401 UNAUTHENTICATED', async (_label, req) => {
      const { guard, verifyAsync } = setup();
      const err = await denial(guard, httpContext(JobsController, 'list', req));
      expect(err).toBeInstanceOf(UnauthenticatedError);
      expect(err.status).toBe(401);
      expect(err.code).toBe('UNAUTHENTICATED');
      expect(verifyAsync).not.toHaveBeenCalled();
    });

    it('verifies the bearer token, resolves the actor and stores it on the request context', async () => {
      const actor = companyActor(['jobs.read']);
      const { guard, verifyAsync, resolve } = setup({ actor });
      const { allowed, store } = await run(guard, httpContext(JobsController, 'list', { headers: { authorization: 'Bearer  token-value  ' } }));
      expect(allowed).toBe(true);
      expect(verifyAsync).toHaveBeenCalledWith('token-value');
      expect(resolve).toHaveBeenCalledWith(CLAIMS);
      expect(store.actor).toBe(actor);
    });

    it('maps any token verification failure to 401 TOKEN_EXPIRED', async () => {
      const { guard, resolve } = setup({ verify: jest.fn().mockRejectedValue(new Error('jwt expired')) });
      const err = await denial(guard, httpContext(JobsController, 'list', withBearer()));
      expect(err).toBeInstanceOf(UnauthenticatedError);
      expect(err.code).toBe('TOKEN_EXPIRED');
      expect(err.message).toBe('Your session has expired. Please sign in again.');
      expect(resolve).not.toHaveBeenCalled();
    });

    it('rejects a verified token that is not an access token', async () => {
      const { guard, resolve } = setup({ claims: { typ: 'refresh' as 'access' } });
      const err = await denial(guard, httpContext(JobsController, 'list', withBearer()));
      expect(err.code).toBe('UNAUTHENTICATED');
      expect(resolve).not.toHaveBeenCalled();
    });

    it('rejects a revoked or expired session with 401 SESSION_REVOKED', async () => {
      const { guard } = setup({ actor: null });
      const err = await denial(guard, httpContext(JobsController, 'list', withBearer()));
      expect(err).toBeInstanceOf(UnauthenticatedError);
      expect(err.code).toBe('SESSION_REVOKED');
    });
  });

  describe('route declarations', () => {
    it('rejects an authenticated request to an undecorated route with 403 ROUTE_NOT_AUTHORISED', async () => {
      const err = await expectForbidden(companyActor(['jobs.read']), JobsController, 'undecorated', 'ROUTE_NOT_AUTHORISED');
      expect(err.message).toBe('This action is not available.');
    });

    it('authenticates before checking the declaration: an undecorated route without a token is 401', async () => {
      const { guard } = setup();
      const err = await denial(guard, httpContext(JobsController, 'undecorated'));
      expect(err.status).toBe(401);
    });

    it('treats an empty @RequirePermissions() as undecorated', async () => {
      await expectForbidden(companyActor(['jobs.read']), JobsController, 'emptyRequirement', 'ROUTE_NOT_AUTHORISED');
    });

    it('admits any active session to an @AuthenticatedOnly() route', async () => {
      await expectAllowed(companyActor([]), JobsController, 'me');
      await expectAllowed(fieldActor([]), JobsController, 'me');
      await expectAllowed(platformActor([]), JobsController, 'me');
    });
  });

  describe('@RequirePermissions()', () => {
    it('allows a company session that holds the permission', async () => {
      await expectAllowed(companyActor(['jobs.read']), JobsController, 'list');
    });

    it('denies a company session without it with 403 FORBIDDEN', async () => {
      await expectForbidden(companyActor(['customers.read']), JobsController, 'list');
    });

    it('requires every listed permission', async () => {
      await expectForbidden(companyActor(['jobs.read']), JobsController, 'edit');
      await expectAllowed(companyActor(['jobs.read', 'jobs.edit']), JobsController, 'edit');
    });

    it('does not consider the grant scope (services filter assigned-scope records)', async () => {
      const installer = fieldActor([], { permissions: new Map([['jobs.read', 'assigned']]) });
      await expectAllowed(installer, JobsController, 'list');
    });

    it('denies unknown permission codes even when the actor somehow holds them (fail closed)', async () => {
      await expectForbidden(companyActor(['jobs.unknown']), JobsController, 'unknownCode');
    });
  });

  describe('platform and company boundaries', () => {
    it('allows a platform session holding a platform permission', async () => {
      await expectAllowed(platformActor(['platform.companies.read']), JobsController, 'platformCompanies');
    });

    it('denies a platform session without the platform permission', async () => {
      await expectForbidden(platformActor(['platform.dashboard.read']), JobsController, 'platformCompanies');
    });

    it('denies a platform permission to a company session even if the code appears in its grants', async () => {
      await expectForbidden(companyActor(['platform.companies.read']), JobsController, 'platformCompanies');
      await expectForbidden(fieldActor(['platform.companies.read']), JobsController, 'platformCompanies');
    });

    it('denies company permissions to platform sessions (tenant data needs a support grant)', async () => {
      await expectForbidden(platformActor(['jobs.read']), JobsController, 'list');
    });

    it('denies company permissions to a session without a tenant', async () => {
      await expectForbidden(companyActor(['jobs.read'], { companyId: undefined }), JobsController, 'list');
    });
  });

  describe('web and app surfaces', () => {
    it('allows web-only permissions on the company (web) surface only', async () => {
      await expectAllowed(companyActor(['dashboard.read']), JobsController, 'dashboard');
      await expectForbidden(fieldActor(['dashboard.read']), JobsController, 'dashboard');
    });

    it('allows app-only permissions on the field (app) surface only', async () => {
      await expectAllowed(fieldActor(['evidence.capture']), JobsController, 'capture');
      await expectForbidden(companyActor(['evidence.capture']), JobsController, 'capture');
    });

    it('allows "both" permissions on either surface', async () => {
      await expectAllowed(companyActor(['catalogue.read']), JobsController, 'catalogue');
      await expectAllowed(fieldActor(['catalogue.read']), JobsController, 'catalogue');
    });
  });

  describe('@RequireAnyPermission()', () => {
    it('allows when any one listed permission is held', async () => {
      await expectAllowed(companyActor(['evidence.review']), JobsController, 'reviewOrApprove');
      await expectAllowed(companyActor(['jobs.approve']), JobsController, 'reviewOrApprove');
    });

    it('denies when none is held', async () => {
      await expectForbidden(companyActor(['jobs.read']), JobsController, 'reviewOrApprove');
    });

    it('only counts permissions usable on the session’s surface', async () => {
      await expectForbidden(fieldActor(['dashboard.read']), JobsController, 'dashboardOrCapture');
      await expectAllowed(fieldActor(['evidence.capture']), JobsController, 'dashboardOrCapture');
      await expectAllowed(companyActor(['dashboard.read']), JobsController, 'dashboardOrCapture');
    });
  });

  describe('restricted mode for suspended or expired companies (BRD p5)', () => {
    it.each(['suspended', 'expired'])('blocks jobs.assign with 403 COMPANY_RESTRICTED when the company is %s, while jobs.read still works', async (status) => {
      const actor = companyActor(['jobs.read', 'jobs.assign'], { companyStatus: status });
      const err = await expectForbidden(actor, JobsController, 'assign', 'COMPANY_RESTRICTED');
      expect(err.message).toBe(`Your company account is ${status}. New assignments, payments and exports are paused until it is renewed.`);
      await expectAllowed(actor, JobsController, 'list');
    });

    it.each([
      ['checkout', 'billing.checkout'],
      ['buyCredits', 'billing.credits'],
      ['generatePack', 'reports.generate'],
    ])('blocks %s (%s)', async (method, code) => {
      await expectForbidden(companyActor([code], { companyStatus: 'suspended' }), JobsController, method, 'COMPANY_RESTRICTED');
    });

    it('keeps field capture working so pending work can be recovered', async () => {
      await expectAllowed(fieldActor(['evidence.capture'], { companyStatus: 'suspended' }), JobsController, 'capture');
    });

    it('checks the permission first: a member without the grant gets a plain 403 FORBIDDEN', async () => {
      await expectForbidden(companyActor(['jobs.read'], { companyStatus: 'suspended' }), JobsController, 'assign', 'FORBIDDEN');
    });

    it('blocks @RequireAnyPermission() only when every usable alternative is blocked', async () => {
      const suspended = { companyStatus: 'suspended' };
      await expectForbidden(companyActor(['jobs.assign', 'billing.checkout'], suspended), JobsController, 'assignOrPay', 'COMPANY_RESTRICTED');
      await expectForbidden(companyActor(['jobs.assign'], suspended), JobsController, 'assignOrRead', 'COMPANY_RESTRICTED');
      await expectAllowed(companyActor(['jobs.assign', 'jobs.read'], suspended), JobsController, 'assignOrRead');
      await expectAllowed(companyActor(['jobs.read'], suspended), JobsController, 'assignOrRead');
    });

    it.each(['active', 'invited', undefined])('does not restrict a company whose status is %p', async (status) => {
      await expectAllowed(companyActor(['jobs.assign'], { companyStatus: status }), JobsController, 'assign');
    });
  });

  describe('controller-level declarations', () => {
    it('applies the controller’s declaration to handlers that declare nothing', async () => {
      await expectAllowed(companyActor(['jobs.read']), ProtectedController, 'inherited');
      await expectForbidden(companyActor([]), ProtectedController, 'inherited');
      const { guard } = setup();
      await expect(run(guard, httpContext(PublicController, 'open'))).resolves.toMatchObject({ allowed: true });
    });

    it('lets a handler’s own permission requirement override a controller-level @Public()', async () => {
      const { guard, resolve } = setup({ actor: platformActor(['platform.companies.read']) });
      const err = await denial(guard, httpContext(PublicController, 'companies'));
      expect(err.status).toBe(401);
      expect(resolve).not.toHaveBeenCalled();
      await expect(run(guard, httpContext(PublicController, 'companies', withBearer()))).resolves.toMatchObject({ allowed: true });
      await expectForbidden(companyActor(['jobs.read']), PublicController, 'companies');
    });

    it('requires a session for an @AuthenticatedOnly() handler in a @Public() controller', async () => {
      const { guard } = setup();
      const err = await denial(guard, httpContext(PublicController, 'me'));
      expect(err.code).toBe('UNAUTHENTICATED');
      await expect(run(guard, httpContext(PublicController, 'me', withBearer()))).resolves.toMatchObject({ allowed: true });
    });

    it('requires a signing token for a @SigningRoute() handler in a @Public() controller', async () => {
      const { guard } = setup();
      const err = await denial(guard, httpContext(PublicController, 'sign'));
      expect(err.code).toBe('SIGNING_TOKEN_INVALID');
    });

    it('lets a handler replace the controller’s permission requirement', async () => {
      const { guard } = setup();
      await expect(run(guard, httpContext(ProtectedController, 'open'))).resolves.toMatchObject({ allowed: true });
      await expectAllowed(companyActor(['jobs.assign']), ProtectedController, 'assign');
      await expectForbidden(companyActor(['jobs.read']), ProtectedController, 'assign');
      await expectAllowed(companyActor([]), ProtectedController, 'lookup');
    });

    it('does not let a controller-level @SigningRoute() open a handler that requires a permission', async () => {
      const { guard, signingResolve } = setup({ actor: companyActor(['signatures.request']) });
      const err = await denial(guard, httpContext(SigningController, 'resend', { params: { token: 'link-token' } }));
      expect(err.code).toBe('UNAUTHENTICATED');
      expect(signingResolve).not.toHaveBeenCalled();
      await expect(run(guard, httpContext(SigningController, 'resend', withBearer()))).resolves.toMatchObject({ allowed: true });
      await expect(run(guard, httpContext(SigningController, 'view', { params: { token: 'link-token' } }))).resolves.toMatchObject({ allowed: true });
    });
  });

  describe('with real JWT verification', () => {
    const SECRET = 'unit-test-access-secret-0123456789abcdef';
    const ISSUER = 'solara-api';
    const AUDIENCE = 'solara';
    const jwt = new JwtService({
      secret: SECRET,
      signOptions: { algorithm: 'HS256', issuer: ISSUER, audience: AUDIENCE },
      verifyOptions: { algorithms: ['HS256'], issuer: ISSUER, audience: AUDIENCE },
    });
    const nowSeconds = () => Math.floor(Date.now() / 1000);

    it('accepts a freshly issued access token and hands its claims to the actor resolver', async () => {
      const token = await jwt.signAsync({ ...CLAIMS }, { expiresIn: 900 });
      const { guard, resolve } = setup({ jwt, actor: companyActor(['jobs.read']) });
      await expect(run(guard, httpContext(JobsController, 'list', withBearer(token)))).resolves.toMatchObject({ allowed: true });
      expect(resolve).toHaveBeenCalledWith(expect.objectContaining(CLAIMS));
    });

    it('rejects an expired access token with TOKEN_EXPIRED', async () => {
      const token = await jwt.signAsync({ ...CLAIMS, exp: nowSeconds() - 60 });
      const { guard, resolve } = setup({ jwt });
      const err = await denial(guard, httpContext(JobsController, 'list', withBearer(token)));
      expect(err.code).toBe('TOKEN_EXPIRED');
      expect(resolve).not.toHaveBeenCalled();
    });

    it('rejects a token signed with another secret or for another audience', async () => {
      const forged = await new JwtService({ secret: 'some-other-secret-0123456789abcdefghij' }).signAsync(
        { ...CLAIMS },
        { algorithm: 'HS256', issuer: ISSUER, audience: AUDIENCE, expiresIn: 900 },
      );
      const wrongAudience = await jwt.signAsync({ ...CLAIMS }, { audience: 'another-app', expiresIn: 900 });
      const { guard, resolve } = setup({ jwt });
      expect((await denial(guard, httpContext(JobsController, 'list', withBearer(forged)))).code).toBe('TOKEN_EXPIRED');
      expect((await denial(guard, httpContext(JobsController, 'list', withBearer(wrongAudience)))).code).toBe('TOKEN_EXPIRED');
      expect((await denial(guard, httpContext(JobsController, 'list', withBearer('not.a.jwt')))).code).toBe('TOKEN_EXPIRED');
      expect(resolve).not.toHaveBeenCalled();
    });

    it('rejects a correctly signed token of another type', async () => {
      const refreshLike = await jwt.signAsync({ ...CLAIMS, typ: 'refresh' }, { expiresIn: 900 });
      const { guard, resolve } = setup({ jwt });
      const err = await denial(guard, httpContext(JobsController, 'list', withBearer(refreshLike)));
      expect(err.code).toBe('UNAUTHENTICATED');
      expect(resolve).not.toHaveBeenCalled();
    });
  });
});
