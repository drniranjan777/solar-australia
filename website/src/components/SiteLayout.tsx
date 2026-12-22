import { Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import suburb from '../assets/suburb.svg';
import { ButtonLink, Logo } from './ui';

const NAV = [
  ['Platform', '/#platform'],
  ['How it works', '/#how-it-works'],
  ['Installer app', '/#installer-app'],
  ['Pricing', '/pricing'],
  ['Help', '/help'],
] as const;

const FOOTER = [
  ['Product', [['Platform', '/#platform'], ['How it works', '/#how-it-works'], ['Installer app', '/#installer-app']]],
  ['Support', [['Help centre', '/help'], ['Contact', '/contact'], ['Sign in', '/login']]],
  ['Legal', [['Privacy', '/privacy'], ['Terms', '/terms'], ['Security', '/security']]],
] as const;

export const SkipLink = () => (
  <a href="#main" className="sr-only z-50 rounded-lg bg-navy px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
    Skip to content
  </a>
);

function Header() {
  const [open, setOpen] = useState(false);
  const { key } = useLocation();
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [key]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <header className="relative z-20 border-b border-line bg-white">
      <div className="page-wrap flex h-[72px] items-center justify-between lg:h-[95px]">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-6 lg:flex xl:gap-9">
          {NAV.map(([label, to]) => (
            <Link key={label} to={to} className="font-display text-base font-medium text-navy underline-offset-[6px] hover:underline">
              {label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-3 lg:flex">
          <ButtonLink to="/login" variant="secondary">
            Sign in
          </ButtonLink>
          <ButtonLink to="/#book-a-demo">Book a demo</ButtonLink>
        </div>
        <button ref={toggle} type="button" className="-mr-2 grid h-11 w-11 place-items-center rounded-lg text-navy lg:hidden" aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((o) => !o)}>
          {open ? <X size={26} strokeWidth={1.8} aria-hidden /> : <Menu size={26} strokeWidth={1.8} aria-hidden />}
        </button>
      </div>
      {open && (
        <nav id="mobile-menu" aria-label="Main" className="absolute inset-x-0 top-full border-b border-line bg-white shadow-[0_16px_32px_rgba(0,24,61,0.12)] lg:hidden">
          <div className="page-wrap pt-2 pb-6">
            {NAV.map(([label, to]) => (
              <Link key={label} to={to} onClick={() => setOpen(false)} className="flex min-h-12 items-center border-b border-line font-display font-medium text-navy">
                {label}
              </Link>
            ))}
            <div className="mt-5 grid grid-cols-2 gap-3">
              <ButtonLink to="/login" variant="secondary">
                Sign in
              </ButtonLink>
              <ButtonLink to="/#book-a-demo" onClick={() => setOpen(false)}>
                Book a demo
              </ButtonLink>
            </div>
          </div>
        </nav>
      )}
    </header>
  );
}

function Footer() {
  return (
    <footer className="on-navy bg-navy text-sm leading-[22px] text-on-navy">
      <div className="page-wrap pt-14 pb-8 lg:pt-20">
        <div className="grid gap-10 lg:grid-cols-[1fr_590px]">
          <div>
            <Logo reversed />
            <p className="mt-5 max-w-[360px]">AI-enabled compliance cloud for Australian solar and battery installations.</p>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {FOOTER.map(([title, links]) => (
              <nav key={title} aria-label={title}>
                <h2 className="mb-3 font-sans text-sm leading-[22px] font-medium text-white">{title}</h2>
                <ul className="space-y-3">
                  {links.map(([label, to]) => (
                    <li key={label}>
                      <Link to={to} className="underline-offset-4 hover:text-white hover:underline">
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>
        <div className="mt-8 flex h-24 items-end overflow-hidden sm:h-auto" aria-hidden>
          <img src={suburb} alt="" width={1280} height={190} loading="lazy" className="h-24 w-auto max-w-none sm:h-auto sm:w-full" />
        </div>
        <div className="mt-7 flex flex-col justify-between gap-2 text-[13px] leading-5 md:flex-row">
          <p>© {new Date().getFullYear()} SolaraBridge. All rights reserved.</p>
          <p>SolaraBridge is independent of the Clean Energy Regulator.</p>
        </div>
      </div>
    </footer>
  );
}

export function SiteLayout() {
  return (
    <>
      <SkipLink />
      <Header />
      <main id="main" tabIndex={-1} className="outline-none">
        <Outlet />
      </main>
      <Footer />
    </>
  );
}
