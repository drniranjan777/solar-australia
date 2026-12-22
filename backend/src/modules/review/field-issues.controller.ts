import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { ComplianceHoldDto, EscalationDto, FieldIssuesQueryDto, ResubmissionDto } from './dto/review.dto';
import { EscalationCreated, FieldIssueDetail, FieldIssueList, HoldCreated, ResubmissionResult } from './dto/review.response';
import { FieldIssuesService } from './field-issues.service';

const issuePipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('issue', 'Issue not found.') });
const taskPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('task', 'Task not found.') });

/**
 * Field app corrections and compliance holds (field-app-1 M15/M16, field-app-2 M30/M35/M48). App
 * permissions: only field sessions reach these routes; issues of jobs the user is not on are 404.
 */
@ApiTags('Field review')
@Controller('field')
export class FieldIssuesController {
  constructor(private readonly field: FieldIssuesService) {}

  @Get('issues')
  @RequireAnyPermission('evidence.correct', 'evidence.raise_issue', 'evidence.capture')
  @ApiOperation({ summary: 'My returned items and holds (status=open by default).' })
  @ApiOkResponse({ type: FieldIssueList })
  list(@CurrentActor() actor: Actor, @Query() q: FieldIssuesQueryDto): Promise<FieldIssueList> {
    return this.field.list(actor, q);
  }

  @Get('issues/:issueId')
  @RequireAnyPermission('evidence.correct', 'evidence.raise_issue', 'evidence.capture')
  @ApiOperation({ summary: 'M15 correction request / M48 hold detail (assignee, raiser or job lead).' })
  @ApiOkResponse({ type: FieldIssueDetail })
  @ApiNotFoundResponse()
  detail(@CurrentActor() actor: Actor, @Param('issueId', issuePipe) issueId: string): Promise<FieldIssueDetail> {
    return this.field.detail(actor, issueId);
  }

  @Post('issues/:issueId/resubmissions')
  @RequirePermissions('evidence.correct')
  @Idempotent()
  @ApiOperation({ summary: 'M16 Resubmit: a new attempt linked to the issue, carrying forward accepted work.' })
  @ApiCreatedResponse({ type: ResubmissionResult })
  @ApiNotFoundResponse()
  @ApiForbiddenResponse({ description: 'NOT_ASSIGNED_TASK' })
  @ApiConflictResponse({ description: 'ISSUE_CLOSED, REQUIREMENT_INCOMPLETE {missingSlots}' })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED (note), ITEM_NOT_USABLE' })
  resubmit(@CurrentActor() actor: Actor, @Param('issueId', issuePipe) issueId: string, @Body() dto: ResubmissionDto): Promise<ResubmissionResult> {
    return this.field.resubmit(actor, issueId, dto);
  }

  @Post('issues/:issueId/escalations')
  @RequirePermissions('evidence.raise_issue')
  @Idempotent()
  @ApiOperation({ summary: 'M15 "No original available" → compliance hold (the correction moves to under assessment).' })
  @ApiCreatedResponse({ type: EscalationCreated })
  @ApiNotFoundResponse()
  @ApiForbiddenResponse({ description: 'NOT_ASSIGNED_TASK' })
  @ApiConflictResponse({ description: 'ISSUE_CLOSED, HOLD_EXISTS' })
  escalate(@CurrentActor() actor: Actor, @Param('issueId', issuePipe) issueId: string, @Body() dto: EscalationDto): Promise<EscalationCreated> {
    return this.field.escalate(actor, issueId, dto);
  }

  @Post('tasks/:taskId/compliance-holds')
  @RequirePermissions('evidence.raise_issue')
  @Idempotent()
  @ApiOperation({ summary: 'M30 stage evidence: hold the task for compliance review (job on hold, approval blocked).' })
  @ApiCreatedResponse({ type: HoldCreated })
  @ApiNotFoundResponse()
  @ApiForbiddenResponse({ description: 'NOT_ASSIGNED_TASK' })
  @ApiConflictResponse({ description: 'HOLD_EXISTS {issueId, reference}, TASK_COMPLETE {receivedAt}' })
  @ApiUnprocessableEntityResponse({ description: 'TASK_NOT_REQUIRED, JOB_LOCKED' })
  hold(@CurrentActor() actor: Actor, @Param('taskId', taskPipe) taskId: string, @Body() dto: ComplianceHoldDto): Promise<HoldCreated> {
    return this.field.hold(actor, taskId, dto);
  }
}
