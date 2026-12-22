import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { catchError, from, mergeMap, Observable, of } from 'rxjs';
import { RequestContext } from '../../common/context/request-context';
import { ValidationFailedError } from '../../common/errors/app-errors';
import { IdempotencyPrincipal, IdempotencyService, requestFingerprint, toStoredBody } from './idempotency.service';
import { IDEMPOTENCY_HEADER, IDEMPOTENT, IDEMPOTENT_REPLAY_HEADER, IdempotentOptions } from './idempotency.constants';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Actor scope of the current request: user + tenant (or platform), or the customer signing token. */
export function currentPrincipal(): IdempotencyPrincipal | null {
  const ctx = RequestContext.current();
  const actor = ctx?.actor;
  if (actor) {
    return {
      scope: actor.companyId ? `user:${actor.userId}:company:${actor.companyId}` : `user:${actor.userId}:platform`,
      companyId: actor.companyId ?? null,
      userId: actor.userId,
      signingTokenId: null,
    };
  }
  if (ctx?.signing) {
    return { scope: `signing:${ctx.signing.tokenId}`, companyId: ctx.signing.companyId, userId: null, signingTokenId: ctx.signing.tokenId };
  }
  return null;
}

/**
 * Applies Idempotency-Key semantics to handlers marked with @Idempotent(). The reservation commits
 * before the handler runs; the response is stored after it succeeds; a failure releases the key.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly keys: IdempotencyService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const options = this.reflector.get<IdempotentOptions | undefined>(IDEMPOTENT, context.getHandler()) ?? {};
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();

    const raw = req.headers[IDEMPOTENCY_HEADER];
    const key = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    if (!key) {
      if (options.required) {
        throw new ValidationFailedError({ 'Idempotency-Key': ['Send an Idempotency-Key header (a UUID) with this request.'] }, 'This request needs an Idempotency-Key header.');
      }
      return next.handle();
    }
    if (!UUID.test(key)) {
      throw new ValidationFailedError({ 'Idempotency-Key': ['The Idempotency-Key header must be a UUID.'] }, 'The Idempotency-Key header must be a UUID.');
    }
    const principal = currentPrincipal();
    // Public routes have no actor to scope the key to; they run without idempotency.
    if (!principal) return next.handle();

    const method = req.method.toUpperCase();
    const path = req.originalUrl || req.url;
    const status = this.reflector.get<number | undefined>(HTTP_CODE_METADATA, context.getHandler()) ?? (method === 'POST' ? 201 : 200);

    return from(this.keys.begin({ principal, key: key.toLowerCase(), method, path, requestHash: requestFingerprint(method, path, req.body) })).pipe(
      mergeMap((outcome) => {
        if (outcome.kind === 'replay') {
          res.setHeader(IDEMPOTENT_REPLAY_HEADER, 'true');
          res.status(outcome.status);
          return of(outcome.body === null && outcome.status === 204 ? undefined : outcome.body);
        }
        return next.handle().pipe(
          mergeMap(async (body: unknown) => {
            await this.keys.complete(outcome.id, status, toStoredBody(body));
            return body;
          }),
          catchError(async (err: unknown) => {
            await this.keys.release(outcome.id).catch(() => undefined);
            throw err;
          }),
        );
      }),
    );
  }
}
