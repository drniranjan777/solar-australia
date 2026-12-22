import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Bell, Check, CheckCheck, Info, Settings2 } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  Mark,
  Page,
  PageHeading,
  Panel,
  Pill,
  SkeletonText,
  Tabs,
  formatTime,
  useToast,
} from '@solara/ui';
import { useInbox, useInboxActions, usePlatformContact, useUnreadCounts, type NotificationItem } from './api';
import { INBOX_TABS, actionPill, groupByDay, isInboxTab, markIcon, severityTone, type InboxTab } from './labels';

function companyTimeZone(me: { timezone?: string | null; company?: { timezone?: string | null } | null }): string {
  return me.company?.timezone ?? me.timezone ?? 'Australia/Melbourne';
}

/** Small line: "SL-1048 • 12:18 AEDT" for job items, otherwise the body (type-specific context). */
function contextLine(n: NotificationItem, timeZone: string): string {
  const time = formatTime(n.createdAt, timeZone, { zone: true });
  const parts = [n.body, n.reference && !n.body.includes(n.reference) ? n.reference : null, time].filter(Boolean);
  return parts.join(' • ');
}

function NotificationRow({ item, timeZone, onOpen, onMarkRead }: { item: NotificationItem; timeZone: string; onOpen: () => void; onMarkRead: () => void }) {
  const pill = actionPill(item);
  const unread = !item.readAt;
  return (
    <li className="notification-row" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <button type="button" className="item" onClick={onOpen} style={{ flex: 1, textAlign: 'left', background: 'none', border: 0, padding: 0, cursor: item.link ? 'pointer' : 'default' }}>
        <span className="row">
          <Mark icon={markIcon(item)} tone={severityTone(item.severity)} />
          <span>
            <b>
              {unread ? (
                <span
                  aria-hidden="true"
                  style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 999, background: 'var(--teal, #0f766e)', marginRight: 6, verticalAlign: 'middle' }}
                />
              ) : null}
              {unread ? <span className="sr-only">Unread: </span> : null}
              {item.title}
            </b>
            <small className="block">{contextLine(item, timeZone)}</small>
          </span>
        </span>
        {pill ? (
          <Pill tone={pill.tone} icon={pill.icon}>
            {pill.label}
          </Pill>
        ) : null}
      </button>
      {unread ? (
        <Button variant="link" icon={Check} onClick={onMarkRead} aria-label={`Mark “${item.title}” as read`}>
          Mark read
        </Button>
      ) : null}
    </li>
  );
}

/** C29 Notifications (`/notifications?category=`), with UI-13 folded in. */
export default function NotificationsPage() {
  const me = useMe();
  const timeZone = companyTimeZone(me as never);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const raw = params.get('category');
  const tab: InboxTab = isInboxTab(raw) ? raw : 'all';
  const feed = useInbox(tab);
  const counts = useUnreadCounts();
  const contact = usePlatformContact();
  const canSettings = useCan('settings.read');
  const { markRead, readAll } = useInboxActions();

  const items = useMemo(() => feed.data?.pages.flatMap((p) => p.items) ?? [], [feed.data]);
  const groups = useMemo(() => groupByDay(items, timeZone), [items, timeZone]);
  const total = feed.data?.pages[0]?.total ?? 0;
  const tabUnread = (id: InboxTab) => (id === 'all' ? counts.data?.count : counts.data?.byCategory[id]) || undefined;
  const unreadHere = tabUnread(tab) ?? 0;

  const open = (n: NotificationItem) => {
    if (!n.readAt) markRead.mutate(n.id);
    if (n.link) navigate(n.link);
  };

  const markAll = async () => {
    try {
      await readAll.mutateAsync(tab);
      toast.success('Notifications marked as read');
    } catch (err) {
      toast.error(isApiError(err) ? err.message : 'Something went wrong. Try again.');
    }
  };

  const emptyText = INBOX_TABS.find((t) => t.id === tab)!.empty;
  const supportEmail = contact.data?.supportEmail ?? null;
  const mailto = supportEmail
    ? `mailto:${supportEmail}?subject=${encodeURIComponent(`Model request – ${contact.data?.companyName ?? ''}`.trim())}`
    : null;

  return (
    <Page>
      <PageHeading
        title="Notifications"
        description="Review updates and requests requiring company approval."
        actions={
          <div className="action">
            <Button variant="link" icon={CheckCheck} onClick={() => void markAll()} pending={readAll.isPending} disabled={!unreadHere}>
              Mark all as read
            </Button>
            {canSettings ? (
              <ButtonLink to="/settings#notifications" icon={Settings2}>
                Preferences
              </ButtonLink>
            ) : null}
          </div>
        }
      />
      <Tabs
        label="Notification categories"
        value={tab}
        onChange={(id) => setParams(id === 'all' ? new URLSearchParams() : new URLSearchParams({ category: id }), { replace: true })}
        items={INBOX_TABS.map((t) => ({ id: t.id, label: t.label, count: tabUnread(t.id) }))}
      >
        <div className="stack">
          {feed.isError ? (
            <ErrorState error={feed.error} thing="your notifications" onRetry={() => void feed.refetch()} retrying={feed.isFetching} />
          ) : feed.isPending ? (
            <Panel title="Loading notifications">
              <SkeletonText lines={6} />
            </Panel>
          ) : !items.length ? (
            <Panel>
              <EmptyState icon={Bell} title={emptyText} compact />
            </Panel>
          ) : (
            groups.map((group) => (
              <Panel key={group.day} title={group.label}>
                <ul aria-label={`Notifications, ${group.label}`} className="stack" style={{ gap: 0 }}>
                  {group.items.map((n) => (
                    <NotificationRow key={n.id} item={n} timeZone={timeZone} onOpen={() => open(n)} onMarkRead={() => markRead.mutate(n.id)} />
                  ))}
                </ul>
              </Panel>
            ))
          )}
          {feed.hasNextPage ? (
            <div>
              <Button variant="link" onClick={() => void feed.fetchNextPage()} pending={feed.isFetchingNextPage}>
                Load earlier
              </Button>
              <small className="block">{`Showing ${items.length} of ${total}`}</small>
            </div>
          ) : null}
          {mailto ? (
            <Alert tone="b" icon={Info} title="Model not listed?" live="off">
              <a href={mailto}>Email the platform operator</a> with the manufacturer, model, rating and listing reference. Only the operator can publish a product.
            </Alert>
          ) : null}
        </div>
      </Tabs>
    </Page>
  );
}
