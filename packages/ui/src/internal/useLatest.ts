import { useEffect, useLayoutEffect, useRef, type MutableRefObject } from 'react';

export const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Keeps a ref pointing at the latest value so long-lived listeners never call stale callbacks. */
export function useLatest<T>(value: T): MutableRefObject<T> {
  const ref = useRef(value);
  useIsomorphicLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
