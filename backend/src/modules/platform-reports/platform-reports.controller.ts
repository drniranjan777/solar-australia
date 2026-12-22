import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import { ApiCsvResponse } from '../../common/http/csv';
import {
  BaselineListQueryDto,
  CompanyActivityQueryDto,
  CompanyReportQueryDto,
  DecideBaselineDto,
  PlatformReportFiltersDto,
  RecordBaselineDto,
  ReportExportQueryDto,
  ReportFiltersDto,
  SeriesQueryDto,
} from './dto/platform-reports.dto';
import {
  CompaniesByPlan,
  CompanyActivityList,
  CompanyReportPage,
  DashboardSummary,
  JobsByStatus,
  PaidUnitsSeries,
  PilotBaseline,
  PilotBaselineList,
  PilotMeasureList,
  RateVersionList,
  ReportSummary,
} from './dto/platform-reports.response';
import { PilotMeasuresService } from './pilot-measures.service';
import { PlatformReportsService, REPORTS_MAX_MONTHS } from './platform-reports.service';

/** S02 platform overview (all accept from, to, planId, jobType, companyId). */
@ApiTags('Platform reports')
@Controller('platform/dashboard')
export class DashboardController {
  constructor(private readonly reports: PlatformReportsService) {}

  @Get('summary')
  @RequirePermissions('platform.dashboard.read')
  @ApiOperation({ summary: 'S02 KPIs: active companies, paid STCs, net receipts, failed payments (cash basis)' })
  @ApiOkResponse({ type: DashboardSummary })
  summary(@Query() q: ReportFiltersDto): Promise<DashboardSummary> {
    return this.reports.dashboardSummary(q);
  }

  @Get('paid-units-series')
  @RequirePermissions('platform.dashboard.read')
  @ApiOperation({ summary: 'S02 "Paid STCs" chart with the separate "Estimated (not billed)" series' })
  @ApiOkResponse({ type: PaidUnitsSeries })
  series(@Query() q: SeriesQueryDto): Promise<PaidUnitsSeries> {
    return this.reports.paidUnitsSeries(q);
  }

  @Get('companies-by-plan')
  @RequirePermissions('platform.dashboard.read')
  @ApiOperation({ summary: 'S02 "Companies by plan" (current subscription plan, excluding archived and invited)' })
  @ApiOkResponse({ type: CompaniesByPlan })
  companiesByPlan(@Query() q: ReportFiltersDto): Promise<CompaniesByPlan> {
    return this.reports.companiesByPlan(q);
  }

  @Get('jobs-by-status')
  @RequirePermissions('platform.dashboard.read')
  @ApiOperation({ summary: 'S02 "Jobs by status": counts only, no job or customer details (BRD p4)' })
  @ApiOkResponse({ type: JobsByStatus })
  jobsByStatus(@Query() q: ReportFiltersDto): Promise<JobsByStatus> {
    return this.reports.jobsByStatus(q);
  }

  @Get('company-activity')
  @RequirePermissions('platform.dashboard.read')
  @ApiOperation({ summary: 'S02 "Company activity": companies with the most recent billable activity in the range' })
  @ApiOkResponse({ type: CompanyActivityList })
  async companyActivity(@Query() q: CompanyActivityQueryDto): Promise<CompanyActivityList> {
    return { items: await this.reports.companyActivity(q) };
  }
}

/** S19 platform reports. */
@ApiTags('Platform reports')
@Controller('platform/reports')
export class PlatformReportsController {
  constructor(
    private readonly reports: PlatformReportsService,
    private readonly pilot: PilotMeasuresService,
  ) {}

  @Get('summary')
  @RequirePermissions('platform.reports.read')
  @ApiOperation({ summary: 'S19 KPIs and revenue reconciliation (captured, refunds, net, failed, open discrepancies)' })
  @ApiOkResponse({ type: ReportSummary })
  summary(@Query() q: PlatformReportFiltersDto): Promise<ReportSummary> {
    return this.reports.reportSummary(q);
  }

