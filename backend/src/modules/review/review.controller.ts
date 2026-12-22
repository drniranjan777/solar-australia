import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { ApproveJobDto, CreateIssueDto, IssueDecisionDto, IssueFormQueryDto, IssuesQueryDto, ReviewQueueQueryDto, UpdateIssueDto } from './dto/review.dto';
import {
  ApproveJobResponse,
  IssueFieldPreviewResponse,
  IssueCreated,
  IssueDecisionResult,
  IssueDetail,
  IssueFormOptions,
  IssuesPage,
  JobIssueList,
  JobReadinessResponse,
  NotificationRetryResult,
  ReviewQueuePage,
  SerialVerificationResponse,
} from './dto/review.response';
import { IssueQueryService } from './issue-query.service';
import { IssuesService } from './issues.service';
import { ReadinessService } from './readiness.service';
import { ReviewsService } from './reviews.service';

const jobPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('job', 'Job not found.') });
const issuePipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('issue', 'Issue not found.') });
const serialPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('serial', 'Serial record not found.') });

/** Readers of issues: reviewers, returners, approvers and compliance assessors (job scope applies). */
const ISSUE_READERS = ['evidence.review', 'evidence.return', 'jobs.approve', 'compliance.assess'] as const;

/**
 * A job's correction requests and compliance holds (company-admin-2 C15, C40, C44, C45, UI-JW-09).
 * Reads follow jobs.read scope: another company's or an unassigned job's ids are 404.
 */
@ApiTags('Review')
@Controller('jobs/:jobId')
export class JobIssuesController {
  constructor(
    private readonly issues: IssuesService,
    private readonly query: IssueQueryService,
    private readonly readiness: ReadinessService,
    private readonly reviews: ReviewsService,
  ) {}

