import { useCallback, type Ref, type RefCallback } from 'react';

/** Assigns a value to a callback ref or an object ref. */
export function assignRef<T>(ref: Ref<T> | undefined | null, value: T | null): void {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(value);
    return;
  }
  (ref as { current: T | null }).current = value;
}

/** Combines several refs (forwarded and internal) into one callback ref. */
export function useMergedRefs<T>(...refs: Array<Ref<T> | undefined | null>): RefCallback<T> {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- refs are compared element by element
  return useCallback((value: T | null) => refs.forEach((ref) => assignRef(ref, value)), refs);
}
