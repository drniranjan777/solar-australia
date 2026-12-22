import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseEnumPipe, Post } from '@nestjs/common';
import { ApiAcceptedResponse, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth/decorators';
import { ValidationFailedError } from '../../common/errors/app-errors';
import { isValidAbn } from '../../common/validation/au';
import { TERMS_DOCUMENT_KINDS, type TermsDocumentKind } from '../../database/schema';
import { CredentialThrottle } from '../auth/credential-throttle';
import { ConfirmSignupDto, CreateEnquiryDto, CreateSignupDto } from './dto/website.dto';
import { AbnLookupResponse, LegalDocumentResponse, SignupConfirmedResponse, SignupReceivedResponse, WebsiteConfigResponse } from './dto/website.response';
import { WebsiteService } from './website.service';

const KINDS = Object.fromEntries(TERMS_DOCUMENT_KINDS.map((k) => [k, k]));

/** Public endpoints of the marketing website (website/). */
@ApiTags('Website')
@Controller('website')
export class WebsiteController {
  constructor(private readonly website: WebsiteService) {}

  @Public()
  @Get('config')
  @ApiOperation({ summary: 'What the website shows: open sign-up, link lifetimes, support address and (when switched on) plans' })
  @ApiOkResponse({ type: WebsiteConfigResponse })
  config(): Promise<WebsiteConfigResponse> {
    return this.website.config();
  }

  @Public()
  @Get('legal/:kind')
  @ApiParam({ name: 'kind', enum: TERMS_DOCUMENT_KINDS })
  @ApiOperation({ summary: 'Published terms of use or privacy notice. 404 while none is published.' })
  @ApiOkResponse({ type: LegalDocumentResponse })
  legal(@Param('kind', new ParseEnumPipe(KINDS)) kind: TermsDocumentKind): Promise<LegalDocumentResponse> {
    return this.website.legal(kind);
  }

  @Public()
  @CredentialThrottle()
  @Get('abn/:abn')
  @ApiOperation({ summary: 'Look an ABN up in the Australian Business Register' })
  @ApiOkResponse({ type: AbnLookupResponse })
  async abn(@Param('abn') value: string): Promise<AbnLookupResponse> {
    if (!isValidAbn(value)) throw ValidationFailedError.field('abn', 'Enter a valid 11-digit ABN');
    return this.website.lookupAbn(value.replace(/\s+/g, ''));
  }

  @Public()
  @CredentialThrottle()
  @Post('signups')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Request a company account; the emailed link turns it on. The answer never says whether the email is known.' })
  @ApiAcceptedResponse({ type: SignupReceivedResponse })
  signUp(@Body() dto: CreateSignupDto): Promise<SignupReceivedResponse> {
    return this.website.signUp(dto);
  }

  @Public()
  @CredentialThrottle()
  @Post('signups/confirm')
  @ApiOperation({ summary: 'Confirm the emailed link with the chosen password; creates the company and its first administrator' })
  @ApiCreatedResponse({ type: SignupConfirmedResponse })
  confirm(@Body() dto: ConfirmSignupDto): Promise<SignupConfirmedResponse> {
    return this.website.confirm(dto);
  }

  @Public()
  @CredentialThrottle()
  @Post('enquiries')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Book a demo or send a message' })
  @ApiAcceptedResponse()
  enquiry(@Body() dto: CreateEnquiryDto): Promise<void> {
    return this.website.createEnquiry(dto);
  }
}
