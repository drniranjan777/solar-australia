import { Navigate } from 'react-router';
import { firstVisiblePath } from '../navigation';
import { useShell } from '../shellContext';
import { ACCOUNT_SECURITY_PATH } from './AppSidebar';

export const HOME_PATH = '/dashboard';

/**
 * `/` → the platform overview (S02) when the user can see it, otherwise the first nav entry they can see;
 * with none, the user's own account page.
 */
export function HomeRedirect() {
  const { groups } = useShell();
  const dashboardVisible = groups.some((group) => group.entries.some((entry) => entry.to === HOME_PATH));
  return <Navigate to={dashboardVisible ? HOME_PATH : (firstVisiblePath(groups) ?? ACCOUNT_SECURITY_PATH)} replace />;
}
