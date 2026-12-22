import { useId, useRef, type CSSProperties, type FormHTMLAttributes, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../cn';
import { Portal } from '../../internal/Portal';
import { useDismiss, useFocusTrap, useLayer, useScrollLock } from '../../internal/overlay';
import { IconButton } from '../actions/Button';

export interface ModalProps {
  open: boolean;
  /** Called on Esc, overlay click or the close button (never while `busy`). */
  onClose: () => void;
  title: ReactNode;
  /** Muted text under the title; also the dialog's accessible description. */
  description?: ReactNode;
  children?: ReactNode;
  /** Footer content laid out with `.between`: secondary button(s) left, primary right. */
  footer?: ReactNode;
  /** Width: sm 560, md 640 (default), lg 720 (spec: 560–720 px). */
  size?: 'sm' | 'md' | 'lg';
  /** While true, Esc, overlay click and the close button do nothing (request in flight). */
  busy?: boolean;
  /** Allow Esc and overlay click to close. Default true. */
  dismissible?: boolean;
  /** Element to focus when the dialog opens. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Element to focus when the dialog closes (defaults to the element focused before opening). */
  returnFocus?: RefObject<HTMLElement | null>;
  hideCloseButton?: boolean;
  closeLabel?: string;
  /** `alertdialog` for confirmations that interrupt the user. */
  role?: 'dialog' | 'alertdialog';
  /** Render body and footer inside a <form> (so a footer submit button submits it). */
  formProps?: FormHTMLAttributes<HTMLFormElement>;
  className?: string;
  style?: CSSProperties;
}

/**
 * Modal dialog: portal, aria-modal, labelled by its title, focus trapped and restored, background
 * scroll locked; Esc and overlay click close it unless busy. Only the topmost layer reacts to Esc.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  busy = false,
  dismissible = true,
  initialFocus,
  returnFocus,
  hideCloseButton = false,
  closeLabel = 'Close',
  role = 'dialog',
  formProps,
  className,
  style,
}: ModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const pressStartedOnOverlay = useRef(false);
  const isTop = useLayer(open);
  useScrollLock(open);
  useFocusTrap(dialogRef, open, { initialFocus, returnFocus });
  useDismiss({
    active: open,
    refs: [dialogRef],
    outside: false,
    isTop,
    onDismiss: () => {
      if (!busy && dismissible) onClose();
    },
  });

  if (!open) return null;

  const onOverlayMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    pressStartedOnOverlay.current = event.target === event.currentTarget;
  };
  const onOverlayClick = (event: MouseEvent<HTMLDivElement>) => {
    const startedHere = pressStartedOnOverlay.current;
    pressStartedOnOverlay.current = false;
    if (event.target !== event.currentTarget || !startedHere) return;
    if (!busy && dismissible && isTop()) onClose();
  };

  const body = (
    <>
      <div className="modal-head">
        <div className="modal-title-wrap">
          <h2 id={titleId}>{title}</h2>
          {description ? <p id={descriptionId}>{description}</p> : null}
        </div>
        {hideCloseButton ? null : <IconButton label={closeLabel} icon={X} onClick={() => !busy && onClose()} disabled={busy} />}
      </div>
      {children !== undefined && children !== null ? <div className="modal-body">{children}</div> : null}
      {footer ? <div className="modal-foot between">{footer}</div> : null}
    </>
  );

  return (
    <Portal>
      <div className="modal-overlay" data-layer="" onMouseDown={onOverlayMouseDown} onClick={onOverlayClick}>
        <div
          ref={dialogRef}
          role={role}
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descriptionId : undefined}
          aria-busy={busy || undefined}
          tabIndex={-1}
          className={cn('modal', className)}
          data-size={size}
          style={style}
        >
          {formProps ? (
            <form noValidate {...formProps} style={{ display: 'contents', ...formProps.style }}>
              {body}
            </form>
          ) : (
            body
          )}
        </div>
      </div>
    </Portal>
  );
}
