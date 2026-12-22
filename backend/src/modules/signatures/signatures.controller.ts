import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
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
import type { Response } from 'express';
import { CurrentActor, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { ApiCsvResponse, CSV_MAX_ROWS, exportCsv } from '../../common/http/csv';
import { AuditService } from '../../core/audit/audit.service';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import {
  CreateOrderExceptionDto,
  CreateSignatureRequestDto,
  DecideOrderExceptionDto,
  RevokeLinkDto,
  SignatureListQueryDto,
  SignatureRequestPreviewDto,
  SigningSessionDto,
} from './dto/signatures.dto';
import {
  DeclarationDetailResponse,
  DownloadUrlResponse,
  HandoverResponse,
  JobSignaturesResponse,
  LinkOptionsResponse,
  MessagePreviewResponse,
  OrderExceptionResponse,
  SignatureListResponse,
  SignatureRequestResultResponse,
} from './dto/signatures.response';
import { ROLE_LABELS } from './signature-rules';
import { SignaturesListService } from './signatures-list.service';
import { SignaturesService } from './signatures.service';

const jobPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('job', 'Job not found.') });
const declarationPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('declaration', 'Declaration not found.') });
const requestPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('signature_request', 'Signature request not found.') });
const exceptionPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('signature_order_exception', 'Exception not found.') });

const CELL_LABELS: Record<string, string> = {
  signed: 'Signed',
  awaiting: 'Awaiting',
  not_requested: 'Not requested',
  expired: 'Link expired',
  declined: 'Change requested',
  invalidated: 'Re-sign required',
  not_required: 'Not required',
  cancelled: 'Cancelled',
};

/**
 * Company Admin signatures (company-admin-2 C16, C43, UI-CA-07). Company sessions only (403
 * COMPANY_SESSION_REQUIRED for field sessions); reads need signatures.read, actions signatures.request,
 * exception decisions signatures.approve_exception with step-up. Assigned scope sees only jobs the
 * member is on; anything else is 404.
 */
@ApiTags('Signatures')
@Controller()
export class SignaturesController {
  constructor(
    private readonly signatures: SignaturesService,
    private readonly list: SignaturesListService,
    private readonly audit: AuditService,
  ) {}

  @Get('signatures')
  @RequirePermissions('signatures.read')
  @ApiOperation({ summary: 'UI-CA-07 signatures across jobs: one row per job with role cells, link expiry, tab counts.' })
  @ApiOkResponse({ type: SignatureListResponse })
  listAll(@CurrentActor() actor: Actor, @Query() query: SignatureListQueryDto): Promise<SignatureListResponse> {
    return this.list.list(actor, query);
  }

  @Get('signatures/export')
  @RequirePermissions('signatures.read')
  @ApiOperation({ summary: 'UI-CA-07 CSV export (same filters; default tab all). No contact details. Audited as signatures.exported.' })
  @ApiCsvResponse()
  async export(@CurrentActor() actor: Actor, @Query() query: SignatureListQueryDto, @Res() res: Response): Promise<void> {
    const { rows, timezone } = await this.list.exportRows(actor, query, CSV_MAX_ROWS + 1);
    await exportCsv(res, this.audit, {
      entity: 'signatures',
      entityType: 'signature_request',
      filename: 'signatures',
      filters: { tab: query.tab ?? 'all', q: query.q, role: query.role, channel: query.channel, installedFrom: query.installedFrom, installedTo: query.installedTo },
      rows,
      timeZone: timezone,
      columns: [
        { header: 'job_number', value: (r) => r.jobNumber },
        { header: 'job_name', value: (r) => r.jobName ?? '' },
        { header: 'customer', value: (r) => r.customerName ?? '' },
        { header: 'suburb', value: (r) => r.suburb ?? '' },
        { header: 'installation_date', value: (r) => r.installationDate, format: 'date' },
        { header: ROLE_LABELS.installer.toLowerCase(), value: (r) => CELL_LABELS[r.installer.displayStatus] ?? r.installer.displayStatus },
        { header: ROLE_LABELS.designer.toLowerCase(), value: (r) => CELL_LABELS[r.designer.displayStatus] ?? r.designer.displayStatus },
        { header: ROLE_LABELS.electrician.toLowerCase(), value: (r) => CELL_LABELS[r.electrician.displayStatus] ?? r.electrician.displayStatus },
        { header: ROLE_LABELS.customer.toLowerCase(), value: (r) => CELL_LABELS[r.customer.displayStatus] ?? r.customer.displayStatus },
        { header: 'link_expires', value: (r) => r.linkExpiresAt, format: 'datetime' },
      ],
    });
  }

