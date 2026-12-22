import type { HTMLAttributes, SVGProps } from 'react';
import { cn } from '../../cn';
import { MARK_PATH, TILE_PATH, WORDMARK_PATH } from './logoPaths';

/**
 * The Solara Bridge hexagon mark, traced from the client's artwork (docs/brand/logo-web-original.jpg).
 * Lines follow `--logo-ink` (navy, or white on dark surfaces); decorative by default.
 */
export function LogoMark({ className, title, ...rest }: SVGProps<SVGSVGElement> & { title?: string }) {
  return (
    <svg
      viewBox="0 0 299.8 343.2"
      className={cn('logo-mark', className)}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
      {...rest}
    >
      <path d={TILE_PATH} fill="#fe9110" />
      <path d={MARK_PATH} fill="var(--logo-ink, #01193d)" fillRule="evenodd" />
    </svg>
  );
}

export interface LogoProps extends HTMLAttributes<HTMLSpanElement> {
  /** Hide the word mark (the name stays available to assistive technology). */
  markOnly?: boolean;
}

/** `.logo`: hexagon mark and the two-line "Solara Bridge" word mark. `--logo-height` sets the size. */
export function Logo({ markOnly = false, className, ...rest }: LogoProps) {
  return (
    <span className={cn('logo', className)} {...rest}>
      <LogoMark />
      <span className={cn('logo-text', markOnly && 'visually-hidden')}>
        <svg viewBox="371 44 629 242" className="logo-word" aria-hidden="true" focusable="false">
          <path d={WORDMARK_PATH} fill="var(--logo-ink, #01193d)" fillRule="evenodd" />
        </svg>
        <span className="visually-hidden">Solara Bridge</span>
      </span>
    </span>
  );
}
