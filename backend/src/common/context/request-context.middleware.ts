import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { RequestContext } from './request-context';

const REQUEST_ID = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * Opens the per-request context (request id, client IP, user agent) that the
 * guard, services, audit trail and error responses read. Applied as Nest
 * middleware so it runs after body parsing and the async context is preserved
 * through the whole handler chain.
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.headers['x-request-id'];
    const requestId = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('x-request-id', requestId);
    const userAgent = req.headers['user-agent'];
    RequestContext.run({ requestId, ip: req.ip, userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 512) : undefined }, () => next());
  }
}
