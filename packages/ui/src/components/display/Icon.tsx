import type { LucideIcon, LucideProps } from 'lucide-react';
import { cn } from '../../cn';

/** Lucide icon component (e.g. `CircleCheck` from lucide-react). */
export type IconComponent = LucideIcon;

/** Stroke width used by every prototype icon (`<svg class="icon" stroke-width="1.8">`). */
export const ICON_STROKE_WIDTH = 1.8;

export interface IconProps extends Omit<LucideProps, 'ref'> {
  icon: IconComponent;
  /** Accessible name. Omit for decorative icons, which are hidden from assistive technology. */
  label?: string;
}

/** Renders a Lucide icon with the prototype `.icon` sizing (18 px, contextual overrides in CSS). */
export function Icon({ icon: Glyph, label, className, strokeWidth = ICON_STROKE_WIDTH, ...rest }: IconProps) {
  return (
    <Glyph
      className={cn('icon', className)}
      strokeWidth={strokeWidth}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
      focusable="false"
      {...rest}
    />
  );
}
