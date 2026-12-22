import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Download, X } from 'lucide-react';
import { downloadExport, isApiError } from '@solara/api-client';
import { useApiClient, useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  DateRangePicker,
  EmptyState,
  ErrorState,
  FilterSelect,
  Page,
  PageHeading,
  Pagination,
  Panel,
  SearchInput,
  StatusPill,
  Table,
  Tabs,
  formatDate,
  formatDateTime,
  formatTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { cleanQuery, useActivity, useTeamOptions, type ActivityFilters, type ActivityItem } from './api';
import { EVENT_TYPE_OPTIONS, PERIOD_OPTIONS, periodPhrase, periodRange, subjectHref, type PeriodKey } from './labels';
import { LocationAccessPanel } from './LocationAccessPanel';

const PAGE_SIZE = 25;
const DEEP_LINKS = ['jobId', 'assetId', 'issueId', 'attemptId', 'taskId'] as const;

function companyTimeZone(me: unknown): string {
  const m = me as { timezone?: string | null; company?: { timezone?: string | null } | null } | null;
  return m?.company?.timezone ?? m?.timezone ?? 'Australia/Melbourne';
}

/** C30 company Activity (`/activity`): event history with filters and CSV export, and the location access log. */
export default function ActivityPage() {
  const me = useMe();
  const timeZone = companyTimeZone(me);
  const client = useApiClient();
  const toast = useToast();
  const canExport = useCan('activity.export');
  const canTeam = useCan('team.read');
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'location' ? 'location' : 'events';

  const deepLinked = DEEP_LINKS.some((k) => params.get(k));
  const period = (params.get('period') as PeriodKey | null) ?? (params.get('from') || params.get('to') ? 'custom' : deepLinked ? 'all' : 'today');
  const range = period === 'custom' ? { from: params.get('from') ?? undefined, to: params.get('to') ?? undefined } : periodRange(period, timeZone);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const filters: ActivityFilters = {
    q: params.get('q') ?? undefined,
    eventType: params.get('eventType') ?? undefined,
    actorId: params.get('actorId') ?? undefined,
    ...Object.fromEntries(DEEP_LINKS.map((k) => [k, params.get(k) ?? undefined])),
    ...range,
    page,
    pageSize: PAGE_SIZE,
  };
  const list = useActivity(filters);
  const team = useTeamOptions(canTeam);
  const [exporting, setExporting] = useState(false);

  const update = (next: Record<string, string | undefined>, resetPage = true) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    if (resetPage) merged.delete('page');
    setParams(merged, { replace: true });
  };
  const clearFilters = () => setParams(new URLSearchParams(view === 'location' ? { view } : {}), { replace: true });

  const singleDay = !!range.from && range.from === range.to;
  const actorName = filters.actorId ? (team.data?.find((m) => m.userId === filters.actorId)?.fullName ?? list.data?.items.find((i) => i.actorUserId === filters.actorId)?.actorDisplay ?? 'One person') : null;
  const jobNumber = filters.jobId ? (list.data?.items.find((i) => i.jobId === filters.jobId)?.jobNumber ?? 'one job') : null;

  const columns: TableColumn<ActivityItem>[] = [
    {
      id: 'time',
      header: singleDay ? `Time • ${formatDate(range.from!, { year: false })}` : 'Time',
      cell: (row) => (singleDay ? formatTime(row.occurredAt, timeZone, { zone: true }) : formatDateTime(row.occurredAt, timeZone)),
      width: 140,
    },
    { id: 'job', header: 'Job', cell: (row) => (row.jobId && row.jobNumber ? <Link to={`/jobs/${row.jobId}`} onClick={(e) => e.stopPropagation()}>{row.jobNumber}</Link> : '—') },
    { id: 'actor', header: 'Actor', cell: (row) => <b>{row.actorDisplay}</b> },
    { id: 'event', header: 'Event', cell: (row) => row.actionLabel },
    { id: 'subject', header: 'Subject', cell: (row) => row.reference ?? '—' },
    { id: 'result', header: 'Result', cell: (row) => <StatusPill domain="activityResult" value={row.result} /> },
  ];

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadExport(client, '/activity/export', cleanQuery(filters, true), 'activity.csv');
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The export failed. Try again.');
    } finally {
      setExporting(false);
    }
  };

  const hasFilters = !!(filters.q || filters.eventType || filters.actorId || deepLinked || period !== 'today');
  const teamOptions = [
    { value: '', label: 'Everyone' },
    ...(team.data ?? []).map((m) => ({ value: m.userId, label: m.fullName })),
    ...(filters.actorId && !team.data?.some((m) => m.userId === filters.actorId) ? [{ value: filters.actorId, label: actorName ?? 'One person' }] : []),
  ];

  return (
    <Page>
      <PageHeading
        title="Activity"
        description={`Original records, corrections and export history across all jobs${periodPhrase(range.from, range.to)}.`}
        actions={
          canExport && view === 'events' ? (
            <Button icon={Download} onClick={() => void exportCsv()} pending={exporting} disabled={!list.data || list.data.total === 0}>
              Export CSV
            </Button>
          ) : null
        }
      />
      <Tabs
        label="Activity views"
        value={view}
        onChange={(id) => setParams(new URLSearchParams(id === 'location' ? { view: 'location' } : {}), { replace: true })}
        items={[
          { id: 'events', label: 'Event history' },
          { id: 'location', label: 'Location access' },
        ]}
      >
        {view === 'location' ? (
          <div className="stack">
            <LocationAccessPanel timeZone={timeZone} canExport={canExport} params={params} update={update} />
          </div>
        ) : (
          <div className="stack">
            <div className="flex flex-wrap items-center gap-2.5" role="search" aria-label="Activity filters">
              <SearchInput defaultValue={filters.q ?? ''} placeholder="Search by job, person or action" onDebouncedChange={(q) => update({ q: q || undefined })} />
              <FilterSelect label="Event type" value={filters.eventType ?? ''} onChange={(v) => update({ eventType: v || undefined })} options={[...EVENT_TYPE_OPTIONS]} />
              <FilterSelect label="Date" value={period} onChange={(v) => update({ period: v === 'today' && !deepLinked ? undefined : v, from: undefined, to: undefined })} options={PERIOD_OPTIONS} />
              {period === 'custom' ? (
                <DateRangePicker label="Date range" value={{ from: range.from ?? null, to: range.to ?? null }} onChange={(r) => update({ period: 'custom', from: r.from ?? undefined, to: r.to ?? undefined })} />
              ) : null}
              {canTeam || filters.actorId ? <FilterSelect label="Team" value={filters.actorId ?? ''} onChange={(v) => update({ actorId: v || undefined })} options={teamOptions} /> : null}
            </div>
            {deepLinked ? (
              <Alert
                tone="b"
                live="off"
                actions={
                  <Button variant="link" icon={X} onClick={() => update(Object.fromEntries(DEEP_LINKS.map((k) => [k, undefined])))}>
                    Show all jobs
                  </Button>
                }
              >
                {filters.jobId ? `Showing events for ${jobNumber}.` : 'Showing events for one record.'}
              </Alert>
            ) : null}
            <Panel title="Event history" flush>
              {list.isError ? (
                <ErrorState error={list.error} thing="activity" onRetry={() => void list.refetch()} retrying={list.isFetching} />
              ) : (
                <>
                  <Table
                    caption="Event history"
                    columns={columns}
                    rows={list.data?.items ?? []}
                    getRowId={(row) => row.id}
                    getRowHref={(row) => subjectHref(row)}
                    loading={list.isPending}
                    empty={<EmptyState title="No activity matches these filters." actions={hasFilters ? <Button onClick={clearFilters}>Clear filters</Button> : undefined} />}
                  />
                  {list.data && list.data.total > 0 ? (
                    <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="events" />
                  ) : null}
                </>
              )}
            </Panel>
          </div>
        )}
      </Tabs>
    </Page>
  );
}
