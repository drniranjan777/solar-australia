import { LoaderCircle, Check, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import logoColour from '../assets/logo-web.svg';
import logoWhite from '../assets/logo-web-reversed.svg';

const VARIANTS = {
  primary: 'bg-orange text-navy hover:bg-orange-dark',
  secondary: 'border border-line bg-white text-navy hover:border-navy',
  dark: 'bg-navy text-white hover:bg-navy-soft',
} as const;
type Variant = keyof typeof VARIANTS;
type Size = 'md' | 'lg';

const buttonClass = (variant: Variant, size: Size, extra = '') =>
  `inline-flex items-center justify-center gap-2 rounded-[10px] px-[22px] font-display text-[15px] leading-5 font-semibold whitespace-nowrap transition-colors ${size === 'lg' ? 'min-h-[54px]' : 'min-h-12'} ${VARIANTS[variant]} ${extra}`;

export function ButtonLink({ variant = 'primary', size = 'md', className, ...rest }: LinkProps & { variant?: Variant; size?: Size; className?: string }) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}

export function Button({
  variant = 'primary',
  size = 'md',
  busy = false,
  className,
  children,
  type = 'button',
  onClick,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; busy?: boolean }) {
  // A busy button keeps focus and its label; it just stops answering.
  return (
    <button
      type={type}
      className={buttonClass(variant, size, `disabled:opacity-60 aria-disabled:opacity-70 ${className ?? ''}`)}
      aria-disabled={busy || undefined}
      onClick={busy ? (e) => e.preventDefault() : onClick}
      {...rest}
    >
      {busy && <LoaderCircle size={18} className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Logo({ reversed = false, className = '' }: { reversed?: boolean; className?: string }) {
  return (
    <Link to="/" className={`inline-block shrink-0 ${className}`} aria-label="SolaraBridge home">
      <img src={reversed ? logoWhite : logoColour} alt="" width={169} height={58} className="h-[46px] w-auto md:h-[58px]" />
    </Link>
  );
}

export function Hex({ size = 12, className = 'text-orange' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 44 50" width={size} height={(size * 50) / 44} className={className} aria-hidden focusable="false">
      <path fill="currentColor" d="M22 0L43.6 12.5V37.5L22 50L.4 37.5V12.5z" />
    </svg>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="mb-4 flex items-center gap-2.5 font-display text-xs leading-4 font-semibold tracking-[1.8px] text-navy uppercase">
      <Hex />
      {children}
    </p>
  );
}

/** Peach hexagon with an icon, above the short account pages. */
export function HexIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <div className="relative mb-8 h-[68px] w-[60px]">
      <Hex size={60} className="text-peach" />
      <Icon size={26} strokeWidth={1.8} className="absolute inset-0 m-auto text-navy" aria-hidden />
    </div>
  );
}

export function TickRow({ children, className = 'text-navy' }: { children: ReactNode; className?: string }) {
  return (
    <span className={`flex items-center gap-2.5 text-sm leading-[22px] ${className}`}>
      <Check size={18} strokeWidth={1.8} className="shrink-0 text-pass" aria-hidden />
      <span>{children}</span>
    </span>
  );
}

export function Notice({ tone = 'fail', children }: { tone?: 'fail' | 'pass' | 'info'; children: ReactNode }) {
  const tones = { fail: 'bg-fail-bg text-navy', pass: 'bg-pass-bg text-navy', info: 'bg-panel text-navy' };
  return (
    <div role={tone === 'fail' ? 'alert' : 'status'} className={`rounded-xl px-[18px] py-3.5 text-sm leading-[22px] ${tones[tone]}`}>
      {children}
    </div>
  );
}

export const textLink = 'font-medium text-navy underline-offset-4 hover:underline';
