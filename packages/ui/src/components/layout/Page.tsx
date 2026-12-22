import type { HTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import { cn } from '../../cn';
import { Icon } from '../display/Icon';

export interface PageProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

/** Page content column (29 px / 34 px padding, 21 px gap between sections). */
export function Page({ className, children, ...rest }: PageProps) {
  return (
    <div className={cn('page', className)} {...rest}>
      {children}
    </div>
  );
}

export interface PageHeadingProps {
  title: ReactNode;
  /** Navy uppercase line above the title. */
  eyebrow?: ReactNode;
  description?: ReactNode;
  /** Buttons on the right ("Create company"). */
  actions?: ReactNode;
  /** Back link above the heading ("Back to jobs"). */
  back?: { to: string; label: string };
  /** Status pills or meta next to the description. */
  meta?: ReactNode;
  className?: string;
}

/** Page title block: eyebrow, h1, description, actions. */
export function PageHeading({ title, eyebrow, description, actions, back, meta, className }: PageHeadingProps) {
  return (
    <div className={cn('between page-heading', className)}>
      <div className="heading">
        {back ? (
          <Link to={back.to} className="page-back">
            <Icon icon={ChevronLeft} />
            {back.label}
          </Link>
        ) : null}
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
        {meta ? (
          <div className="row" style={{ marginTop: 10, flexWrap: 'wrap', gap: 8 }}>
            {meta}
          </div>
        ) : null}
      </div>
      {actions ? <div className="action">{actions}</div> : null}
    </div>
  );
}
