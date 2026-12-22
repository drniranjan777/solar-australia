import { useCallback, useEffect, useRef, type ReactElement } from 'react';
import { useBlocker, useLocation } from 'react-router';
import { UnsavedChangesDialog } from '@solara/ui';

export interface UnsavedChangesGuard {
  /** Render once in the page: the "Discard unsaved changes?" dialog shown when navigation is blocked. */
  dialog: ReactElement;
  /** Call before navigating away on purpose (after a successful save or an explicit cancel with discard). */
  release: () => void;
}

/**
 * Spec §0.4/§0.6: a form with unsaved changes warns before the user leaves the page (in-app navigation
 * through the router, and reload/close through the browser's own prompt).
 */
export function useUnsavedChangesGuard(dirty: boolean): UnsavedChangesGuard {
  const released = useRef(false);
  const location = useLocation();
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

  // release() covers one navigation only: once the location changes (a save that stays on the page navigates
  // with replace), the guard is armed again for the next edits.
  useEffect(() => {
    released.current = false;
  }, [location.key]);

  const release = useCallback(() => {
    released.current = true;
  }, []);

  return {
    dialog: <UnsavedChangesDialog open={blocker.state === 'blocked'} onCancel={() => blocker.reset?.()} onDiscard={() => blocker.proceed?.()} />,
    release,
  };
}
