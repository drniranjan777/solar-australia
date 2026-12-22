import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Clock3, Download, Settings, ShieldCheck } from 'lucide-react';
import { downloadExport, isApiError } from '@solara/api-client';
import { hasPermissions, useApiClient, useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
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
  formatDateTime,
  formatTime,
  useToast,
  zoneAbbreviation,
  type TableColumn,
} from '@solara/ui';
import { exportQuery, useActivity, useVerifyChain, type ActivityFilters, type AuditEventItem } from './api';
import { CHANNEL_WORDS, MODULE_FILTERS, PERIOD_OPTIONS, RESULT_FILTERS, periodPhrase, periodRange, referenceHref, type PeriodKey } from './labels';
import { LocationAccessPanel } from './LocationAccessPanel';

const PAGE_SIZE = 25;

/** S18 Activity log (`/activity`), with UI-10 folded in and the location access log (BRD p14) as a second view. */
export default function ActivityLogPage() {
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const client = useApiClient();
  const toast = useToast();
  const canDeliverySettings = useCan('platform.communications.manage');
  const view = params.get('view') === 'location' ? 'location' : 'events';

  // URL-only filters (ref, correlationId, entity deep links) show every date unless a period is chosen.
  const urlOnly = !!(params.get('ref') || params.get('correlationId') || params.get('entityId'));
  const period = (params.get('period') as PeriodKey | null) ?? (params.get('from') || params.get('to') ? 'custom' : urlOnly ? 'all' : 'today');
  const range = period === 'custom' ? { from: params.get('from') ?? undefined, to: params.get('to') ?? undefined } : periodRange(period, timeZone);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const filters: ActivityFilters = {
    q: params.get('q') ?? undefined,
    module: params.get('module') ?? undefined,
    result: params.get('result') ?? undefined,
    ref: params.get('ref') ?? undefined,
    correlationId: params.get('correlationId') ?? undefined,
    entityType: params.get('entityType') ?? undefined,
    entityId: params.get('entityId') ?? undefined,
    ...range,
    page,
    pageSize: PAGE_SIZE,
  };
  const list = useActivity(filters);
  const verify = useVerifyChain();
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
  const can = (code: string) => hasPermissions(me, code as never);

  const columns: TableColumn<AuditEventItem>[] = [
    {
      id: 'time',
      header: `Time (${zoneAbbreviation(new Date(), timeZone)})`,
      cell: (row) => (singleDay ? formatTime(row.occurredAt, timeZone, { zone: false }) : formatDateTime(row.occurredAt, timeZone)),
      width: 130,
    },
    {
      id: 'actor',
      header: 'Actor',
      cell: (row) => (
        <div>
          <b>{row.actorDisplay}</b>
          {row.actorKind === 'company_user' && row.companyName ? <small className="block">{row.companyName}</small> : null}
        </div>
      ),
    },
    { id: 'action', header: 'Action', cell: (row) => row.actionLabel },
    {
      id: 'reference',
      header: 'Reference',
      cell: (row) => {
        const href = referenceHref(row, can);
        if (!row.reference) return href ? <Link to={href} onClick={(e) => e.stopPropagation()}>Open</Link> : '—';
        return href ? (
          <Link to={href} onClick={(e) => e.stopPropagation()}>
            {row.reference}
          </Link>
        ) : (
          row.reference
        );
      },
    },
    { id: 'result', header: 'Result', cell: (row) => <StatusPill domain="activityResult" value={row.result} /> },
  ];

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadExport(client, '/platform/audit-events/export', exportQuery(filters), 'activity-log.csv');
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The export failed. Try again.');
    } finally {
      setExporting(false);
    }
  };

  const runVerify = () => {
    verify.mutate(undefined, { onError: (error) => toast.error(isApiError(error) ? error.message : 'The check failed. Try again.') });
  };

  const hasFilters = !!(filters.q || filters.module || filters.result || filters.ref || filters.correlationId || period !== 'today');

  return (
    <Page>
      <PageHeading
        title="Activity log"
        description={`Administrative changes and redacted provider events${periodPhrase(range.from, range.to)}.`}
        actions={
          canDeliverySettings ? (
            <ButtonLink to="/communications" variant="primary" icon={Settings}>
              Delivery settings
            </ButtonLink>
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
      />

      {view === 'location' ? (
        <LocationAccessPanel timeZone={timeZone} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <SearchInput defaultValue={filters.q ?? ''} placeholder="Search actor or reference" onDebouncedChange={(q) => update({ q: q || undefined })} />
            <FilterSelect label="Module" value={filters.module ?? ''} onChange={(v) => update({ module: v || undefined })} options={[{ value: '', label: 'All modules' }, ...MODULE_FILTERS]} />
            <FilterSelect label="Outcome" value={filters.result ?? ''} onChange={(v) => update({ result: v || undefined })} options={[{ value: '', label: 'All outcomes' }, ...RESULT_FILTERS]} />
            <FilterSelect
              label="Period"
              value={period}
              onChange={(v) => update({ period: v === 'today' && !urlOnly ? undefined : v, from: undefined, to: undefined })}
              options={PERIOD_OPTIONS}
            />
            {period === 'custom' ? (
              <DateRangePicker label="Date" value={{ from: range.from ?? null, to: range.to ?? null }} onChange={(r) => update({ period: 'custom', from: r.from ?? undefined, to: r.to ?? undefined })} />
            ) : null}
          </div>

          {filters.ref || filters.correlationId ? (
            <Alert tone="b" actions={<Button variant="link" onClick={() => update({ ref: undefined, correlationId: undefined })}>Show all events</Button>}>
              {filters.ref ? `Showing events for reference ${filters.ref}.` : 'Showing events of one request (correlation ID).'}
            </Alert>
          ) : null}

          {verify.data ? (
            <Alert
              tone={verify.data.status === 'broken' ? 'r' : 'g'}
              icon={ShieldCheck}
              title={verify.data.status === 'broken' ? 'Tamper check failed' : 'Tamper check passed'}
              onDismiss={() => verify.reset()}
              actions={verify.data.firstBrokenEventId ? <Link to={`/activity/${verify.data.firstBrokenEventId}`}>Open first broken entry</Link> : undefined}
            >
              {verify.data.status === 'broken'
                ? `Entry ${verify.data.firstBrokenSeq} does not match the hash chain. Report this to the security owner.`
                : verify.data.status === 'empty'
                  ? 'The log has no entries yet.'
                  : `All ${verify.data.entries.toLocaleString('en-AU')} entries match the hash chain (checked ${formatDateTime(verify.data.checkedAt, timeZone, { zone: true })}).`}
            </Alert>
          ) : null}

          <Panel
            title="Event history"
            flush
            actions={
              <div className="action">
                <Button icon={ShieldCheck} onClick={runVerify} pending={verify.isPending}>
                  Verify integrity
                </Button>
                <Button icon={Download} onClick={() => void exportCsv()} pending={exporting} disabled={!list.data || list.data.total === 0}>
                  Export CSV
                </Button>
              </div>
            }
          >
            {list.isError ? (
              <ErrorState error={list.error} thing="activity" onRetry={() => void list.refetch()} retrying={list.isFetching} />
            ) : (
              <>
                <Table
                  caption="Event history"
                  columns={columns}
                  rows={list.data?.items ?? []}
                  getRowId={(row) => row.id}
                  getRowHref={(row) => `/activity/${row.id}`}
                  loading={list.isPending}
                  empty={
                    <EmptyState
                      title="No activity matches these filters."
                      actions={hasFilters ? <Button onClick={clearFilters}>Clear filters</Button> : undefined}
                    />
                  }
                />
                {list.data && list.data.total > 0 ? (
                  <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="events" />
                ) : null}
              </>
            )}
          </Panel>

          {list.data?.failedDeliveries.map((d) => (
            <Alert
              key={d.id}
              tone="y"
              icon={Clock3}
              title={`Delivery failed • ${d.reference}`}
              actions={<Link to={`/notifications?tab=messages&ref=${encodeURIComponent(d.reference)}`}>Open message</Link>}
            >
              {`Confirm the recipient channel before retrying the ${CHANNEL_WORDS[d.channel] ?? d.channel}. No signature link appears in this log.`}
            </Alert>
          ))}
          {list.data && list.data.failedDeliveriesTotal > list.data.failedDeliveries.length ? (
            <small>
              <Link to="/notifications?tab=messages&status=failed">{`+${list.data.failedDeliveriesTotal - list.data.failedDeliveries.length} more failed deliveries`}</Link>
            </small>
          ) : null}
        </>
      )}
    </Page>
  );
}
