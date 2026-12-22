import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { PageQueryDto } from '../../common/http/pagination';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import {
  CreatePrivacyRequestDto,
  DecidePrivacyRequestDto,
  LegalHoldQueryDto,
  PlaceLegalHoldDto,
  PrivacyRequestQueryDto,
  PrivacyVersionDto,
  RecordDisclosureDto,
  ReleaseLegalHoldDto,
  VerifyIdentityDto,
} from './dto/privacy.dto';
import {
  DisclosureItem,
  DisclosurePage,
  LegalHoldItem,
  LegalHoldPage,
  PrivacyApproverList,
  PrivacyDownload,
  PrivacyRequestDetail,
  PrivacyRequestPage,
  RetentionSchedule,
} from './dto/privacy.response';
import { PrivacyService } from './privacy.service';

const requestPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('privacy_request', 'Request not found.') });
const holdPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('legal_hold', 'Legal hold not found.') });

/** Personal-data requests, legal holds, the disclosure log and the retention schedule of one company (BRD p14). */
@ApiTags('Privacy')
@Controller('privacy')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('requests')
  @RequirePermissions('privacy.read')
  @ApiOkResponse({ type: PrivacyRequestPage })
  list(@CurrentActor() actor: Actor, @Query() query: PrivacyRequestQueryDto): Promise<PrivacyRequestPage> {
    return this.privacy.list(actor, query);
  }

  @Post('requests')
  @RequirePermissions('privacy.manage')
  @Idempotent()
  @ApiCreatedResponse({ type: PrivacyRequestDetail })
  @ApiConflictResponse({ description: 'REQUEST_OPEN: an open request of this kind exists for the customer.' })
  @ApiNotFoundResponse({ description: 'The customer belongs to another company or does not exist.' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreatePrivacyRequestDto): Promise<PrivacyRequestDetail> {
    return this.privacy.create(actor, dto);
  }

  @Get('requests/:requestId')
  @RequirePermissions('privacy.read')
  @ApiOkResponse({ type: PrivacyRequestDetail })
  @ApiNotFoundResponse()
  get(@CurrentActor() actor: Actor, @Param('requestId', requestPipe) id: string): Promise<PrivacyRequestDetail> {
    return this.privacy.get(actor, id);
  }

  @Post('requests/:requestId/identity')
  @RequirePermissions('privacy.manage')
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: PrivacyRequestDetail })
  identity(@CurrentActor() actor: Actor, @Param('requestId', requestPipe) id: string, @Body() dto: VerifyIdentityDto): Promise<PrivacyRequestDetail> {
    return this.privacy.verifyIdentity(actor, id, dto);
  }

  @Post('requests/:requestId/submit')
  @RequirePermissions('privacy.manage')
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: PrivacyRequestDetail })
  @ApiUnprocessableEntityResponse({ description: 'IDENTITY_NOT_VERIFIED.' })
  submit(@CurrentActor() actor: Actor, @Param('requestId', requestPipe) id: string, @Body() dto: PrivacyVersionDto): Promise<PrivacyRequestDetail> {
    return this.privacy.submit(actor, id, dto);
  }

  @Post('requests/:requestId/approve')
  @RequirePermissions('privacy.approve')
  @RequireStepUp()
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: PrivacyRequestDetail })
  @ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED, OWN_REQUEST.' })
  @ApiUnprocessableEntityResponse({ description: 'LEGAL_HOLD.' })
  approve(@CurrentActor() actor: Actor, @Param('requestId', requestPipe) id: string, @Body() dto: DecidePrivacyRequestDto): Promise<PrivacyRequestDetail> {
    return this.privacy.approve(actor, id, dto);
  }

  @Post('requests/:requestId/reject')
  @RequirePermissions('privacy.approve')
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: PrivacyRequestDetail })
  reject(@CurrentActor() actor: Actor, @Param('requestId', requestPipe) id: string, @Body() dto: DecidePrivacyRequestDto): Promise<PrivacyRequestDetail> {
    return this.privacy.reject(actor, id, dto);
  }

  @Post('requests/:requestId/withdraw')
  @RequirePermissions('privacy.manage')
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: PrivacyRequestDetail })
  withdraw(@CurrentActor() actor: Actor, @Param('requestId', requestPipe) id: string, @Body() dto: DecidePrivacyRequestDto): Promise<PrivacyRequestDetail> {
    return this.privacy.withdraw(actor, id, dto);
  }

  @Post('requests/:requestId/complete')
  @RequirePermissions('privacy.approve')
  @RequireStepUp()
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'Carry out an approved request: build the export, apply the correction, delete or de-identify' })
  @ApiOkResponse({ type: PrivacyRequestDetail })
  @ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED.' })
  @ApiUnprocessableEntityResponse({ description: 'LEGAL_HOLD, OPEN_JOBS (a customer with open jobs cannot be deleted or de-identified).' })
  complete(@CurrentActor() actor: Actor, @Param('requestId', requestPipe) id: string, @Body() dto: PrivacyVersionDto): Promise<PrivacyRequestDetail> {
    return this.privacy.complete(actor, id, dto);
  }

  @Get('requests/:requestId/package-url')
  @RequirePermissions('privacy.approve')
  @RequireStepUp()
  @ApiOkResponse({ type: PrivacyDownload })
  @ApiNotFoundResponse()
  @ApiUnprocessableEntityResponse({ description: 'EXPORT_EXPIRED.' })
  packageUrl(@CurrentActor() actor: Actor, @Param('requestId', requestPipe) id: string): Promise<PrivacyDownload> {
    return this.privacy.packageUrl(actor, id);
  }

  @Get('approvers')
  @RequirePermissions('privacy.manage')
  @ApiOkResponse({ type: PrivacyApproverList })
  approvers(@CurrentActor() actor: Actor): Promise<PrivacyApproverList> {
    return this.privacy.approvers(actor);
  }

  @Get('legal-holds')
  @RequirePermissions('privacy.read')
  @ApiOkResponse({ type: LegalHoldPage })
  holds(@CurrentActor() actor: Actor, @Query() query: LegalHoldQueryDto): Promise<LegalHoldPage> {
    return this.privacy.holds(actor, query);
  }

  @Post('legal-holds')
  @RequirePermissions('privacy.manage')
  @Idempotent()
  @ApiCreatedResponse({ type: LegalHoldItem })
  @ApiNotFoundResponse()
  placeHold(@CurrentActor() actor: Actor, @Body() dto: PlaceLegalHoldDto): Promise<LegalHoldItem> {
    return this.privacy.placeHold(actor, dto);
  }

  @Post('legal-holds/:holdId/release')
  @RequirePermissions('privacy.approve')
  @RequireStepUp()
  @Idempotent()
  @HttpCode(200)
  @ApiOkResponse({ type: LegalHoldItem })
  @ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED, OWN_REQUEST (the person who placed a hold cannot release it).' })
  releaseHold(@CurrentActor() actor: Actor, @Param('holdId', holdPipe) id: string, @Body() dto: ReleaseLegalHoldDto): Promise<LegalHoldItem> {
    return this.privacy.releaseHold(actor, id, dto);
  }

  @Get('disclosures')
  @RequirePermissions('privacy.read')
  @ApiOkResponse({ type: DisclosurePage })
  disclosures(@CurrentActor() actor: Actor, @Query() query: PageQueryDto): Promise<DisclosurePage> {
    return this.privacy.disclosures(actor, query);
  }

  @Post('disclosures')
  @RequirePermissions('privacy.manage')
  @RequireStepUp()
  @Idempotent()
  @ApiOperation({ summary: 'Log a disclosure to an authority or another third party (append-only)' })
  @ApiCreatedResponse({ type: DisclosureItem })
  @ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED.' })
  @ApiNotFoundResponse()
  recordDisclosure(@CurrentActor() actor: Actor, @Body() dto: RecordDisclosureDto): Promise<DisclosureItem> {
    return this.privacy.recordDisclosure(actor, dto);
  }

  @Get('retention')
  @RequirePermissions('privacy.read')
  @ApiOkResponse({ type: RetentionSchedule })
  retention(@CurrentActor() actor: Actor): Promise<RetentionSchedule> {
    return this.privacy.retention(actor);
  }
}
