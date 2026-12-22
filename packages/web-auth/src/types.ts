/**
 * Response shapes of the /auth endpoints used by these pages (docs/contracts/auth.md). Kept local so the package
 * depends only on the exports promised by docs/contracts/web-client.md.
 */
import type { ClientApp, Surface } from '@solara/api-client';

export type { ClientApp, Surface };

export const APP_SURFACE: Record<ClientApp, Surface> = {
  'super-admin': 'platform',
  'company-admin': 'company',
  website: 'company',
};

export const SURFACE_LABEL: Record<Surface, string> = {
  platform: 'Super Admin',
  company: 'Company Admin',
};

export type MfaMethod = 'totp' | 'sms';

/** `GET /auth/security` (C37). `smsAvailable` is optional: SMS is offered only when the API says so. */
export interface SecurityOverview {
  user: { fullName: string; initials: string; email: string; primaryRoleName: string | null };
  mfa: { method: MfaMethod | null; required: boolean; enrolledAt: string | null; smsAvailable?: boolean };
  recoveryEmailMasked: string | null;
  passwordChangedAt: string | null;
}

/** One row of `GET /auth/sessions`. */
export interface AccountSession {
  id: string;
  surface: string;
  client: 'web' | 'ios' | 'android';
  deviceLabel: string | null;
  approxLocation: string | null;
  current: boolean;
  status: 'active' | 'revoked' | 'expired';
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
}

/** `POST /auth/mfa/enrolments` and `POST /auth/invitations/:token/mfa`. */
export interface MfaEnrolment {
  enrolmentId: string;
  method: MfaMethod;
  secret?: string | null;
  otpauthUri?: string | null;
  maskedMobile?: string | null;
}

export type LoginAccess = 'web' | 'mobile' | 'web_and_mobile';

/** `GET /auth/invitations/:token`. */
export interface InvitationSummary {
  kind: 'company' | 'platform';
  firstName: string;
  lastName: string;
  companyName: string | null;
  roleNames: string[];
  invitedByName: string | null;
  expiresAt: string;
  loginAccess: LoginAccess;
  codeChannel: 'email' | 'sms';
  requiresMfa: boolean;
  /** The web portals use authenticator codes; false hides the optional code of an existing account. */
  webMfaEnabled: boolean;
  existingAccount: boolean;
  /** BRD p2-52: present while published terms apply to the invitee (accept them with the invitation). */
  terms?: { documents: TermsDocument[]; required: boolean };
}

/** A published terms version (`GET /auth/terms`, invitation summary). */
export interface TermsDocument {
  id: string;
  kind: 'terms_of_use' | 'privacy_notice' | string;
  kindLabel: string;
  audience: string;
  title: string;
  versionNo: number;
  /** Markdown text, shown as plain text. */
  body: string;
  bodySha256: string;
  effectiveFrom: string;
  publishedAt: string | null;
  accepted: boolean;
  acceptedAt: string | null;
}

/** `GET /auth/terms` and `POST /auth/terms/accept`. */
export interface TermsStatus {
  required: boolean;
  enforced: boolean;
  documents: TermsDocument[];
}

/** `Me.terms` (added in the auth contract; not yet in the generated Me type). */
export interface MeTerms {
  required: boolean;
  pending: Array<{ id: string; kind: string; title: string; versionNo: number }>;
}

/** One accepted version sent to the API. */
export interface TermsAcceptance {
  documentId: string;
  bodySha256: string;
}

/** A company offered when the user can open several (select_company). */
export interface CompanyChoiceView {
  companyId: string;
  code: string;
  tradingName: string;
  status: string;
  roleNames?: string[];
}
