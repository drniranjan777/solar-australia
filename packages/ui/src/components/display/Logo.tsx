import type { HTMLAttributes, SVGProps } from 'react';
import { cn } from '../../cn';

/** The Solara sun mark, recreated from the prototype (`data-logo="solara-sun"`). Decorative by default. */
export function LogoMark({ className, title, ...rest }: SVGProps<SVGSVGElement> & { title?: string }) {
  return (
    <svg
      viewBox="0 0 42 42"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
      {...rest}
    >
      <rect width="42" height="42" rx="12" fill="#ffdb70" />
      <g stroke="#102d37" strokeWidth="2.5" strokeLinecap="round">
        <path d="M6 25h30M10 30h22M16 35h10M21 6v4M10 11l3 3M32 11l-3 3M6 19l3 1M36 19l-3 1" />
        <path d="M13 24a8 8 0 0 1 16 0" fill="#102d37" />
      </g>
    </svg>
  );
}

export interface LogoProps extends HTMLAttributes<HTMLSpanElement> {
  /** Hide the "Solara" word (the name stays available to assistive technology). */
  markOnly?: boolean;
}

/** `.logo`: sun mark + "Solara" wordmark (26 px bold; 22 px inside `.mob`). */
export function Logo({ markOnly = false, className, ...rest }: LogoProps) {
  return (
    <span className={cn('logo', className)} {...rest}>
      <LogoMark />
      <span className={cn('logo-text', markOnly && 'visually-hidden')}>Solara</span>
    </span>
  );
}
