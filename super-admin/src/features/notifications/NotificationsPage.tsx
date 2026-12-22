import { useNavigate, useSearchParams } from 'react-router';
import { CheckCheck, Check } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Button,
  Checkbox,
  EmptyState,
  ErrorState,
  FilterSelect,
  Item,
  Mark,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  SkeletonText,
  Tabs,
  formatDateTime,
  useToast,
} from '@solara/ui';
import { useInbox, useInboxActions, useUnreadCount, type NotificationItem } from './api';
import { CATEGORY_LABELS, INBOX_CATEGORIES, READ_ICON, actionStatePill, severityMark } from './labels';
import { MessageLog } from './MessageLog';

const PAGE_SIZE = 20;

function Inbox() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const category = params.get('category') ?? 'all';
  const unread = params.get('unread') === 'true';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const inbox = useInbox({ category: category === 'all' ? undefined : category, unread: unread || undefined, page, pageSize: PAGE_SIZE });
  const counts = useUnreadCount();
  const { markRead, readAll } = useInboxActions();

  const setParam = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const open = (n: NotificationItem) => {
    if (!n.readAt) markRead.mutate(n.id);
    if (n.link) navigate(n.link);
  };

  const markAll = async () => {
    try {
      await readAll.mutateAsync(category);
      toast.success(category === 'all' ? 'All notifications marked as read' : `${CATEGORY_LABELS[category] ?? category} notifications marked as read`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : 'Something went wrong. Try again.');
    }
  };

  const categoryOptions = INBOX_CATEGORIES.map((c) => {
    const n = c === 'all' ? counts.data?.count : counts.data?.byCategory[c];
    return { value: c, label: `${CATEGORY_LABELS[c] ?? c}${n ? ` (${n} unread)` : ''}` };
  });

  return (
    <Panel
      title="Inbox"
      description="Approvals, failures and changes that need the platform team."
      actions={
        <Button icon={CheckCheck} onClick={() => void markAll()} pending={readAll.isPending} disabled={!inbox.data?.unreadCount}>
          Mark all as read
        </Button>
      }
    >
      <div className="stack">
        <div className="row wrap" role="search" aria-label="Inbox filters">
          <FilterSelect label="Category" value={category} onChange={(v) => setParam('category', v === 'all' ? undefined : v)} options={categoryOptions} />
          <Checkbox label="Unread only" checked={unread} onChange={(ev) => setParam('unread', ev.target.checked ? 'true' : undefined)} />
        </div>
        {inbox.isError ? (
          <ErrorState error={inbox.error} thing="your notifications" onRetry={() => void inbox.refetch()} />
        ) : !inbox.data ? (
          <SkeletonText lines={6} />
        ) : !inbox.data.items.length ? (
          <EmptyState title={unread ? 'No unread notifications.' : 'No notifications yet.'} compact />
        ) : (
          <ul aria-label="Notifications">
            {inbox.data.items.map((n) => {
              const mark = severityMark(n.severity);
              const state = actionStatePill(n.actionState);
              return (
                <li key={n.id}>
                  <Item
                    leading={<Mark icon={mark.icon} tone={mark.tone} />}
                    title={
                      <>
                        {n.readAt ? null : <span className="sr-only">Unread: </span>}
                        {n.title}
                      </>
                    }
                    description={`${n.body}${n.reference ? ` • ${n.reference}` : ''} • ${formatDateTime(n.createdAt, timeZone)}`}
                    onClick={() => open(n)}
                    trailing={
                      <span className="row">
                        {state ? <Pill tone={state.tone}>{state.label}</Pill> : null}
                        {n.readAt ? (
                          <Pill tone="n" icon={READ_ICON.read}>
                            Read
                          </Pill>
                        ) : (
                          <Pill tone="b" icon={READ_ICON.unread}>
                            New
                          </Pill>
                        )}
                      </span>
                    }
                  />
                  {!n.readAt ? (
                    <Button variant="link" icon={Check} onClick={() => markRead.mutate(n.id)} aria-label={`Mark “${n.title}” as read`}>
                      Mark as read
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {inbox.data && inbox.data.total > PAGE_SIZE ? (
          <Pagination page={page} pageSize={PAGE_SIZE} total={inbox.data.total} onPageChange={(p) => setParam('page', p > 1 ? String(p) : undefined)} noun="notifications" />
        ) : null}
      </div>
    </Panel>
  );
}

/** UI-11 Notifications (`/notifications?tab=inbox|messages`): the platform inbox and the message log. */
export default function NotificationsPage() {
  const [params, setParams] = useSearchParams();
  const canSeeLog = useCan(['platform.communications.manage', 'platform.audit.read'], { mode: 'any' });
  const counts = useUnreadCount();
  const tab = canSeeLog && params.get('tab') === 'messages' ? 'messages' : 'inbox';
  const items = [{ id: 'inbox', label: 'Inbox', count: counts.data?.count || undefined }, ...(canSeeLog ? [{ id: 'messages', label: 'Message log' }] : [])];

  return (
    <Page>
      <PageHeading title="Notifications" description="Your inbox and the delivery record of every message the platform sends." />
      <Tabs
        label="Notification views"
        items={items}
        value={tab}
        onChange={(id) => {
          const next = new URLSearchParams();
          if (id === 'messages') next.set('tab', 'messages');
          setParams(next, { replace: true });
        }}
      >
        {tab === 'messages' ? <MessageLog /> : <Inbox />}
      </Tabs>
    </Page>
  );
}
