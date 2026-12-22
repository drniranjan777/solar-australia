import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Actor, RequestContext, SigningPrincipal } from '../context/request-context';

export const IS_PUBLIC = 'auth:isPublic';
export const REQUIRED_PERMISSIONS = 'auth:permissions';
export const ANY_PERMISSION = 'auth:anyPermission';
export const SIGNING_ROUTE = 'auth:signingRoute';
export const AUTHENTICATED_ONLY = 'auth:authenticatedOnly';

/** Route needs no authentication (login, invitation acceptance, webhooks, health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * Route requires ALL listed permission codes. Platform codes ("platform.*")
 * require a platform session; company codes require a company or field session
 * of an active member holding the grant. Scope ("assigned") is enforced by the
 * service using {@link scopeOf}.
 */
export const RequirePermissions = (...codes: string[]) => SetMetadata(REQUIRED_PERMISSIONS, codes);

/** Route requires at least ONE of the listed permission codes. */
export const RequireAnyPermission = (...codes: string[]) => SetMetadata(ANY_PERMISSION, codes);

/** Route is available to any authenticated session (e.g. /me, notifications). */
export const AuthenticatedOnly = () => SetMetadata(AUTHENTICATED_ONLY, true);

/** Route authenticates with a customer signing token instead of a user session. */
export const SigningRoute = () => SetMetadata(SIGNING_ROUTE, true);

/** Injects the authenticated actor. */
export const CurrentActor = createParamDecorator((_data: unknown, _ctx: ExecutionContext): Actor => RequestContext.requireActor());

/** Injects the restricted signing principal on @SigningRoute() handlers. */
export const CurrentSigning = createParamDecorator((_data: unknown, _ctx: ExecutionContext): SigningPrincipal => {
  const signing = RequestContext.current()?.signing;
  if (!signing) throw new Error('No signing principal on this request');
  return signing;
});

/** True when the actor holds the permission (any scope). */
export function can(actor: Actor | undefined, code: string): boolean {
  return !!actor && actor.permissions.has(code);
}

/** Widest scope the actor holds for a permission, or undefined when not granted. */
export function scopeOf(actor: Actor | undefined, code: string): 'company' | 'assigned' | undefined {
  return actor?.permissions.get(code);
}
