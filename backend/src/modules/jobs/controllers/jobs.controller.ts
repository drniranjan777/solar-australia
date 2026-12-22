import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { ApiCreatedResponse, ApiExtraModels, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../../common/auth/decorators';
import type { Actor } from '../../../common/context/request-context';
import { ApiCsvResponse, exportCsv } from '../../../common/http/csv';
import { AuditService } from '../../../core/audit/audit.service';
import { Idempotent } from '../../../core/idempotency/idempotent.decorator';
import {
  AddEquipmentDto,
  CancelJobDto,
  CreateJobDto,
  ExternalStatusDto,
  JobExportQueryDto,
  JobFiltersDto,
  JobListQueryDto,
  PutJobCustomerDto,
  PutJobSiteDto,
  RemoveEquipmentQueryDto,
  SelectionSummaryDto,
  UpdateEquipmentDto,
  UpdateJobDto,
} from '../dto/jobs.dto';
import {
  AllowedAction,
  EquipmentMutationResult,
  EquipmentResponse,
  JobCounts,
  JobCustomerResult,
  JobDuplicates,
  JobFilterOptions,
  JobMutationResult,
  JobOverview,
  JobPage,
  JobSiteResult,
  JobValidation,
  JobView,
  RuleOptions,
  SelectionSummary,
  StatusHistory,
} from '../dto/jobs.response';
import { JobEquipmentService } from '../job-equipment.service';
import { type JobExportRow, JobListService } from '../job-list.service';
import { JobOverviewService } from '../job-overview.service';
import { JobsService } from '../jobs.service';

/** STC jobs: list model (C02, C33), wizard (C03–C06, C38) and the job workspace reads (C09, C11). */
@ApiTags('Jobs')
// JobView.allowedActions is a map of AllowedAction ($ref): register the schema explicitly.
@ApiExtraModels(AllowedAction)
@Controller('jobs')
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    private readonly lists: JobListService,
    private readonly equipment: JobEquipmentService,
    private readonly overviews: JobOverviewService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ list model (§0.7)
  @Get()
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C02 job list (tab, filters, sort; jobs.read scope applied)' })
  @ApiOkResponse({ type: JobPage })
  list(@CurrentActor() actor: Actor, @Query() query: JobListQueryDto): Promise<JobPage> {
    return this.lists.list(actor, query);
  }

  @Get('counts')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C02 tab counts and C33 result counts for the same filters' })
  @ApiOkResponse({ type: JobCounts })
  counts(@CurrentActor() actor: Actor, @Query() query: JobFiltersDto): Promise<JobCounts> {
    return this.lists.counts(actor, query);
  }

  @Get('filter-options')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C33 options: partners, retailers, installers, account managers, external statuses' })
  @ApiOkResponse({ type: JobFilterOptions })
  filterOptions(@CurrentActor() actor: Actor): Promise<JobFilterOptions> {
    return this.lists.filterOptions(actor);
  }

  @Post('selection-summary')
  @HttpCode(200)
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C02 selection bar: STC totals and the indicative fee (fee needs billing.read)' })
  @ApiOkResponse({ type: SelectionSummary })
  selectionSummary(@CurrentActor() actor: Actor, @Body() dto: SelectionSummaryDto): Promise<SelectionSummary> {
    return this.lists.selectionSummary(actor, dto.jobIds);
  }

  @Get('export')
  @RequirePermissions('jobs.read', 'reports.download')
  @ApiOperation({ summary: 'C02 "Export CSV" with the list filters or selected ids (audited as jobs.exported)' })
  @ApiCsvResponse()
  async export(@CurrentActor() actor: Actor, @Query() query: JobExportQueryDto, @Res() res: Response): Promise<void> {
    await exportCsv<JobExportRow>(res, this.audit, {
      entity: 'jobs',
      entityType: 'job',
      filename: 'stc-jobs',
      filters: { ...query, q: query.q ? '(search)' : undefined },
      columns: [
        { header: 'Job number', value: (r) => r.jobNumber },
        { header: 'Reference', value: (r) => r.reference },
        { header: 'Job name', value: (r) => r.name },
        { header: 'Type', value: (r) => r.jobType },
        { header: 'Status', value: (r) => r.status },
        { header: 'Installation date', value: (r) => r.installationDate, format: 'date' },
        { header: 'Customer', value: (r) => r.customer },
        { header: 'Suburb', value: (r) => r.suburb },
        { header: 'State', value: (r) => r.state },
        { header: 'Postcode', value: (r) => r.postcode },
        { header: 'DC kW', value: (r) => r.dcKw, format: 'number' },
        { header: 'AC kW', value: (r) => r.acKw, format: 'number' },
        { header: 'Usable kWh', value: (r) => r.usableKwh, format: 'number' },
        { header: 'PV STCs', value: (r) => r.pvStcs, format: 'integer' },
        { header: 'Battery STCs', value: (r) => r.batteryStcs, format: 'integer' },
        { header: 'Total STCs', value: (r) => r.totalStcs, format: 'integer' },
        { header: 'Lead installer', value: (r) => r.leadInstaller },
        { header: 'Partner', value: (r) => r.partner },
        { header: 'Retailer', value: (r) => r.retailer },
        { header: 'External status', value: (r) => r.externalStatus },
      ],
      rows: (limit) => this.lists.exportRows(actor, query, limit),
      timeZone: actor.companyTimezone,
    });
  }

  // ------------------------------------------------------------------ wizard core
  @Post()
  @RequirePermissions('jobs.create')
  @Idempotent()
  @ApiOperation({ summary: 'C03 first save: create a draft and issue the job number once (Idempotency-Key)' })
  @ApiCreatedResponse({ type: JobMutationResult })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateJobDto, @Headers('idempotency-key') key?: string): Promise<JobMutationResult> {
    return this.jobs.create(actor, dto, key?.trim() || undefined);
  }

  @Get(':jobId')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'Job read model with version, revision, wizard state and allowedActions (NMI masked without jobs.edit)' })
  @ApiOkResponse({ type: JobView })
  get(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string): Promise<JobView> {
    return this.jobs.get(actor, jobId);
  }

  @Patch(':jobId')
  @RequireAnyPermission('jobs.create', 'jobs.edit')
  @ApiOperation({ summary: 'Autosave job fields (C03–C06); edits after assignment need a reason and create a new revision' })
  @ApiOkResponse({ type: JobMutationResult })
  update(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string, @Body() dto: UpdateJobDto): Promise<JobMutationResult> {
    return this.jobs.update(actor, jobId, dto);
  }

  @Get(':jobId/validation')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C38 step completeness, blocking issues, checks, before-approval items and duplicates' })
  @ApiOkResponse({ type: JobValidation })
  validation(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string): Promise<JobValidation> {
    return this.jobs.validation(actor, jobId);
  }

  @Get(':jobId/duplicates')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'Possible duplicates: reference, same site and date window, similar equipment (BRD p7)' })
  @ApiOkResponse({ type: JobDuplicates })
  duplicates(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string): Promise<JobDuplicates> {
    return this.jobs.duplicates(actor, jobId);
  }

  @Post(':jobId/cancel')
  @HttpCode(200)
  @RequirePermissions('jobs.cancel')
  @ApiOperation({ summary: 'Discard a draft (reason draft_discarded) or cancel a job; the number is never reused' })
  @ApiOkResponse({ type: JobMutationResult })
  cancel(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string, @Body() dto: CancelJobDto): Promise<JobMutationResult> {
    return this.jobs.cancel(actor, jobId, dto);
  }

  @Put(':jobId/customer')
  @RequireAnyPermission('jobs.create', 'jobs.edit')
  @ApiOperation({ summary: 'C03 link an existing customer, or create/update the job’s customer' })
  @ApiOkResponse({ type: JobCustomerResult })
  putCustomer(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string, @Body() dto: PutJobCustomerDto): Promise<JobCustomerResult> {
    return this.jobs.putCustomer(actor, jobId, dto);
  }

  @Put(':jobId/site')
  @RequireAnyPermission('jobs.create', 'jobs.edit')
  @ApiOperation({ summary: 'C04 create or update the installation site (address, postal address, unconfirmed pin)' })
  @ApiOkResponse({ type: JobSiteResult })
  putSite(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string, @Body() dto: PutJobSiteDto): Promise<JobSiteResult> {
    return this.jobs.putSite(actor, jobId, dto);
  }

  @Get(':jobId/status-history')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'Every status change with who, when and why (BRD p10)' })
  @ApiOkResponse({ type: StatusHistory })
  statusHistory(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string): Promise<StatusHistory> {
    return this.jobs.statusHistory(actor, jobId);
  }

  @Put(':jobId/external-status')
  @RequirePermissions('jobs.edit')
  @ApiOperation({ summary: 'C09 external registry status (manual entry, kept apart from the job status)' })
  @ApiOkResponse({ type: JobView })
  externalStatus(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string, @Body() dto: ExternalStatusDto): Promise<JobView> {
    return this.jobs.setExternalStatus(actor, jobId, dto);
  }

  @Get(':jobId/overview')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C09 overview panels: customer, site, requirements, blockers, system, estimate' })
  @ApiOkResponse({ type: JobOverview })
  overview(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string): Promise<JobOverview> {
    return this.overviews.overview(actor, jobId);
  }

  @Get(':jobId/rule-options')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C05/C06 options of the applicable published rule: deeming periods, PV system classes, panel minimum' })
  @ApiOkResponse({ type: RuleOptions })
  ruleOptions(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string): Promise<RuleOptions> {
    return this.equipment.ruleOptions(actor, jobId);
  }

  // ------------------------------------------------------------------ equipment lines (C05, C11)
  @Get(':jobId/equipment')
  @RequirePermissions('jobs.read')
  @ApiOperation({ summary: 'C05/C11 equipment lines with snapshots, totals, battery answers and warnings' })
  @ApiOkResponse({ type: EquipmentResponse })
  listEquipment(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string): Promise<EquipmentResponse> {
    return this.equipment.list(actor, jobId);
  }

  @Post(':jobId/equipment')
  @RequireAnyPermission('jobs.create', 'jobs.edit')
  @ApiOperation({ summary: 'C05 add a line with a snapshot of the current catalogue revision (422 LISTING_NOT_VALID)' })
  @ApiCreatedResponse({ type: EquipmentMutationResult })
  addEquipment(@CurrentActor() actor: Actor, @Param('jobId', ParseUUIDPipe) jobId: string, @Body() dto: AddEquipmentDto): Promise<EquipmentMutationResult> {
    return this.equipment.add(actor, jobId, dto);
  }

  @Patch(':jobId/equipment/:lineId')
  @RequireAnyPermission('jobs.create', 'jobs.edit')
  @ApiOperation({ summary: 'C05 change the quantity or refresh the snapshot to the current catalogue revision' })
  @ApiOkResponse({ type: EquipmentMutationResult })
  updateEquipment(
    @CurrentActor() actor: Actor,
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body() dto: UpdateEquipmentDto,
  ): Promise<EquipmentMutationResult> {
    return this.equipment.update(actor, jobId, lineId, dto);
  }

  @Delete(':jobId/equipment/:lineId')
  @RequireAnyPermission('jobs.create', 'jobs.edit')
  @ApiOperation({ summary: 'C05 remove a line (kept in history; expectedVersion in the query)' })
  @ApiOkResponse({ type: EquipmentMutationResult })
  removeEquipment(
    @CurrentActor() actor: Actor,
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Query() query: RemoveEquipmentQueryDto,
  ): Promise<EquipmentMutationResult> {
    return this.equipment.remove(actor, jobId, lineId, query);
  }
}
