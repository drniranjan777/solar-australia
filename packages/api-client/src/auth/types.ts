/**
 * Auth types for the web endpoints of docs/contracts/auth.md, aliased to the schemas generated from
 * backend/openapi.json (`npm run api:generate`). Only shapes the OpenAPI document cannot express precisely are
 * written by hand: the discriminated `AuthResult` union (the API documents one flat response), `SignInOutcome`,
 * the `ResetPasswordBody` union and the web-only narrowing of `surface`.
 */
import type { ClientApp, Schemas, Surface } from '../types';

export type CompanyStatus = Schemas['CompanyStatus'];
export type Environment = Schemas['MeResponse']['environment'];

/**
 * The API documents `email` as nullable because field-only people may be invited by mobile alone. Web access
 * requires an email (C25), so every web session's user has one: the web client narrows it to `string`, as
 * docs/contracts/auth.md describes.
 */
export type MeUser = Omit<Schemas['MeUserResponse'], 'email'> & { email: string };
export type MeCompany = Schemas['MeCompanyResponse'];
/** `code` is null for company-defined custom roles. */
export type RoleRef = Schemas['MeRoleResponse'];
export type MeMembership = Schemas['MeMembershipResponse'];
export type PlatformRoleRef = Schemas['MePlatformRoleResponse'];
export type PermissionGrant = Schemas['MePermissionResponse'];
export type PermissionScope = PermissionGrant['scope'];
export type MeCompanyChoice = Schemas['CompanyChoiceResponse'];
export type MeSession = Schemas['MeSessionResponse'];

/** `GET /auth/me` and the `me` of an authenticated `AuthResult` (web sessions; see `MeUser`). */
export type Me = Omit<Schemas['MeResponse'], 'user'> & { user: MeUser };

/** A company offered by `select_company`. */
export type CompanyChoice = Schemas['SelectCompanyChoiceResponse'];

export interface AuthenticatedResult {
  status: 'authenticated';
  accessToken: string;
  expiresIn: number;
  refreshToken?: string;
  firstRun?: boolean;
  me: Me;
}

export interface SelectCompanyResult {
  status: 'select_company';
  selectionToken: string;
  companies: CompanyChoice[];
}

export interface MfaRequiredResult {
  status: 'mfa_required';
  challengeToken: string;
}

export interface HandoffResult {
  status: 'handoff';
  redirectUrl: string;
}

/** The documented `AuthResultResponse`, narrowed by `status`. */
export type AuthResult = AuthenticatedResult | SelectCompanyResult | MfaRequiredResult | HandoffResult;

/** What a sign-in step means for the page (see docs/contracts/web-client.md §1.4). */
export type SignInOutcome =
  | { kind: 'authenticated'; me: Me }
  | { kind: 'select_company'; selectionToken: string; companies: CompanyChoice[] }
  | { kind: 'mfa_required'; challengeToken: string }
  | { kind: 'handoff'; redirectUrl: string };

// ---------------------------------------------------------------------------------------------------------------
// Request and response bodies
// ---------------------------------------------------------------------------------------------------------------

/** `POST /auth/login` from a web portal (no `device`; surface is one of the two web surfaces). */
export type LoginBody = Omit<Schemas['LoginDto'], 'surface' | 'device' | 'clientApp'> & {
  surface: Surface;
  clientApp?: ClientApp;
};

export type VerifyMfaBody = Schemas['MfaVerifyDto'];
export type SelectCompanyBody = Schemas['SelectCompanyDto'];
export type HandoffBody = Schemas['HandoffDto'];
export type RefreshResponse = Schemas['RefreshResponse'];
export type SwitchCompanyBody = Schemas['SwitchCompanyDto'];
export type StepUpBody = Schemas['StepUpDto'];
export type StepUpResponse = Schemas['StepUpResponse'];

export type SessionClient = Schemas['SessionClient'];
export type AuthSession = Schemas['SessionResponse'];
export type SessionStatus = AuthSession['status'];
export type RevokeOthersResponse = Schemas['RevokeOthersResponse'];

export type ForgotPasswordBody = Schemas['ForgotPasswordDto'];

/** `POST /auth/password/reset`: link mode or code mode (the DTO documents both as optional fields). */
export type ResetPasswordBody =
  | { token: string; newPassword: string }
  | { login: string; code: string; newPassword: string };

export type ChangePasswordBody = Schemas['ChangePasswordDto'];

export type MfaMethod = NonNullable<Schemas['SecurityMfaResponse']['method']>;
/** C37 summary; `user.email` is narrowed like `MeUser` because the page exists only on the web portals. */
export type SecurityOverview = Omit<Schemas['SecuritySummaryResponse'], 'user'> & {
  user: Omit<Schemas['SecuritySummaryResponse']['user'], 'email'> & { email: string };
};
export type RecoveryEmailBody = Schemas['RecoveryEmailDto'];
export type VerifyRecoveryEmailBody = Schemas['VerifyRecoveryEmailDto'];
/** `enrolmentToken` lets a user who must enrol before signing in start an enrolment without a session. */
export type CreateMfaEnrolmentBody = Schemas['StartEnrolmentDto'];
export type MfaEnrolment = Schemas['MfaEnrolmentResponse'];
export type VerifyMfaEnrolmentBody = Schemas['VerifyEnrolmentDto'];
export type RecoveryCodesResponse = Schemas['RecoveryCodesResponse'];
export type DisableMfaBody = Schemas['DisableMfaDto'];

export type InvitationSummary = Schemas['InvitationSummaryResponse'];
export type LoginAccess = InvitationSummary['loginAccess'];
export type InvitationMfaEnrolment = Schemas['InvitationMfaResponse'];

/**
 * `POST /auth/invitations/accept` as the web portals send it (no `device`). `mfa.enrolmentId` is omitted when an
 * existing account confirms the authenticator it already has.
 */
export type AcceptInvitationBody = Omit<Schemas['AcceptInvitationDto'], 'surface' | 'device' | 'clientApp'> & {
  surface: Surface;
  clientApp?: ClientApp;
};

/** `useAuth().acceptInvitation` input: `surface` and `clientApp` default to the client's own. */
export type AcceptInvitationInput = Omit<AcceptInvitationBody, 'surface' | 'clientApp'> & {
  surface?: Surface;
};

export type ConsentBody = Schemas['ConsentDto'];
