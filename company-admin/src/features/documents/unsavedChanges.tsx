import { useCallback, useEffect, useRef, type ReactElement } from 'react';
import { useBlocker } from 'react-router';
import { UnsavedChangesDialog } from '@solara/ui';

/**
 * Spec §0.4/§0.6: a form with unsaved changes warns before the user leaves the page (router navigation,
 * and reload/close through the browser's own prompt). `release()` before navigating away on purpose.
 */
export function useUnsavedChangesGuard(dirty: boolean): { dialog: ReactElement; release: () => void } {
  const released = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !released.current && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    if (!dirty) {
      released.current = false;
      return undefined;
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (released.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const release = useCallback(() => {
    released.current = true;
  }, []);

  return { dialog: <UnsavedChangesDialog open={blocker.state === 'blocked'} onCancel={() => blocker.reset?.()} onDiscard={() => blocker.proceed?.()} />, release };
}
