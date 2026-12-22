import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { Eye, EyeOff, Search, X } from 'lucide-react';
import { cn } from '../../cn';
import { useLatest } from '../../internal/useLatest';
import { useMergedRefs } from '../../internal/refs';
import { formatNumber } from '../../format';
import { Icon, type IconComponent } from '../display/Icon';
import { useFieldControl } from './Field';

export interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix'> {
  /** Icon at the start of the cell. */
  leadingIcon?: IconComponent;
  /** Text or element before the value (e.g. "https://"). */
  prefix?: ReactNode;
  /** Text or element after the value (unit, button). */
  suffix?: ReactNode;
  /** Icon at the end of the cell (e.g. ChevronDown, CalendarDays). */
  trailingIcon?: IconComponent;
  /** Class for the `.cell` wrapper. */
  cellClassName?: string;
}

/**
 * Text input in a prototype `.cell`. Forwards its ref to the native input, so
 * `<TextInput {...register('email')} />` works with react-hook-form.
 */
export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(props, ref) {
  const { leadingIcon, prefix, suffix, trailingIcon, cellClassName, className, invalid, type = 'text', readOnly, ...rest } = useFieldControl(props);
  return (
    <div className={cn('cell', cellClassName)} data-invalid={invalid || undefined} data-disabled={rest.disabled || undefined} data-readonly={readOnly || undefined}>
      {leadingIcon ? <Icon icon={leadingIcon} /> : null}
      {prefix ? (
        <span className="cell-affix" aria-hidden="true">
          {prefix}
        </span>
      ) : null}
      <input ref={ref} type={type} readOnly={readOnly} className={cn('cell-input', className)} {...rest} />
      {suffix ? <span className="cell-affix">{suffix}</span> : null}
      {trailingIcon ? <Icon icon={trailingIcon} /> : null}
    </div>
  );
});

export interface PasswordInputProps extends Omit<TextInputProps, 'type' | 'suffix' | 'trailingIcon'> {
  /** Label for the show/hide toggle. Default "Show password". */
  toggleLabel?: string;
}

/** Password field with a show/hide toggle (aria-pressed). */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(function PasswordInput({ toggleLabel = 'Show password', autoComplete = 'current-password', ...props }, ref) {
  const [visible, setVisible] = useState(false);
  return (
    <TextInput
      ref={ref}
      {...props}
      autoComplete={autoComplete}
      type={visible ? 'text' : 'password'}
      spellCheck={false}
      suffix={
        <button
          type="button"
          className="iconbtn sm"
          aria-label={toggleLabel}
          aria-pressed={visible}
          onClick={() => setVisible((value) => !value)}
          disabled={props.disabled}
        >
          <Icon icon={visible ? EyeOff : Eye} />
        </button>
      }
    />
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Show "{n}/{maxLength}" under the text area. */
  showCount?: boolean;
  cellClassName?: string;
}

/** Multi-line text in a `.cell` (react-hook-form register compatible). */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(props, ref) {
  const { showCount = false, cellClassName, className, invalid, rows = 4, onChange, ...rest } = useFieldControl(props);
  const innerRef = useRef<HTMLTextAreaElement>(null);
  const mergedRef = useMergedRefs(ref, innerRef);
  const [length, setLength] = useState(() => String(rest.value ?? rest.defaultValue ?? '').length);
  useEffect(() => {
    if (rest.value !== undefined) setLength(String(rest.value).length);
  }, [rest.value]);
  useEffect(() => {
    // register() sets the value through the DOM; pick it up after mount.
    if (innerRef.current) setLength(innerRef.current.value.length);
  }, []);
  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setLength(event.target.value.length);
    onChange?.(event);
  };
  return (
    <>
      <div className={cn('cell cell-multiline', cellClassName)} data-invalid={invalid || undefined} data-disabled={rest.disabled || undefined}>
        <textarea ref={mergedRef} rows={rows} className={cn('cell-input', className)} onChange={handleChange} {...rest} />
      </div>
      {showCount && rest.maxLength ? (
        <p className="field-hint num" aria-live="polite" style={{ textAlign: 'right' }}>
          {`${formatNumber(length)}/${formatNumber(rest.maxLength)}`}
        </p>
      ) : null}
    </>
  );
});

export interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size' | 'onChange' | 'value' | 'defaultValue'> {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Called after typing pauses (300 ms) with the trimmed query, once it has `minChars` characters or is empty. */
  onDebouncedChange?: (value: string) => void;
  debounceMs?: number;
  minChars?: number;
  /** Accessible name; defaults to the placeholder. */
  label?: string;
  /** Text for the clear button. Default "Clear search". */
  clearLabel?: string;
  className?: string;
}

/** List search in the prototype `.slot` style, with debounce (300 ms, 2 characters) and a clear button. */
export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(function SearchInput(
  { value, defaultValue = '', onChange, onDebouncedChange, debounceMs = 300, minChars = 2, label, clearLabel = 'Clear search', placeholder, className, onKeyDown, ...rest },
  ref,
) {
  const [inner, setInner] = useState(value ?? defaultValue);
  const text = value ?? inner;
  const debouncedRef = useLatest(onDebouncedChange);
  // The initial value already reflects the caller's state (usually the URL), so it is never emitted back: emitting it
  // would rewrite the URL after mount and could undo a navigation that started in the first `debounceMs`.
  const lastEmitted = useRef<string | null>((value ?? defaultValue).trim());
  const innerRef = useRef<HTMLInputElement>(null);
  const mergedRef = useMergedRefs(ref, innerRef);
  const firstDefault = useRef(true);

  // Uncontrolled use mirrors URL state (`defaultValue={params.get('q')}`): when the value changes outside the box
  // ("Clear filters", a quick-find link to the same page), show it, and do not emit it back.
  useEffect(() => {
    if (firstDefault.current) {
      firstDefault.current = false;
      return;
    }
    if (value !== undefined || lastEmitted.current === defaultValue.trim()) return;
    lastEmitted.current = defaultValue.trim();
    setInner(defaultValue);
  }, [defaultValue, value]);

  useEffect(() => {
    if (!debouncedRef.current) return undefined;
    const trimmed = text.trim();
    if (trimmed.length > 0 && trimmed.length < minChars) return undefined;
    if (lastEmitted.current === trimmed) return undefined;
    const timer = window.setTimeout(() => {
      lastEmitted.current = trimmed;
      debouncedRef.current?.(trimmed);
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [text, minChars, debounceMs, debouncedRef]);

  const update = (next: string) => {
    if (value === undefined) setInner(next);
    onChange?.(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && text) {
      event.preventDefault();
      update('');
    }
    onKeyDown?.(event);
  };

  return (
    <div className={cn('slot', className)} role="search">
      <Icon icon={Search} />
      <input
        ref={mergedRef}
        type="search"
        aria-label={label ?? placeholder}
        placeholder={placeholder}
        value={text}
        onChange={(event) => update(event.target.value)}
        onKeyDown={handleKeyDown}
        autoComplete="off"
        spellCheck={false}
        {...rest}
      />
      {text ? (
        <button
          type="button"
          className="iconbtn sm"
          aria-label={clearLabel}
          onClick={() => {
            update('');
            innerRef.current?.focus();
          }}
        >
          <Icon icon={X} />
        </button>
      ) : null}
    </div>
  );
});
