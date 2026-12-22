import { forwardRef, useEffect, useRef, useState, type FocusEvent, type InputHTMLAttributes } from 'react';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { cn } from '../../cn';
import { formatAuDateInput, formatDate, formatDateRange, isIsoDate, parseAuDate } from '../../format';
import { useMergedRefs } from '../../internal/refs';
import { Icon } from '../display/Icon';
import { Button } from '../actions/Button';
import { Popover } from '../overlays/Popover';
import { Calendar } from './Calendar';
import { useFieldControl } from './Field';

/**
 * Lenient day-first parser used while typing: "17/12/2026", "17-12-2026", "17.12.2026", "17 12 2026",
 * "17122026" and "1/2/2026" all give an ISO date. Returns null for anything incomplete or impossible.
 */
export function parseDateText(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (/^\d{8}$/.test(trimmed)) return parseAuDate(`${trimmed.slice(0, 2)}/${trimmed.slice(2, 4)}/${trimmed.slice(4)}`);
  return parseAuDate(trimmed.replace(/\s*[-./\s]\s*/g, '/'));
}

export interface DateValidationOptions {
  required?: boolean;
  min?: string;
  max?: string;
  /** Noun for messages ("Enter the installation date."). Default "a date". */
  label?: string;
}

/**
 * Validation message for a DateInput value (ISO, "" or the raw text), or null when valid.
 * Messages follow spec §0.4: "Enter a date as DD/MM/YYYY".
 */
export function validateAuDate(value: string | null | undefined, options: DateValidationOptions = {}): string | null {
  const text = (value ?? '').trim();
  if (!text) return options.required ? `Enter ${options.label ?? 'a date'}.` : null;
  const iso = isIsoDate(text) ? text : parseDateText(text);
  if (!iso) return 'Enter a date as DD/MM/YYYY.';
  if (options.min && iso < options.min) return `Enter a date on or after ${formatDate(options.min)}.`;
  if (options.max && iso > options.max) return `Enter a date on or before ${formatDate(options.max)}.`;
  return null;
}

export interface DateInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'type' | 'min' | 'max' | 'size' | 'prefix'> {
  /** ISO date (YYYY-MM-DD), "" when empty, or the raw text while it is not yet a valid date. */
  value?: string | null;
  defaultValue?: string | null;
  /**
   * Called on every edit with the ISO date when the text is a complete valid date, "" when cleared,
   * otherwise the raw text (so a schema can report "Enter a date as DD/MM/YYYY").
   */
  onChange?: (value: string) => void;
  /** Earliest selectable date (ISO). */
  min?: string;
  /** Latest selectable date (ISO). */
  max?: string;
  isDateDisabled?: (isoDate: string) => boolean;
  /** Show the calendar button. Default true. */
  showCalendar?: boolean;
  cellClassName?: string;
}

/**
 * Australian date field: the user types DD/MM/YYYY (or picks from the calendar); the value is ISO.
 * Use with a react-hook-form Controller: `<Controller name="installDate" render={({ field }) => <DateInput {...field} />} />`.
 */
