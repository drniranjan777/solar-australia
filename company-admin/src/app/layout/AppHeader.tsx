import { useMe } from '@solara/api-client/react';
import { Header, RouteBreadcrumb } from '@solara/ui';
import { holdsAny } from '../navigation';
import { useShell } from '../shellContext';
import { DASHBOARD_PATH } from './AppSidebar';
import { CommandPalette } from './CommandPalette';
import { NotificationBell } from './NotificationBell';
import { usePageTitleOverride } from './pageTitle';

/** Header: sidebar toggle, breadcrumb "{company} › {title}", command palette and the notification bell. */
export function AppHeader() {
  const me = useMe();
  const { granted } = useShell();
  const canSearchJobs = holdsAny(granted, 'jobs.read');
  const canSearchCustomers = holdsAny(granted, 'customers.read');
  const pageTitle = usePageTitleOverride();
  return (
    <Header
      breadcrumb={<RouteBreadcrumb root={{ label: me.company?.tradingName ?? '', to: DASHBOARD_PATH }} current={pageTitle} />}
      search={canSearchJobs || canSearchCustomers ? <CommandPalette canSearchJobs={canSearchJobs} canSearchCustomers={canSearchCustomers} /> : undefined}
      actions={<NotificationBell />}
    />
  );
}
