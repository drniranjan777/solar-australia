import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthGuard } from '../common/auth/auth.guard';
import { ACTOR_RESOLVER, SIGNING_TOKEN_RESOLVER } from '../common/auth/tokens';
import { AllExceptionsFilter } from '../common/errors/all-exceptions.filter';
import { createValidationPipe } from '../common/errors/validation';
import { config } from '../config/env';
import { DbService } from '../database/db.service';
import { HealthController } from '../health/health.controller';
import { AntivirusService } from './antivirus/antivirus.service';
import { AuditService } from './audit/audit.service';
import { IdempotencyPurgeJob } from './idempotency/idempotency-purge.job';
import { IdempotencyInterceptor } from './idempotency/idempotency.interceptor';
import { IdempotencyService } from './idempotency/idempotency.service';
import { AccessTokenService } from './auth/access-token.service';
import { ActorResolverService } from './auth/actor-resolver.service';
import { SigningTokenResolverService } from './auth/signing-token-resolver.service';
import { JobRunnerService } from './jobs/job-runner.service';
import { NotifierService } from './notifications/notifier.service';
import { OutboxPurgeJob } from './outbox/outbox-purge.job';
import { OutboxProcessor } from './outbox/outbox.processor';
import { OutboxService } from './outbox/outbox.service';
import { PdfService } from './pdf/pdf.service';
import { ReferenceService } from './references/reference.service';
import { FilesController } from './storage/files.controller';
import { StorageService } from './storage/storage.service';

export const JWT_ISSUER = 'solara-api';
export const JWT_AUDIENCE = 'solara';

/**
 * Cross-cutting infrastructure shared by every feature module: database,
 * audit trail, outbox, notifications, storage, references, token issuing and
 * the global guard/filter/pipe. Feature modules inject these directly.
 */
@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      global: true,
      useFactory: () => ({
        secret: config().JWT_ACCESS_SECRET,
        signOptions: { algorithm: 'HS256', issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
        verifyOptions: { algorithms: ['HS256'], issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
      }),
    }),
    ThrottlerModule.forRootAsync({
      useFactory: () => ({
        throttlers: [{ name: 'default', ttl: config().THROTTLE_TTL_SECONDS * 1000, limit: config().THROTTLE_LIMIT }],
      }),
    }),
  ],
  controllers: [HealthController, FilesController],
  providers: [
    AntivirusService,
    DbService,
    AuditService,
    OutboxService,
    OutboxProcessor,
    NotifierService,
    StorageService,
    PdfService,
    ReferenceService,
    JobRunnerService,
    IdempotencyService,
    IdempotencyInterceptor,
    IdempotencyPurgeJob,
    OutboxPurgeJob,
    AccessTokenService,
    ActorResolverService,
    SigningTokenResolverService,
    { provide: ACTOR_RESOLVER, useExisting: ActorResolverService },
    { provide: SIGNING_TOKEN_RESOLVER, useExisting: SigningTokenResolverService },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_PIPE, useFactory: createValidationPipe },
  ],
  exports: [
    AntivirusService,
    DbService,
    AuditService,
    OutboxService,
    OutboxProcessor,
    NotifierService,
    StorageService,
    PdfService,
    ReferenceService,
    JobRunnerService,
    IdempotencyService,
    IdempotencyInterceptor,
    AccessTokenService,
    ACTOR_RESOLVER,
    SIGNING_TOKEN_RESOLVER,
  ],
})
export class CoreModule {}
