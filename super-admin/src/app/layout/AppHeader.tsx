import { Header, RouteBreadcrumb } from '@solara/ui';
import { useShell } from '../shellContext';
import { holdsAny } from '../navigation';
import { CompanyQuickFind } from './CompanyQuickFind';
import { NotificationBell } from './NotificationBell';

export const QUICK_FIND_PERMISSION = 'platform.companies.read';

/** Header: sidebar toggle, breadcrumb from route titles, company quick-find and the notification bell. */
export function AppHeader() {
  const { granted } = useShell();
  return (
    <Header
      breadcrumb={<RouteBreadcrumb root={{ label: 'Super Admin', to: '/' }} />}
      search={holdsAny(granted, QUICK_FIND_PERMISSION) ? <CompanyQuickFind /> : undefined}
      actions={<NotificationBell />}
    />
  );
}
