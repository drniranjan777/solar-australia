import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { ThrottlerException } from '@nestjs/throttler';
import { RequestContext } from '../context/request-context';
import { AppError, ErrorBody, ValidationFailedError } from './app-errors';

/** Renders every error as ErrorBody and logs unexpected failures without leaking internals. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const requestId = RequestContext.requestId();
    const body = this.toBody(exception);
    body.requestId = requestId;

    if (body.statusCode >= 500) {
      const err = exception instanceof Error ? exception : new Error(String(exception));
      this.logger.error({ requestId, err: { message: err.message, stack: err.stack } }, 'Unhandled error');
    }
    if (requestId) res.setHeader('x-request-id', requestId);
    res.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown): ErrorBody {
    if (exception instanceof ValidationFailedError) {
      return { statusCode: exception.status, code: exception.code, message: exception.message, fieldErrors: exception.fieldErrors };
    }
    if (exception instanceof AppError) {
      const body: ErrorBody = { statusCode: exception.status, code: exception.code, message: exception.message };
      if (exception.details && Object.keys(exception.details).length) body.details = exception.details;
      const retry = (exception.details as { retryReference?: string } | undefined)?.retryReference;
      if (retry) body.retryReference = retry;
      return body;
    }
    if (exception instanceof ThrottlerException) {
      return { statusCode: HttpStatus.TOO_MANY_REQUESTS, code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Please wait and try again.' };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const message =
        typeof response === 'string'
          ? response
          : Array.isArray((response as { message?: unknown }).message)
            ? ((response as { message: string[] }).message).join('; ')
            : String((response as { message?: unknown }).message ?? exception.message);
      return { statusCode: status, code: HttpStatus[status] ?? 'HTTP_ERROR', message };
    }
    // Map common PostgreSQL constraint errors to safe client responses.
    const pg = exception as { code?: string; constraint?: string; message?: string; cause?: { code?: string; constraint?: string; message?: string } };
    const pgCode = pg?.cause?.code ?? pg?.code;
    const pgMessage = pg?.cause?.message ?? pg?.message ?? '';
    if (pgCode === '23505') {
      return { statusCode: HttpStatus.CONFLICT, code: 'DUPLICATE', message: 'A matching record already exists.', details: { constraint: pg.cause?.constraint ?? pg.constraint } };
    }
    if (pgCode === '23503') {
      return { statusCode: HttpStatus.CONFLICT, code: 'REFERENCE_CONFLICT', message: 'This record is referenced by other records.' };
    }
    if (pgCode === '23514') {
      return { statusCode: HttpStatus.UNPROCESSABLE_ENTITY, code: 'CONSTRAINT_VIOLATION', message: 'The change breaks a data rule.', details: { constraint: pg.cause?.constraint ?? pg.constraint } };
    }
    if (pgCode === '23P01') {
      // Exclusion/overlap rules raised by our triggers (plan and STC rule effective periods).
      return { statusCode: HttpStatus.CONFLICT, code: 'OVERLAP', message: pgMessage || 'The effective period overlaps another published version.' };
    }
    if (pgCode === 'P0001') {
      // Integrity triggers (append-only history, immutable evidence and published versions). Messages are ours.
      return { statusCode: HttpStatus.CONFLICT, code: 'IMMUTABLE', message: pgMessage || 'This record can no longer be changed.' };
    }
    if (pgCode === '40001' || pgCode === '40P01') {
      return { statusCode: HttpStatus.CONFLICT, code: 'RETRY', message: 'Another change happened at the same time. Please try again.' };
    }
    if (pgCode === '42501') {
      // Row-level security denied the statement: treat as not found to avoid disclosure.
      return { statusCode: HttpStatus.NOT_FOUND, code: 'NOT_FOUND', message: 'Record was not found.' };
    }
    return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' };
  }
}
