import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { JobRunnerService } from '../../core/jobs/job-runner.service';
import { ChecklistsService } from './checklists.service';

export const CHECKLIST_PUBLICATION_JOB = 'checklists.publish_scheduled';

/**
 * Scheduled checklist publication (super-admin-2 "Background workers": template publication at 00:00
 * platform time). Runs every five minutes so a version scheduled for a date takes effect shortly after
 * midnight in the platform time zone; TemplateService already uses a due scheduled version for new
 * assignments, so the short lag never changes which version a job gets. Recorded in job_runs.
 */
@Injectable()
export class ChecklistPublicationJob {
  constructor(
    private readonly jobs: JobRunnerService,
    private readonly checklists: ChecklistsService,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES, { name: CHECKLIST_PUBLICATION_JOB })
  async run(): Promise<void> {
    await this.jobs.run(CHECKLIST_PUBLICATION_JOB, () => this.checklists.activateDue());
  }
}
