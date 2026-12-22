import { Module } from '@nestjs/common';
import { EvidenceModule } from '../evidence/evidence.module';
import { JobsModule } from '../jobs/jobs.module';
import { FieldIssuesController } from './field-issues.controller';
import { FieldIssuesService } from './field-issues.service';
import { IssueQueryService } from './issue-query.service';
import { IssueWorkflowService } from './issue-workflow.service';
import { IssuesService } from './issues.service';
import { ReadinessService } from './readiness.service';
import { JobIssuesController, ReviewListsController } from './review.controller';
import { ReviewsService } from './reviews.service';

/**
 * review feature module (docs/MODULES.md row 24): corrections, compliance holds, the review queue,
 * approval gates and job approval.
 *
 * - Company: /jobs/:jobId/issues (C15, C40, C44, C45), /jobs/:jobId/serials/:serialId/verification (C45),
 *   /jobs/:jobId/readiness, /jobs/:jobId/reviews (approval), /review-queue (C18), /issues (UI-CA-09).
 *   /evidence-review stays with the evidence module.
 * - Field: /field/issues, /field/issues/:issueId/resubmissions|escalations, /field/tasks/:taskId/compliance-holds.
 *
 * Exports ReadinessService so other modules can add approval gates with registerCheck(), and
 * IssueWorkflowService so the field hand-off can refresh the C18 "ready for approval" item (syncReadyItem).
 */
@Module({
  imports: [JobsModule, EvidenceModule],
  controllers: [JobIssuesController, ReviewListsController, FieldIssuesController],
  providers: [ReadinessService, IssueWorkflowService, IssueQueryService, IssuesService, ReviewsService, FieldIssuesService],
  exports: [ReadinessService, IssueWorkflowService],
})
export class ReviewModule {}
