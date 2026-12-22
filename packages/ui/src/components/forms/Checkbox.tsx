import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  type ChangeEvent,
  type CSSProperties,
  type FocusEvent,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { Circle, CircleCheck, CircleDot, Square, SquareCheck, SquareMinus } from 'lucide-react';
import { cn } from '../../cn';
import { useMergedRefs } from '../../internal/refs';
import { Icon, type IconComponent } from '../display/Icon';
import { useFieldControl } from './Field';

type NativeChoiceProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'>;

export interface CheckboxProps extends NativeChoiceProps {
  /** Inline label next to the box. Without it, pass aria-label. */
  label?: ReactNode;
  description?: ReactNode;
  /** Mixed state (e.g. "select all" with some rows selected). */
  indeterminate?: boolean;
}

/**
 * Checkbox drawn with the prototype square / square-check icons. Native input underneath, so
 * `<Checkbox {...register('accepted')} label="…" />` works with react-hook-form.
 */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(props, ref) {
  const { label, description, indeterminate = false, className, invalid: _invalid, style, ...rest } = useFieldControl(props);
  const innerRef = useRef<HTMLInputElement>(null);
  const mergedRef = useMergedRefs(ref, innerRef);
  useEffect(() => {
    if (innerRef.current) innerRef.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className={cn('choice', className)} style={style}>
      <input ref={mergedRef} type="checkbox" className="choice-input" {...rest} />
      <span className="choice-mark" aria-hidden="true">
        <Icon icon={Square} className="is-off" />
        <Icon icon={SquareCheck} className="is-on" />
        <Icon icon={SquareMinus} className="is-mixed" />
      </span>
      {label ? (
        <span className="choice-text">
          {label}
          {description ? <small>{description}</small> : null}
        </span>
      ) : null}
    </label>
  );
});

export interface RadioProps extends NativeChoiceProps {
  label?: ReactNode;
  description?: ReactNode;
}

/** Single radio drawn with circle / circle-dot icons (register compatible). */
export const Radio = forwardRef<HTMLInputElement, RadioProps>(function Radio({ label, description, className, style, ...rest }, ref) {
  return (
    <label className={cn('choice', className)} style={style}>
      <input ref={ref} type="radio" className="choice-input" {...rest} />
      <span className="choice-mark" aria-hidden="true">
        <Icon icon={Circle} className="is-off" />
        <Icon icon={CircleDot} className="is-on" />
      </span>
      {label ? (
        <span className="choice-text">
          {label}
          {description ? <small>{description}</small> : null}
        </span>
      ) : null}
    </label>
  );
});

export interface RadioOption {
  value: string;
  label: ReactNode;
  description?: ReactNode;
  /** Mark icon for the tiles variant. */
  icon?: IconComponent;
  disabled?: boolean;
}

export interface RadioGroupHandle {
  focus: () => void;
}

export interface RadioGroupProps {
  name: string;
  /** Group label (legend). */
  label: ReactNode;
  options: readonly RadioOption[];
  /** Controlled value (Controller). Omit for register()/uncontrolled use. */
  value?: string | null;
  defaultValue?: string;
  /** Native change event (works with register()). */
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  /** Convenience callback with the selected value. */
  onValueChange?: (value: string) => void;
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  disabled?: boolean;
  /** `tiles` renders the prototype `.tile` cards (C03 job type). */
  variant?: 'list' | 'tiles' | 'inline';
  /** Columns for the tiles variant. Default 2. */
  columns?: number;
  /** Hide the legend visually. */
  labelHidden?: boolean;
  className?: string;
}

/**
 * Radio group in a fieldset. Works with react-hook-form both ways: spread `register(name)` (native
 * events; the ref is applied to every radio) or use a Controller (`value` + `onChange`).
 */
