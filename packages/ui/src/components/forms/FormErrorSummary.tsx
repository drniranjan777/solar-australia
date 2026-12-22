import { forwardRef, useEffect, useImperativeHandle, useRef, type MouseEvent, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { cn } from '../../cn';
import { Icon } from '../display/Icon';
import { fieldId } from './Field';

export interface FormErrorItem {
  /** Field name ("email", "site.postcode", "items.0.quantity"). */
  name: string;
  message: string;
}

const ERROR_META_KEYS = new Set(['ref', 'type', 'types']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Flattens react-hook-form `formState.errors` or an API `fieldErrors` map (`{ email: ['…'] }`) into a
 * list of { name, message }. Nested names use dots ("site.postcode", "items.0.quantity"); a field
 * array's own error (`items.root`) is reported against the array name.
 */
export function flattenFieldErrors(errors: unknown, prefix = ''): FormErrorItem[] {
  if (!isRecord(errors)) return [];
  const items: FormErrorItem[] = [];
  for (const [key, entry] of Object.entries(errors)) {
    if (entry === undefined || entry === null) continue;
    if (key === 'root') {
      // Top level: form-wide error (shown elsewhere). Nested: array-level error for the parent field.
      if (prefix && isRecord(entry) && typeof entry.message === 'string' && entry.message) items.push({ name: prefix, message: entry.message });
      continue;
    }
    if (prefix && ERROR_META_KEYS.has(key)) continue;
    const name = prefix ? `${prefix}.${key}` : key;
    if (typeof entry === 'string') {
      if (entry) items.push({ name, message: entry });
    } else if (Array.isArray(entry) && entry.length > 0 && entry.every((value) => typeof value === 'string')) {
      const first = entry.find((value) => value);
      if (first) items.push({ name, message: first as string });
    } else if (isRecord(entry) && typeof entry.message === 'string' && entry.message) {
      items.push({ name, message: entry.message });
    } else if (isRecord(entry) && typeof entry.type === 'string' && !Array.isArray(entry)) {
      items.push({ name, message: 'Check this field.' });
    } else if (isRecord(entry)) {
      items.push(...flattenFieldErrors(entry, name));
    }
  }
  return items;
}

/** Focuses a field by name: id "field-{name}" first, then [name="…"]. */
export function focusField(name: string): boolean {
  const byId = document.getElementById(fieldId(name));
  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(name) : name.replace(/["\\]/g, '\\$&');
  const target = byId ?? document.querySelector<HTMLElement>(`[name="${escaped}"]`);
  if (!target) return false;
  target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  target.focus({ preventScroll: true });
  return true;
}

export interface FormErrorSummaryHandle {
  focus: () => void;
}

export interface FormErrorSummaryProps {
  /** RHF errors, an API fieldErrors map, or a ready list. */
  errors: unknown;
  /** Bump on every submit (RHF formState.submitCount) to move focus to the summary. */
  submitCount?: number;
  /** Override the heading. Default "Fix {n} field(s) before continuing". */
  title?: ReactNode;
  /** Optional labels to prefix messages ("Email: Enter an email address."). */
  labels?: Record<string, string>;
  className?: string;
}

/**
 * Top-of-form error summary (BRD p.7 "Link errors to their fields"): Alert r with "Fix {n} fields
 * before continuing" and a link per field that focuses it. Renders nothing when there are no errors.
 */
export const FormErrorSummary = forwardRef<FormErrorSummaryHandle, FormErrorSummaryProps>(function FormErrorSummary(
  { errors, submitCount, title, labels, className },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const items = Array.isArray(errors) ? (errors as FormErrorItem[]) : flattenFieldErrors(errors);
  const count = items.length;

  useImperativeHandle(ref, () => ({ focus: () => containerRef.current?.focus() }));

  useEffect(() => {
    if (submitCount && submitCount > 0 && count > 0) containerRef.current?.focus();
    // Only a new submit moves focus; error changes while typing must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitCount]);

  if (count === 0) return null;

  const onLinkClick = (event: MouseEvent<HTMLAnchorElement>, name: string) => {
    if (focusField(name)) event.preventDefault();
  };

  return (
    <div ref={containerRef} tabIndex={-1} role="alert" className={cn('alert r error-summary', className)}>
      <Icon icon={AlertTriangle} />
      <div>
        <b>{title ?? `Fix ${count} field${count === 1 ? '' : 's'} before continuing`}</b>
        <ul>
          {items.map((item) => (
            <li key={`${item.name}:${item.message}`}>
              <a href={`#${fieldId(item.name)}`} onClick={(event) => onLinkClick(event, item.name)}>
                {labels?.[item.name] ? `${labels[item.name]}: ${item.message}` : item.message}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
});
