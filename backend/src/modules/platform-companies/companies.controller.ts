import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import { ApiCsvResponse, CSV_MAX_ROWS, exportCsv } from '../../common/http/csv';
import { AuditService } from '../../core/audit/audit.service';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { CompaniesService } from './companies.service';
import { CompanyLifecycleService } from './company-lifecycle.service';
import {
  ArchiveCompanyDto,
  CreateCompanyDto,
  ListCompaniesQueryDto,
  PlanOptionsQueryDto,
  ReactivateCompanyDto,
  RenewCompanyDto,
  SuspendCompanyDto,
  UpdateCompanyDto,
  UsageQueryDto,
} from './dto/companies.dto';
import {
  CompanyAdminList,
  CompanyDetail,
  CompanyPage,
  CompanyStatusChanged,
  CompanyUsage,
  CreatedCompany,
  PlanOptionList,
  ResentInvitation,
  StatusHistoryList,
  SuspensionImpact,
} from './dto/companies.response';

const READ = 'platform.companies.read';
const MANAGE = 'platform.companies.manage';

/** Installer companies (S03, S04, S22, S23). Platform sessions only; tenant data never leaves its RLS scope. */
@ApiTags('Platform · Companies')
@ApiBearerAuth()
@Controller('platform/companies')
export class CompaniesController {
  constructor(
    private readonly companies: CompaniesService,
    private readonly lifecycle: CompanyLifecycleService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S03 company list and shell quick-find (?q=&pageSize=8). Archived companies only when chosen in status.' })
  @ApiOkResponse({ type: CompanyPage })
  list(@Query() query: ListCompaniesQueryDto): Promise<CompanyPage> {
    return this.companies.list(query);
  }

  @Get('export')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S03 Export CSV (same filters as the list). Audited as company.exported.' })
  @ApiCsvResponse()
  async export(@Query() query: ListCompaniesQueryDto, @Res() res: Response): Promise<void> {
    const { rows, timezone } = await this.companies.exportRows(query, CSV_MAX_ROWS + 1);
    await exportCsv(res, this.audit, {
      entity: 'company',
      entityType: 'company',
      filename: 'companies',
      companyId: null,
      filters: { q: query.q, plan: query.plan?.join(','), state: query.state?.join(','), status: query.status?.join(',') },
      rows,
      timeZone: timezone,
      columns: [
        { header: 'code', value: (r) => r.code },
        { header: 'legal_name', value: (r) => r.legalName },
        { header: 'trading_name', value: (r) => r.tradingName },
        { header: 'abn_last3', value: (r) => r.abnLast3 ?? '' },
        { header: 'state', value: (r) => r.state ?? '' },
        { header: 'plan', value: (r) => r.plan?.name ?? '' },
        { header: 'valid_from', value: (r) => r.validFrom, format: 'date' },
        { header: 'valid_until', value: (r) => r.validUntil, format: 'date' },
        { header: 'paid_stcs_mtd', value: (r) => r.paidStcsMtd, format: 'integer' },
        { header: 'service_fees_mtd_aud', value: (r) => r.serviceFeesMtdCents, format: 'aud' },
        { header: 'status', value: (r) => r.status },
      ],
    });
  }

  @Get('plan-options')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Plans with the version in effect on a date (S04/S22 plan select and preview).' })
  @ApiOkResponse({ type: PlanOptionList })
  planOptions(@Query() query: PlanOptionsQueryDto): Promise<PlanOptionList> {
    return this.companies.planOptions(query.on);
  }

  @Post()
  @RequirePermissions(MANAGE)
  @Idempotent()
  @ApiOperation({ summary: 'S22 create a company and invite its primary administrator. 409 ABN_IN_USE, TRADING_NAME_IN_USE, POSSIBLE_DUPLICATE.' })
  @ApiCreatedResponse({ type: CreatedCompany })
  create(@Body() dto: CreateCompanyDto): Promise<CreatedCompany> {
    return this.lifecycle.create(dto);
  }

  @Get(':companyId')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S04 company detail.' })
  @ApiOkResponse({ type: CompanyDetail })
  detail(@Param('companyId', ParseUUIDPipe) id: string): Promise<CompanyDetail> {
    return this.companies.detail(id);
  }

  @Patch(':companyId')
  @RequirePermissions(MANAGE)
  @ApiOperation({ summary: 'S04 save changes. A reason is required when the administrator, plan or dates change. 409 STALE_VERSION.' })
  @ApiOkResponse({ description: 'Saved.' })
  update(@Param('companyId', ParseUUIDPipe) id: string, @Body() dto: UpdateCompanyDto): Promise<{ id: string; tradingName: string; rowVersion: number }> {
    return this.lifecycle.update(id, dto);
  }

  @Get(':companyId/usage')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S04 monthly usage panel, with Estimated (not billed) units (BRD-p05-25).' })
  @ApiOkResponse({ type: CompanyUsage })
  usage(@Param('companyId', ParseUUIDPipe) id: string, @Query() query: UsageQueryDto): Promise<CompanyUsage> {
    return this.companies.usage(id, query.month);
  }

  @Get(':companyId/status-history')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S04 status history (company_status_history, newest first).' })
  @ApiOkResponse({ type: StatusHistoryList })
  history(@Param('companyId', ParseUUIDPipe) id: string): Promise<StatusHistoryList> {
    return this.companies.history(id);
  }

  @Get(':companyId/admins')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Company Admin role holders, primary first.' })
  @ApiOkResponse({ type: CompanyAdminList })
  admins(@Param('companyId', ParseUUIDPipe) id: string): Promise<CompanyAdminList> {
    return this.companies.admins(id);
  }

  @Post(':companyId/invitations/resend')
  @HttpCode(200)
  @RequirePermissions(MANAGE)
  @ApiOperation({ summary: 'S04 resend the primary administrator invitation. 429 RESEND_LIMIT_REACHED, 409 ALREADY_ACTIVE.' })
  @ApiOkResponse({ type: ResentInvitation })
  resend(@Param('companyId', ParseUUIDPipe) id: string): Promise<ResentInvitation> {
    return this.lifecycle.resendInvitation(id);
  }

  @Get(':companyId/suspension-impact')
  @RequirePermissions(MANAGE)
  @ApiOperation({ summary: 'S23 impact preview.' })
  @ApiOkResponse({ type: SuspensionImpact })
  impact(@Param('companyId', ParseUUIDPipe) id: string): Promise<SuspensionImpact> {
    return this.companies.impact(id);
  }

  @Post(':companyId/suspend')
  @HttpCode(200)
  @RequirePermissions(MANAGE)
  @RequireStepUp()
  @ApiOperation({ summary: 'S23 suspend (restricted mode; members keep sign-in). 409 ALREADY_SUSPENDED, 422 COMPANY_ARCHIVED.' })
  @ApiOkResponse({ type: CompanyStatusChanged })
  suspend(@Param('companyId', ParseUUIDPipe) id: string, @Body() dto: SuspendCompanyDto): Promise<CompanyStatusChanged> {
    return this.lifecycle.suspend(id, dto);
  }

  @Post(':companyId/reactivate')
  @HttpCode(200)
  @RequirePermissions(MANAGE)
  @RequireStepUp()
  @ApiOperation({ summary: 'S04 reactivate a suspended company. 409 NOT_SUSPENDED.' })
  @ApiOkResponse({ type: CompanyStatusChanged })
  reactivate(@Param('companyId', ParseUUIDPipe) id: string, @Body() dto: ReactivateCompanyDto): Promise<CompanyStatusChanged> {
    return this.lifecycle.reactivate(id, dto);
  }

  @Post(':companyId/renew')
  @HttpCode(200)
  @RequirePermissions(MANAGE)
  @ApiOperation({ summary: 'S04 renew: a new subscription period after the current one (or from today when it has ended).' })
  @ApiOkResponse({ type: CompanyStatusChanged })
  renew(@Param('companyId', ParseUUIDPipe) id: string, @Body() dto: RenewCompanyDto): Promise<CompanyStatusChanged> {
    return this.lifecycle.renew(id, dto);
  }

  @Post(':companyId/archive')
  @HttpCode(200)
  @RequirePermissions(MANAGE)
  @RequireStepUp()
  @ApiOperation({ summary: 'S04 archive a suspended or expired company with no open jobs or pending payments. 422 ARCHIVE_BLOCKED.' })
  @ApiOkResponse({ type: CompanyStatusChanged })
  archive(@Param('companyId', ParseUUIDPipe) id: string, @Body() dto: ArchiveCompanyDto): Promise<CompanyStatusChanged> {
    return this.lifecycle.archive(id, dto);
  }
}
