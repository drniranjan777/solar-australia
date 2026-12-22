import { HttpStatus } from '@nestjs/common';
import { AppError, FieldErrors, ValidationFailedError } from '../../common/errors/app-errors';

/**
 * Auth errors with the exact status and code of docs/contracts/auth.md. The shared error
 * classes have fixed statuses (401/403/409/422); the contract also needs 410 and 423.
 */
export class AuthError extends AppError {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message, details);
    this.status = status;
    this.code = code;
  }
}

/** 400 PASSWORD_POLICY with fieldErrors.<field> listing every problem. */
export class PasswordPolicyError extends ValidationFailedError {
  constructor(fieldErrors: FieldErrors) {
    super(fieldErrors, 'Choose a stronger password.');
    // The base class declares the code as a literal; the contract needs PASSWORD_POLICY with the same body shape.
    (this as unknown as { code: string }).code = 'PASSWORD_POLICY';
  }
}

export const AuthErrors = {
  invalidCredentials: () => new AuthError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', "Those details don't match our records. Check them and try again."),
  mfaCodeInvalid: () => new AuthError(HttpStatus.UNAUTHORIZED, 'MFA_CODE_INVALID', "That code isn't right. Check your authenticator app and try again."),
  accountLocked: (retryAfterSeconds?: number) =>
    new AuthError(
      423,
      'ACCOUNT_LOCKED',
      'Too many unsuccessful attempts. Your account is locked for a short time. Try again later or reset your password.',
      retryAfterSeconds ? { retryAfterSeconds } : undefined,
    ),
  accountDeactivated: () => new AuthError(HttpStatus.FORBIDDEN, 'ACCOUNT_DEACTIVATED', 'This account has been deactivated. Contact your administrator.'),
  userSuspended: () => new AuthError(HttpStatus.FORBIDDEN, 'USER_SUSPENDED', 'Your access has been suspended. Contact your administrator.'),
  workspaceDenied: () => new AuthError(HttpStatus.FORBIDDEN, 'WORKSPACE_DENIED', "You don't have access to this workspace."),
  noAppAccess: () => new AuthError(HttpStatus.FORBIDDEN, 'NO_APP_ACCESS', "Your account doesn't have access to the field app. Ask your administrator."),
  noWebAccess: () => new AuthError(HttpStatus.FORBIDDEN, 'NO_WEB_ACCESS', "Your account doesn't have access to the web portal. Use the Solara field app."),
  companyArchived: () => new AuthError(HttpStatus.FORBIDDEN, 'COMPANY_ARCHIVED', 'This company account has been closed.'),
  invitationPending: () =>
    new AuthError(HttpStatus.FORBIDDEN, 'INVITATION_PENDING', 'Your invitation has not been accepted yet. Use the link or code in your invitation to activate your account.'),
  mfaEnrolmentRequired: (details?: Record<string, unknown>) =>
    new AuthError(HttpStatus.CONFLICT, 'MFA_ENROLMENT_REQUIRED', 'Set up two-step verification to continue.', details),
  deviceRevoked: () => new AuthError(HttpStatus.UNAUTHORIZED, 'DEVICE_REVOKED', 'This device has been signed out by your administrator.'),
  sessionRevoked: () => new AuthError(HttpStatus.UNAUTHORIZED, 'SESSION_REVOKED', 'Your session is no longer active. Please sign in again.'),
  sessionExpired: () => new AuthError(HttpStatus.UNAUTHORIZED, 'SESSION_EXPIRED', 'Your session has expired. Please sign in again.'),
  refreshInvalid: () => new AuthError(HttpStatus.UNAUTHORIZED, 'REFRESH_INVALID', 'Your session is no longer valid. Please sign in again.'),
  stepUpRequired: () => new AuthError(HttpStatus.FORBIDDEN, 'STEP_UP_REQUIRED', "Confirm it's you to continue."),
  selectionExpired: () => new AuthError(HttpStatus.UNAUTHORIZED, 'SELECTION_EXPIRED', 'This sign-in step has expired. Please sign in again.'),
  challengeExpired: () => new AuthError(HttpStatus.UNAUTHORIZED, 'CHALLENGE_EXPIRED', 'This sign-in step has expired. Please sign in again.'),
  handoffInvalid: () => new AuthError(HttpStatus.UNAUTHORIZED, 'HANDOFF_INVALID', 'This sign-in link has expired. Please sign in again.'),
  signInLinkInvalid: () => new AuthError(HttpStatus.GONE, 'SIGN_IN_LINK_INVALID', 'This sign-in link has expired or was already used. Ask for a new one.'),
  csrf: () => new AuthError(HttpStatus.FORBIDDEN, 'CSRF_CHECK_FAILED', 'This request was blocked for your security. Reload the page and try again.'),
  tooManyRequests: (retryAfterSeconds?: number) =>
    new AuthError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_REQUESTS', 'Too many attempts. Please wait and try again.', retryAfterSeconds ? { retryAfterSeconds } : undefined),
  invitationNotFound: () => new AuthError(HttpStatus.NOT_FOUND, 'INVITATION_NOT_FOUND', "We couldn't find this invitation. Check the link or ask for a new invitation."),
  invitationExpired: () => new AuthError(HttpStatus.GONE, 'INVITATION_EXPIRED', 'This invitation has expired. Ask your administrator to send a new one.'),
  invitationRevoked: () => new AuthError(HttpStatus.GONE, 'INVITATION_REVOKED', 'This invitation has been withdrawn or replaced by a newer one.'),
  invitationLocked: () => new AuthError(423, 'INVITATION_LOCKED', 'Too many incorrect codes. Ask your administrator to send a new invitation.'),
  alreadyActive: () => new AuthError(HttpStatus.CONFLICT, 'ALREADY_ACTIVE', 'This invitation has already been accepted. Sign in instead.'),
  invalidCode: (attemptsLeft: number) =>
    new AuthError(HttpStatus.UNPROCESSABLE_ENTITY, 'INVALID_CODE', `That code is incorrect. ${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} left.`, { attemptsLeft }),
  invalidDetails: () => new AuthError(HttpStatus.UNPROCESSABLE_ENTITY, 'INVALID_DETAILS', 'Check your details and code.'),
  resetInvalid: () => new AuthError(HttpStatus.BAD_REQUEST, 'RESET_INVALID', 'This reset link or code is not valid or has expired. Request a new one.'),
  verificationInvalid: () => new AuthError(HttpStatus.BAD_REQUEST, 'VERIFICATION_INVALID', 'This verification link is not valid or has expired.'),
  enrolmentLocked: (retryAfterSeconds: number) =>
    new AuthError(423, 'MFA_ENROLMENT_LOCKED', 'Too many incorrect codes. Try again in a few minutes.', { retryAfterSeconds }),
  enrolmentExpired: () => new AuthError(HttpStatus.GONE, 'MFA_ENROLMENT_EXPIRED', 'This set-up has expired. Start again.'),
  enrolmentCodeInvalid: (attemptsLeft: number) =>
    new AuthError(HttpStatus.UNPROCESSABLE_ENTITY, 'INVALID_CODE', `That code isn't right. ${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} left.`, { attemptsLeft }),
  enrolmentTokenInvalid: () => new AuthError(HttpStatus.UNAUTHORIZED, 'ENROLMENT_TOKEN_INVALID', 'This set-up link has expired. Sign in again to continue.'),
  mfaNotEnabled: () => new AuthError(HttpStatus.CONFLICT, 'MFA_NOT_ENABLED', 'Two-step verification is not set up for this account.'),
  mfaRequiredByPolicy: () =>
    new AuthError(HttpStatus.UNPROCESSABLE_ENTITY, 'MFA_REQUIRED_BY_POLICY', 'Two-step verification is required for web portal users and cannot be turned off.'),
  smsMfaDisabled: () => new AuthError(HttpStatus.UNPROCESSABLE_ENTITY, 'SMS_MFA_DISABLED', 'Text message codes are not available. Use an authenticator app.'),
  smsMfaWebUnavailable: () =>
    new AuthError(HttpStatus.UNPROCESSABLE_ENTITY, 'SMS_MFA_DISABLED', 'Text message codes are only available in the field app. Use an authenticator app for the web portals.'),
  mobileRequired: () => new AuthError(HttpStatus.UNPROCESSABLE_ENTITY, 'MOBILE_REQUIRED', 'Add a mobile number to your profile before choosing text message codes.'),
  accountExists: () =>
    new AuthError(HttpStatus.CONFLICT, 'ACCOUNT_EXISTS', 'You already have a Solara account. Accept the invitation with your current password.'),
  fieldOnly: () => new AuthError(HttpStatus.FORBIDDEN, 'FIELD_ONLY', 'This action is only available in the Solara field app.'),
  companySessionOnly: () => new AuthError(HttpStatus.FORBIDDEN, 'COMPANY_SESSION_REQUIRED', 'This action needs a company workspace session.'),
  resendLimit: () => new AuthError(HttpStatus.TOO_MANY_REQUESTS, 'RESEND_LIMIT_REACHED', 'This invitation has been resent too many times today. Try again tomorrow.'),
};
