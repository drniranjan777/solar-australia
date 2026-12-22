import { Navigate } from 'react-router';
import { firstVisiblePath } from '../navigation';
import { useShell } from '../shellContext';
import { ACCOUNT_SECURITY_PATH } from './AppSidebar';

/** `/` → the first nav entry the user can see (the dashboard); with none, the user's own security page. */
export function HomeRedirect() {
  const { groups } = useShell();
  return <Navigate to={firstVisiblePath(groups) ?? ACCOUNT_SECURITY_PATH} replace />;
}
