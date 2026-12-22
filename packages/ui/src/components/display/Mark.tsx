import type { HTMLAttributes } from 'react';
import { cn } from '../../cn';
import { Icon, type IconComponent } from './Icon';
import type { Tone } from './tone';

export interface MarkProps extends HTMLAttributes<HTMLSpanElement> {
  icon: IconComponent;
  /** Tone class; omit for the default pale blue-grey tile. */
  tone?: Tone;
  size?: 'sm' | 'md' | 'lg';
  /** Accessible name when the mark carries meaning on its own; decorative otherwise. */
  label?: string;
}

/** `.mark`: a 40 px rounded icon tile (34 px inside `.stat`). */
export function Mark({ icon, tone, size = 'md', label, className, ...rest }: MarkProps) {
  return (
    <span
      className={cn('mark', tone, size !== 'md' && size, className)}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      {...rest}
    >
      <Icon icon={icon} />
    </span>
  );
}
