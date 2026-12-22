import { ChevronRight } from 'lucide-react';
import { useMe } from '@solara/api-client/react';
import { Alert, EmptyState, ErrorState, Item, Kpi, Mark, Page, PageHeading, Panel, SkeletonText, StatusPill, Table, formatDateTime, type TableColumn } from '@solara/ui';
import { useIntegrationEvents, useIntegrations, type IntegrationEvent } from './api';
import { integrationIcon, integrationPillLabel, integrationPillValue } from './labels';

/** UI-12 Integrations (`/integrations`): health of every external service and recent connection events. */
export default function IntegrationsPage() {
  const list = useIntegrations();
  const events = useIntegrationEvents();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const affected = list.data?.items.filter((i) => i.status === 'outage' || i.status === 'degraded' || i.status === 'not_connected') ?? [];

  const columns: TableColumn<IntegrationEvent>[] = [
    { id: 'time', header: 'Time', cell: (e) => formatDateTime(e.occurredAt, timeZone) },
    { id: 'service', header: 'Service', cell: (e) => e.service },
    { id: 'event', header: 'Event', cell: (e) => e.event },
    { id: 'actor', header: 'By', cell: (e) => e.actorName ?? 'System' },
    { id: 'result', header: 'Result', cell: (e) => <StatusPill domain="activityResult" value={e.result === 'failed' ? 'failed' : e.result === 'denied' ? 'denied' : 'processed'} /> },
  ];

  return (
    <Page>
      <PageHeading title="Integrations" description="External services the platform depends on. Keys are write-only and never shown again." />
      {list.isError ? (
        <ErrorState error={list.error} thing="the integrations" onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <SkeletonText lines={6} />
      ) : (
        <>
          <div className="grid" style={{ ['--cols' as string]: 3 }}>
            <Kpi label="Connected" value={`${list.data.connectedCount} of ${list.data.items.length}`} />
            <Kpi label="Needs attention" value={String(affected.length)} />
            <Kpi label="Last check" value={formatDateTime(list.data.items.map((i) => i.lastCheckAt).filter(Boolean).sort().at(-1) ?? null, timeZone)} />
          </div>
          {affected.map((i) => (
            <Alert key={i.key} tone={i.status === 'outage' ? 'r' : 'y'} title={`${i.name}: ${i.status === 'not_connected' ? 'not connected' : i.status}`}>
              {i.lastError ? `${i.lastError} ` : ''}
              {i.consequence}
            </Alert>
          ))}
          <Panel title="Services">
            <ul aria-label="Services">
              {list.data.items.map((i) => (
                <li key={i.key}>
                  <Item
                    to={i.target}
                    leading={<Mark icon={integrationIcon(i.icon)} />}
                    title={i.name}
                    description={`${i.description}${i.lastCheckAt ? ` • checked ${formatDateTime(i.lastCheckAt, timeZone)}` : ''}`}
                    trailing={
                      <span className="row">
                        <StatusPill domain="integration" value={integrationPillValue(i.status)} params={{ label: integrationPillLabel(i.status) }} />
                        <ChevronRight aria-hidden size={16} />
                      </span>
                    }
                  />
                </li>
              ))}
            </ul>
          </Panel>
        </>
      )}
      <Panel title="Recent events" flush>
        {events.isError ? (
          <ErrorState error={events.error} thing="integration events" onRetry={() => void events.refetch()} />
        ) : (
          <Table caption="Recent integration events" columns={columns} rows={events.data?.items ?? []} getRowId={(e) => e.id} loading={events.isPending} empty={<EmptyState title="No integration events yet." compact />} />
        )}
      </Panel>
    </Page>
  );
}
