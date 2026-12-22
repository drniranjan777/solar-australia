import type { HTMLAttributes } from 'react';
import { cn } from '../../cn';

export interface ProgressProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  value: number;
  max?: number;
  /** Accessible name ("Completed groups"). */
  label: string;
  /** Text announced instead of the percentage ("9 of 10"). */
  valueText?: string;
  tone?: 'default' | 'warn' | 'danger';
}

/** `.progress`: 8 px bar (yellow on dark panels). */
export function Progress({ value, max = 100, label, valueText, tone = 'default', className, ...rest }: ProgressProps) {
  const safeMax = max > 0 ? max : 100;
  const clamped = Math.min(Math.max(value, 0), safeMax);
  const percent = (clamped / safeMax) * 100;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={clamped}
      aria-valuetext={valueText}
      className={cn('progress', tone !== 'default' && tone, className)}
      {...rest}
    >
      <i style={{ width: `${percent}%` }} />
    </div>
  );
}
