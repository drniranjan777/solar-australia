import { forwardRef, useEffect, useState, type FocusEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../cn';
import { formatAud, formatAudInput, parseAudToCents, type AudParseFailure } from '../../format';
import { useFieldControl } from './Field';

/** en-AU messages for parseAudToCents failures (spec §0.4 money rules). */
export const MONEY_ERROR_MESSAGES: Record<AudParseFailure, string> = {
  empty: 'Enter an amount.',
  format: 'Enter an amount in dollars, for example 1,296.00.',
  fractional: 'Enter an amount with no more than 2 decimal places.',
  negative: 'Enter an amount of $0.00 or more.',
  too_large: 'Enter a smaller amount.',
};

export interface MoneyValidationOptions {
  required?: boolean;
  allowNegative?: boolean;
  /** Minimum in cents. */
  min?: number;
  /** Maximum in cents. */
  max?: number;
}

/** Validation message for MoneyInput text, or null when valid. */
export function validateMoneyText(text: string, options: MoneyValidationOptions = {}): string | null {
  if (!text.trim()) return options.required ? MONEY_ERROR_MESSAGES.empty : null;
  const result = parseAudToCents(text, { allowNegative: options.allowNegative });
  if (!result.ok) return MONEY_ERROR_MESSAGES[result.reason];
  if (options.min !== undefined && result.cents < options.min) return `Enter at least ${formatAud(options.min)}.`;
  if (options.max !== undefined && result.cents > options.max) return `Enter ${formatAud(options.max)} or less.`;
  return null;
}

export interface MoneyInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'type' | 'size' | 'prefix' | 'min' | 'max'> {
  /** Integer cents, null when empty. NaN marks text that is not a valid amount. */
  value?: number | null;
  defaultValue?: number | null;
  /**
   * Called with integer cents, null when cleared, or NaN while the text is not a valid amount
   * (including fractional cents such as "12.345"). Use `onTextChange` for the raw text.
   */
  onChange?: (cents: number | null) => void;
  onTextChange?: (text: string) => void;
  /** Called after each change with the validation message (or null). */
  onValidate?: (message: string | null) => void;
  allowNegative?: boolean;
  /** Currency affix. Default "A$". */
  currency?: ReactNode;
  /** Text after the amount ("per STC", "/ month"). */
  suffix?: ReactNode;
  cellClassName?: string;
}

/**
 * AUD amount entry. The user types dollars ("1296", "1,296.5"); the value is integer cents. Fractional
 * cents are rejected (NaN) rather than rounded. Formats to "1,296.50" on blur.
 */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput(props, ref) {
  const { value, defaultValue, onChange, onTextChange, onValidate, onBlur, allowNegative = false, currency = 'A$', suffix, cellClassName, className, invalid, placeholder = '0.00', ...rest } =
    useFieldControl(props);
  const controlled = value !== undefined;
  const initial = controlled ? value : defaultValue;
  const [text, setText] = useState(() => (typeof initial === 'number' && Number.isFinite(initial) ? formatAudInput(initial) : ''));

  useEffect(() => {
    if (!controlled) return;
    setText((current) => {
      if (value === null) return current.trim() === '' || parseAudToCents(current, { allowNegative }).ok ? '' : current;
      if (typeof value !== 'number' || Number.isNaN(value)) return current;
      const parsed = parseAudToCents(current, { allowNegative });
      return parsed.ok && parsed.cents === value ? current : formatAudInput(value);
    });
  }, [controlled, value, allowNegative]);

  const handleChange = (nextText: string) => {
    setText(nextText);
    onTextChange?.(nextText);
    if (!nextText.trim()) {
      onChange?.(null);
      onValidate?.(null);
      return;
    }
    const result = parseAudToCents(nextText, { allowNegative });
    onChange?.(result.ok ? result.cents : Number.NaN);
    onValidate?.(result.ok ? null : MONEY_ERROR_MESSAGES[result.reason]);
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    const result = parseAudToCents(text, { allowNegative });
    if (result.ok) setText(formatAudInput(result.cents));
    onBlur?.(event);
  };

  return (
    <div className={cn('cell', cellClassName)} data-invalid={invalid || undefined} data-disabled={rest.disabled || undefined}>
      <span className="cell-affix" aria-hidden="true">
        {currency}
      </span>
      <input
        ref={ref}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        className={cn('cell-input num', className)}
        value={text}
        onChange={(event) => handleChange(event.target.value)}
        onBlur={handleBlur}
        {...rest}
      />
      {suffix ? <span className="cell-affix">{suffix}</span> : null}
    </div>
  );
});
