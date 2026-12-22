import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { JobRunnerService } from '../../core/jobs/job-runner.service';
import { PlansService } from './plans.service';

export const PLAN_ACTIVATION_JOB = 'plans.activate_due_versions';

/**
 * Activates scheduled plan versions whose effective date has arrived in the platform time zone and
 * archives the versions they replace (S06 "A scheduler job at 00:00 platform time"). Runs every hour
 * so a missed run catches up; each activation is idempotent. Recorded in job_runs. Runs where scheduled
 * jobs run (the worker, or the API with WORKERS_IN_PROCESS=true).
 */
@Injectable()
export class PlanActivationJob {
  constructor(
    private readonly jobs: JobRunnerService,
    private readonly plans: PlansService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: PLAN_ACTIVATION_JOB })
  async run(): Promise<void> {
    await this.jobs.run(PLAN_ACTIVATION_JOB, async () => ({ ...(await this.plans.activateDue()) }));
  }
}
