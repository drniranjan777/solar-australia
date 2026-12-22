import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { sql } from 'drizzle-orm';
import { JobRunnerService } from '../../core/jobs/job-runner.service';
import { DbService } from '../../database/db.service';
import { affectedRows } from '../../database/rows';
import { SessionService } from './session.service';

export const AUTH_HOUSEKEEPING_JOB = 'auth.housekeeping';

/**
 * Hourly: removes the refresh-token rotation history of ended sessions and throttle counters that have
 * been idle for a day and are not locked (auth_throttles). Recorded in job_runs.
 */
@Injectable()
export class AuthHousekeepingJob {
  constructor(
    private readonly jobs: JobRunnerService,
    private readonly db: DbService,
    private readonly sessions: SessionService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: AUTH_HOUSEKEEPING_JOB })
  async run(): Promise<void> {
    await this.jobs.run(AUTH_HOUSEKEEPING_JOB, () => this.purge());
  }

  async purge(now = new Date()): Promise<{ rotations: number; throttles: number }> {
    const rotations = await this.sessions.purgeRotations(now);
    const idleBefore = new Date(now.getTime() - 86_400_000);
    const throttles = await this.db.systemTx(async (tx) =>
      affectedRows(
        await tx.execute(sql`delete from auth_throttles where last_attempt_at < ${idleBefore} and (locked_until is null or locked_until < ${now})`),
      ),
    );
    return { rotations, throttles };
  }
}
