import type { ReactNode } from 'react';
import signInHero from '../../assets/sign-in-hero.jpg';
import { cn } from '../../cn';
import { Logo } from '../display/Logo';
import { Photo } from '../display/Photo';

export interface AuthLayoutProps {
  children: ReactNode;
  /** Large line under the photo. */
  headline?: ReactNode;
  description?: ReactNode;
  /** Small text at the bottom of the dark panel. */
  footnote?: ReactNode;
  /** Replace the default site photo. */
  imageSrc?: string;
  /** Public website; the logo links there when set. */
  homeHref?: string;
  className?: string;
}

function HomeLogo({ href, className }: { href?: string; className?: string }) {
  if (!href) return <Logo className={className} />;
  return (
    <a href={href} className={cn('auth-home-link', className)} aria-label="Solara Bridge website">
      <Logo />
    </a>
  );
}

/** S01 split layout: dark brand panel with the site photo on the left, form on the right (stacked below 900 px). */
export function AuthLayout({
  children,
  headline = 'Every installation, documented.',
  description = 'Plan the work, verify site evidence and prepare the final pack.',
  footnote = 'Solar operations / Australia',
  imageSrc = signInHero,
  homeHref,
  className,
}: AuthLayoutProps) {
  return (
    <div className={cn('auth', className)}>
      <div className="auth-aside dark">
        <HomeLogo href={homeHref} />
        <div className="stack">
          <Photo src={imageSrc} alt="" height={365} loading="eager" />
          <div className="big">{headline}</div>
          {description ? <p>{description}</p> : null}
        </div>
        {footnote ? <small>{footnote}</small> : null}
      </div>
      <main className="auth-main">
        {/* Below 900 px the brand panel is hidden; this compact logo keeps the Solara brand on the page. */}
        <HomeLogo href={homeHref} className="auth-compact-logo" />
        <div className="auth-content stack">{children}</div>
      </main>
    </div>
  );
}
