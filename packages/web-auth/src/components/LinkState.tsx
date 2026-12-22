import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Icon, Mark, buttonClassName, type IconComponent, type Tone } from '@solara/ui';

export interface LinkStateProps {
  icon: IconComponent;
  tone?: Tone;
  title: ReactNode;
  children?: ReactNode;
  /** Primary action (button or link). */
  action?: ReactNode;
  backTo?: string;
  backLabel?: string;
}

/** Full-panel state for links that can't be used (expired, revoked, already used) or a finished flow. */
export function LinkState({ icon, tone = 'n', title, children, action, backTo = '/sign-in', backLabel = 'Back to sign in' }: LinkStateProps) {
  return (
    <div className="stack" role="status" data-testid="link-state">
      <Mark icon={icon} tone={tone} size="lg" />
      <h2 className="big" style={{ margin: 0, fontSize: 26 }}>
        {title}
      </h2>
      {children ? <p style={{ margin: 0 }}>{children}</p> : null}
      {action}
      <Link to={backTo} className={buttonClassName('link')}>
        <Icon icon={ArrowLeft} />
        {backLabel}
      </Link>
    </div>
  );
}
