import type { HTMLAttributes, ReactNode } from 'react';
import { AlertTriangle, CircleCheck, Info, X } from 'lucide-react';
import { cn } from '../../cn';
import { Icon, type IconComponent } from './Icon';
import type { Tone } from './tone';

const DEFAULT_ALERT_ICONS: Record<Tone, IconComponent> = {
  g: CircleCheck,
  y: AlertTriangle,
  r: AlertTriangle,
  b: Info,
  n: Info,
  v: Info,
};

export interface AlertProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  tone?: Tone;
  /** Bold first line. */
  title?: ReactNode;
  /** Icon override; `null` hides it. */
  icon?: IconComponent | null;
  /** Buttons or links under the text (e.g. "Try again", "Reload"). */
  actions?: ReactNode;
  /** Shows a dismiss button. */
  onDismiss?: () => void;
  dismissLabel?: string;
  /**
   * Announce to assistive technology: `assertive` uses role="alert" (default for tone r),
   * `polite` uses role="status", `off` renders static content.
   */
  live?: 'assertive' | 'polite' | 'off';
}

/** `.alert`: tone background, icon, bold title and text (prototype `.alert b`). */
export function Alert({ tone = 'b', title, icon, actions, onDismiss, dismissLabel = 'Dismiss', live, className, children, ...rest }: AlertProps) {
  const glyph = icon === undefined ? DEFAULT_ALERT_ICONS[tone] : icon;
  const politeness = live ?? (tone === 'r' ? 'assertive' : 'off');
  const role = politeness === 'assertive' ? 'alert' : politeness === 'polite' ? 'status' : undefined;
  return (
    <div className={cn('alert', tone, className)} role={role} {...rest}>
      {glyph ? <Icon icon={glyph} /> : null}
      <div className="alert-body">
        {title ? <b>{title}</b> : null}
        {children}
        {actions ? <div className="alert-actions">{actions}</div> : null}
      </div>
      {onDismiss ? (
        <button type="button" className="iconbtn sm" aria-label={dismissLabel} onClick={onDismiss}>
          <Icon icon={X} />
        </button>
      ) : null}
    </div>
  );
}
