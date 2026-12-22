import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { JobRunnerService } from '../jobs/job-runner.service';
import { IdempotencyService } from './idempotency.service';

export const IDEMPOTENCY_PURGE_JOB = 'idempotency.purge';

/**
 * Hourly purge of Idempotency-Key records older than 24 hours. Runs where scheduled jobs run (the
 * worker, or the API with WORKERS_IN_PROCESS=true) and is recorded in job_runs.
 */
@Injectable()
export class IdempotencyPurgeJob {
  constructor(
    private readonly jobs: JobRunnerService,
    private readonly keys: IdempotencyService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: IDEMPOTENCY_PURGE_JOB })
  async run(): Promise<void> {
    await this.jobs.run(IDEMPOTENCY_PURGE_JOB, async () => ({ purged: await this.keys.purgeExpired() }));
  }
}
