import { forwardRef, useEffect, useState, type FocusEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../cn';
import { useFieldControl } from './Field';

/** Parses user text ("6.6", "1,200", "−3") to a number; null when empty, NaN when invalid. */
export function parseNumberText(text: string): number | null {
  const cleaned = text.trim().replace(/,/g, '').replace(/−/g, '-');
  if (!cleaned) return null;
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return Number.NaN;
  return Number(cleaned);
}

function decimalsOf(value: number): number {
  const text = String(value);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
}

export interface NumberValidationOptions {
  required?: boolean;
  min?: number;
  max?: number;
  /** Maximum decimal places (0 for whole numbers). */
  decimals?: number;
  /** Unit for messages ("kW"). */
  unit?: string;
}

/** Validation message for a NumberInput value, or null when valid. */
export function validateNumber(value: number | null | undefined, options: NumberValidationOptions = {}): string | null {
  const unit = options.unit ? ` ${options.unit}` : '';
  if (value === null || value === undefined) return options.required ? 'Enter a number.' : null;
  if (Number.isNaN(value)) return 'Enter a number.';
  if (options.decimals === 0 && !Number.isInteger(value)) return 'Enter a whole number.';
  if (options.decimals !== undefined && decimalsOf(value) > options.decimals) return `Enter a number with no more than ${options.decimals} decimal places.`;
  if (options.min !== undefined && value < options.min) return `Enter ${options.min}${unit} or more.`;
  if (options.max !== undefined && value > options.max) return `Enter ${options.max}${unit} or less.`;
  return null;
}

export interface NumberInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'type' | 'size' | 'prefix'> {
  /** Number, null when empty, NaN when the text is not a number. */
  value?: number | null;
  defaultValue?: number | null;
  onChange?: (value: number | null) => void;
  /** Unit shown after the value ("kW", "panels", "m"). */
  unit?: ReactNode;
  /** Text before the value. */
  prefix?: ReactNode;
  /** Whole numbers only (sets inputMode="numeric"). */
  integer?: boolean;
  cellClassName?: string;
}

/** Numeric entry with a unit suffix ("6.6 kW"). Emits numbers (null when empty, NaN when invalid). */
export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput(props, ref) {
  const { value, defaultValue, onChange, onBlur, unit, prefix, integer = false, cellClassName, className, invalid, ...rest } = useFieldControl(props);
  const controlled = value !== undefined;
  const initial = controlled ? value : defaultValue;
  const [text, setText] = useState(() => (typeof initial === 'number' && Number.isFinite(initial) ? String(initial) : ''));

  useEffect(() => {
    if (!controlled) return;
    setText((current) => {
      if (value === null) {
        const parsed = parseNumberText(current);
        return parsed === null || !Number.isNaN(parsed) ? '' : current;
      }
      if (typeof value !== 'number' || Number.isNaN(value)) return current;
      return parseNumberText(current) === value ? current : String(value);
    });
  }, [controlled, value]);

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    const parsed = parseNumberText(text);
    if (parsed !== null && !Number.isNaN(parsed)) setText(String(parsed));
    onBlur?.(event);
  };

  return (
    <div className={cn('cell', cellClassName)} data-invalid={invalid || undefined} data-disabled={rest.disabled || undefined}>
      {prefix ? (
        <span className="cell-affix" aria-hidden="true">
          {prefix}
        </span>
      ) : null}
      <input
        ref={ref}
        type="text"
        inputMode={integer ? 'numeric' : 'decimal'}
        autoComplete="off"
        className={cn('cell-input num', className)}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          onChange?.(parseNumberText(event.target.value));
        }}
        onBlur={handleBlur}
        {...rest}
      />
      {unit ? <span className="cell-affix">{unit}</span> : null}
    </div>
  );
});
