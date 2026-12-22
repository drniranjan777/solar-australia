import { forwardRef, useId, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../cn';

export interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  /** Panel heading (h2). Also names the section landmark. */
  title?: ReactNode;
  /** Muted text under the title. */
  description?: ReactNode;
  /** Right side of the heading row: link buttons, pills, menus. */
  actions?: ReactNode;
  /** Small text above the title (`.eyebrow`), used by dark panels. */
  eyebrow?: ReactNode;
  /** Dark navy variant (`.panel.dark`). */
  dark?: boolean;
  /** Remove padding (tables that bleed to the edge). */
  flush?: boolean;
  /** Heading level for the title. Default 2. */
  headingLevel?: 2 | 3;
  as?: 'section' | 'div' | 'article' | 'aside';
}

/** `.panel`: white card, 15 px radius, 23 px padding, optional heading row (`.between`). */
export const Panel = forwardRef<HTMLElement, PanelProps>(function Panel(
  { title, description, actions, eyebrow, dark, flush, headingLevel = 2, as = 'section', className, children, ...rest },
  ref,
) {
  const titleId = useId();
  const Component = as as 'section';
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  const hasHead = Boolean(title || actions);
  return (
    <Component
      ref={ref as never}
      className={cn('panel', dark && 'dark', flush && 'flush', className)}
      aria-labelledby={title && as === 'section' ? titleId : undefined}
      {...rest}
    >
      {eyebrow && !hasHead ? <div className="eyebrow">{eyebrow}</div> : null}
      {hasHead ? (
        <div className="between">
          <div className="panel-title">
            {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
            {title ? <Heading id={titleId}>{title}</Heading> : null}
            {description ? <p>{description}</p> : null}
          </div>
          {actions ? <div className="action">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </Component>
  );
});
