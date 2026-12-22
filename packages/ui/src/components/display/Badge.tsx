import type { HTMLAttributes } from 'react';
import { cn } from '../../cn';
import { formatNumber } from '../../format';
import type { Tone } from './tone';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone;
}

/** Small rounded count or label (tab counts, nav counts). */
export function Badge({ tone, className, ...rest }: BadgeProps) {
  return <span className={cn('badge', tone, className)} {...rest} />;
}

export interface CountProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  value: number;
  /** Cap the display ("99+"). */
  max?: number;
  tone?: Tone;
  /** Accessible text, e.g. "3 unread notifications". */
  label?: string;
}

/** Numeric badge with an optional cap. */
export function Count({ value, max = 99, tone, label, className, ...rest }: CountProps) {
  const text = value > max ? `${formatNumber(max)}+` : formatNumber(value);
  return (
    <span className={cn('badge', tone, className)} {...rest}>
      <span aria-hidden={label ? true : undefined}>{text}</span>
      {label ? <span className="visually-hidden">{label}</span> : null}
    </span>
  );
}
