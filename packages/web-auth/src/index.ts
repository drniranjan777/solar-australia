// @solara/web-auth: shared public auth pages and account security for both Solara web portals
// (docs/contracts/web-client.md §2).

export { authRoutes, type AuthRoutesOptions } from './routes';

// Pages
export { SignInPage, signInErrorBanner, REASON_BANNERS, type SignInPageProps, type Banner } from './pages/SignInPage';
export { RecoverAccessPage, type RecoverAccessPageProps } from './pages/RecoverAccessPage';
export { ResetPasswordPage, type ResetPasswordPageProps } from './pages/ResetPasswordPage';
export { AcceptInvitationPage, invitedAs, type AcceptInvitationPageProps } from './pages/AcceptInvitationPage';
export { VerifyRecoveryEmailPage, type VerifyRecoveryEmailPageProps } from './pages/VerifyRecoveryEmailPage';
export { HandoffPage, type HandoffPageProps } from './pages/HandoffPage';
export { AccountSecurityPage, sessionTitle, type AccountSecurityPageProps } from './pages/AccountSecurityPage';

// Step-up and idle timeout (wrap the protected layout)
export { StepUpProvider, useStepUp, StepUpCancelledError, isStepUpCancelled, type StepUpRunner } from './step-up/StepUpProvider';
export { IdleTimeout, type IdleTimeoutProps } from './idle/IdleTimeout';

// Terms of use (BRD p2-52): rendered by StepUpProvider; exported for custom layouts and tests.
export { TermsGate, meTerms } from './terms/TermsGate';
export { TermsDocuments, acceptanceLabel, type TermsDocumentsProps } from './components/TermsDocuments';

// Reusable pieces
export { SelectCompanyDialog, type SelectCompanyDialogProps } from './components/SelectCompanyDialog';
export { MfaEnrolmentForm, formatSecret, type MfaEnrolmentFormProps } from './components/MfaEnrolmentForm';
export { PasswordFields, type PasswordFieldsProps } from './components/PasswordFields';
export { RecoveryCodes, type RecoveryCodesProps } from './components/RecoveryCodes';
export { EnvironmentAlert, type EnvironmentAlertProps } from './components/EnvironmentAlert';
export { QrCode, type QrCodeProps } from './components/QrCode';

// Helpers
export { createAuthEndpoints, useAuthEndpoints, authKeys, type AuthEndpoints } from './api/authEndpoints';
export { readError, type AuthError } from './api/errors';
export { safeNext, browser, DEFAULT_HOME } from './lib/navigation';
export { newPasswordSchema, otpSchema, emailSchema, passwordChecks, MESSAGES as AUTH_MESSAGES } from './lib/validation';
export { APP_SURFACE, SURFACE_LABEL } from './types';
export type { SecurityOverview, AccountSession, MfaEnrolment, MfaMethod, InvitationSummary, CompanyChoiceView, LoginAccess, TermsDocument, TermsStatus, MeTerms, TermsAcceptance } from './types';
