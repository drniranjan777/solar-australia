import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { StepUpGuard, StepUpService } from '../../common/auth/step-up';
import { SESSION_STATE_PROBE } from '../../common/auth/tokens';
import { AccountService } from './account.service';
import { AuthFlowService } from './auth-flow.service';
import { AuthHousekeepingJob } from './auth-housekeeping.job';
import { CredentialCheckService } from './credential-check.service';
import { AuthSettingsService } from './auth-settings.service';
import { AccountController } from './controllers/account.controller';
import { AuthController } from './controllers/auth.controller';
import { InvitationsController } from './controllers/invitations.controller';
import { TermsController } from './controllers/terms.controller';
import { InvitationsService } from './invitations.service';
import { MeService } from './me.service';
import { MfaService } from './mfa.service';
import { OptionalActorService } from './optional-actor.service';
import { SessionService } from './session.service';
import { SignInService } from './sign-in.service';
import { TermsAcceptanceInterceptor } from './terms-acceptance.interceptor';
import { TermsAcceptanceService } from './terms-acceptance.service';
import { ThrottleService } from './throttle.service';

/**
 * Authentication and account security (docs/contracts/auth.md, README.md in this folder).
 *
 * Global so that other modules can inject InvitationsService and AccountService.resetMfa() (team,
 * platform-users, platform-companies), StepUpService / @RequireStepUp() and SessionService without importing it, and
 * so the global AuthGuard can use the session-state probe (SESSION_EXPIRED / DEVICE_REVOKED codes).
 */
@Global()
@Module({
  controllers: [AuthController, AccountController, InvitationsController, TermsController],
  providers: [
    AuthSettingsService,
    ThrottleService,
    CredentialCheckService,
    SessionService,
    MeService,
    MfaService,
    AuthFlowService,
    SignInService,
    AccountService,
    InvitationsService,
    OptionalActorService,
    AuthHousekeepingJob,
    StepUpService,
    StepUpGuard,
    TermsAcceptanceService,
    TermsAcceptanceInterceptor,
    { provide: SESSION_STATE_PROBE, useExisting: SessionService },
    // BRD p2-52: web sessions accept the current terms of use before anything else (docs/contracts/auth.md).
    { provide: APP_INTERCEPTOR, useExisting: TermsAcceptanceInterceptor },
  ],
  exports: [ThrottleService, SignInService, InvitationsService, AccountService, SessionService, StepUpService, StepUpGuard, AuthSettingsService, TermsAcceptanceService, SESSION_STATE_PROBE],
})
export class AuthModule {}
