import type { ReactNode } from 'react';
import { Link } from 'react-router';
import hexNavy from '../assets/hex-navy.svg';
import suburb from '../assets/suburb.svg';
import { PhotoCheck } from './PhotoCheck';
import { SkipLink } from './SiteLayout';
import { Logo, TickRow } from './ui';

/** Split screen for sign-in and password pages: the form on the left, the navy brand panel on the right. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <SkipLink />
      <div className="flex flex-col px-5 pt-6 pb-8 md:px-10 lg:pt-10 xl:px-20">
        <header>
          <Logo />
        </header>
        <main id="main" tabIndex={-1} className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center py-10 outline-none">
          {children}
        </main>
        <footer className="flex flex-wrap justify-between gap-x-8 gap-y-2 text-[13px] leading-5">
          <p>© {new Date().getFullYear()} SolaraBridge</p>
          <nav aria-label="Footer" className="flex gap-7">
            <Link to="/privacy" className="hover:underline">Privacy</Link>
            <Link to="/terms" className="hover:underline">Terms</Link>
            <Link to="/help" className="hover:underline">Help centre</Link>
          </nav>
        </footer>
      </div>
      <aside aria-label="About SolaraBridge" className="relative hidden overflow-hidden bg-navy lg:block">
        <div className="sticky top-0 h-screen min-h-[860px]">
          <img src={hexNavy} alt="" className="absolute -top-[170px] -right-[254px] w-[400px]" />
          <div className="relative px-10 pt-[122px] xl:px-20">
            <p className="font-display text-[34px] leading-[44px] font-semibold tracking-[-0.6px] text-white xl:text-[40px] xl:leading-[48px]">Every job, ready to claim</p>
            <p className="mt-3 text-on-navy">See what’s missing while the crew is still on site.</p>
            <PhotoCheck className="mt-10 max-w-[420px]">
              <div className="space-y-2.5 pt-4 pb-2">
                <TickRow>Job setup selfie taken on site</TickRow>
                <TickRow>Location matches the job address</TickRow>
              </div>
            </PhotoCheck>
          </div>
          <img src={suburb} alt="" className="absolute bottom-[26px] left-[-166px] w-[1280px] max-w-none" />
        </div>
      </aside>
    </div>
  );
}

export function AuthHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-8">
      <h1 className="text-[34px] leading-[42px] tracking-[-0.6px] sm:text-[40px] sm:leading-[48px]">{title}</h1>
      {children && <p className="mt-2 break-words">{children}</p>}
    </div>
  );
}
