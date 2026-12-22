import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { SkipLink } from './SiteLayout';
import { ButtonLink, Logo } from './ui';

/** Header and footer of the sign-up pages: no site navigation, so nothing leads away from the form. */
export function SignUpFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <SkipLink />
      <header className="border-b border-line">
        <div className="page-wrap flex h-[72px] items-center justify-between lg:h-[95px]">
          <Logo />
          <div className="flex items-center gap-5 text-sm">
            <span className="hidden sm:inline">Already have an account?</span>
            <ButtonLink to="/login" variant="secondary">
              Sign in
            </ButtonLink>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="page-wrap flex-1 py-10 outline-none lg:pt-16 lg:pb-24">
        {children}
      </main>
      <footer className="bg-panel text-[13px] leading-5">
        <div className="page-wrap flex flex-wrap justify-between gap-x-8 gap-y-2 py-6">
          <p>© {new Date().getFullYear()} SolaraBridge. All rights reserved.</p>
          <nav aria-label="Footer" className="flex gap-7">
            <Link to="/privacy" className="hover:underline">Privacy</Link>
            <Link to="/terms" className="hover:underline">Terms</Link>
            <Link to="/help" className="hover:underline">Help centre</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
