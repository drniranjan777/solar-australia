import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import { RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import { ApiCsvResponse } from '../../common/http/csv';
import { Idempotent } from '../../core/idempotency';
import { CreditAdjustmentsService } from './credit-adjustments.service';
import {
  ApproveCreditAdjustmentDto,
  CreditAdjustmentListQueryDto,
  CreditStatementQueryDto,
  LedgerCompanyQueryDto,
  LedgerEntriesQueryDto,
  LedgerPeriodQueryDto,
  RejectCreditAdjustmentDto,
  RequestCreditAdjustmentDto,
  WithdrawCreditAdjustmentDto,
} from './dto/ledger.dto';
import {
  CompanyCredits,
  CreatedCreditAdjustment,
  CreditAdjustmentDetail,
  CreditAdjustmentPage,
  CreditStatement,
  LedgerCompanyOptionList,
  LedgerEntryPage,
  LedgerSummary,
  ReviewerList,
} from './dto/ledger.response';
import { LedgerReadService } from './ledger-read.service';

/** S14 STC usage ledger. */
@ApiTags('Usage ledger')
@Controller('platform/ledger')
export class PlatformLedgerController {
  constructor(private readonly read: LedgerReadService) {}

  @Get('summary')
  @RequirePermissions('platform.ledger.read')
  @ApiOperation({ summary: 'S14 KPIs: paid, reserved, reversed, available credits and estimated (not billed) units' })
  @ApiOkResponse({ type: LedgerSummary })
  summary(@Query() query: LedgerPeriodQueryDto): Promise<LedgerSummary> {
    return this.read.summary(query);
  }

  @Get('entries')
  @RequirePermissions('platform.ledger.read')
  @ApiOperation({ summary: 'S14 ledger rows (payments, reversals, reservations, adjustments, allowances, expiries)' })
  @ApiOkResponse({ type: LedgerEntryPage })
  entries(@Query() query: LedgerEntriesQueryDto): Promise<LedgerEntryPage> {
    return this.read.entries(query);
  }

  @Get('entries/export')
  @RequirePermissions('platform.ledger.read')
  @ApiOperation({ summary: 'S14 "Export CSV" with the current filters (audited as ledger.exported)' })
  @ApiCsvResponse('CSV file (UTF-8 with BOM), at most billing.ledgerExportMaxRows rows.')
  async export(@Query() query: LedgerEntriesQueryDto, @Res() res: Response): Promise<void> {
    await this.read.exportEntries(res, query);
  }

  @Get('companies')
  @RequireAnyPermission('platform.ledger.read', 'platform.ledger.adjust')
  @ApiOperation({ summary: 'Company picker for the ledger filter and S25 (up to 20 matches)' })
  @ApiOkResponse({ type: LedgerCompanyOptionList })
  async companies(@Query() query: LedgerCompanyQueryDto): Promise<LedgerCompanyOptionList> {
    return { items: await this.read.companyOptions(query.q, query.activeOnly === 'true') };
  }
}

/** S25 request and S14-A review of credit adjustments. */
@ApiTags('Usage ledger')
@Controller('platform')
export class CreditAdjustmentsController {
  constructor(
    private readonly read: LedgerReadService,
    private readonly adjustments: CreditAdjustmentsService,
  ) {}

  @Get('companies/:companyId/credits')
  @RequireAnyPermission('platform.ledger.read', 'platform.ledger.adjust')
  @ApiOperation({ summary: 'Company credit position (S25 balance panel; estimated units per BRD p5)' })
  @ApiOkResponse({ type: CompanyCredits })
  credits(@Param('companyId', ParseUUIDPipe) companyId: string): Promise<CompanyCredits> {
    return this.read.companyCredits(companyId);
  }

  @Post('companies/:companyId/credit-adjustments')
  @RequirePermissions('platform.ledger.adjust')
  @Idempotent()
  @ApiOperation({ summary: 'S25 "Request approval": a pending adjustment for a named second reviewer' })
  @ApiCreatedResponse({ type: CreatedCreditAdjustment })
  @ApiConflictResponse({ description: 'REFERENCE_IN_USE' })
  @ApiUnprocessableEntityResponse({ description: 'INSUFFICIENT_CREDITS, COMPANY_ARCHIVED' })
  request(@Param('companyId', ParseUUIDPipe) companyId: string, @Body() dto: RequestCreditAdjustmentDto): Promise<CreatedCreditAdjustment> {
    return this.adjustments.request(companyId, dto);
  }

  @Get('credit-adjustments/reviewers')
  @RequirePermissions('platform.ledger.adjust')
  @ApiOperation({ summary: 'S25 "Second reviewer" options (active approvers other than you)' })
  @ApiOkResponse({ type: ReviewerList })
  async reviewers(): Promise<ReviewerList> {
    return { items: await this.adjustments.reviewers() };
  }

  @Get('credit-adjustments')
  @RequirePermissions('platform.ledger.read')
  @ApiOkResponse({ type: CreditAdjustmentPage })
  list(@Query() query: CreditAdjustmentListQueryDto): Promise<CreditAdjustmentPage> {
    return this.adjustments.list(query);
  }

  @Get('credit-adjustments/:adjustmentId')
  @RequireAnyPermission('platform.ledger.read', 'platform.ledger.adjust', 'platform.ledger.approve')
  @ApiOkResponse({ type: CreditAdjustmentDetail })
  get(@Param('adjustmentId') adjustmentId: string): Promise<CreditAdjustmentDetail> {
    return this.adjustments.get(adjustmentId);
  }

  @Post('credit-adjustments/:adjustmentId/approve')
  @RequirePermissions('platform.ledger.approve')
  @RequireStepUp()
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'S14-A approve: posts the ledger entry under the balance lock (named reviewer only)' })
  @ApiOkResponse({ type: CreditAdjustmentDetail })
  @ApiForbiddenResponse({ description: 'SELF_APPROVAL_NOT_ALLOWED, NOT_NAMED_REVIEWER, STEP_UP_REQUIRED' })
  @ApiUnprocessableEntityResponse({ description: 'INSUFFICIENT_CREDITS' })
  approve(@Param('adjustmentId') adjustmentId: string, @Body() dto: ApproveCreditAdjustmentDto): Promise<CreditAdjustmentDetail> {
    return this.adjustments.approve(adjustmentId, dto.rowVersion, dto.note);
  }

  @Post('credit-adjustments/:adjustmentId/reject')
  @RequirePermissions('platform.ledger.approve')
  @HttpCode(200)
  @ApiOkResponse({ type: CreditAdjustmentDetail })
  @ApiForbiddenResponse({ description: 'SELF_APPROVAL_NOT_ALLOWED, NOT_NAMED_REVIEWER' })
  reject(@Param('adjustmentId') adjustmentId: string, @Body() dto: RejectCreditAdjustmentDto): Promise<CreditAdjustmentDetail> {
    return this.adjustments.reject(adjustmentId, dto.rowVersion, dto.note);
  }

  @Post('credit-adjustments/:adjustmentId/withdraw')
  @RequirePermissions('platform.ledger.adjust')
  @HttpCode(200)
  @ApiOkResponse({ type: CreditAdjustmentDetail })
  @ApiForbiddenResponse({ description: 'NOT_REQUESTER' })
  withdraw(@Param('adjustmentId') adjustmentId: string, @Body() dto: WithdrawCreditAdjustmentDto): Promise<CreditAdjustmentDetail> {
    return this.adjustments.withdraw(adjustmentId, dto.rowVersion);
  }
}

/** Company credit statement (Company Admin billing pages; tenant-scoped by RLS). */
@ApiTags('Billing')
@Controller('billing/credits/ledger')
export class CompanyCreditLedgerController {
  constructor(private readonly read: LedgerReadService) {}

  @Get()
  @RequirePermissions('billing.read')
  @ApiOperation({ summary: 'Prepaid credit statement and balance of your company' })
  @ApiOkResponse({ type: CreditStatement })
  statement(@Query() query: CreditStatementQueryDto): Promise<CreditStatement> {
    return this.read.statement(query);
  }

  @Get('export')
  @RequirePermissions('billing.read')
  @ApiCsvResponse()
  async export(@Query() query: CreditStatementQueryDto, @Res() res: Response): Promise<void> {
    await this.read.exportStatement(res, query);
  }
}
