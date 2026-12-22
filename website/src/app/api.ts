import { ApiError, DEFAULT_BASE_URL, toApiError, type Schemas } from '@solara/api-client';

/**
 * The website never holds a session: it posts forms and, after a sign-in, sends the browser to the Company
 * Admin portal with the single-use link the API returns.
 */
const BASE_URL = (import.meta.env.VITE_API_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');

export type WebsiteConfig = Schemas['WebsiteConfigResponse'];
export type AbnLookup = Schemas['AbnLookupResponse'];
export type LegalDocument = Schemas['LegalDocumentResponse'];
export type AuthResult = Schemas['AuthResultResponse'];
export type SignupInput = Schemas['CreateSignupDto'];
export type EnquiryInput = Schemas['CreateEnquiryDto'];

const CLIENT_APP = 'website' as const;

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      credentials: 'include',
      headers: { 'X-Requested-With': 'solara', Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    throw toApiError(error);
  }
  const text = await response.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }
  if (!response.ok) throw ApiError.fromBody(response.status, data, response.headers);
  return data as T;
}

export const api = {
  config: () => call<WebsiteConfig>('GET', '/website/config'),
  legal: (kind: 'terms_of_use' | 'privacy_notice', signal?: AbortSignal) => call<LegalDocument>('GET', `/website/legal/${kind}`, undefined, signal),
  lookupAbn: (abn: string) => call<AbnLookup>('GET', `/website/abn/${encodeURIComponent(abn)}`),
  signUp: (input: SignupInput) => call<Schemas['SignupReceivedResponse']>('POST', '/website/signups', input),
  confirmSignUp: (token: string, password: string) => call<Schemas['SignupConfirmedResponse']>('POST', '/website/signups/confirm', { token, password }),
  enquire: (input: EnquiryInput) => call<void>('POST', '/website/enquiries', input),

  login: (login: string, password: string, rememberMe: boolean) =>
    call<AuthResult>('POST', '/auth/login', { login, password, surface: 'company', clientApp: CLIENT_APP, rememberMe }),
  selectCompany: (selectionToken: string, companyId: string) => call<AuthResult>('POST', '/auth/select-company', { selectionToken, companyId }),
  verifyCode: (challengeToken: string, code: string) => call<AuthResult>('POST', '/auth/mfa/verify', { challengeToken, code }),
  requestSignInLink: (email: string, rememberMe: boolean) => call<void>('POST', '/auth/sign-in-link', { email, rememberMe }),
  exchangeSignInLink: (token: string) => call<AuthResult>('POST', '/auth/sign-in-link/exchange', { token }),
  forgotPassword: (login: string) => call<void>('POST', '/auth/password/forgot', { login, delivery: 'link', clientApp: CLIENT_APP }),
  checkResetLink: (token: string) => call<Schemas['ResetLinkResponse']>('POST', '/auth/password/reset/check', { token }),
  resetPassword: (token: string, newPassword: string) => call<void>('POST', '/auth/password/reset', { token, newPassword }),
};
