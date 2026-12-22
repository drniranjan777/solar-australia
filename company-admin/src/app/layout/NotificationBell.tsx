import { NotificationButton } from '@solara/ui';
import { useUnreadCount } from '../shellApi';

/** Header bell: `bell-dot` with the unread count (`GET /notifications/unread-count`), links to /notifications. */
export function NotificationBell() {
  const unread = useUnreadCount();
  return <NotificationButton count={unread.data ?? 0} to="/notifications" />;
}
