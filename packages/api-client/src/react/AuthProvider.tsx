import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AcceptInvitationInput, AuthResult, Me, SignInOutcome } from '../auth/types';
import { ApiError } from '../errors';
import type { SessionEndReason } from '../session';
import type { Surface } from '../types';
import { useApiClient } from './ApiProvider';

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

export interface SignInInput {
  email: string;
  password: string;
  otp?: string;
  surface: Surface;
}

export interface VerifyMfaInput {
  challengeToken: string;
  code?: string;
  recoveryCode?: string;
}

export interface AuthContextValue {
  status: AuthStatus;
  me: Me | null;
  endReason: SessionEndReason | null;
  signIn(input: SignInInput): Promise<SignInOutcome>;
  verifyMfa(input: VerifyMfaInput): Promise<SignInOutcome>;
  selectCompany(selectionToken: string, companyId: string): Promise<SignInOutcome>;
  exchangeHandoff(code: string): Promise<void>;
  acceptInvitation(input: AcceptInvitationInput): Promise<SignInOutcome>;
  switchCompany(companyId: string): Promise<void>;
  signOut(): Promise<void>;
  reloadMe(): Promise<void>;
}

interface AuthState {
  status: AuthStatus;
  me: Me | null;
  endReason: SessionEndReason | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function sessionNotStarted(): ApiError {
  return new ApiError({
    status: 401,
    code: 'SIGN_IN_INCOMPLETE',
    message: "We couldn't finish signing you in. Sign in again.",
  });
}

/**
 * Owns the signed-in user. On mount: `session.refresh()` (refresh cookie) then `GET /auth/me`.
 * `signOut`, `switchCompany`, a new sign-in and a session end clear the TanStack Query cache.
 */
export function AuthProvider({ children }: { children?: ReactNode }) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>({ status: 'loading', me: null, endReason: null });
  const mounted = useRef(true);
  /** Counts sign-ins, so a slow page-load bootstrap never overwrites a newer one (e.g. a handoff). */
  const signIns = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Session end (expired / revoked / signed out) from any request.
  useEffect(
    () =>
      client.session.subscribe((event) => {
        queryClient.clear();
        if (mounted.current) setState({ status: 'anonymous', me: null, endReason: event.reason });
      }),
    [client, queryClient],
  );

  // Bootstrap from the refresh cookie.
  useEffect(() => {
    let cancelled = false;
    const startedAt = signIns.current;
    const stale = () => cancelled || signIns.current !== startedAt;
    const bootstrap = async () => {
      const { session } = client;
      const hasUsableToken = session.getAccessToken() !== null && !session.expiresSoon();
      const ok = hasUsableToken || (await session.refresh());
      if (!ok) {
        if (!stale()) setState((s) => ({ ...s, status: 'anonymous', me: null }));
        return;
      }
      try {
        const me = await client.auth.me();
        if (!stale()) setState({ status: 'authenticated', me, endReason: null });
      } catch {
        if (!stale()) setState((s) => ({ ...s, status: 'anonymous', me: null }));
      }
    };
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [client]);

  const authenticate = useCallback(
    (me: Me) => {
      signIns.current += 1;
      queryClient.clear();
      setState({ status: 'authenticated', me, endReason: null });
    },
    [queryClient],
  );

  const toOutcome = useCallback(
    (result: AuthResult): SignInOutcome => {
      switch (result.status) {
        case 'authenticated':
          authenticate(result.me);
          return { kind: 'authenticated', me: result.me };
        case 'select_company':
          return { kind: 'select_company', selectionToken: result.selectionToken, companies: result.companies };
        case 'mfa_required':
          return { kind: 'mfa_required', challengeToken: result.challengeToken };
        case 'handoff':
          return { kind: 'handoff', redirectUrl: result.redirectUrl };
      }
    },
    [authenticate],
  );

  const requireAuthenticated = useCallback(
    (result: AuthResult): void => {
      if (result.status !== 'authenticated') throw sessionNotStarted();
      authenticate(result.me);
    },
    [authenticate],
  );

  const signIn = useCallback<AuthContextValue['signIn']>(
    async ({ email, password, otp, surface }) => {
      const trimmedOtp = otp?.trim();
      const result = await client.auth.login({
        login: email.trim(),
        password,
        ...(trimmedOtp ? { otp: trimmedOtp } : {}),
        surface,
        clientApp: client.config.clientApp,
      });
      return toOutcome(result);
    },
    [client, toOutcome],
  );

  const verifyMfa = useCallback<AuthContextValue['verifyMfa']>(
    async (input) => toOutcome(await client.auth.verifyMfa(input)),
    [client, toOutcome],
  );

  const selectCompany = useCallback<AuthContextValue['selectCompany']>(
    async (selectionToken, companyId) => toOutcome(await client.auth.selectCompany({ selectionToken, companyId })),
    [client, toOutcome],
  );

  const exchangeHandoff = useCallback<AuthContextValue['exchangeHandoff']>(
    async (code) => {
      // Let the page-load refresh finish first: its answer (and cookie) is about the session being replaced.
      if (client.session.getAccessToken() === null) await client.session.refresh();
      requireAuthenticated(await client.auth.handoff({ code }));
    },
    [client, requireAuthenticated],
  );

  const acceptInvitation = useCallback<AuthContextValue['acceptInvitation']>(
    async (input) =>
      toOutcome(
        await client.auth.acceptInvitation({
          ...input,
          surface: input.surface ?? client.config.surface,
          clientApp: client.config.clientApp,
        }),
      ),
    [client, toOutcome],
  );

  const switchCompany = useCallback<AuthContextValue['switchCompany']>(
    async (companyId) => requireAuthenticated(await client.auth.switchCompany({ companyId })),
    [client, requireAuthenticated],
  );

  const signOut = useCallback<AuthContextValue['signOut']>(async () => {
    try {
      if (client.session.getAccessToken()) await client.auth.logout();
    } catch {
      // The local session ends regardless; an expired or revoked session is already signed out on the server.
    } finally {
      client.session.clear('signed_out');
      queryClient.clear();
      if (mounted.current) setState({ status: 'anonymous', me: null, endReason: 'signed_out' });
    }
  }, [client, queryClient]);

  const reloadMe = useCallback<AuthContextValue['reloadMe']>(async () => {
    const me = await client.auth.me();
    if (mounted.current) setState((s) => ({ ...s, status: 'authenticated', me, endReason: null }));
  }, [client]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      signIn,
      verifyMfa,
      selectCompany,
      exchangeHandoff,
      acceptInvitation,
      switchCompany,
      signOut,
      reloadMe,
    }),
    [state, signIn, verifyMfa, selectCompany, exchangeHandoff, acceptInvitation, switchCompany, signOut, reloadMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>.');
  return ctx;
}

/** The signed-in user. Only inside `<RequireAuth>`, where it is guaranteed to exist. */
export function useMe(): Me {
  const { me } = useAuth();
  if (!me) throw new Error('useMe must be used inside <RequireAuth>.');
  return me;
}