  @Get('paid-units/daily')
  @RequirePermissions('platform.reports.read')
  @ApiOperation({ summary: 'S19 paid STCs per day (weekly over 62 days, monthly over one year); basis transaction or installation date' })
  @ApiOkResponse({ type: PaidUnitsSeries })
  daily(@Query() q: PlatformReportFiltersDto): Promise<PaidUnitsSeries> {
    return this.reports.paidUnitsSeries(q, REPORTS_MAX_MONTHS, 366);
  }

  @Get('companies')
  @RequirePermissions('platform.reports.read')
  @ApiOperation({ summary: 'S19 company breakdown: plan, valid until, paid and estimated STCs, service fees, status' })
  @ApiOkResponse({ type: CompanyReportPage })
  companies(@Query() q: CompanyReportQueryDto): Promise<CompanyReportPage> {
    return this.reports.companyReport(q);
  }

  @Get('rate-versions')
  @RequirePermissions('platform.reports.read')
  @ApiOperation({ summary: 'S19 paid usage by rate version (plan version snapshotted on each quote and payment)' })
  @ApiOkResponse({ type: RateVersionList })
  rateVersions(@Query() q: PlatformReportFiltersDto): Promise<RateVersionList> {
    return this.reports.rateVersions(q);
  }

  @Get('export')
  @RequirePermissions('platform.reports.read')
  @ApiOperation({ summary: 'S19 "Export CSV": companies, daily paid STCs, rate versions or reconciliation summary (audited as reports.exported)' })
  @ApiCsvResponse()
  async export(@Query() q: ReportExportQueryDto, @Res() res: Response): Promise<void> {
    await this.reports.export(res, q);
  }

  @Get('pilot-measures')
  @RequirePermissions('platform.reports.read')
  @ApiOperation({ summary: 'BRD p2 pilot measures: approved baseline beside the value for the range' })
  @ApiOkResponse({ type: PilotMeasureList })
  pilotMeasures(@Query() q: ReportFiltersDto): Promise<PilotMeasureList> {
    return this.pilot.measures(q);
  }

  @Get('pilot-baselines')
  @RequirePermissions('platform.reports.read')
  @ApiOperation({ summary: 'Pilot measure baselines (proposed, approved, rejected, superseded)' })
  @ApiOkResponse({ type: PilotBaselineList })
  async baselines(@Query() q: BaselineListQueryDto): Promise<PilotBaselineList> {
    return { items: await this.pilot.list(q) };
  }

  @Post('pilot-baselines')
  @RequirePermissions('platform.readiness.manage')
  @ApiOperation({ summary: 'Record a pilot measure baseline (awaits approval by a different person)' })
  @ApiCreatedResponse({ type: PilotBaseline })
  record(@Body() dto: RecordBaselineDto): Promise<PilotBaseline> {
    return this.pilot.record(dto);
  }

  @Post('pilot-baselines/:baselineId/approve')
  @HttpCode(200)
  @RequirePermissions('platform.readiness.approve')
  @RequireStepUp()
  @ApiOperation({ summary: 'Approve a baseline (second person, step-up); supersedes the previous approved baseline' })
  @ApiOkResponse({ type: PilotBaseline })
  @ApiForbiddenResponse({ description: 'SELF_APPROVAL_NOT_ALLOWED' })
  @ApiConflictResponse({ description: 'BASELINE_ALREADY_DECIDED, STALE_VERSION' })
  approve(@Param('baselineId', ParseUUIDPipe) id: string, @Body() dto: DecideBaselineDto): Promise<PilotBaseline> {
    return this.pilot.approve(id, dto);
  }

  @Post('pilot-baselines/:baselineId/reject')
  @HttpCode(200)
  @RequirePermissions('platform.readiness.approve')
  @ApiOperation({ summary: 'Reject a baseline (second person; note required)' })
  @ApiOkResponse({ type: PilotBaseline })
  reject(@Param('baselineId', ParseUUIDPipe) id: string, @Body() dto: DecideBaselineDto): Promise<PilotBaseline> {
    return this.pilot.reject(id, dto);
  }
}