export const DateInput = forwardRef<HTMLInputElement, DateInputProps>(function DateInput(props, ref) {
  const {
    value,
    defaultValue,
    onChange,
    onBlur,
    onKeyDown,
    min,
    max,
    isDateDisabled,
    showCalendar = true,
    cellClassName,
    className,
    invalid,
    placeholder = 'DD/MM/YYYY',
    readOnly,
    ...rest
  } = useFieldControl(props);
  const controlled = value !== undefined;
  const initial = (controlled ? value : defaultValue) ?? '';
  const [text, setText] = useState(() => (isIsoDate(initial) ? formatAuDateInput(initial) : initial));
  const [open, setOpen] = useState(false);
  const cellRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mergedRef = useMergedRefs(ref, inputRef);

  // Follow external value changes (form reset, server data) without fighting the user's typing.
  useEffect(() => {
    if (!controlled) return;
    const next = value ?? '';
    if (next === '') {
      setText((current) => (current.trim() === '' || parseDateText(current) !== null ? '' : current));
    } else if (isIsoDate(next)) {
      setText((current) => (parseDateText(current) === next ? current : formatAuDateInput(next)));
    }
  }, [controlled, value]);

  const emit = (nextText: string) => {
    setText(nextText);
    const iso = parseDateText(nextText);
    onChange?.(iso ?? (nextText.trim() === '' ? '' : nextText));
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    const iso = parseDateText(text);
    if (iso) setText(formatAuDateInput(iso));
    onBlur?.(event);
  };

  const selectedIso = parseDateText(text);
  const disabled = Boolean(rest.disabled);

  return (
    <div ref={cellRef} className={cn('cell', cellClassName)} data-invalid={invalid || undefined} data-disabled={disabled || undefined}>
      <input
        ref={mergedRef}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        className={cn('cell-input num', className)}
        value={text}
        readOnly={readOnly}
        onChange={(event) => emit(event.target.value)}
        onBlur={handleBlur}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && event.altKey && showCalendar && !readOnly) {
            event.preventDefault();
            setOpen(true);
          }
          onKeyDown?.(event);
        }}
        {...rest}
      />
      {showCalendar ? (
        <button
          type="button"
          className="iconbtn sm"
          aria-label={selectedIso ? `Choose date, selected ${formatDate(selectedIso)}` : 'Choose date'}
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled || readOnly}
          onClick={() => setOpen((current) => !current)}
        >
          <Icon icon={CalendarDays} />
        </button>
      ) : null}
      {showCalendar ? (
        <Popover open={open} onOpenChange={setOpen} anchorRef={cellRef} placement="bottom-start" aria-label="Choose date" initialFocus="none">
          <Calendar
            value={selectedIso}
            min={min}
            max={max}
            isDateDisabled={isDateDisabled}
            autoFocus
            onSelect={(iso) => {
              emit(formatAuDateInput(iso));
              setOpen(false);
              inputRef.current?.focus();
            }}
          />
        </Popover>
      ) : null}
    </div>
  );
});

export interface DateRange {
  from: string | null;
  to: string | null;
}

export interface DateRangePickerProps {
  value: DateRange;
  onChange: (range: DateRange) => void;
  /** Text when nothing is selected ("Any date"). */
  placeholder?: string;
  /** Prefix for the filter chip ("Date: 01 – 17 Dec"). */
  label?: string;
  /** `filter` renders a prototype filter chip; `button` a secondary button. */
  variant?: 'filter' | 'button';
  min?: string;
  max?: string;
  /** Show "Clear" in the popover. Default true. */
  clearable?: boolean;
  className?: string;
}

/** Date range picker: first click sets the start, second click the end (reversed picks are swapped). */
export function DateRangePicker({ value, onChange, placeholder = 'Any date', label, variant = 'filter', min, max, clearable = true, className }: DateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange>(value);
  const anchorRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  const summary = value.from || value.to ? formatDateRange(value.from, value.to, { year: variant !== 'filter' }) : placeholder;
  const text = label ? `${label}: ${summary}` : summary;

  const pick = (iso: string) => {
    if (!draft.from || (draft.from && draft.to)) {
      setDraft({ from: iso, to: null });
      return;
    }
    const range = iso < draft.from ? { from: iso, to: draft.from } : { from: draft.from, to: iso };
    setDraft(range);
    onChange(range);
    setOpen(false);
    anchorRef.current?.focus();
  };

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={cn(variant === 'filter' ? 'filter' : 'btn', className)}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon icon={CalendarDays} />
        <span>{text}</span>
        <Icon icon={ChevronDown} />
      </button>
      <Popover open={open} onOpenChange={setOpen} anchorRef={anchorRef} placement="bottom-start" aria-label="Choose date range" initialFocus="none">
        <Calendar range={draft} onSelect={pick} min={min} max={max} autoFocus label="Choose date range" />
        <div className="calendar-foot">
          <small className="mut" aria-live="polite">
            {draft.from && !draft.to ? 'Choose the end date' : 'Choose the start date'}
          </small>
          {clearable && (value.from || value.to) ? (
            <Button
              variant="link"
              onClick={() => {
                onChange({ from: null, to: null });
                setOpen(false);
                anchorRef.current?.focus();
              }}
            >
              Clear
            </Button>
          ) : null}
        </div>
      </Popover>
    </>
  );
}
