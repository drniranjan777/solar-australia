import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { ACTOR_RESOLVER, AccessTokenClaims, ActorResolver } from '../../common/auth/tokens';
import { Actor, RequestContext } from '../../common/context/request-context';
import { UnauthenticatedError } from '../../common/errors/app-errors';
import { AuthErrors } from './auth.errors';
import { SessionService } from './session.service';

/**
 * Authenticates a bearer token on routes that also accept a link token instead of a session
 * (POST /auth/mfa/enrolments with `enrolmentToken`). Same checks and error codes as the global guard.
 */
@Injectable()
export class OptionalActorService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(ACTOR_RESOLVER) private readonly actors: ActorResolver,
    private readonly sessions: SessionService,
  ) {}

  async fromRequest(req: Request): Promise<Actor | null> {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return null;
    let claims: AccessTokenClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessTokenClaims>(header.slice(7).trim());
    } catch {
      throw new UnauthenticatedError('Your session has expired. Please sign in again.', 'TOKEN_EXPIRED');
    }
    if (claims.typ !== 'access') throw new UnauthenticatedError();
    const actor = await this.actors.resolve(claims);
    if (!actor) {
      const reason = await this.sessions.explain(claims);
      throw reason === 'expired' ? AuthErrors.sessionExpired() : reason === 'device_revoked' ? AuthErrors.deviceRevoked() : AuthErrors.sessionRevoked();
    }
    RequestContext.setActor(actor);
    return actor;
  }
}
