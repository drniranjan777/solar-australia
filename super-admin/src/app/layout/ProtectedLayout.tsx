import { useMemo } from 'react';
import { RequireAuth, useMe } from '@solara/api-client/react';
import { IdleTimeout, StepUpProvider } from '@solara/web-auth';
import { DeskLayout } from '@solara/ui';
import { buildVisibleNav, permissionSet } from '../navigation';
import { ShellContext, type ShellContextValue } from '../shellContext';
import type { NavEntry } from '../types';
import { AppHeader } from './AppHeader';
import { AppSidebar } from './AppSidebar';
import { PermissionOutlet } from './PermissionOutlet';

export const SIDEBAR_STORAGE_KEY = 'solara.superAdmin.sidebarCollapsed';

/** Protected layout: platform session required, step-up dialog, idle timeout and the desk shell. */
export function ProtectedLayout({ navEntries }: { navEntries: readonly NavEntry[] }) {
  return (
    <RequireAuth surface="platform">
      <StepUpProvider>
        <Shell navEntries={navEntries} />
      </StepUpProvider>
    </RequireAuth>
  );
}

function Shell({ navEntries }: { navEntries: readonly NavEntry[] }) {
  const me = useMe();
  const value = useMemo<ShellContextValue>(() => {
    const granted = permissionSet(me.permissions);
    return { granted, groups: buildVisibleNav(navEntries, granted) };
  }, [me.permissions, navEntries]);
  return (
    <ShellContext.Provider value={value}>
      <IdleTimeout minutes={me.session.idleMinutes} />
      <DeskLayout storageKey={SIDEBAR_STORAGE_KEY} sidebar={<AppSidebar />} header={<AppHeader />}>
        <PermissionOutlet />
      </DeskLayout>
    </ShellContext.Provider>
  );
}
