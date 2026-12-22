import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { AssignmentPlanService } from './assignment-plan.service';
import { DispatchService } from './dispatch.service';
import { CreateAssignmentDto, CreateReassignmentDto, FieldPreviewQueryDto, PutAssignmentPlanDto, RequirementsQueryDto, TeamCandidatesQueryDto } from './dto/assignments.dto';
import {
  AssignmentPlanResponse,
  AssignmentPlanSaveResult,
  AssignmentResult,
  FieldPreviewResponse,
  JobTeamResponse,
  ReassignmentResult,
  RequirementsResponse,
  TaskDetail,
  TeamCandidateList,
} from './dto/assignments.response';
import { JobWorkService } from './job-work.service';
import { ReassignmentsService } from './reassignments.service';

const jobPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('job', 'Job not found.') });
const taskPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('task', 'Task not found.') });

/**
 * Crew, task assignment and dispatch of a job (company-admin-1 C07, C08; company-admin-2 C10, C12).
 * Writes need jobs.assign (blocked in restricted mode by the guard: COMPANY_RESTRICTED); reads need
 * jobs.read and respect the "assigned" scope.
 */
@ApiTags('Assignments')
@Controller('jobs/:jobId')
export class AssignmentsController {
  constructor(
    private readonly plans: AssignmentPlanService,
    private readonly dispatch: DispatchService,
    private readonly reassignments: ReassignmentsService,
    private readonly work: JobWorkService,
  ) {}

  @Get('team-candidates')
  @RequirePermissions('jobs.assign')
  @ApiOperation({ summary: 'C07 "Add team member": members who can take a job role, with the credential check for this job and availability.' })
  @ApiOkResponse({ type: TeamCandidateList })
  @ApiNotFoundResponse()
  candidates(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Query() query: TeamCandidatesQueryDto): Promise<TeamCandidateList> {
    return this.plans.candidates(actor, jobId, query);
  }

  @Get('assignment-plan')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C07/C08 plan: crew with credential and availability checks, assignment groups, arrival, dispatch preview and checks.' })
  @ApiOkResponse({ type: AssignmentPlanResponse })
  @ApiNotFoundResponse()
  plan(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<AssignmentPlanResponse> {
    return this.plans.get(actor, jobId);
  }

  @Put('assignment-plan')
  @RequirePermissions('jobs.assign')
  @ApiOperation({ summary: 'C07 save the draft plan (crew, group assignees and due times, arrival). Nobody is notified until assignment.' })
  @ApiOkResponse({ type: AssignmentPlanSaveResult })
  @ApiConflictResponse({ description: 'STALE_VERSION.' })
  @ApiUnprocessableEntityResponse({ description: 'PLAN_LOCKED (job already assigned).' })
  savePlan(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: PutAssignmentPlanDto): Promise<AssignmentPlanSaveResult> {
    return this.plans.save(actor, jobId, dto);
  }

  @Post('assignments')
  @RequirePermissions('jobs.assign')
  @Idempotent()
  @ApiOperation({ summary: 'C08 "Assign job": validate, pin the checklist, materialise tasks, notify the crew and move the job to assigned.' })
  @ApiCreatedResponse({ type: AssignmentResult })
  @ApiConflictResponse({ description: 'STALE_VERSION, TEMPLATE_CHANGED.' })
  @ApiUnprocessableEntityResponse({ description: 'ASSIGNMENT_BLOCKED (details.issues), CREDENTIAL_INVALID, JOB_ALREADY_ASSIGNED, NO_PUBLISHED_CHECKLIST.' })
  @ApiForbiddenResponse({ description: 'COMPANY_RESTRICTED in restricted mode.' })
  assign(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: CreateAssignmentDto, @Headers('idempotency-key') key?: string): Promise<AssignmentResult> {
    return this.dispatch.assign(actor, jobId, dto, key?.trim() || undefined);
  }

  @Post('reassignments')
  @RequirePermissions('jobs.assign')
  @Idempotent()
  @ApiOperation({ summary: 'Reassign open tasks (group or single task), add or take people off the crew; former and new owners are notified.' })
  @ApiCreatedResponse({ type: ReassignmentResult })
  @ApiConflictResponse({ description: 'STALE_VERSION, ASSIGNMENT_CHANGED.' })
  @ApiUnprocessableEntityResponse({ description: 'REASSIGN_NOT_ALLOWED, CREDENTIAL_INVALID.' })
  reassign(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: CreateReassignmentDto, @Headers('idempotency-key') key?: string): Promise<ReassignmentResult> {
    return this.reassignments.reassign(actor, jobId, dto, key?.trim() || undefined);
  }

  @Get('team')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C10 assigned people, installer records (team.read) and assignment history.' })
  @ApiOkResponse({ type: JobTeamResponse })
  @ApiNotFoundResponse()
  team(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<JobTeamResponse> {
    return this.work.team(actor, jobId);
  }

  @Get('requirements')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C12 checklist groups with received/required counts and the focused requirement (distance reads are logged).' })
  @ApiOkResponse({ type: RequirementsResponse })
  @ApiNotFoundResponse()
  requirements(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Query() query: RequirementsQueryDto): Promise<RequirementsResponse> {
    return this.work.requirements(actor, jobId, query.focus);
  }

  @Get('tasks/:taskId')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C12 one requirement with its slots and latest record.' })
  @ApiOkResponse({ type: TaskDetail })
  @ApiNotFoundResponse()
  task(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('taskId', taskPipe) taskId: string): Promise<TaskDetail> {
    return this.work.task(actor, jobId, taskId);
  }

  @Get('field-preview')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C12 "Field view": read-only checklist of what an assigned person sees in the field app.' })
  @ApiOkResponse({ type: FieldPreviewResponse })
  @ApiNotFoundResponse()
  fieldPreview(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Query() query: FieldPreviewQueryDto): Promise<FieldPreviewResponse> {
    return this.work.fieldPreview(actor, jobId, query.userId);
  }
}
