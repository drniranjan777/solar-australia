import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { AlertCircle, Check } from 'lucide-react';
import { cn } from '../../cn';
import { Icon } from './Icon';

export type StepState = 'complete' | 'current' | 'upcoming' | 'error';

export interface StepItem {
  id: string;
  label: ReactNode;
  /** Explicit state; otherwise derived from the current step (before = complete, after = upcoming). */
  state?: StepState;
  /** Router link for steps the user may revisit. */
  to?: string;
  onSelect?: () => void;
  disabled?: boolean;
}

export interface StepperProps {
  steps: readonly StepItem[];
  /** Id of the current step. */
  current: string;
  /** Accessible name. Default "Progress". */
  label?: string;
  className?: string;
}

const STATE_TEXT: Record<StepState, string> = {
  complete: 'completed',
  current: 'current step',
  upcoming: 'not started',
  error: 'needs attention',
};

/** `.steps`: wizard progress (numbered avatars, check marks for completed steps). */
export function Stepper({ steps, current, label = 'Progress', className }: StepperProps) {
  const currentIndex = Math.max(
    0,
    steps.findIndex((step) => step.id === current),
  );
  return (
    <nav aria-label={label}>
      <ol className={cn('steps', className)}>
        {steps.map((step, index) => {
          const state: StepState = step.state ?? (index < currentIndex ? 'complete' : index === currentIndex ? 'current' : 'upcoming');
          const avatar = (
            <span className={cn('avatar', state === 'upcoming' && 'n')} aria-hidden="true">
              {state === 'complete' ? <Icon icon={Check} /> : state === 'error' ? <Icon icon={AlertCircle} /> : index + 1}
            </span>
          );
          const content = (
            <>
              {avatar}
              {step.label}
              <span className="visually-hidden">{`, step ${index + 1} of ${steps.length}, ${STATE_TEXT[state]}`}</span>
            </>
          );
          const classes = cn('step', state === 'current' && 'current');
          const ariaCurrent = state === 'current' ? ('step' as const) : undefined;
          let node: ReactNode;
          if (step.to && !step.disabled) {
            node = (
              <Link to={step.to} className={classes} data-state={state} aria-current={ariaCurrent}>
                {content}
              </Link>
            );
          } else if (step.onSelect && !step.disabled) {
            node = (
              <button type="button" className={classes} data-state={state} aria-current={ariaCurrent} onClick={step.onSelect}>
                {content}
              </button>
            );
          } else {
            node = (
              <span className={classes} data-state={state} aria-current={ariaCurrent} aria-disabled={step.disabled || undefined}>
                {content}
              </span>
            );
          }
          return <li key={step.id}>{node}</li>;
        })}
      </ol>
    </nav>
  );
}
