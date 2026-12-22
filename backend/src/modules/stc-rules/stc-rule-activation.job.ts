import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { JobRunnerService } from '../../core/jobs/job-runner.service';
import { StcRulesService } from './stc-rules.service';

export const STC_RULE_ACTIVATION_JOB = 'stc-rules.activate-scheduled';

/**
 * Every 10 minutes: scheduled rule versions whose effective date (platform time zone) has arrived
 * become active and the predecessors they closed become superseded (S07 lifecycle). Recorded in job_runs.
 */
@Injectable()
export class StcRuleActivationJob {
  constructor(
    private readonly jobs: JobRunnerService,
    private readonly rules: StcRulesService,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES, { name: STC_RULE_ACTIVATION_JOB })
  async run(): Promise<void> {
    await this.jobs.run(STC_RULE_ACTIVATION_JOB, () => this.rules.activateDue());
  }
}
