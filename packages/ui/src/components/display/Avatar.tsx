import { useState, type HTMLAttributes } from 'react';
import { cn } from '../../cn';
import { initials } from '../../format';
import type { Tone } from './tone';

export interface AvatarProps extends HTMLAttributes<HTMLSpanElement> {
  /** Person's name; initials are derived from it ("Ava Cooper" → "AC"). */
  name: string;
  /** Optional photo URL; initials show if it fails to load. */
  src?: string;
  size?: 'sm' | 'md' | 'lg';
  tone?: Tone;
  /** Expose the name to assistive technology (when no visible name sits next to the avatar). */
  labelled?: boolean;
}

/** `.avatar`: 38 px circle with initials. */
export function Avatar({ name, src, size = 'md', tone, labelled = false, className, ...rest }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;
  return (
    <span
      className={cn('avatar', size !== 'md' && size, tone, className)}
      role={labelled ? 'img' : undefined}
      aria-label={labelled ? name : undefined}
      aria-hidden={labelled ? undefined : true}
      {...rest}
    >
      {showImage ? <img src={src} alt="" onError={() => setFailed(true)} /> : initials(name)}
    </span>
  );
}
