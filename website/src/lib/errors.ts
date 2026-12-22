import { toApiError } from '@solara/api-client';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

export const errorOf = (error: unknown) => toApiError(error);

/**
 * Puts the API's field messages next to their fields. Returns the message to show above the button: nothing
 * when every problem landed on a visible field.
 */
export function applyServerErrors<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>, fields: Partial<Record<string, Path<T>>>): string | null {
  const e = toApiError(error);
  let first = true;
  let unplaced = false;
  for (const [key, messages] of Object.entries(e.fieldErrors)) {
    const field = fields[key];
    const message = messages[0];
    if (!field || !message) {
      unplaced = true;
      continue;
    }
    setError(field, { type: 'server', message }, { shouldFocus: first });
    first = false;
  }
  if (first) return e.message;
  return unplaced ? 'Check the form and try again.' : null;
}
