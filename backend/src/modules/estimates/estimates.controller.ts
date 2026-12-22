import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { CalculatorService } from './calculator.service';
import {
  CalculatorContextQueryDto,
  CalculatorEstimateDto,
  ComparisonQueryDto,
  ExternalValuesDto,
  RecalculateEstimateDto,
  ReconcileEstimateDto,
  ReviewReconciliationDto,
} from './dto/estimates.dto';
import { CalculatorContextResponse, CalculatorEstimateResponse, EstimateComparisonResponse, JobEstimateResponse } from './dto/estimates.response';
import { EstimatesService } from './estimates.service';

const jobPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('job', 'Job not found.') });
const estimatePipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('estimate', 'Estimate not found.') });

/**
 * C20 indicative STC estimate of a job: snapshots from the published rules in force, external values,
 * comparison and manual reconciliation with second review (BRD p11). Another company's job is 404.
 */
@ApiTags('Estimates')
@Controller('jobs/:jobId')
export class EstimatesController {
  constructor(private readonly estimates: EstimatesService) {}

  @Get('estimate')
  @RequirePermissions('estimates.read')
  @ApiOperation({ summary: 'C20: live snapshot with components, invalidation, plan fee, history and pending reconciliation.' })
  @ApiOkResponse({ type: JobEstimateResponse })
  @ApiNotFoundResponse()
  view(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<JobEstimateResponse> {
    return this.estimates.view(actor, jobId);
  }

  @Post('estimates')
  @RequirePermissions('estimates.calculate')
  @Idempotent()
  @ApiOperation({ summary: 'C20 "Recalculate": new snapshot from the job inputs and the rules in force on the installation date (never a constant fallback).' })
  @ApiCreatedResponse({ type: JobEstimateResponse })
  @ApiUnprocessableEntityResponse({ description: 'ESTIMATE_INPUTS_MISSING (details.fields), JOB_CLOSED.' })
  @ApiNotFoundResponse()
  recalculate(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: RecalculateEstimateDto): Promise<JobEstimateResponse> {
    return this.estimates.recalculate(actor, jobId, dto);
  }

  @Patch('estimate/external-values')
  @RequirePermissions('estimates.external_values')
  @ApiOperation({ summary: 'C20 "External values": reference rate per STC, its source and the installation price. Never changes the quantity or the fee.' })
  @ApiOkResponse({ type: JobEstimateResponse })
  @ApiConflictResponse({ description: 'STALE_VERSION.' })
  @ApiUnprocessableEntityResponse({ description: 'NO_ESTIMATE.' })
  @ApiNotFoundResponse()
  externalValues(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: ExternalValuesDto): Promise<JobEstimateResponse> {
    return this.estimates.updateExternalValues(actor, jobId, dto);
  }

  @Get('estimates/:snapshotId/comparison')
  @RequirePermissions('estimates.read')
  @ApiOperation({ summary: 'C20 "Compare": per-component old vs new, totals and changed inputs.' })
  @ApiOkResponse({ type: EstimateComparisonResponse })
  @ApiUnprocessableEntityResponse({ description: 'NOTHING_TO_COMPARE.' })
  @ApiNotFoundResponse()
  comparison(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Param('snapshotId', estimatePipe) snapshotId: string,
    @Query() q: ComparisonQueryDto,
  ): Promise<EstimateComparisonResponse> {
    return this.estimates.comparison(actor, jobId, snapshotId, q.against);
  }

  @Post('estimates/reconciliations')
  @RequirePermissions('estimates.reconcile')
  @RequireStepUp()
  @Idempotent()
  @ApiOperation({ summary: 'BRD p11 manual reconciliation: verified quantities with reason and source; waits for an independent second review.' })
  @ApiCreatedResponse({ type: JobEstimateResponse })
  @ApiConflictResponse({ description: 'RECONCILIATION_PENDING.' })
  @ApiUnprocessableEntityResponse({ description: 'JOB_CLOSED.' })
  @ApiNotFoundResponse()
  reconcile(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: ReconcileEstimateDto): Promise<JobEstimateResponse> {
    return this.estimates.reconcile(actor, jobId, dto);
  }

  @Post('estimates/:estimateId/review')
  @RequirePermissions('estimates.reconcile')
  @RequireStepUp()
  @HttpCode(200)
  @ApiOperation({ summary: 'Second review of a manual reconciliation (approve → current snapshot; reject with a reason → final).' })
  @ApiOkResponse({ type: JobEstimateResponse })
  @ApiConflictResponse({ description: 'NOT_PENDING_REVIEW, DOCUMENT_CHANGED (approving a reconciliation recorded for an older job revision; it is closed as invalidated).' })
  @ApiUnprocessableEntityResponse({ description: 'SECOND_REVIEWER_REQUIRED, JOB_CLOSED.' })
  @ApiNotFoundResponse()
  review(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Param('estimateId', estimatePipe) estimateId: string,
    @Body() dto: ReviewReconciliationDto,
  ): Promise<JobEstimateResponse> {
    return this.estimates.reviewReconciliation(actor, jobId, estimateId, dto);
  }
}

/** UI-CA-10 STC calculator (never attached to a job, never billed). */
@ApiTags('Estimates')
@Controller('calculator')
export class CalculatorController {
  constructor(private readonly calculator: CalculatorService) {}

  @Get('context')
  @RequirePermissions('estimates.calculate')
  @ApiOperation({ summary: 'Plan name and rates, and the PV and battery rule options for a date and state.' })
  @ApiOkResponse({ type: CalculatorContextResponse })
  context(@CurrentActor() actor: Actor, @Query() q: CalculatorContextQueryDto): Promise<CalculatorContextResponse> {
    return this.calculator.context(actor, q);
  }

  @Post('estimates')
  @RequirePermissions('estimates.calculate')
  @HttpCode(201)
  @ApiOperation({ summary: 'Calculate from system details (published rules) or verified quantities; stored as a calculator run.' })
  @ApiCreatedResponse({ type: CalculatorEstimateResponse })
  calculate(@CurrentActor() actor: Actor, @Body() dto: CalculatorEstimateDto): Promise<CalculatorEstimateResponse> {
    return this.calculator.calculate(actor, dto);
  }
}
