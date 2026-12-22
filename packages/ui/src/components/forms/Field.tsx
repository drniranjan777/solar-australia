import { createContext, useContext, useId, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../cn';

/** DOM id used for a form field, also the anchor target of FormErrorSummary: fieldId('site.postcode') → "field-site-postcode". */
export function fieldId(name: string): string {
  return `field-${name.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')}`;
}

export interface FieldContextValue {
  id: string;
  name?: string;
  /** Space-separated ids of the hint and error. */
  describedBy?: string;
  invalid: boolean;
  required: boolean;
  disabled: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

/** Field wiring for custom controls: id, aria-describedby, aria-invalid, aria-required. */
export function useFieldContext(): FieldContextValue | null {
  return useContext(FieldContext);
}

export interface FieldControlProps {
  id?: string;
  disabled?: boolean;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling';
  'aria-required'?: boolean | 'true' | 'false';
}

/**
 * Merges Field context into a control's props. Explicit props win; describedby ids are combined.
 * Used by every input in this package; custom controls can use it too.
 */
export function useFieldControl<P extends FieldControlProps>(props: P): P & { id?: string; invalid: boolean } {
  const field = useFieldContext();
  const describedBy = [field?.describedBy, props['aria-describedby']].filter(Boolean).join(' ') || undefined;
  const explicitInvalid = props['aria-invalid'];
  const invalid = explicitInvalid !== undefined ? explicitInvalid === true || explicitInvalid === 'true' : Boolean(field?.invalid);
  return {
    ...props,
    id: props.id ?? field?.id,
    disabled: props.disabled ?? (field?.disabled || undefined),
    'aria-describedby': describedBy,
    'aria-invalid': invalid || undefined,
    'aria-required': props['aria-required'] ?? (field?.required || undefined),
    invalid,
  } as P & { id?: string; invalid: boolean };
}

export interface FieldProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Visible label text. */
  label: ReactNode;
  /** Form field name; drives the control id (`field-{name}`) used by FormErrorSummary links. */
  name?: string;
  /** Explicit control id (defaults to fieldId(name) or a generated id). */
  htmlFor?: string;
  /** Help text under the control. */
  hint?: ReactNode;
  /** Error message (e.g. errors.email?.message). Sets aria-invalid on the control. */
  error?: ReactNode;
  /** Shows the " *" marker and sets aria-required. */
  required?: boolean;
  /** Mark as optional in the label ("(optional)"). */
  optional?: boolean;
  disabled?: boolean;
  /** Visually hide the label (it stays as the accessible name). */
  labelHidden?: boolean;
  children: ReactNode;
}

/**
 * `.field`: 12 px bold label above a `.cell` control, hint and 12 px red error underneath.
 * Wires id, aria-describedby, aria-invalid and aria-required into the child control.
 */
export function Field({ label, name, htmlFor, hint, error, required = false, optional = false, disabled = false, labelHidden = false, className, children, ...rest }: FieldProps) {
  const generatedId = useId();
  const id = htmlFor ?? (name ? fieldId(name) : `field${generatedId.replace(/:/g, '')}`);
  const hintId = hint ? `${id}-hint` : undefined;
  const hasError = error !== undefined && error !== null && error !== false && error !== '';
  const errorId = hasError ? `${id}-error` : undefined;
  const value: FieldContextValue = {
    id,
    name,
    describedBy: [hintId, errorId].filter(Boolean).join(' ') || undefined,
    invalid: hasError,
    required,
    disabled,
  };
  return (
    <div className={cn('field', className)} data-invalid={hasError || undefined} {...rest}>
      <label htmlFor={id} className={cn('field-label', labelHidden && 'visually-hidden')}>
        {label}
        {required ? (
          <span className="req" aria-hidden="true">
            {' *'}
          </span>
        ) : null}
        {optional && !required ? <span style={{ fontWeight: 400 }}> (optional)</span> : null}
      </label>
      <FieldContext.Provider value={value}>{children}</FieldContext.Provider>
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
    </div>
  );
}
