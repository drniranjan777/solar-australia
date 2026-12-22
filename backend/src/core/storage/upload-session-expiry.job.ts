import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DbService } from '../../database/db.service';
import { JobRunnerService } from '../jobs/job-runner.service';
import { UploadSessionsService } from './upload-sessions.service';

export const UPLOAD_SESSION_EXPIRY_JOB = 'uploads.expire_sessions';

const BATCH = 100;

/**
 * Hourly expiry of upload sessions past uploads.sessionTtlHours, across tenants: their parts are removed
 * from storage, and the device starts again under the same client id. Runs where scheduled jobs run (the
 * worker, or the API with WORKERS_IN_PROCESS=true) and is recorded in job_runs.
 */
@Injectable()
export class UploadSessionExpiryJob {
  constructor(
    private readonly jobs: JobRunnerService,
    private readonly db: DbService,
    private readonly uploads: UploadSessionsService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: UPLOAD_SESSION_EXPIRY_JOB })
  async run(): Promise<void> {
    await this.jobs.run(UPLOAD_SESSION_EXPIRY_JOB, async () => ({ expired: await this.expire() }));
  }

  /** One transaction per batch, so rows are not locked for the whole sweep. */
  async expire(now = new Date(), batch = BATCH): Promise<number> {
    let total = 0;
    for (;;) {
      const closed = await this.db.systemTx((tx) => this.uploads.expireStale(tx, now, batch));
      total += closed;
      if (closed < batch) return total;
    }
  }
}