  @Get('issues')
  @RequireAnyPermission(...ISSUE_READERS)
  @ApiOperation({ summary: 'C15 Issues panel: every sent issue of the job, newest first.' })
  @ApiOkResponse({ type: JobIssueList })
  @ApiNotFoundResponse()
  list(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<JobIssueList> {
    return this.issues.list(actor, jobId);
  }

  @Get('issues/form-options')
  @RequireAnyPermission('evidence.return')
  @ApiOperation({ summary: 'C15 form: tasks and slots, eligible assignees, reasons from review.correctionReasonCodes, defaults, task activity, the user’s draft and open issues.' })
  @ApiOkResponse({ type: IssueFormOptions })
  @ApiNotFoundResponse()
  formOptions(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Query() q: IssueFormQueryDto): Promise<IssueFormOptions> {
    return this.issues.formOptions(actor, jobId, q);
  }

  @Post('issues')
  @RequirePermissions('evidence.return')
  @Idempotent()
  @ApiOperation({ summary: 'C15 Send request (correction), save a draft (send=false) or Escalate to compliance (kind=compliance_hold).' })
  @ApiCreatedResponse({ type: IssueCreated })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'ISSUE_EXISTS, HOLD_EXISTS' })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED, ASSIGNEE_NOT_ELIGIBLE, ACCEPTED_WORK_PROTECTED, JOB_LOCKED, JOB_NOT_ASSIGNED' })
  create(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: CreateIssueDto, @Headers('idempotency-key') key?: string): Promise<IssueCreated> {
    return this.issues.create(actor, jobId, dto, key);
  }

  @Get('issues/:issueId')
  @RequireAnyPermission(...ISSUE_READERS)
  @ApiOperation({ summary: 'C40/C44 issue detail with slots, attempts, resubmission and allowed actions.' })
  @ApiOkResponse({ type: IssueDetail })
  @ApiNotFoundResponse()
  detail(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('issueId', issuePipe) issueId: string): Promise<IssueDetail> {
    return this.issues.detail(actor, jobId, issueId);
  }

  @Patch('issues/:issueId')
  @RequirePermissions('evidence.return')
  @ApiOperation({ summary: 'C15 autosave of a draft correction, or send it (send=true).' })
  @ApiOkResponse({ type: IssueCreated })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'ISSUE_NOT_DRAFT, ISSUE_EXISTS' })
  @ApiUnprocessableEntityResponse({ description: 'STALE_VERSION, VALIDATION_FAILED, ASSIGNEE_NOT_ELIGIBLE' })
  update(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('issueId', issuePipe) issueId: string, @Body() dto: UpdateIssueDto): Promise<IssueCreated> {
    return this.issues.update(actor, jobId, issueId, dto);
  }

  @Delete('issues/:issueId')
  @RequirePermissions('evidence.return')
  @HttpCode(204)
  @ApiOperation({ summary: 'C15 Discard draft (unsent drafts only).' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'ISSUE_NOT_DRAFT' })
  async discard(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('issueId', issuePipe) issueId: string): Promise<void> {
    await this.issues.discard(actor, jobId, issueId);
  }

  @Post('issues/:issueId/decisions')
  @RequireAnyPermission('evidence.review', 'evidence.return', 'compliance.assess')
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({
    summary:
      'accept_resubmission (evidence.review), return / report_mismatch / cancel (evidence.return), accept_records / mark_eligibility_unresolved (compliance.assess, holds).',
  })
  @ApiOkResponse({ type: IssueDecisionResult })
  @ApiNotFoundResponse()
  @ApiForbiddenResponse({ description: 'INDEPENDENT_REVIEW_REQUIRED' })
  @ApiConflictResponse({ description: 'NOT_RESUBMITTED, ISSUE_NOT_CANCELLABLE, NOT_UNDER_ASSESSMENT' })
  @ApiUnprocessableEntityResponse({ description: 'STALE_VERSION, DUPLICATE_SERIAL, RESTRICTED_REVIEW, INTEGRITY_MISMATCH, LOCATION_EXCEPTION, JOB_LOCKED' })
  decide(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Param('issueId', issuePipe) issueId: string,
    @Body() dto: IssueDecisionDto,
    @Headers('idempotency-key') key?: string,
  ): Promise<IssueDecisionResult> {
    return this.issues.decide(actor, jobId, issueId, dto, key);
  }

  @Post('issues/:issueId/notifications/retry')
  @RequirePermissions('evidence.return')
  @HttpCode(200)
  @ApiOperation({ summary: 'C40 Retry notification: re-queues the failed email/SMS deliveries of the issue.' })
  @ApiOkResponse({ type: NotificationRetryResult })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'ISSUE_CLOSED' })
  @ApiUnprocessableEntityResponse({ description: 'NOTHING_TO_RETRY, MESSAGE_NOT_RETRYABLE' })
  retry(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('issueId', issuePipe) issueId: string): Promise<NotificationRetryResult> {
    return this.issues.retryNotifications(actor, jobId, issueId);
  }

  @Get('issues/:issueId/field-preview')
  @RequireAnyPermission(...ISSUE_READERS)
  @ApiOperation({ summary: 'C15/C40 "View mobile request": the M15 card as the assignee sees it.' })
  @ApiOkResponse({ type: IssueFieldPreviewResponse })
  @ApiNotFoundResponse()
  preview(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('issueId', issuePipe) issueId: string): Promise<IssueFieldPreviewResponse> {
    return this.issues.fieldPreview(actor, jobId, issueId);
  }

  @Get('serials/:serialId/verification')
  @RequirePermissions('evidence.review')
  @ApiOperation({ summary: 'C45 source label: decoded value against the register, duplicate check, capture method and times.' })
  @ApiOkResponse({ type: SerialVerificationResponse })
  @ApiNotFoundResponse()
  verification(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('serialId', serialPipe) serialId: string): Promise<SerialVerificationResponse> {
    return this.query.serialVerification(actor, jobId, serialId);
  }

  @Get('readiness')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'Approval gates of the current revision (C18 final checks, C45 final approval, C19).' })
  @ApiOkResponse({ type: JobReadinessResponse })
  @ApiNotFoundResponse()
  readinessOf(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<JobReadinessResponse> {
    return this.readiness.forJob(actor, jobId);
  }

  @Post('reviews')
  @RequirePermissions('jobs.approve')
  @RequireStepUp()
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve the current revision (optionally closing a resubmitted correction with its verified serial). Locks the version.' })
  @ApiOkResponse({ type: ApproveJobResponse })
  @ApiNotFoundResponse()
  @ApiForbiddenResponse({ description: 'INDEPENDENT_REVIEW_REQUIRED, STEP_UP_REQUIRED' })
  @ApiConflictResponse({ description: 'GATES_NOT_MET {openItems}, STALE_VERSION' })
  @ApiUnprocessableEntityResponse({ description: 'NOT_IN_REVIEW, JOB_LOCKED, SERIAL_MISMATCH' })
  approve(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: ApproveJobDto, @Headers('idempotency-key') key?: string): Promise<ApproveJobResponse> {
    if (actor.surface !== 'company') throw new ForbiddenError('Approve jobs from the company workspace.');
    return this.reviews.approve(actor, jobId, dto, key);
  }
}

/** C18 review queue and UI-CA-09 audit issues across jobs (jobs.read scope applies). */
@ApiTags('Review')
@Controller()
export class ReviewListsController {
  constructor(private readonly query: IssueQueryService) {}

  @Get('review-queue')
  @RequireAnyPermission('evidence.review', 'evidence.return', 'jobs.approve')
  @ApiOperation({ summary: 'C18: open decisions across jobs (blocking first, then oldest waiting).' })
  @ApiOkResponse({ type: ReviewQueuePage })
  queue(@CurrentActor() actor: Actor, @Query() q: ReviewQueueQueryDto): Promise<ReviewQueuePage> {
    return this.query.reviewQueue(actor, q);
  }

  @Get('issues')
  @RequireAnyPermission(...ISSUE_READERS)
  @ApiOperation({ summary: 'UI-CA-09: corrections and compliance holds across jobs, by tab, with counts.' })
  @ApiOkResponse({ type: IssuesPage })
  issues(@CurrentActor() actor: Actor, @Query() q: IssuesQueryDto): Promise<IssuesPage> {
    return this.query.issuesPage(actor, q);
  }
}
