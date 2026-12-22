import { forwardRef, useEffect, useRef, useState, type ClipboardEvent, type InputHTMLAttributes } from 'react';
import { cn } from '../../cn';
import { useLatest } from '../../internal/useLatest';
import { useMergedRefs } from '../../internal/refs';
import { useFieldControl } from './Field';

/** Keeps digits only (spaces, dashes and other characters are ignored) and limits the length. */
export function normaliseOtp(text: string, length = 6): string {
  return text.replace(/\D/g, '').slice(0, length);
}

/** "184062" -> "184 062" (groups of three). */
export function formatOtp(digits: string): string {
  return digits.replace(/(\d{3})(?=\d)/g, '$1 ');
}

export interface OtpInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'type' | 'size' | 'maxLength' | 'prefix'> {
  /** Digits only ("184062"). */
  value?: string;
  defaultValue?: string;
  /** Called with the digits only. */
  onChange?: (digits: string) => void;
  /** Called once the code reaches `length` digits. */
  onComplete?: (digits: string) => void;
  /** Number of digits. Default 6. */
  length?: number;
  cellClassName?: string;
}

/**
 * One-time code field (MFA, verification): one input, digits only, shown as "184 062". Spaces in
 * typed or pasted codes are ignored; supports SMS autofill via autocomplete="one-time-code".
 */
export const OtpInput = forwardRef<HTMLInputElement, OtpInputProps>(function OtpInput(props, ref) {
  const { value, defaultValue = '', onChange, onComplete, length = 6, cellClassName, className, invalid, onPaste, ...rest } = useFieldControl(props);
  const [inner, setInner] = useState(() => normaliseOtp(defaultValue, length));
  const digits = normaliseOtp(value ?? inner, length);
  const inputRef = useRef<HTMLInputElement>(null);
  const mergedRef = useMergedRefs(ref, inputRef);
  const pendingCaret = useRef<number | null>(null);
  const onCompleteRef = useLatest(onComplete);
  const completedRef = useRef<string | null>(null);

  useEffect(() => {
    const caret = pendingCaret.current;
    if (caret === null || !inputRef.current) return;
    pendingCaret.current = null;
    if (document.activeElement === inputRef.current) inputRef.current.setSelectionRange(caret, caret);
  });

  useEffect(() => {
    if (digits.length === length && completedRef.current !== digits) {
      completedRef.current = digits;
      onCompleteRef.current?.(digits);
    } else if (digits.length < length) {
      completedRef.current = null;
    }
  }, [digits, length, onCompleteRef]);

  const update = (raw: string, caretDigits: number | null) => {
    const next = normaliseOtp(raw, length);
    if (value === undefined) setInner(next);
    if (caretDigits !== null) {
      // Map the caret from "digits before the caret" back to a position in the spaced display.
      const clamped = Math.min(caretDigits, next.length);
      pendingCaret.current = clamped + Math.floor(Math.max(0, clamped - 1) / 3) + (clamped > 0 && clamped % 3 === 0 && clamped < next.length ? 1 : 0);
    }
    if (next !== digits) onChange?.(next);
  };

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    onPaste?.(event);
    if (event.defaultPrevented) return;
    const pasted = normaliseOtp(event.clipboardData.getData('text'), length);
    if (!pasted) return;
    event.preventDefault();
    update(pasted, pasted.length);
  };

  return (
    <div className={cn('cell cell-otp', cellClassName)} data-invalid={invalid || undefined} data-disabled={rest.disabled || undefined}>
      <input
        ref={mergedRef}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        spellCheck={false}
        maxLength={length + Math.floor((length - 1) / 3) + 4}
        className={cn('cell-input num', className)}
        value={formatOtp(digits)}
        onChange={(event) => {
          const target = event.target;
          const caret = target.selectionStart;
          const before = caret === null ? null : normaliseOtp(target.value.slice(0, caret), length).length;
          update(target.value, before);
        }}
        onPaste={handlePaste}
        {...rest}
      />
    </div>
  );
});