export const RadioGroup = forwardRef<RadioGroupHandle | HTMLInputElement, RadioGroupProps>(function RadioGroup(
  { name, label, options, value, defaultValue, onChange, onValueChange, onBlur, hint, error, required, disabled, variant = 'list', columns = 2, labelHidden, className },
  ref,
) {
  const baseId = useId();
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const hasError = error !== undefined && error !== null && error !== false && error !== '';
  const hintId = hint ? `${baseId}-hint` : undefined;
  const errorId = hasError ? `${baseId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  // Object refs get a focus handle; callback refs (register) receive every radio element.
  useImperativeHandle(typeof ref === 'function' ? null : ref, () => ({
    focus: () => {
      const all = [...inputs.current.values()];
      (all.find((input) => input.checked) ?? all.find((input) => !input.disabled))?.focus();
    },
  }));

  const controlled = value !== undefined;
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onChange?.(event);
    onValueChange?.(event.target.value);
  };

  return (
    <fieldset
      className={cn('field', className)}
      role="radiogroup"
      aria-labelledby={`${baseId}-legend`}
      aria-describedby={describedBy}
      aria-invalid={hasError || undefined}
      aria-required={required || undefined}
      disabled={disabled}
    >
      <legend id={`${baseId}-legend`} className={cn('field-label', labelHidden && 'visually-hidden')}>
        {label}
        {required ? (
          <span className="req" aria-hidden="true">
            {' *'}
          </span>
        ) : null}
      </legend>
      <div
        className={variant === 'tiles' ? 'tile-grid' : cn('choice-list', variant === 'inline' && 'horizontal')}
        style={variant === 'tiles' ? ({ '--cols': columns } as CSSProperties) : undefined}
      >
        {options.map((option) => {
          const inputProps = {
            type: 'radio' as const,
            name,
            value: option.value,
            disabled: option.disabled,
            onChange: handleChange,
            onBlur,
            'aria-invalid': hasError || undefined,
            ...(controlled ? { checked: value === option.value } : defaultValue !== undefined ? { defaultChecked: defaultValue === option.value } : {}),
            ref: (node: HTMLInputElement | null) => {
              if (node) inputs.current.set(option.value, node);
              else inputs.current.delete(option.value);
              if (typeof ref === 'function') ref(node);
            },
          };
          if (variant === 'tiles') {
            return (
              <label key={option.value} className="tile choice-tile">
                <input {...inputProps} className="tile-input" />
                {option.icon ? (
                  <span className="mark" aria-hidden="true">
                    <Icon icon={option.icon} />
                  </span>
                ) : null}
                <span className="tile-body">
                  <b>{option.label}</b>
                  {option.description ? <small>{option.description}</small> : null}
                </span>
                <Icon icon={CircleCheck} className="tile-check" />
              </label>
            );
          }
          return (
            <label key={option.value} className="choice">
              <input {...inputProps} className="choice-input" />
              <span className="choice-mark" aria-hidden="true">
                <Icon icon={Circle} className="is-off" />
                <Icon icon={CircleDot} className="is-on" />
              </span>
              <span className="choice-text">
                {option.label}
                {option.description ? <small>{option.description}</small> : null}
              </span>
            </label>
          );
        })}
      </div>
      {hint ? (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      ) : null}
      {hasError ? (
        <p id={errorId} className="field-error">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
});

export interface SwitchProps extends NativeChoiceProps {
  label?: ReactNode;
  description?: ReactNode;
}

/** On/off switch: native checkbox with role="switch" (register compatible). */
export const Switch = forwardRef<HTMLInputElement, SwitchProps>(function Switch(props, ref) {
  const { label, description, className, invalid: _invalid, style, ...rest } = useFieldControl(props);
  return (
    <label className={cn('switch', className)} style={style}>
      <input ref={ref} type="checkbox" role="switch" className="switch-input" {...rest} />
      <span className="switch-track" aria-hidden="true" />
      {label ? (
        <span className="choice-text">
          {label}
          {description ? <small>{description}</small> : null}
        </span>
      ) : null}
    </label>
  );
});
