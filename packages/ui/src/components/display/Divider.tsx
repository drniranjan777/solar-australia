import { cn } from '../../cn';

export interface DividerProps {
  /** `vertical` is the prototype `.vert` (1 × 25 px) used between header actions. */
  orientation?: 'horizontal' | 'vertical';
  className?: string;
}

/** Decorative separator line. */
export function Divider({ orientation = 'horizontal', className }: DividerProps) {
  if (orientation === 'vertical') return <span className={cn('vert', className)} aria-hidden="true" />;
  return <hr className={cn('divider', className)} />;
}
