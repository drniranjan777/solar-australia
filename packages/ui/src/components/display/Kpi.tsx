import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../cn';
import { type IconComponent } from './Icon';
import { Mark } from './Mark';
import { Skeleton } from './States';
import type { Tone } from './tone';

export interface KpiProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  /** Bold muted label ("Jobs in progress"). */
  label: ReactNode;
  /** Formatted value shown in `.big` (format with @solara/ui/format first). */
  value: ReactNode;
  /** Small caption under the value ("Across 7 field teams"). */
  caption?: ReactNode;
  icon?: IconComponent;
  tone?: Tone;
  /** Grey bars while loading (spec §0.6). */
  loading?: boolean;
  dark?: boolean;
}

/** `.panel.kpi`: stat row (label + mark), big number, caption. */
export function Kpi({ label, value, caption, icon, tone, loading = false, dark, className, ...rest }: KpiProps) {
  return (
    <div className={cn('panel kpi', dark && 'dark', className)} aria-busy={loading || undefined} {...rest}>
      <div className="stat">
        <b>{label}</b>
        {icon ? <Mark icon={icon} tone={tone} /> : null}
      </div>
      {loading ? (
        <>
          <Skeleton className="big" />
          <Skeleton className="text" style={{ width: '60%', marginTop: 12 }} />
          <span className="visually-hidden">Loading</span>
        </>
      ) : (
        <>
          <div className="big num">{value}</div>
          {caption ? <small>{caption}</small> : null}
        </>
      )}
    </div>
  );
}
