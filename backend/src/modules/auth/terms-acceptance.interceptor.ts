import { CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Observable } from 'rxjs';
import { RequestContext } from '../../common/context/request-context';
import { TERMS_ENFORCED_SURFACES, TermsAcceptanceService, termsRequiredError } from './terms-acceptance.service';

export const TERMS_EXEMPT = 'auth:terms-exempt';

/**
 * Marks a controller or handler as reachable while the session still has to accept the terms: sign-in,
 * session, account security, invitations and the terms endpoints themselves (docs/contracts/auth.md).
 */
export const TermsExempt = () => SetMetadata(TERMS_EXEMPT, true);

/** How long a "nothing to accept" answer is reused for a session. */
const CLEAR_TTL_MS = 60_000;
const MAX_CACHED_SESSIONS = 10_000;

/**
 * Blocks authenticated web sessions that have not accepted the current published terms of use
 * (BRD p2-52): every non-exempt route answers 403 TERMS_ACCEPTANCE_REQUIRED with the documents to
 * accept. Only terms effective when the session started apply, so a new version takes effect at the
 * next sign-in and never interrupts work in progress. Field sessions are not blocked until Phase 4.
 * Runs after the global guards, so the actor is resolved.
 */
@Injectable()
export class TermsAcceptanceInterceptor implements NestInterceptor {
  private readonly clear = new Map<string, number>();

  constructor(
    private readonly reflector: Reflector,
    private readonly terms: TermsAcceptanceService,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http') return next.handle();
    const actor = RequestContext.actor();
    if (!actor || !TERMS_ENFORCED_SURFACES.has(actor.surface)) return next.handle();
    if (this.reflector.getAllAndOverride<boolean>(TERMS_EXEMPT, [context.getHandler(), context.getClass()])) return next.handle();
    const cachedAt = this.clear.get(actor.sessionId);
    if (cachedAt && Date.now() - cachedAt < CLEAR_TTL_MS) return next.handle();
    const blocking = await this.terms.blockingForSession(actor);
    if (blocking.length) {
      this.clear.delete(actor.sessionId);
      throw termsRequiredError(blocking);
    }
    if (this.clear.size >= MAX_CACHED_SESSIONS) this.clear.clear();
    this.clear.set(actor.sessionId, Date.now());
    return next.handle();
  }

  /** Forget a session's cached answer (after it accepts or signs out). */
  forget(sessionId: string): void {
    this.clear.delete(sessionId);
  }
}
