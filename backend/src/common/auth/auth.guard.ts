import { CanActivate, ExecutionContext, Inject, Injectable, Optional } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { RequestContext } from '../context/request-context';
import { ForbiddenError, UnauthenticatedError } from '../errors/app-errors';
import { ANY_PERMISSION, AUTHENTICATED_ONLY, IS_PUBLIC, REQUIRED_PERMISSIONS, SIGNING_ROUTE } from './decorators';
import { isPlatformPermission, PERMISSION_INDEX, RESTRICTED_COMPANY_STATUSES, RESTRICTED_MODE_BLOCKED } from './permissions';
import {
  ACTOR_RESOLVER,
  AccessTokenClaims,
  ActorResolver,
  SESSION_STATE_PROBE,
  SessionStateProbe,
  SIGNING_TOKEN_RESOLVER,
  SigningTokenResolver,
} from './tokens';

/** Route declarations. A handler that has any of them is judged on its own declaration, not its controller's. */
const ROUTE_DECLARATIONS = [IS_PUBLIC, SIGNING_ROUTE, REQUIRED_PERMISSIONS, ANY_PERMISSION, AUTHENTICATED_ONLY];

/**
 * Global guard. Every route is authenticated and permission-checked unless
 * explicitly marked @Public(). Routes with no permission metadata and no
 * @AuthenticatedOnly() are rejected, so a forgotten decorator fails closed.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @Inject(ACTOR_RESOLVER) private readonly actors: ActorResolver,
    @Optional() @Inject(SIGNING_TOKEN_RESOLVER) private readonly signing?: SigningTokenResolver,
    @Optional() @Inject(SESSION_STATE_PROBE) private readonly sessionState?: SessionStateProbe,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    // A handler's own declaration replaces its controller's, so a controller-level @Public() or
    // @SigningRoute() can never open a handler that declares a requirement of its own.
    const handler = context.getHandler();
    const targets = ROUTE_DECLARATIONS.some((key) => this.reflector.get(key, handler) !== undefined) ? [handler] : [context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<Request>();

    if (this.reflector.getAllAndOverride<boolean>(SIGNING_ROUTE, targets)) {
      if (!this.signing) throw new UnauthenticatedError('Signing is not available.');
      const raw = (req.params?.token as string | undefined) ?? (req.headers['x-signing-token'] as string | undefined);
      if (!raw) throw new UnauthenticatedError('This signing link is not valid.', 'SIGNING_TOKEN_INVALID');
      RequestContext.setSigning(await this.signing.resolve(raw));
      return true;
    }

    const token = this.extractBearer(req);
    if (!token) throw new UnauthenticatedError();
    let claims: AccessTokenClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessTokenClaims>(token);
    } catch {
      throw new UnauthenticatedError('Your session has expired. Please sign in again.', 'TOKEN_EXPIRED');
    }
    if (claims.typ !== 'access') throw new UnauthenticatedError();
    const actor = await this.actors.resolve(claims);
    if (!actor) throw await this.inactiveSessionError(claims);
    RequestContext.setActor(actor);

    const all = this.reflector.getAllAndOverride<string[] | undefined>(REQUIRED_PERMISSIONS, targets);
    const any = this.reflector.getAllAndOverride<string[] | undefined>(ANY_PERMISSION, targets);
    const authenticatedOnly = this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_ONLY, targets);

    if (!all?.length && !any?.length) {
      if (authenticatedOnly) return true;
      throw new ForbiddenError('This action is not available.', 'ROUTE_NOT_AUTHORISED');
    }

    const check = (code: string): boolean => {
      const def = PERMISSION_INDEX.get(code);
      if (!def) return false;
      if (isPlatformPermission(code)) return actor.surface === 'platform' && actor.permissions.has(code);
      if (actor.surface === 'platform' || !actor.companyId) return false;
      if (def.surface === 'web' && actor.surface !== 'company') return false;
      if (def.surface === 'app' && actor.surface !== 'field') return false;
      return actor.permissions.has(code);
    };

    if (all?.length && !all.every(check)) throw new ForbiddenError();
    if (any?.length && !any.some(check)) throw new ForbiddenError();

    if (actor.companyStatus && RESTRICTED_COMPANY_STATUSES.has(actor.companyStatus)) {
      const blockedByAll = !!all?.some((code) => RESTRICTED_MODE_BLOCKED.has(code));
      const usableAny = any?.filter(check) ?? [];
      const blockedByAny = usableAny.length > 0 && usableAny.every((code) => RESTRICTED_MODE_BLOCKED.has(code));
      if (blockedByAll || blockedByAny) {
        throw new ForbiddenError(
          `Your company account is ${actor.companyStatus}. New assignments, payments and exports are paused until it is renewed.`,
          'COMPANY_RESTRICTED',
        );
      }
    }
    return true;
  }

  /** SESSION_EXPIRED, DEVICE_REVOKED or SESSION_REVOKED (the default when no probe is installed). */
  private async inactiveSessionError(claims: AccessTokenClaims): Promise<UnauthenticatedError> {
    let reason: Awaited<ReturnType<SessionStateProbe['explain']>> = 'revoked';
    if (this.sessionState) {
      try {
        reason = await this.sessionState.explain(claims);
      } catch {
        reason = 'revoked';
      }
    }
    if (reason === 'expired') return new UnauthenticatedError('Your session has expired. Please sign in again.', 'SESSION_EXPIRED');
    if (reason === 'device_revoked') return new UnauthenticatedError('This device has been signed out by your administrator.', 'DEVICE_REVOKED');
    return new UnauthenticatedError('Your session is no longer active. Please sign in again.', 'SESSION_REVOKED');
  }

  private extractBearer(req: Request): string | undefined {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) return header.slice(7).trim();
    return undefined;
  }
}
