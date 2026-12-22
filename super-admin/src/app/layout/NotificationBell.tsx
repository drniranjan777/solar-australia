import { NotificationButton } from '@solara/ui';
import { useUnreadCount } from '../shellApi';

/** Header bell (super-admin-1 §0.3): `bell-dot` with the unread count, links to /notifications. */
export function NotificationBell() {
  const unread = useUnreadCount();
  return <NotificationButton count={unread.data ?? 0} to="/notifications" />;
}
