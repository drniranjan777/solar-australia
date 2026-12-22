import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../cn';
import { Icon, type IconComponent } from './Icon';
import { statusPill, TONE_ICONS, type PillParams, type StatusDomain, type StatusValue } from './statusPill';
import type { Tone } from './tone';

export interface PillProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone;
  /** Icon shown before the label. Defaults to the tone's icon; pass `null` for none (rare: BRD p13 wants icon + text). */
  icon?: IconComponent | null;
  /** Spin the icon (loading states). */
  spin?: boolean;
  children: ReactNode;
}

/** `.pill`: icon + text on a tone background. */
export function Pill({ tone = 'n', icon, spin, className, children, ...rest }: PillProps) {
  const glyph = icon === undefined ? TONE_ICONS[tone] : icon;
  return (
    <span className={cn('pill', tone, className)} {...rest}>
      {glyph ? <Icon icon={glyph} className={spin ? 'spin' : undefined} /> : null}
      {children}
    </span>
  );
}

export interface StatusPillProps<D extends StatusDomain> extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  domain: D;
  value: StatusValue<D> | (string & {}) | null | undefined;
  params?: PillParams;
}

/** Pill for an API status value using the spec dictionaries: <StatusPill domain="job" value={job.status} />. */
export function StatusPill<D extends StatusDomain>({ domain, value, params, ...rest }: StatusPillProps<D>) {
  const spec = statusPill(domain, value, params);
  return (
    <Pill tone={spec.tone} icon={spec.icon} spin={spec.spin} {...rest}>
      {spec.label}
    </Pill>
  );
}
