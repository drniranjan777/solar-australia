import type { SessionManager } from '../session';
import type { ApiRequest } from '../request';
import type {
  AcceptInvitationBody,
  AuthResult,
  AuthSession,
  ChangePasswordBody,
  ConsentBody,
  CreateMfaEnrolmentBody,
  DisableMfaBody,
  ForgotPasswordBody,
  HandoffBody,
  InvitationMfaEnrolment,
  InvitationSummary,
  LoginBody,
  Me,
  MfaEnrolment,
  RecoveryCodesResponse,
  RecoveryEmailBody,
  ResetPasswordBody,
  RevokeOthersResponse,
  SecurityOverview,
  SelectCompanyBody,
  StepUpBody,
  StepUpResponse,
  SwitchCompanyBody,
  VerifyMfaBody,
  VerifyMfaEnrolmentBody,
  VerifyRecoveryEmailBody,
} from './types';

/**
 * One typed method per web endpoint of docs/contracts/auth.md. Every method throws `ApiError` on failure.
 * Methods that return an authenticated `AuthResult` also store the access token in the session.
 */
export interface AuthApi {
  login(body: LoginBody): Promise<AuthResult>;
  verifyMfa(body: VerifyMfaBody): Promise<AuthResult>;
  selectCompany(body: SelectCompanyBody): Promise<AuthResult>;
  handoff(body: HandoffBody): Promise<AuthResult>;
  logout(): Promise<void>;
  me(): Promise<Me>;
  switchCompany(body: SwitchCompanyBody): Promise<AuthResult>;
  stepUp(body: StepUpBody): Promise<StepUpResponse>;
  listSessions(): Promise<AuthSession[]>;
  revokeSession(sessionId: string): Promise<void>;
  revokeOtherSessions(): Promise<RevokeOthersResponse>;
  forgotPassword(body: ForgotPasswordBody): Promise<void>;
  resetPassword(body: ResetPasswordBody): Promise<void>;
  changePassword(body: ChangePasswordBody): Promise<void>;
  getSecurity(): Promise<SecurityOverview>;
  updateRecoveryEmail(body: RecoveryEmailBody): Promise<void>;
  verifyRecoveryEmail(body: VerifyRecoveryEmailBody): Promise<void>;
  sendRecoveryLink(): Promise<void>;
  createMfaEnrolment(body?: CreateMfaEnrolmentBody): Promise<MfaEnrolment>;
  verifyMfaEnrolment(enrolmentId: string, body: VerifyMfaEnrolmentBody): Promise<RecoveryCodesResponse>;
  regenerateRecoveryCodes(): Promise<RecoveryCodesResponse>;
  disableMfa(body: DisableMfaBody): Promise<void>;
  getInvitation(token: string): Promise<InvitationSummary>;
  createInvitationMfa(token: string): Promise<InvitationMfaEnrolment>;
  acceptInvitation(body: AcceptInvitationBody): Promise<AuthResult>;
  recordConsent(body: ConsentBody): Promise<void>;
}

const seg = (value: string): string => encodeURIComponent(value);

export function createAuthApi(request: ApiRequest, session: SessionManager): AuthApi {
  const json = <T>(method: string, path: string, body?: unknown): Promise<T> =>
    request<T>(path, { method, body });

  const authResult = async (path: string, body: unknown): Promise<AuthResult> => {
    const result = await json<AuthResult>('POST', path, body);
    if (result.status === 'authenticated') session.setAccessToken(result.accessToken, result.expiresIn);
    return result;
  };

  return {
    login: (body) => authResult('/auth/login', body),
    verifyMfa: (body) => authResult('/auth/mfa/verify', body),
    selectCompany: (body) => authResult('/auth/select-company', body),
    handoff: (body) => authResult('/auth/handoff', body),
    logout: () => json<void>('POST', '/auth/logout'),
    me: () => json<Me>('GET', '/auth/me'),
    switchCompany: (body) => authResult('/auth/switch-company', body),
    stepUp: (body) => json<StepUpResponse>('POST', '/auth/step-up', body),
    listSessions: () => json<AuthSession[]>('GET', '/auth/sessions'),
    revokeSession: (sessionId) => json<void>('POST', `/auth/sessions/${seg(sessionId)}/revoke`),
    revokeOtherSessions: () => json<RevokeOthersResponse>('POST', '/auth/sessions/revoke-others'),
    forgotPassword: (body) => json<void>('POST', '/auth/password/forgot', body),
    resetPassword: (body) => json<void>('POST', '/auth/password/reset', body),
    changePassword: (body) => json<void>('POST', '/auth/password/change', body),
    getSecurity: () => json<SecurityOverview>('GET', '/auth/security'),
    updateRecoveryEmail: (body) => json<void>('PUT', '/auth/security/recovery-email', body),
    verifyRecoveryEmail: (body) => json<void>('POST', '/auth/security/recovery-email/verify', body),
    sendRecoveryLink: () => json<void>('POST', '/auth/security/recovery-link'),
    createMfaEnrolment: (body = {}) => json<MfaEnrolment>('POST', '/auth/mfa/enrolments', body),
    verifyMfaEnrolment: (enrolmentId, body) =>
      json<RecoveryCodesResponse>('POST', `/auth/mfa/enrolments/${seg(enrolmentId)}/verify`, body),
    regenerateRecoveryCodes: () => json<RecoveryCodesResponse>('POST', '/auth/mfa/recovery-codes'),
    disableMfa: (body) => json<void>('POST', '/auth/mfa/disable', body),
    getInvitation: (token) => json<InvitationSummary>('GET', `/auth/invitations/${seg(token)}`),
    createInvitationMfa: (token) => json<InvitationMfaEnrolment>('POST', `/auth/invitations/${seg(token)}/mfa`),
    acceptInvitation: (body) => authResult('/auth/invitations/accept', body),
    recordConsent: (body) => json<void>('POST', '/auth/consents', body),
  };
}
