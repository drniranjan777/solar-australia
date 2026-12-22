import type { ReactNode } from 'react';
import type { RouteObject } from 'react-router';
import { AcceptInvitationPage } from './pages/AcceptInvitationPage';
import { HandoffPage } from './pages/HandoffPage';
import { RecoverAccessPage } from './pages/RecoverAccessPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { SignInPage } from './pages/SignInPage';
import { VerifyRecoveryEmailPage } from './pages/VerifyRecoveryEmailPage';
import { DEFAULT_HOME } from './lib/navigation';
import type { ClientApp } from './types';

export interface AuthRoutesOptions {
  app: ClientApp;
  /** Landing page after sign-in when there is no `?next=` (default `/`, which redirects to the first nav entry). */
  homePath?: string;
  /** Environment name for the non-production alert (default VITE_SOLARA_ENVIRONMENT or the Vite mode). */
  environment?: string;
  /** Replaces the sign-in and password reset pages in a portal that has its own (Company Admin). */
  accountPage?: ReactNode;
}

/** Public auth routes of a portal (mount outside RequireAuth). */
export function authRoutes({ app, homePath = DEFAULT_HOME, environment, accountPage }: AuthRoutesOptions): RouteObject[] {
  return [
    { path: '/sign-in', element: accountPage ?? <SignInPage app={app} homePath={homePath} environment={environment} />, handle: { title: 'Sign in' } },
    { path: '/recover-access', element: accountPage ?? <RecoverAccessPage environment={environment} />, handle: { title: 'Recover access' } },
    { path: '/reset-password', element: accountPage ?? <ResetPasswordPage environment={environment} />, handle: { title: 'Reset your password' } },
    { path: '/invitations/:token', element: <AcceptInvitationPage homePath={homePath} environment={environment} />, handle: { title: 'Invitation' } },
    { path: '/verify-email', element: <VerifyRecoveryEmailPage environment={environment} />, handle: { title: 'Confirm recovery address' } },
    { path: '/auth/handoff', element: <HandoffPage homePath={homePath} environment={environment} />, handle: { title: 'Signing in' } },
  ];
}
