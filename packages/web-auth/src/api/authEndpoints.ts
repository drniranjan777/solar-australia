import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ApiClient } from '@solara/api-client';
import { useApiClient, useAuth } from '@solara/api-client/react';
import type { AccountSession, InvitationSummary, MfaEnrolment, MfaMethod, SecurityOverview, TermsAcceptance, TermsStatus } from '../types';

/**
 * The /auth endpoints these pages call directly (sign-in, handoff, invitation acceptance and sign-out go through
 * useAuth()). Delegates to the typed AuthApi of @solara/api-client, so the token, refresh and CSRF handling apply
 * and failures are ApiErrors. Results are narrowed to the local view types in ../types.
 */
export function createAuthEndpoints(client: ApiClient) {
  const auth = client.auth;
  return {
    forgotPassword: (login: string) => auth.forgotPassword({ login, delivery: 'link' }),
    resetPassword: (token: string, newPassword: string) => auth.resetPassword({ token, newPassword }),
    verifyRecoveryEmail: (token: string) => auth.verifyRecoveryEmail({ token }),
    getInvitation: (token: string): Promise<InvitationSummary> => auth.getInvitation(token),
    startInvitationMfa: async (token: string): Promise<MfaEnrolment> => ({ method: 'totp', ...(await auth.createInvitationMfa(token)) }),
    stepUp: (proof: { otp: string } | { password: string }) => auth.stepUp(proof),
    getSecurity: (): Promise<SecurityOverview> => auth.getSecurity(),
    listSessions: (): Promise<AccountSession[]> => auth.listSessions(),
    revokeSession: (sessionId: string) => auth.revokeSession(sessionId),
    revokeOtherSessions: () => auth.revokeOtherSessions(),
    sendRecoveryLink: () => auth.sendRecoveryLink(),
    setRecoveryEmail: (email: string) => auth.updateRecoveryEmail({ email }),
    startMfaEnrolment: (method: MfaMethod): Promise<MfaEnrolment> => auth.createMfaEnrolment({ method }),
    verifyMfaEnrolment: (enrolmentId: string, code: string) => auth.verifyMfaEnrolment(enrolmentId, { code }),
    // BRD p2-52 terms of use (docs/contracts/auth.md "Terms of use"); not yet in the generated AuthApi.
    getTerms: (): Promise<TermsStatus> => client.request<TermsStatus>('/auth/terms'),
    acceptTerms: (documents: TermsAcceptance[]): Promise<TermsStatus> => client.request<TermsStatus>('/auth/terms/accept', { method: 'POST', body: { documents } }),
  };
}

export type AuthEndpoints = ReturnType<typeof createAuthEndpoints>;

export function useAuthEndpoints(): AuthEndpoints {
  const client = useApiClient();
  return useMemo(() => createAuthEndpoints(client), [client]);
}

/** Public website address (the API's WEBSITE_URL) for the logo. Undefined until known and after sign-in, when the logo is a plain picture. */
export function useWebsiteUrl(): string | undefined {
  const client = useApiClient();
  const signedIn = useAuth().status === 'authenticated';
  const { data } = useQuery({
    queryKey: authKeys.website,
    queryFn: async () => (await client.request<{ websiteUrl?: string } | undefined>('/website/config'))?.websiteUrl || null,
    staleTime: Infinity,
    enabled: !signedIn,
  });
  return signedIn ? undefined : (data ?? undefined);
}

/** Query keys (CONVENTIONS §3: ['<module>', ...]). */
export const authKeys = {
  all: ['auth'] as const,
  security: ['auth', 'security'] as const,
  sessions: ['auth', 'sessions'] as const,
  invitation: (token: string) => ['auth', 'invitation', token] as const,
  terms: ['auth', 'terms'] as const,
  website: ['auth', 'website'] as const,
};

export { once, resetOnceCache } from '../lib/once';
