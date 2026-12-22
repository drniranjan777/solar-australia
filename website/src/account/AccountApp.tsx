import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { ConfigProvider, useWebsiteConfig } from '../app/config';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { SiteBase } from '../components/ui';
import LoginPage from '../pages/LoginPage';

const LoginLinkPage = lazy(() => import('../pages/LoginLinkPage'));
const ForgotPasswordPage = lazy(() => import('../pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('../pages/ResetPasswordPage'));
const SignUpPage = lazy(() => import('../pages/SignUpPage'));
const ConfirmSignUpPage = lazy(() => import('../pages/ConfirmSignUpPage'));

function Site({ children }: { children: ReactNode }) {
  return <SiteBase value={useWebsiteConfig().config?.websiteUrl ?? ''}>{children}</SiteBase>;
}

/** An older address of the same page. */
function Moved({ to }: { to: string }) {
  const { search } = useLocation();
  return <Navigate to={`${to}${search}`} replace />;
}

/** Sign-in, sign-up and password reset for companies, in the website's design, on the Company Admin host. */
export function AccountApp() {
  return (
    <ConfigProvider>
      <Site>
        <ErrorBoundary>
          <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
            <Routes>
              <Route path="sign-in" element={<LoginPage />} />
              <Route path="login" element={<Moved to="/sign-in" />} />
              <Route path="login/link" element={<LoginLinkPage />} />
              <Route path="forgot-password" element={<ForgotPasswordPage />} />
              <Route path="recover-access" element={<Moved to="/forgot-password" />} />
              <Route path="reset-password" element={<ResetPasswordPage />} />
              <Route path="sign-up" element={<SignUpPage />} />
              <Route path="sign-up/confirm" element={<ConfirmSignUpPage />} />
              <Route path="*" element={<Navigate to="/sign-in" replace />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </Site>
    </ConfigProvider>
  );
}
