import type { MouseEventHandler, ReactNode } from 'react';
import { Link } from 'react-router';
import { CircleCheck } from 'lucide-react';
import { cn } from '../../cn';
import { Icon, type IconComponent } from './Icon';
import { Mark } from './Mark';
import type { Tone } from './tone';

export interface TileProps {
  icon?: IconComponent;
  title: ReactNode;
  description?: ReactNode;
  /** Selected state: green mark, navy outline and a trailing check (prototype `.tile.active`). */
  selected?: boolean;
  /** Makes the tile a toggle button (aria-pressed). */
  onSelect?: MouseEventHandler<HTMLButtonElement>;
  /** Makes the tile a router link. */
  to?: string;
  disabled?: boolean;
  /** Mark tone when not selected. Default n. */
  tone?: Tone;
  trailing?: ReactNode;
  className?: string;
}

/** `.tile`: bordered option card with a mark, title and description. */
export function Tile({ icon, title, description, selected = false, onSelect, to, disabled, tone = 'n', trailing, className }: TileProps) {
  const body = (
    <>
      {icon ? <Mark icon={icon} tone={selected ? 'g' : tone} /> : null}
      <span className="tile-body">
        <b>{title}</b>
        {description ? <small>{description}</small> : null}
      </span>
      {trailing}
      {selected ? <Icon icon={CircleCheck} className="tile-check" /> : null}
    </>
  );
  const classes = cn('tile', selected && 'active', className);
  if (onSelect) {
    return (
      <button type="button" className={classes} aria-pressed={selected} onClick={onSelect} disabled={disabled}>
        {body}
      </button>
    );
  }
  if (to && !disabled) {
    return (
      <Link to={to} className={classes} aria-current={selected ? 'true' : undefined}>
        {body}
      </Link>
    );
  }
  return <div className={classes}>{body}</div>;
}
