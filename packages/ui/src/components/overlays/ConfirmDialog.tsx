import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '../actions/Button';
import { type IconComponent } from '../display/Icon';
import { Alert } from '../display/Alert';
import { Field } from '../forms/Field';
import { Textarea } from '../forms/TextInput';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  open: boolean;
  /** Cancel, Esc, overlay or close button. */
  onClose: () => void;
  /**
   * Confirm action. Receives the trimmed reason when `requireReason` is set. A returned promise keeps
   * the dialog busy; a rejection keeps it open and shows the error message.
   */
  onConfirm: (reason?: string) => void | Promise<unknown>;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmIcon?: IconComponent;
  /** `danger` styles the confirm button as a destructive action and focuses Cancel first. */
  tone?: 'default' | 'danger';
  /** Ask for a reason (audit trail, BRD p5) before confirming. */
  requireReason?: boolean;
  reasonLabel?: string;
  reasonHint?: ReactNode;
  /** Minimum reason length after trimming. Default 1. */
  reasonMinLength?: number;
  /** Maximum reason length. Default 500. */
  reasonMaxLength?: number;
  /** External pending state (e.g. a TanStack mutation). */
  pending?: boolean;
  /** Close automatically after a successful confirm. Default true. */
  closeOnConfirm?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
    const message = (error as { message: string }).message.trim();
    if (message) return message;
  }
  return 'Something went wrong. Try again.';
}

/**
 * Confirmation dialog (alertdialog): optional required reason, danger variant, async confirm with
 * busy state. Footer: Cancel left, confirm right.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmIcon,
  tone = 'default',
  requireReason = false,
  reasonLabel = 'Reason',
  reasonHint,
  reasonMinLength = 1,
  reasonMaxLength = 500,
  pending = false,
  closeOnConfirm = true,
  size = 'sm',
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const fieldName = `confirm-reason-${useId().replace(/[^A-Za-z0-9]/g, '')}`;
  const busy = pending || running;

  useEffect(() => {
    if (open) {
      setReason('');
      setReasonError(null);
      setSubmitError(null);
      setRunning(false);
    }
  }, [open]);

  const confirm = async () => {
    if (busy) return;
    let trimmed: string | undefined;
    if (requireReason) {
      trimmed = reason.trim();
      if (trimmed.length === 0) {
        setReasonError('Enter a reason.');
        reasonRef.current?.focus();
        return;
      }
      if (trimmed.length < reasonMinLength) {
        setReasonError(`Enter at least ${reasonMinLength} characters.`);
        reasonRef.current?.focus();
        return;
      }
      if (trimmed.length > reasonMaxLength) {
        setReasonError(`Use ${reasonMaxLength} characters or fewer.`);
        reasonRef.current?.focus();
        return;
      }
    }
    setReasonError(null);
    setSubmitError(null);
    try {
      const result = onConfirm(trimmed);
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        setRunning(true);
        await result;
        setRunning(false);
      }
      if (closeOnConfirm) onClose();
    } catch (error) {
      setRunning(false);
      setSubmitError(errorMessage(error));
    }
  };

  const initialFocus = requireReason ? reasonRef : tone === 'danger' ? cancelRef : confirmRef;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size={size}
      busy={busy}
      role="alertdialog"
      initialFocus={initialFocus}
      footer={
        <>
          <Button ref={cancelRef} onClick={onClose} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button ref={confirmRef} variant={tone === 'danger' ? 'danger' : 'primary'} icon={confirmIcon} pending={busy} onClick={() => void confirm()}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
      {requireReason ? (
        <Field label={reasonLabel} name={fieldName} required hint={reasonHint} error={reasonError ?? undefined}>
          <Textarea
            ref={reasonRef}
            value={reason}
            maxLength={reasonMaxLength}
            showCount
            onChange={(event) => {
              setReason(event.target.value);
              if (reasonError) setReasonError(null);
            }}
          />
        </Field>
      ) : null}
      {submitError ? <Alert tone="r" title={submitError} /> : null}
    </Modal>
  );
}

export interface UnsavedChangesDialogProps {
  open: boolean;
  /** "Keep editing". */
  onCancel: () => void;
  /** "Discard". */
  onDiscard: () => void;
}

/** Unsaved changes guard (spec §0.6): "Discard unsaved changes?" with Keep editing / Discard. */
export function UnsavedChangesDialog({ open, onCancel, onDiscard }: UnsavedChangesDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      onClose={onCancel}
      onConfirm={onDiscard}
      closeOnConfirm={false}
      title="Discard unsaved changes?"
      description={'Your changes on this page haven’t been saved.'}
      cancelLabel="Keep editing"
      confirmLabel="Discard"
      tone="danger"
    />
  );
}
