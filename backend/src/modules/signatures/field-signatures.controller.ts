import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { FieldHandoverDto, FieldSendLinkDto, FieldSignatureDto, FieldSignatureIssueDto } from './dto/signatures.dto';
import {
  FieldDesignReviewResponse,
  FieldHandoverResponse,
  FieldJobSignaturesResponse,
  FieldLinkSentResponse,
  FieldSignatureIssueResponse,
  FieldSignatureRequestResponse,
  LinkOptionsResponse,
  ProfessionalSignatureResult,
} from './dto/signatures.response';
import { FieldSignatureRequestsService } from './field-signature-requests.service';
import { SignaturesService } from './signatures.service';

const jobPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('job', 'Job not found.') });
const requestPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('signature_request', 'Signature request not found.') });

const SIGNING_PERMISSIONS = ['signatures.read', 'signatures.sign_installer', 'signatures.sign_designer', 'signatures.sign_electrician'] as const;

/**
 * Field app signatures (field-app-1 M17, M18, M44, M53; field-app-2 M37). Field sessions only (403
 * FIELD_SESSION_REQUIRED) and assigned work only: a job the caller is not on, or another signer's
 * request, is 404. Professionals sign only their own role and version with a valid credential.
 */
@ApiTags('Field signatures')
@Controller('field')
export class FieldSignaturesController {
  constructor(
    private readonly signatures: SignaturesService,
    private readonly requests: FieldSignatureRequestsService,
  ) {}

  @Get('jobs/:jobId/signatures')
  @RequireAnyPermission(...SIGNING_PERMISSIONS)
  @ApiOperation({ summary: 'M17 signer rows (two installers → two rows), counts and the customer lock / link state.' })
  @ApiOkResponse({ type: FieldJobSignaturesResponse })
  @ApiNotFoundResponse()
  jobSignatures(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<FieldJobSignaturesResponse> {
    return this.signatures.fieldJobSignatures(actor, jobId);
  }

  @Get('signature-requests/:requestId')
  @RequireAnyPermission(...SIGNING_PERMISSIONS)
  @ApiOperation({ summary: 'M18 / M44 / M53: the caller’s own declaration with the credential snapshot and canSign.' })
  @ApiOkResponse({ type: FieldSignatureRequestResponse })
  @ApiNotFoundResponse()
  request(@CurrentActor() actor: Actor, @Param('requestId', requestPipe) requestId: string): Promise<FieldSignatureRequestResponse> {
    return this.signatures.fieldRequest(actor, requestId);
  }

  @Post('signature-requests/:requestId/signatures')
  @RequireAnyPermission('signatures.sign_installer', 'signatures.sign_designer', 'signatures.sign_electrician')
  @ApiOperation({ summary: 'Professional signature (strokes + PNG + hash, server time). Replays with the same clientSignatureId return the first result.' })
  @ApiCreatedResponse({ type: ProfessionalSignatureResult })
  @ApiConflictResponse({ description: 'DOCUMENT_CHANGED, ALREADY_SIGNED.' })
  @ApiForbiddenResponse({ description: 'CREDENTIAL_INVALID, FORBIDDEN.' })
  sign(@CurrentActor() actor: Actor, @Param('requestId', requestPipe) requestId: string, @Body() dto: FieldSignatureDto): Promise<ProfessionalSignatureResult> {
    return this.signatures.fieldSign(actor, requestId, dto);
  }

  @Post('signature-requests/:requestId/issues')
  @RequireAnyPermission('evidence.raise_issue', 'signatures.sign_installer', 'signatures.sign_designer', 'signatures.sign_electrician')
  @Idempotent()
  @HttpCode(201)
  @ApiOperation({
    summary:
      'M18 "Report incorrect details", M44 / M53 "Request a correction" (declaration_issue) and M25 "Report mismatch" (design_mismatch, designer): raises a REQ- issue for the office; the request stays pending. Signer = caller. Idempotent on clientRequestId.',
  })
  @ApiCreatedResponse({ type: FieldSignatureIssueResponse })
  @ApiConflictResponse({ description: 'ALREADY_SIGNED, REQUEST_CLOSED, CLIENT_ID_IN_USE.' })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED (reason not offered for the role, fields), JOB_NOT_ACTIVE.' })
  @ApiForbiddenResponse({ description: 'FIELD_SESSION_REQUIRED, FORBIDDEN.' })
  @ApiNotFoundResponse({ description: 'Another signer’s request, a job the caller is not actively on, or another company.' })
  reportIssue(@CurrentActor() actor: Actor, @Param('requestId', requestPipe) requestId: string, @Body() dto: FieldSignatureIssueDto): Promise<FieldSignatureIssueResponse> {
    return this.requests.reportIssue(actor, requestId, dto);
  }

  @Get('jobs/:jobId/design-review')
  @RequireAnyPermission(...SIGNING_PERMISSIONS)
  @ApiOperation({ summary: 'M25 designer review: design summary from the job equipment snapshot, the current design document and the caller’s designer declaration request.' })
  @ApiOkResponse({ type: FieldDesignReviewResponse })
  @ApiForbiddenResponse({ description: 'FIELD_SESSION_REQUIRED, NOT_JOB_DESIGNER (on the job in another role).' })
  @ApiNotFoundResponse()
  designReview(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<FieldDesignReviewResponse> {
    return this.requests.designReview(actor, jobId);
  }

  @Get('jobs/:jobId/customer-signing/link-options')
  @RequirePermissions('signatures.request')
  @ApiOperation({ summary: 'M37 form: customer contacts on record, channels, lifetimes, active link, lock state.' })
  @ApiOkResponse({ type: LinkOptionsResponse })
  linkOptions(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<LinkOptionsResponse> {
    return this.signatures.linkOptions(actor, jobId);
  }

  @Post('jobs/:jobId/customer-signing/links')
  @RequirePermissions('signatures.request')
  @ApiOperation({ summary: 'M37 send a secure link to the customer contacts on record (earlier links revoked). clientRequestId makes retries safe.' })
  @ApiCreatedResponse({ type: FieldLinkSentResponse })
  @ApiConflictResponse({ description: 'CUSTOMER_LOCKED {waitingFor}.' })
  sendLink(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: FieldSendLinkDto): Promise<FieldLinkSentResponse> {
    return this.signatures.fieldSendLink(actor, jobId, dto.channel, dto.ttlHours, dto.signatureRequestId, dto.clientRequestId);
  }

  @Post('jobs/:jobId/customer-signing/handover')
  @RequirePermissions('signatures.request')
  @ApiOperation({ summary: 'M17 "Hand over to customer": single-use in-person session witnessed by the caller.' })
  @ApiCreatedResponse({ type: FieldHandoverResponse })
  @ApiConflictResponse({ description: 'CUSTOMER_LOCKED {waitingFor}.' })
  handover(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Body() dto: FieldHandoverDto): Promise<FieldHandoverResponse> {
    return this.signatures.fieldHandover(actor, jobId, dto.signatureRequestId);
  }
}
