import { useCallback, useState } from 'react';
import { useLatest } from './useLatest';

/**
 * Supports both controlled (`value` + `onChange`) and uncontrolled (`defaultValue`) usage with the
 * same component code.
 */
export function useControllableState<T>(
  value: T | undefined,
  defaultValue: T,
  onChange?: (next: T) => void,
): [T, (next: T) => void] {
  const [internal, setInternal] = useState<T>(defaultValue);
  const isControlled = value !== undefined;
  const current = isControlled ? (value as T) : internal;
  const onChangeRef = useLatest(onChange);
  const setValue = useCallback(
    (next: T) => {
      if (!isControlled) setInternal(next);
      onChangeRef.current?.(next);
    },
    [isControlled, onChangeRef],
  );
  return [current, setValue];
}
