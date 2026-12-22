import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { JobRunnerService } from '../../core/jobs/job-runner.service';
import { WebsiteService } from './website.service';

export const WEBSITE_HOUSEKEEPING_JOB = 'website.housekeeping';

/** Daily: removes personal details of sign-ups that were never confirmed. */
@Injectable()
export class WebsiteHousekeepingJob {
  constructor(
    private readonly jobs: JobRunnerService,
    private readonly website: WebsiteService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_3AM, { name: WEBSITE_HOUSEKEEPING_JOB })
  async run(): Promise<void> {
    await this.jobs.run(WEBSITE_HOUSEKEEPING_JOB, async () => ({ signups: await this.website.purgeAbandonedSignups() }));
  }
}
