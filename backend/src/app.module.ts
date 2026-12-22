import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { RequestContextMiddleware } from './common/context/request-context.middleware';
import { config } from './config/env';
import { CoreModule } from './core/core.module';
import { FEATURE_MODULES } from './modules';

function runsScheduledJobs(): boolean {
  const cfg = config();
  return cfg.WORKERS_IN_PROCESS && !cfg.OPENAPI_EXPORT && cfg.NODE_ENV !== 'test';
}

/**
 * Root module. Scheduled jobs (expiry sweeps, reconciliation) only run where
 * background work is enabled: in the API process when WORKERS_IN_PROCESS=true,
 * otherwise in the dedicated worker process (dist/worker.js).
 */
@Module({
  imports: [CoreModule, ...(runsScheduledJobs() ? [ScheduleModule.forRoot()] : []), ...FEATURE_MODULES],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('{*splat}');
  }
}
