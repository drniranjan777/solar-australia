import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, Res } from '@nestjs/common';
import { ApiAcceptedResponse, ApiConflictResponse, ApiCreatedResponse, ApiGoneResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentSigning, Public, SigningRoute } from '../../common/auth/decorators';
import { RequestContext, type SigningPrincipal } from '../../common/context/request-context';
import { CustomerSignatureDto, DeclineDto, VerificationCodeDto, VerifyCodeDto } from './dto/signatures.dto';
import { SigningCompleteResponse, SigningSummaryResponse } from './dto/signatures.response';
import { SIGNING_COOKIE, SigningService } from './signing.service';

function cookieOf(req: Request): string | undefined {
  const v = (req.cookies as Record<string, unknown> | undefined)?.[SIGNING_COOKIE];
  return typeof v === 'string' && v ? v : undefined;
}

/**
 * Public customer signing page API (field-app-1 M19–M21, field-app-2 M39–M41, M54). Every route is
 * @SigningRoute (token resolved by the core guard: unknown / expired / revoked → 401 SIGNING_*),
 * except renewal requests, which must accept unusable tokens and so are @Public, always 202.
 * Responses carry no internal ids; the restricted session is an HttpOnly cookie on the token path.
 */
@ApiTags('Customer signing')
@Controller('signing/:token')
export class SigningController {
  constructor(private readonly signing: SigningService) {}

  @Get()
  @SigningRoute()
  @ApiOperation({ summary: 'M19 summary. Before verification only the company name and masked contacts.' })
  @ApiOkResponse({ type: SigningSummaryResponse })
  @ApiUnauthorizedResponse({ description: 'SIGNING_TOKEN_INVALID, SIGNING_LINK_EXPIRED, SIGNING_LINK_REVOKED.' })
  @ApiGoneResponse({ description: 'LINK_LOCKED, LINK_EXPIRED.' })
  summary(@CurrentSigning() p: SigningPrincipal, @Req() req: Request): Promise<SigningSummaryResponse> {
    return this.signing.summary(p, cookieOf(req));
  }

  @Post('verification-code')
  @SigningRoute()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Send a one-time code to a listed contact (send limit and resend wait from settings).' })
  @ApiAcceptedResponse()
  async sendCode(@CurrentSigning() p: SigningPrincipal, @Body() dto: VerificationCodeDto): Promise<void> {
    await this.signing.sendCode(p, dto.channel);
  }

  @Post('verify')
  @SigningRoute()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Check the code and start the restricted session (cookie). 422 INVALID_CODE {attemptsLeft}; 410 LINK_LOCKED.' })
  @ApiNoContentResponse()
  @ApiGoneResponse({ description: 'LINK_LOCKED.' })
  async verify(@CurrentSigning() p: SigningPrincipal, @Param('token') token: string, @Body() dto: VerifyCodeDto, @Res({ passthrough: true }) res: Response): Promise<void> {
    const { session, expiresAt } = await this.signing.verify(p, dto.code);
    res.cookie(SIGNING_COOKIE, session, this.signing.cookieOptions(token, expiresAt));
  }

  @Get('document')
  @SigningRoute()
  @ApiOperation({ summary: 'The full approved declaration as a PDF (session required; access logged).' })
  @ApiOkResponse({ description: 'application/pdf' })
  async document(@CurrentSigning() p: SigningPrincipal, @Req() req: Request, @Res() res: Response): Promise<void> {
    const { body, fileName } = await this.signing.document(p, cookieOf(req));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${fileName.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(body);
  }

  @Post('signature')
  @SigningRoute()
  @ApiOperation({ summary: 'M20 sign: consent, strokes + PNG, document hash; server time, IP and user agent recorded; the link is consumed.' })
  @ApiCreatedResponse({ type: SigningCompleteResponse })
  @ApiConflictResponse({ description: 'DOCUMENT_CHANGED, CUSTOMER_LOCKED, PREVIEW_ONLY.' })
  @ApiGoneResponse({ description: 'LINK_USED.' })
  sign(@CurrentSigning() p: SigningPrincipal, @Req() req: Request, @Body() dto: CustomerSignatureDto): Promise<SigningCompleteResponse> {
    return this.signing.sign(p, cookieOf(req), dto);
  }

  @Post('decline')
  @SigningRoute()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'M39 "Details are incorrect": records the reason, consumes the link and notifies the company.' })
  @ApiNoContentResponse()
  async decline(@CurrentSigning() p: SigningPrincipal, @Req() req: Request, @Body() dto: DeclineDto): Promise<void> {
    await this.signing.decline(p, cookieOf(req), dto);
  }

  @Post('close')
  @SigningRoute()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'M21/M41 close the session (idempotent); clears the cookie.' })
  @ApiNoContentResponse()
  async close(@CurrentSigning() p: SigningPrincipal, @Param('token') token: string, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.signing.close(p);
    res.clearCookie(SIGNING_COOKIE, this.signing.cookieOptions(token));
  }

  @Post('renewal-requests')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'M54 "Request a new link": any token, even expired or unknown; rate-limited; always 202 with no body.' })
  @ApiAcceptedResponse()
  async renewal(@Param('token') token: string): Promise<void> {
    await this.signing.renewal(token, RequestContext.current()?.ip);
  }
}
