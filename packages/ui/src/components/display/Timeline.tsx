import type { ReactNode } from 'react';
import { cn } from '../../cn';
import { type IconComponent } from './Icon';
import { Mark } from './Mark';
import type { Tone } from './tone';

export interface TimelineEntry {
  id: string;
  icon: IconComponent;
  tone?: Tone;
  title: ReactNode;
  description?: ReactNode;
  /** Formatted time ("14:12 AEDT", "17 Dec • 14:12"). */
  time?: ReactNode;
  /** ISO timestamp for the <time> element. */
  dateTime?: string;
  /** Trailing content such as a status pill. */
  trailing?: ReactNode;
}

export interface TimelineProps {
  items: readonly TimelineEntry[];
  className?: string;
  /** Accessible name for the list ("Event timeline"). */
  label?: string;
}

/** Vertical event list: round marks joined by a line, title, detail and time. */
export function Timeline({ items, className, label }: TimelineProps) {
  return (
    <ol className={cn('timeline', className)} aria-label={label}>
      {items.map((item) => (
        <li key={item.id} className="timeline-item">
          <Mark icon={item.icon} tone={item.tone} />
          <div className="timeline-body">
            <b>{item.title}</b>
            {item.description ? <p>{item.description}</p> : null}
          </div>
          {item.trailing}
          {item.time ? (
            <time className="timeline-meta" dateTime={item.dateTime}>
              {item.time}
            </time>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
