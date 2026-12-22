import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/auth/decorators';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import {
  CompanyListSupportRequestsQueryDto,
  CreateSupportRequestDto,
  DecideSupportRequestDto,
  EndSupportAccessDto,
  ListSupportRequestsQueryDto,
} from './dto/support-access.dto';
import {
  CompanySupportRequestDetail,
  CompanySupportRequestPage,
  ScopedResource,
  SupportCompanySummary,
  SupportDecisionResult,
  SupportRequestDetail,
  SupportRequestOptions,
  SupportRequestPage,
  SupportRequestSummary,
} from './dto/support-access.response';
import { SupportAccessService } from './support-access.service';
import { SupportRequestsService } from './support-requests.service';

const REQUEST = 'platform.support.request';
const ACCESS = 'platform.support.access';

/** S20 / S20-A: temporary, company-approved support access (platform side). */
@ApiTags('Platform · Support access')
@ApiBearerAuth()
@Controller('platform/support-access')
export class PlatformSupportAccessController {
  constructor(private readonly support: SupportAccessService) {}

  @Get('options')
  @RequirePermissions(REQUEST)
  @ApiOperation({ summary: 'S20 form options: durations (support.durationOptionsMinutes), scopes and eligible companies.' })
  @ApiOkResponse({ type: SupportRequestOptions })
  options(): Promise<SupportRequestOptions> {
    return this.support.options();
  }

  @Get('companies/:companyId/summary')
  @RequirePermissions(REQUEST)
  @ApiOperation({ summary: 'S20 Access limits for a company: approver roles, its pending or active request and the lapse window.' })
  @ApiOkResponse({ type: SupportCompanySummary })
  companySummary(@Param('companyId', ParseUUIDPipe) companyId: string): Promise<SupportCompanySummary> {
    return this.support.companySummary(companyId);
  }

  @Get('requests')
  @RequirePermissions(REQUEST)
  @ApiOperation({ summary: 'S20 support requests (newest first).' })
  @ApiOkResponse({ type: SupportRequestPage })
  list(@Query() query: ListSupportRequestsQueryDto): Promise<SupportRequestPage> {
    return this.support.list(query);
  }

  @Post('requests')
  @RequirePermissions(REQUEST)
  @Idempotent()
  @ApiOperation({ summary: 'S20 request access: notifies the company approvers. 409 DUPLICATE_SUPPORT_REQUEST, TICKET_IN_USE.' })
  @ApiCreatedResponse({ type: SupportRequestSummary })
  create(@Body() dto: CreateSupportRequestDto): Promise<SupportRequestSummary> {
    return this.support.create(dto);
  }

  @Get('requests/:requestId')
  @RequirePermissions(REQUEST)
  @ApiOperation({ summary: 'S20-A request detail with the access log.' })
  @ApiOkResponse({ type: SupportRequestDetail })
  detail(@Param('requestId', ParseUUIDPipe) id: string): Promise<SupportRequestDetail> {
    return this.support.detail(id);
  }

  @Post('requests/:requestId/withdraw')
  @HttpCode(200)
  @RequirePermissions(REQUEST)
  @ApiOperation({ summary: 'S20-A withdraw a pending request. 409 NOT_PENDING.' })
  @ApiOkResponse({ type: SupportRequestSummary })
  withdraw(@Param('requestId', ParseUUIDPipe) id: string): Promise<SupportRequestSummary> {
    return this.support.withdraw(id);
  }

  @Post('requests/:requestId/end')
  @HttpCode(200)
  @RequirePermissions(REQUEST)
  @ApiOperation({ summary: 'S20-A end active access now. 409 NOT_ACTIVE.' })
  @ApiOkResponse({ type: SupportRequestSummary })
  end(@Param('requestId', ParseUUIDPipe) id: string, @Body() dto: EndSupportAccessDto): Promise<SupportRequestSummary> {
    return this.support.end(id, dto);
  }

  @Get('requests/:requestId/resource')
  @RequirePermissions(ACCESS)
  @ApiOperation({ summary: 'S20-A scoped read-only view under an active grant (no files or images). Logged. 403 GRANT_NOT_ACTIVE.' })
  @ApiOkResponse({ type: ScopedResource })
  resource(@Param('requestId', ParseUUIDPipe) id: string): Promise<ScopedResource> {
    return this.support.resource(id);
  }
}

/** C51: the company decides on support requests (tenant scope). */
@ApiTags('Support requests')
@ApiBearerAuth()
@Controller('support-requests')
export class SupportRequestsController {
  constructor(private readonly requests: SupportRequestsService) {}

  @Get()
  @RequirePermissions('support.approve')
  @ApiOperation({ summary: 'C51 support request history of the company.' })
  @ApiOkResponse({ type: CompanySupportRequestPage })
  list(@Query() query: CompanyListSupportRequestsQueryDto): Promise<CompanySupportRequestPage> {
    return this.requests.list(query);
  }

  @Get(':requestId')
  @RequirePermissions('support.approve')
  @ApiOperation({ summary: 'C51 support request.' })
  @ApiOkResponse({ type: CompanySupportRequestDetail })
  detail(@Param('requestId', ParseUUIDPipe) id: string): Promise<CompanySupportRequestDetail> {
    return this.requests.detail(id);
  }

  @Post(':requestId/grant')
  @HttpCode(200)
  @RequirePermissions('support.approve')
  @ApiOperation({ summary: 'C51 grant access for the requested duration. 409 NOT_PENDING, REQUEST_EXPIRED.' })
  @ApiOkResponse({ type: SupportDecisionResult })
  grant(@Param('requestId', ParseUUIDPipe) id: string): Promise<SupportDecisionResult> {
    return this.requests.grant(id);
  }

  @Post(':requestId/decline')
  @HttpCode(200)
  @RequirePermissions('support.approve')
  @ApiOperation({ summary: 'C51 decline. 409 NOT_PENDING, REQUEST_EXPIRED.' })
  @ApiOkResponse({ type: SupportDecisionResult })
  decline(@Param('requestId', ParseUUIDPipe) id: string, @Body() dto: DecideSupportRequestDto): Promise<SupportDecisionResult> {
    return this.requests.decline(id, dto);
  }

  @Post(':requestId/revoke')
  @HttpCode(200)
  @RequirePermissions('support.approve')
  @ApiOperation({ summary: 'C51 revoke active access early (BRD p5). 409 NOT_ACTIVE.' })
  @ApiOkResponse({ type: SupportDecisionResult })
  revoke(@Param('requestId', ParseUUIDPipe) id: string, @Body() dto: DecideSupportRequestDto): Promise<SupportDecisionResult> {
    return this.requests.revoke(id, dto);
  }
}
