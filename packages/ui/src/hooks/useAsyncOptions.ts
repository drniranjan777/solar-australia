import { useCallback, useEffect, useState } from 'react';
import { useLatest } from '../internal/useLatest';

export type AsyncOptionsStatus = 'idle' | 'loading' | 'success' | 'error';

export type OptionsLoader<O> = (query: string, signal: AbortSignal) => Promise<readonly O[]>;

export interface AsyncOptionsConfig {
  /** Load only while true (e.g. while the listbox is open). Default true. */
  enabled?: boolean;
  /** Delay after the last keystroke. Default 300 ms (spec: list search debounce). */
  debounceMs?: number;
  /** Minimum trimmed query length before loading. Default 0. */
  minChars?: number;
}

export interface AsyncOptionsState<O> {
  options: readonly O[];
  status: AsyncOptionsStatus;
  error: unknown;
  /** Repeats the last request (after an error). */
  retry: () => void;
}

/**
 * Debounced, abortable async option loading for comboboxes and search boxes. Each new query aborts
 * the previous request (the AbortSignal is passed to the loader for fetch()).
 */
export function useAsyncOptions<O>(loader: OptionsLoader<O> | undefined, query: string, config: AsyncOptionsConfig = {}): AsyncOptionsState<O> {
  const { enabled = true, debounceMs = 300, minChars = 0 } = config;
  const loaderRef = useLatest(loader);
  const [state, setState] = useState<{ options: readonly O[]; status: AsyncOptionsStatus; error: unknown }>({ options: [], status: 'idle', error: null });
  const [attempt, setAttempt] = useState(0);
  const trimmed = query.trim();
  const hasLoader = Boolean(loader);

  useEffect(() => {
    if (!enabled || !hasLoader) return undefined;
    if (trimmed.length < minChars) {
      setState({ options: [], status: 'idle', error: null });
      return undefined;
    }
    const controller = new AbortController();
    setState((current) => ({ ...current, status: 'loading', error: null }));
    const timer = window.setTimeout(() => {
      const load = loaderRef.current;
      if (!load) return;
      Promise.resolve()
        .then(() => load(trimmed, controller.signal))
        .then(
          (options) => {
            if (!controller.signal.aborted) setState({ options, status: 'success', error: null });
          },
          (error: unknown) => {
            if (!controller.signal.aborted) setState({ options: [], status: 'error', error });
          },
        );
    }, debounceMs);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, hasLoader, trimmed, minChars, debounceMs, attempt, loaderRef]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { ...state, retry };
}