  @Get('jobs/:jobId/signatures')
  @RequirePermissions('signatures.read')
  @ApiOperation({ summary: 'C16 declaration cards per signer, order state (professionals first), exception, wording status.' })
  @ApiOkResponse({ type: JobSignaturesResponse })
  @ApiNotFoundResponse()
  jobSignatures(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<JobSignaturesResponse> {
    return this.signatures.jobSignatures(actor, jobId);
  }

  @Get('jobs/:jobId/declarations/:declarationId')
  @RequirePermissions('signatures.read')
  @ApiOperation({ summary: 'C16 "View declaration": frozen wording, versions, document hash and signatures.' })
  @ApiOkResponse({ type: DeclarationDetailResponse })
  @ApiNotFoundResponse()
  declaration(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('declarationId', declarationPipe) declarationId: string): Promise<DeclarationDetailResponse> {
    return this.signatures.declaration(actor, jobId, declarationId);
  }

  @Get('jobs/:jobId/declarations/:declarationId/file')
  @RequirePermissions('signatures.read')
  @ApiOperation({ summary: 'Signed URL of the declaration PDF (rendered once from the frozen snapshot; access logged).' })
  @ApiOkResponse({ type: DownloadUrlResponse })
  @ApiNotFoundResponse()
  declarationFile(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('declarationId', declarationPipe) declarationId: string): Promise<DownloadUrlResponse> {
    return this.signatures.declarationFile(actor, jobId, declarationId);
  }

  @Post('jobs/:jobId/signature-requests')
  @RequirePermissions('signatures.request')
  @Idempotent()
  @ApiOperation({
    summary:
      'C16 "Request signature" / "Send reminder" (professionals, in-app) and C43 "Send now" (customer link; earlier links revoked, token hashed, sent through the outbox).',
  })
  @ApiCreatedResponse({ type: SignatureRequestResultResponse })
  @ApiConflictResponse({ description: 'PROFESSIONAL_SIGNATURES_OUTSTANDING {waitingFor}, ALREADY_SIGNED, DOCUMENT_CHANGED.' })
  @ApiUnprocessableEntityResponse({ description: 'WORDING_NOT_CONFIGURED, JOB_NOT_SIGNABLE, NOTHING_TO_REQUEST.' })
  request(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Body() dto: CreateSignatureRequestDto,
    @Headers('idempotency-key') key?: string,
  ): Promise<SignatureRequestResultResponse> {
    return this.signatures.request(actor, jobId, dto, key);
  }

  @Get('jobs/:jobId/signature-requests/customer/link-options')
  @RequirePermissions('signatures.request')
  @ApiOperation({ summary: 'C43 form: recipient and contacts, channels, link lifetimes, active link, lock state.' })
  @ApiOkResponse({ type: LinkOptionsResponse })
  @ApiNotFoundResponse()
  linkOptions(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<LinkOptionsResponse> {
    return this.signatures.linkOptions(actor, jobId);
  }

  @Post('jobs/:jobId/signature-requests/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('signatures.request')
  @ApiOperation({ summary: 'C43 message preview from the published platform template; optionally a 30-minute watermarked page preview.' })
  @ApiOkResponse({ type: MessagePreviewResponse })
  preview(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: SignatureRequestPreviewDto): Promise<MessagePreviewResponse> {
    return this.signatures.preview(actor, jobId, dto);
  }

  @Post('jobs/:jobId/signature-requests/:requestId/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('signatures.request')
  @ApiOperation({ summary: 'C16 "Cancel link": revoke the active customer link.' })
  @ApiNoContentResponse()
  @ApiUnprocessableEntityResponse({ description: 'NO_ACTIVE_LINK.' })
  async revoke(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Param('requestId', requestPipe) requestId: string,
    @Body() dto: RevokeLinkDto,
  ): Promise<void> {
    await this.signatures.revoke(actor, jobId, requestId, dto.reason);
  }

  @Post('jobs/:jobId/signing-sessions')
  @RequirePermissions('signatures.request')
  @ApiOperation({ summary: 'C16 "In-person signing": single-use handover link witnessed by the caller (setting signing.handoverMinutes).' })
  @ApiCreatedResponse({ type: HandoverResponse })
  @ApiConflictResponse({ description: 'PROFESSIONAL_SIGNATURES_OUTSTANDING, ALREADY_SIGNED.' })
  handover(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() _dto: SigningSessionDto): Promise<HandoverResponse> {
    return this.signatures.handover(actor, jobId);
  }

  @Post('jobs/:jobId/signature-order-exceptions')
  @RequirePermissions('signatures.request')
  @Idempotent()
  @ApiOperation({ summary: 'Ask to let the customer sign before the professionals (documented reason from settings).' })
  @ApiCreatedResponse({ type: OrderExceptionResponse })
  @ApiUnprocessableEntityResponse({ description: 'EXCEPTIONS_NOT_CONFIGURED, NOT_NEEDED.' })
  requestException(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Body() dto: CreateOrderExceptionDto,
    @Headers('idempotency-key') key?: string,
  ): Promise<OrderExceptionResponse> {
    return this.signatures.requestException(actor, jobId, dto, key);
  }

  @Post('jobs/:jobId/signature-order-exceptions/:exceptionId/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('signatures.approve_exception')
  @RequireStepUp()
  @ApiOperation({ summary: 'Approve a signing-order exception (not your own request).' })
  @ApiOkResponse({ type: OrderExceptionResponse })
  @ApiForbiddenResponse({ description: 'SELF_APPROVAL, STEP_UP_REQUIRED.' })
  approve(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('exceptionId', exceptionPipe) id: string, @Body() dto: DecideOrderExceptionDto): Promise<OrderExceptionResponse> {
    return this.signatures.decideException(actor, jobId, id, 'approve', dto.note);
  }

  @Post('jobs/:jobId/signature-order-exceptions/:exceptionId/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('signatures.approve_exception')
  @RequireStepUp()
  @ApiOperation({ summary: 'Reject a signing-order exception (note required).' })
  @ApiOkResponse({ type: OrderExceptionResponse })
  reject(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('exceptionId', exceptionPipe) id: string, @Body() dto: DecideOrderExceptionDto): Promise<OrderExceptionResponse> {
    return this.signatures.decideException(actor, jobId, id, 'reject', dto.note);
  }

  @Post('jobs/:jobId/signature-order-exceptions/:exceptionId/revoke')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('signatures.approve_exception')
  @RequireStepUp()
  @ApiOperation({ summary: 'Revoke a pending or approved exception (reason required); an exception-only customer link is cancelled.' })
  @ApiOkResponse({ type: OrderExceptionResponse })
  revokeException(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('exceptionId', exceptionPipe) id: string, @Body() dto: DecideOrderExceptionDto): Promise<OrderExceptionResponse> {
    return this.signatures.decideException(actor, jobId, id, 'revoke', dto.note);
  }

  @Post('jobs/:jobId/signature-order-exceptions/:exceptionId/withdraw')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('signatures.request')
  @ApiOperation({ summary: 'Withdraw your own pending exception request.' })
  @ApiOkResponse({ type: OrderExceptionResponse })
  withdraw(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('exceptionId', exceptionPipe) id: string): Promise<OrderExceptionResponse> {
    return this.signatures.decideException(actor, jobId, id, 'withdraw');
  }
}
