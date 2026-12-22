import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { JobRunnerService } from '../../core/jobs/job-runner.service';
import { ReconciliationService } from './reconciliation.service';

export const PAYMENTS_RECONCILIATION_JOB = 'payments.daily_reconciliation';

/**
 * Daily provider reconciliation (BRD p12). Checks hourly; once billing.reconciliationRunTime (default
 * 02:00, platform time zone) has passed it reconciles yesterday for each configured gateway. A run per
 * provider, environment and day is unique, so repeated ticks and several instances do no extra work.
 */
@Injectable()
export class PaymentsReconciliationJob {
  constructor(
    private readonly jobs: JobRunnerService,
    private readonly reconciliation: ReconciliationService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: PAYMENTS_RECONCILIATION_JOB })
  async run(): Promise<void> {
    await this.jobs.run(PAYMENTS_RECONCILIATION_JOB, async () => {
      const results = await this.reconciliation.runDue();
      return {
        runs: results.filter((r) => r.status !== 'skipped').length,
        differences: results.reduce((s, r) => s + r.differenceCount, 0),
        failed: results.filter((r) => r.status === 'failed').length,
      };
    });
  }
}
