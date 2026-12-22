import { useId, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../cn';
import { Portal } from '../../internal/Portal';
import { useDismiss, useFocusTrap, useLayer, useScrollLock } from '../../internal/overlay';
import { IconButton } from '../actions/Button';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  side?: 'right' | 'left';
  /** Panel width in px. Default 480. */
  width?: number;
  busy?: boolean;
  dismissible?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
  closeLabel?: string;
  className?: string;
}

/** Side panel dialog (filters, record previews). Same focus, Esc and scroll rules as Modal. */
export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  side = 'right',
  width = 480,
  busy = false,
  dismissible = true,
  initialFocus,
  closeLabel = 'Close',
  className,
}: DrawerProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const isTop = useLayer(open);
  useScrollLock(open);
  useFocusTrap(panelRef, open, { initialFocus });
  useDismiss({
    active: open,
    refs: [panelRef],
    outside: false,
    isTop,
    onDismiss: () => {
      if (!busy && dismissible) onClose();
    },
  });

  if (!open) return null;

  return (
    <Portal>
      <div
        className="drawer-overlay"
        data-layer=""
        onClick={() => {
          if (!busy && dismissible && isTop()) onClose();
        }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        aria-busy={busy || undefined}
        tabIndex={-1}
        data-layer=""
        data-side={side}
        className={cn('drawer', className)}
        style={{ '--drawer-width': `${width}px` } as CSSProperties}
      >
        <div className="modal-head">
          <div className="modal-title-wrap">
            <h2 id={titleId}>{title}</h2>
            {description ? <p id={descriptionId}>{description}</p> : null}
          </div>
          <IconButton label={closeLabel} icon={X} onClick={() => !busy && onClose()} disabled={busy} />
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot between">{footer}</div> : null}
      </div>
    </Portal>
  );
}
