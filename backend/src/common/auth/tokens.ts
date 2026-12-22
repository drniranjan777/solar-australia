import type { Actor, Surface } from '../context/request-context';

/** Claims carried by the short-lived access JWT. Authorisation data is re-read from the database per request. */
export interface AccessTokenClaims {
  /** user id */
  sub: string;
  /** session id */
  sid: string;
  /** surface */
  srf: Surface;
  /** company id (company and field sessions) */
  cid?: string;
  /** membership id (company and field sessions) */
  mid?: string;
  /** device id (field sessions) */
  did?: string;
  typ: 'access';
}

/** Resolves a verified access token into an Actor, or null when the session is revoked/expired or the member is inactive. */
export interface ActorResolver {
  resolve(claims: AccessTokenClaims): Promise<Actor | null>;
}

export const ACTOR_RESOLVER = Symbol('ACTOR_RESOLVER');

/** Validates a customer signing token and returns its principal, or throws. Implemented by the signatures module. */
export interface SigningTokenResolver {
  resolve(rawToken: string): Promise<import('../context/request-context').SigningPrincipal>;
}

export const SIGNING_TOKEN_RESOLVER = Symbol('SIGNING_TOKEN_RESOLVER');

/** Why a verified access token no longer maps to an active actor. */
export type InactiveSessionReason = 'expired' | 'revoked' | 'device_revoked';

/**
 * Optional: explains a failed resolution so the guard answers SESSION_EXPIRED (idle or absolute expiry),
 * DEVICE_REVOKED (field device signed out) or SESSION_REVOKED. Provided by the auth module.
 */
export interface SessionStateProbe {
  explain(claims: AccessTokenClaims): Promise<InactiveSessionReason>;
}

export const SESSION_STATE_PROBE = Symbol('SESSION_STATE_PROBE');
