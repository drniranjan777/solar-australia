import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes, useLocation, useNavigationType } from 'react-router';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { SiteLayout } from '../components/SiteLayout';
import { HomePage } from '../pages/HomePage';
import { ACCOUNT_PATHS } from '../account/paths';
import { ConfigProvider } from './config';
import { ToAccount } from './ToAccount';

const PricingPage = lazy(() => import('../pages/PricingPage'));
const HelpPage = lazy(() => import('../pages/HelpPage'));
const ContactPage = lazy(() => import('../pages/ContactPage'));
const LegalPage = lazy(() => import('../pages/LegalPage'));
const SecurityPage = lazy(() => import('../pages/SecurityPage'));
const NotFoundPage = lazy(() => import('../pages/NotFoundPage'));

/** New pages start at the top; `/#section` links scroll to the section; Back keeps the browser's position. */
function ScrollManager() {
  const { pathname, hash, key } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    if (hash) {
      document.getElementById(hash.slice(1))?.scrollIntoView();
      return;
    }
    if (type !== 'POP') window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname, hash, key, type]);
  return null;
}

export function App() {
  return (
    <ConfigProvider>
      <ScrollManager />
      <ErrorBoundary>
      <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
        <Routes>
          <Route element={<SiteLayout />}>
            <Route index element={<HomePage />} />
            <Route path="pricing" element={<PricingPage />} />
            <Route path="help" element={<HelpPage />} />
            <Route path="contact" element={<ContactPage />} />
            <Route path="privacy" element={<LegalPage key="privacy" kind="privacy_notice" />} />
            <Route path="terms" element={<LegalPage key="terms" kind="terms_of_use" />} />
            <Route path="security" element={<SecurityPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
          {ACCOUNT_PATHS.map((path) => (
            <Route key={path} path={path} element={<ToAccount />} />
          ))}
        </Routes>
      </Suspense>
      </ErrorBoundary>
    </ConfigProvider>
  );
}
