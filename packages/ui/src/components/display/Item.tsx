import type { MouseEventHandler, ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../../cn';

export interface ItemProps {
  /** Leading visual, usually a <Mark/> or <Avatar/>. */
  leading?: ReactNode;
  title: ReactNode;
  /** Small muted line under the title. */
  description?: ReactNode;
  /** Right side: pill, amount, chevron. */
  trailing?: ReactNode;
  /** Router link target; renders the whole row as a link. */
  to?: string;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  className?: string;
}

/** `.item`: list row with a divider (mark + title/small + trailing pill). */
export function Item({ leading, title, description, trailing, to, onClick, className }: ItemProps) {
  const body = (
    <>
      <span className="row">
        {leading}
        <span>
          <b>{title}</b>
          {description ? <small>{description}</small> : null}
        </span>
      </span>
      {trailing}
    </>
  );
  if (to) {
    return (
      <Link to={to} className={cn('item', className)}>
        {body}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cn('item', className)}>
        {body}
      </button>
    );
  }
  return <div className={cn('item', className)}>{body}</div>;
}
