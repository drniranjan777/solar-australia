import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

/** Where an authenticated session was established. */
export type Surface = 'platform' | 'company' | 'field';

/** Scope attached to a granted permission (BRD p4: actions by module, access and scope). */
export type PermissionScope = 'company' | 'assigned';

/**
 * The authenticated principal for the current request. Tenant identity is
 * always resolved from the session, never from request parameters (BRD p15).
 */
export interface Actor {
  userId: string;
  sessionId: string;
  surface: Surface;
  /** Null for app-only members invited by mobile number (BRD p4, C25). */
  email: string | null;
  name: string;
  /** Present for company and field sessions. */
  companyId?: string;
  membershipId?: string;
  /** Tenant lifecycle status; "suspended" puts the tenant in restricted mode (BRD p5). */
  companyStatus?: string;
  companyTimezone?: string;
  /** Effective permission codes with their widest granted scope. */
  permissions: Map<string, PermissionScope>;
  /** Platform role code for platform sessions (e.g. platform_owner). */
  platformRole?: string;
  /** Set when a platform user acts inside a tenant through an approved support grant. */
  supportGrantId?: string;
  deviceId?: string;
}

/** A restricted customer signing session (BRD p13: separate restricted session). */
export interface SigningPrincipal {
  signatureRequestId: string;
  tokenId: string;
  companyId: string;
  jobId: string;
}

export interface RequestContextStore {
  requestId: string;
  ip?: string;
  userAgent?: string;
  actor?: Actor;
  signing?: SigningPrincipal;
}

const storage = new AsyncLocalStorage<RequestContextStore>();

export const RequestContext = {
  run<T>(store: Partial<RequestContextStore>, fn: () => T): T {
    return storage.run({ requestId: store.requestId ?? randomUUID(), ...store }, fn);
  },

  /** Current store, or undefined outside a request (e.g. during start-up). */
  current(): RequestContextStore | undefined {
    return storage.getStore();
  },

  requestId(): string | undefined {
    return storage.getStore()?.requestId;
  },

  actor(): Actor | undefined {
    return storage.getStore()?.actor;
  },

  /** The authenticated actor; throws when called on an unauthenticated path. */
  requireActor(): Actor {
    const actor = storage.getStore()?.actor;
    if (!actor) throw new Error('RequestContext.requireActor() called without an authenticated actor');
    return actor;
  },

  /** Tenant id of the authenticated company/field session; throws for platform sessions. */
  requireCompanyId(): string {
    const companyId = storage.getStore()?.actor?.companyId ?? storage.getStore()?.signing?.companyId;
    if (!companyId) throw new Error('RequestContext.requireCompanyId() called without a tenant session');
    return companyId;
  },

  setActor(actor: Actor): void {
    const store = storage.getStore();
    if (!store) throw new Error('No request context store is active');
    store.actor = actor;
  },

  setSigning(principal: SigningPrincipal): void {
    const store = storage.getStore();
    if (!store) throw new Error('No request context store is active');
    store.signing = principal;
  },
};
