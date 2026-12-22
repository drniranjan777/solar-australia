import { createContext, useContext, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../cn';

const InListContext = createContext(false);

export interface KeyValueListProps extends HTMLAttributes<HTMLDListElement> {
  children: ReactNode;
}

/** A description list of `.key` rows (semantic dl/dt/dd). Use inside a Panel or `.stack`. */
export function KeyValueList({ className, children, ...rest }: KeyValueListProps) {
  return (
    <dl className={cn('kv-list', className)} {...rest}>
      <InListContext.Provider value>{children}</InListContext.Provider>
    </dl>
  );
}

export interface KeyValueProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Muted label on the left. */
  label: ReactNode;
  /** Bold value on the right. */
  value?: ReactNode;
  children?: ReactNode;
}

/**
 * `.key`: muted label + bold right-aligned value. Inside KeyValueList it renders dt/dd; on its own it
 * renders the prototype's span/b pair.
 */
export function KeyValue({ label, value, children, className, ...rest }: KeyValueProps) {
  const inList = useContext(InListContext);
  const content = value ?? children;
  if (inList) {
    return (
      <div className={cn('key', className)} {...rest}>
        <dt>{label}</dt>
        <dd>{content}</dd>
      </div>
    );
  }
  return (
    <div className={cn('key', className)} {...rest}>
      <span>{label}</span>
      <b>{content}</b>
    </div>
  );
}
