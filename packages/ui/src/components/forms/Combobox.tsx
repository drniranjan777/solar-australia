import { useEffect, useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { cn } from '../../cn';
import { useAsyncOptions, type OptionsLoader } from '../../hooks/useAsyncOptions';
import { useMergedRefs } from '../../internal/refs';
import { Icon } from '../display/Icon';
import { Popover } from '../overlays/Popover';
import { useFieldControl } from './Field';

export interface ComboboxOption {
  value: string;
  label: string;
  /** Secondary line (ABN, suburb, model number). */
  description?: string;
  disabled?: boolean;
}

export interface ComboboxProps<O extends ComboboxOption = ComboboxOption> {
  /** Selected value, or null. */
  value: string | null;
  onChange: (value: string | null, option: O | null) => void;
  /** Static options, filtered as the user types. */
  options?: readonly O[];
  /** Async search: called (debounced, abortable) with the typed query. */
  loadOptions?: OptionsLoader<O>;
  /** The selected option when it is not in `options` (async lists, server data). */
  selectedOption?: O | null;
  placeholder?: string;
  /** Minimum characters before searching. Default 2 for async, 0 for static options. */
  minChars?: number;
  debounceMs?: number;
  emptyMessage?: string;
  /** Allow clearing the selection (clear button, or emptying the text). Default true. */
  clearable?: boolean;
  renderOption?: (option: O) => ReactNode;
  /** Search icon instead of the chevron (for record pickers). */
  searchIcon?: boolean;
  name?: string;
  id?: string;
  disabled?: boolean;
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
  ref?: Ref<HTMLInputElement>;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
  'aria-required'?: boolean | 'true' | 'false';
  'aria-label'?: string;
  cellClassName?: string;
  className?: string;
}

function matches(option: ComboboxOption, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase('en-AU');
  if (!needle) return true;
  return option.label.toLocaleLowerCase('en-AU').includes(needle) || Boolean(option.description?.toLocaleLowerCase('en-AU').includes(needle));
}

/**
 * Searchable select (ARIA 1.2 combobox with a listbox popup). Static or async options; keyboard:
 * Arrow keys move, Enter selects, Esc closes (a second Esc restores the selected label).
 * Use with a react-hook-form Controller: onChange(value, option).
 */
export function Combobox<O extends ComboboxOption = ComboboxOption>(props: ComboboxProps<O>) {
  const {
    ref,
    value,
    onChange,
    options,
    loadOptions,
    selectedOption,
    placeholder,
    minChars = loadOptions ? 2 : 0,
    debounceMs = 300,
    emptyMessage = 'No matches found',
    clearable = true,
    renderOption,
    searchIcon = false,
    name,
    id,
    disabled,
    onBlur,
    invalid,
    cellClassName,
    className,
    ...aria
  } = useFieldControl(props);
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;
  const cellRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mergedRef = useMergedRefs(ref, inputRef);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [remembered, setRemembered] = useState<O | null>(null);

  const selected = useMemo<O | null>(() => {
    if (value === null || value === undefined) return null;
    if (selectedOption && selectedOption.value === value) return selectedOption;
    return options?.find((option) => option.value === value) ?? (remembered?.value === value ? remembered : null);
  }, [value, selectedOption, options, remembered]);

  const query = editing ? text : '';
  const asyncState = useAsyncOptions(loadOptions, query, { enabled: open && Boolean(loadOptions), debounceMs, minChars });
  const results: readonly O[] = loadOptions ? asyncState.options : (options ?? []).filter((option) => matches(option, query));
  const belowMin = Boolean(loadOptions) && query.trim().length < minChars;

  useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- optionId is derived from a stable id
  }, [open, activeIndex]);

  useEffect(() => {
    if (activeIndex >= results.length) setActiveIndex(results.length > 0 ? 0 : -1);
  }, [results.length, activeIndex]);

  const choose = (option: O) => {
    if (option.disabled) return;
    setRemembered(option);
    setEditing(false);
    setText('');
    setOpen(false);
    setActiveIndex(-1);
    onChange(option.value, option);
  };

  const clear = () => {
    setEditing(false);
    setText('');
    setOpen(false);
    onChange(null, null);
    inputRef.current?.focus();
  };

  const move = (delta: number) => {
    if (!open) {
      setOpen(true);
      return;
    }
    if (results.length === 0) return;
    let next = activeIndex;
    for (let step = 0; step < results.length; step += 1) {
      next = next < 0 ? (delta > 0 ? 0 : results.length - 1) : (next + delta + results.length) % results.length;
      if (!results[next]?.disabled) break;
    }
    setActiveIndex(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        move(-1);
        break;
      case 'Enter': {
        const option = open && activeIndex >= 0 ? results[activeIndex] : undefined;
        if (option) {
          event.preventDefault();
          choose(option);
        }
        break;
      }
      case 'Escape':
        if (open) {
          event.preventDefault();
          setOpen(false);
        } else if (editing) {
          event.preventDefault();
          setEditing(false);
          setText('');
        }
        break;
      case 'Tab':
        setOpen(false);
        break;
      default:
        break;
    }
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    if (cellRef.current?.contains(event.relatedTarget as Node | null)) return;
    if (editing && text.trim() === '' && clearable && value !== null) onChange(null, null);
    setEditing(false);
    setText('');
    setOpen(false);
    onBlur?.(event);
  };

  const displayText = editing ? text : (selected?.label ?? '');
  const showClear = clearable && value !== null && !disabled;

  let status: ReactNode = null;
  if (belowMin) status = `Type at least ${minChars} characters to search`;
  else if (loadOptions && asyncState.status === 'loading') status = 'Searching…';
  else if (loadOptions && asyncState.status === 'error') status = null;
  else if (results.length === 0) status = emptyMessage;

  return (
    <div ref={cellRef} className={cn('cell', cellClassName)} data-invalid={invalid || undefined} data-disabled={disabled || undefined}>
      {searchIcon ? <Icon icon={Search} /> : null}
      <input
        ref={mergedRef}
        id={id}
        name={name}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        disabled={disabled}
        className={cn('cell-input', className)}
        value={displayText}
        onChange={(event) => {
          setEditing(true);
          setText(event.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onKeyDown={onKeyDown}
        onBlur={handleBlur}
        onClick={() => !disabled && setOpen(true)}
        {...aria}
      />
      {showClear ? (
        <button type="button" className="iconbtn sm" aria-label="Clear selection" onClick={clear}>
          <Icon icon={X} />
        </button>
      ) : null}
      {searchIcon ? null : (
        <button
          type="button"
          className="iconbtn sm"
          tabIndex={-1}
          aria-label={open ? 'Hide options' : 'Show options'}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setOpen((current) => !current);
            inputRef.current?.focus();
          }}
        >
          <Icon icon={ChevronDown} />
        </button>
      )}
      <Popover
        open={open && !disabled}
        onOpenChange={setOpen}
        anchorRef={cellRef}
        matchWidth
        role="region"
        initialFocus="none"
        closeOnEscape={false}
        returnFocusOnEscape={false}
        aria-label="Options"
        onMouseDown={(event) => event.preventDefault()}
      >
        <ul role="listbox" id={listboxId} className="listbox" aria-label={aria['aria-label'] ?? placeholder ?? 'Options'}>
          {results.map((option, index) => (
            <li
              key={option.value}
              id={optionId(index)}
              role="option"
              className="option"
              aria-selected={option.value === value}
              aria-disabled={option.disabled || undefined}
              data-active={index === activeIndex || undefined}
              onMouseEnter={() => !option.disabled && setActiveIndex(index)}
              onClick={() => choose(option)}
            >
              {renderOption ? (
                renderOption(option)
              ) : (
                <span className="option-text">
                  <b>{option.label}</b>
                  {option.description ? <small>{option.description}</small> : null}
                </span>
              )}
            </li>
          ))}
        </ul>
        {status ? (
          <p className="listbox-status" role="status">
            {status}
          </p>
        ) : null}
        {loadOptions && asyncState.status === 'error' ? (
          <div className="listbox-status between" role="alert">
            <span>{'We couldn’t load results.'}</span>
            <button type="button" className="btn link" onClick={asyncState.retry}>
              Try again
            </button>
          </div>
        ) : null}
      </Popover>
    </div>
  );
}
