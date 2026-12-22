import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiAcceptedResponse, ApiBearerAuth, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthenticatedOnly, CurrentActor, Public } from '../../../common/auth/decorators';
import { Actor } from '../../../common/context/request-context';
import { ValidationFailedError } from '../../../common/errors/app-errors';
import { AuthErrors } from '../auth.errors';
import { AuthFlowService } from '../auth-flow.service';
import { CSRF_HEADER, CSRF_HEADER_VALUE, isWebSurface, REFRESH_COOKIE } from '../auth.util';
import { CredentialThrottle } from '../credential-throttle';
import { HandoffDto, LoginDto, MfaVerifyDto, RefreshDto, SelectCompanyDto, SignInLinkDto, SignInLinkExchangeDto, StepUpDto, SwitchCompanyDto } from '../dto/sign-in.dto';
import { MeService } from '../me.service';
import { AuthResultResponse, MeResponse, RefreshResponse, StepUpResponse } from '../responses/me.response';
import { SessionService } from '../session.service';
import { SignInService } from '../sign-in.service';
import { TermsExempt } from '../terms-acceptance.interceptor';

/** Web refresh and sign-out calls must carry X-Requested-With: solara (CSRF guard for the cookie). */
export function assertCsrfHeader(req: Request): void {
  if (req.headers[CSRF_HEADER] !== CSRF_HEADER_VALUE) throw AuthErrors.csrf();
}

@ApiTags('Auth')
@TermsExempt()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly signIn: SignInService,
    private readonly flow: AuthFlowService,
    private readonly sessions: SessionService,
    private readonly me: MeService,
  ) {}

  @Public()
  @CredentialThrottle()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in with email or Australian mobile, password and (web) OTP' })
  @ApiOkResponse({ type: AuthResultResponse })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response): Promise<AuthResultResponse> {
    const outcome = await this.signIn.login({
      login: dto.login,
      password: dto.password,
      otp: dto.otp,
      surface: dto.surface,
      clientApp: dto.clientApp,
      companyId: dto.companyId,
      rememberMe: dto.rememberMe,
      device: dto.device,
    });
    return this.flow.respond(outcome, res);
  }

  @Public()
  @CredentialThrottle()
  @Post('sign-in-link')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Email a single-use sign-in link to a Company Admin user (always 202)' })
  @ApiAcceptedResponse()
  requestSignInLink(@Body() dto: SignInLinkDto): Promise<void> {
    return this.signIn.requestSignInLink(dto);
  }

  @Public()
  @CredentialThrottle()
  @Post('sign-in-link/exchange')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in with an emailed link (single use; two-step verification still applies while it is on)' })
  @ApiOkResponse({ type: AuthResultResponse })
  async exchangeSignInLink(@Body() dto: SignInLinkExchangeDto, @Res({ passthrough: true }) res: Response): Promise<AuthResultResponse> {
    return this.flow.respond(await this.signIn.exchangeSignInLink(dto.token), res);
  }

  @Public()
  @CredentialThrottle()
  @Post('mfa/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Complete an mfa_required sign-in with a code or a recovery code' })
  @ApiOkResponse({ type: AuthResultResponse })
  async verifyMfa(@Body() dto: MfaVerifyDto, @Res({ passthrough: true }) res: Response): Promise<AuthResultResponse> {
    return this.flow.respond(await this.signIn.verifyMfa(dto), res);
  }

  @Public()
  @CredentialThrottle()
  @Post('select-company')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Choose the company of a select_company sign-in' })
  @ApiOkResponse({ type: AuthResultResponse })
  async selectCompany(@Body() dto: SelectCompanyDto, @Res({ passthrough: true }) res: Response): Promise<AuthResultResponse> {
    return this.flow.respond(await this.signIn.selectCompany(dto), res);
  }

  @Public()
  @CredentialThrottle()
  @Post('handoff')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exchange a cross-portal handoff code (60 s, single use) and set this portal’s cookie' })
  @ApiOkResponse({ type: AuthResultResponse })
  async handoff(@Body() dto: HandoffDto, @Res({ passthrough: true }) res: Response): Promise<AuthResultResponse> {
    return this.flow.respond(await this.signIn.exchangeHandoff(dto.code), res);
  }

  @Public()
  @CredentialThrottle()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate the refresh token (web: cookie + X-Requested-With; field: body)' })
  @ApiOkResponse({ type: RefreshResponse })
  async refresh(@Body() dto: RefreshDto, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<RefreshResponse> {
    if (dto.refreshToken) {
      const { refreshToken, access } = await this.sessions.refresh(dto.refreshToken, 'field');
      // Field refreshes always rotate (the grace case is web only).
      return { accessToken: access.accessToken, expiresIn: access.expiresIn, refreshToken: refreshToken ?? undefined };
    }
    const surface = dto.surface;
    if (!surface || !isWebSurface(surface)) throw ValidationFailedError.field('surface', 'Choose platform or company, or send the field refresh token.');
    assertCsrfHeader(req);
    const cookies = (req as Request & { cookies?: Record<string, string> }).cookies ?? {};
    const token = cookies[REFRESH_COOKIE[surface]];
    if (!token) {
      this.sessions.clearRefreshCookie(res, surface);
      throw AuthErrors.refreshInvalid();
    }
    try {
      const { session, refreshToken, access } = await this.sessions.refresh(token, surface);
      // null: a concurrent refresh from another tab already rotated the shared cookie; keep it.
      if (refreshToken) this.sessions.setRefreshCookie(res, surface, refreshToken, session);
      return { accessToken: access.accessToken, expiresIn: access.expiresIn };
    } catch (err) {
      this.sessions.clearRefreshCookie(res, surface);
      throw err;
    }
  }

  @AuthenticatedOnly()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sign out: revokes this session and clears the cookie' })
  @ApiNoContentResponse()
  async logout(@CurrentActor() actor: Actor, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    if (isWebSurface(actor.surface)) assertCsrfHeader(req);
    await this.signIn.logout(actor);
    if (isWebSurface(actor.surface)) this.sessions.clearRefreshCookie(res, actor.surface);
  }

  @AuthenticatedOnly()
  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'The signed-in user, workspace, permissions and session' })
  @ApiOkResponse({ type: MeResponse })
  async getMe(@CurrentActor() actor: Actor): Promise<MeResponse> {
    return this.me.build(actor);
  }

  @AuthenticatedOnly()
  @Post('switch-company')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Switch company (new session; the current one is revoked)' })
  @ApiOkResponse({ type: AuthResultResponse })
  async switchCompany(@CurrentActor() actor: Actor, @Body() dto: SwitchCompanyDto, @Res({ passthrough: true }) res: Response): Promise<AuthResultResponse> {
    const result = await this.flow.respond(await this.signIn.switchCompany(actor, dto.companyId), res);
    return result;
  }

  @AuthenticatedOnly()
  @Post('step-up')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Confirm an OTP (or the password while web two-step verification is off) for sensitive actions (valid security.stepUpMinutes)' })
  @ApiOkResponse({ type: StepUpResponse })
  async stepUp(@CurrentActor() actor: Actor, @Body() dto: StepUpDto): Promise<StepUpResponse> {
    return this.signIn.stepUp(actor, dto);
  }
}
