import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  AlertCircle,
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  CircleCheck,
  ClipboardList,
  Clock3,
  FileText,
  ListFilter,
  MapPin,
  Plus,
  ScanBarcode,
  Signature,
  TicketCheck,
} from 'lucide-react';
import { useAuth, useCan } from '@solara/api-client/react';
import {
  AreaChart,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  Item,
  Kpi,
  Mark,
  Page,
  PageHeading,
  Panel,
  Pill,
  StatusPill,
  Table,
  formatDate,
  formatLongDate,
  formatNumber,
  type IconComponent,
  type TableColumn,
} from '@solara/ui';
import { useJobs, type JobListItem } from '../jobs/api';
import { activeFilterCount, filtersFromSearch, systemSizes } from '../jobs/labels';
import { CATEGORY_TEXT, useAttention, useDashboardSummary, useJobsCreated, type AttentionItem, type AttentionType, type DashboardSummary } from './api';
import { chartSummary, companyTimeZone, DASHBOARD_PRESETS, rangeFromParams, rangeLabel, type IsoRange } from './range';
import { RangeControl } from './RangeControl';

const ATTENTION_ICONS: Record<AttentionType, IconComponent> = {
  missing_unit: ScanBarcode,
  location: MapPin,
  document: FileText,
  signature_expired: Signature,
  overdue_task: Clock3,
};

const plural = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;

/** KPI small lines (company-admin-1 C01 data rules). */
export function kpiCaptions(s: DashboardSummary) {
  const top = s.actionNeeded.topCategory;
  return {
    inProgress: `Across ${plural(s.inProgress.fieldTeams, 'field team', 'field teams')}`,
    review: s.readyForReview.awaitingSignatures > 0 ? `${formatNumber(s.readyForReview.awaitingSignatures)} awaiting signatures` : 'No signatures outstanding',
    action: top ? plural(top.count, CATEGORY_TEXT[top.kind][0], CATEGORY_TEXT[top.kind][1]) : 'No open blockers',
  };
}


function withRange(path: string, range: IsoRange, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ ...extra, from: range.from, to: range.to });
  return `${path}?${q.toString()}`;
}

/** C01 Installation dashboard (company-admin-1; UI-CA-01 build decision): KPIs, jobs created, needs attention, recent installations. */
export default function DashboardPage() {
  const { me } = useAuth();
  const timeZone = companyTimeZone(me);
  const [params, setParams] = useSearchParams();
  const canCreate = useCan('jobs.create');
  const canReview = useCan(['evidence.review', 'evidence.return', 'jobs.approve'], { mode: 'any' });
  const canJobs = useCan('jobs.read');
  const { today, ...range } = rangeFromParams(params, timeZone);
  const filters = useMemo(() => {
    const f = filtersFromSearch(params);
    delete f.from;
    delete f.to;
    delete f.status;
    return f;
  }, [params]);
  const filterCount = activeFilterCount(filters);
  const query = useMemo(() => ({ ...filters, from: range.from, to: range.to }), [filters, range.from, range.to]);

  const summary = useDashboardSummary(query);
  const created = useJobsCreated(query);
  const attention = useAttention(4);
  const recent = useJobs(
    useMemo(
      () => ({
        ...query,
        tab: 'all',
        sort: 'installationDate:desc',
        page: 1,
        pageSize: 5,
      }),
      [query],
    ),
  );

  const setRange = (r: IsoRange) => {
    const next = new URLSearchParams(params);
    next.set('from', r.from);
    next.set('to', r.to);
    setParams(next, { replace: true });
  };
  const clearFilters = () =>
    setParams(new URLSearchParams({ from: range.from, to: range.to }), {
      replace: true,
    });
  const filterHref = (() => {
    const q = new URLSearchParams(params);
    q.set('returnTo', 'dashboard');
    return `/jobs/filters?${q.toString()}`;
  })();

  const s = summary.data;
  const captions = s ? kpiCaptions(s) : null;
  const place = s ? `${s.place.city}${s.place.state ? `, ${s.place.state}` : ''}` : null;
  const noJobsAtAll = s ? s.visibleJobs === 0 : false;

  const columns: TableColumn<JobListItem>[] = [
    {
      id: 'job',
      header: 'Job / reference',
      cell: (j) => (
        <span className="stack gap-0">
          <Link to={`/jobs/${j.id}`} className="num font-bold">
            {j.jobNumber}
          </Link>
          {j.reference ? <span className="text-caption text-muted">{j.reference}</span> : null}
        </span>
      ),
    },
    {
      id: 'customer',
      header: 'Customer & site',
      cell: (j) => (
        <span className="stack gap-0">
          <span>{j.customer?.displayName ?? '—'}</span>
          {j.site?.shortAddress ? <span className="text-caption text-muted">{j.site.shortAddress}</span> : null}
        </span>
      ),
    },
    {
      id: 'installation',
      header: 'Installation',
      cell: (j) => formatDate(j.installationDate),
    },
    {
      id: 'system',
      header: 'System',
      cell: (j) => [j.jobType, ...systemSizes({ ...j.system, batteryUsableKwh: null, batteryModuleCount: 0 })].join(' • '),
    },
    {
      id: 'stcs',
      header: 'Est. STCs',
      align: 'right',
      cell: (j) =>
        j.estimate.status === 'current' && j.estimate.totalStcs !== null ? (
          <span className="num">{formatNumber(j.estimate.totalStcs)}</span>
        ) : (
          <span title="Estimate unavailable">—</span>
        ),
    },
    {
      id: 'installer',
      header: 'Installer',
      cell: (j) => j.leadInstaller?.name ?? <span className="text-muted">Unassigned</span>,
    },
    {
      id: 'status',
      header: 'Status',
      cell: (j) => <StatusPill domain="job" value={j.status} />,
    },
  ];

  return (
    <Page>
      <PageHeading
        title="Installation dashboard"
        description={`${formatLongDate(today, { weekday: true })}${place ? ` • ${place}` : ''}`}
        actions={
          <>
            {canJobs ? (
              <ButtonLink to={filterHref} icon={ListFilter}>
                {filterCount ? `Filter • ${filterCount}` : 'Filter'}
              </ButtonLink>
            ) : null}
            {canCreate ? (
              <ButtonLink to="/jobs/new" variant="primary" icon={Plus}>
                New job
              </ButtonLink>
            ) : null}
          </>
        }
      />
      <div className="row flex-wrap items-start justify-between gap-3 mb-4">
        <RangeControl range={range} today={today} presets={DASHBOARD_PRESETS} onChange={setRange} maxDays={s?.range.maxDays ?? 366} />
        {filterCount ? (
          <p className="row gap-2 text-caption" role="status">
            <span>Filtered: {plural(filterCount, 'filter', 'filters')} applied</span>
            <Button variant="link" inline onClick={clearFilters}>
              Clear filters
            </Button>
          </p>
        ) : null}
      </div>

      {summary.isError ? (
        <ErrorState error={summary.error} thing="the dashboard figures" onRetry={() => void summary.refetch()} retrying={summary.isFetching} className="mb-4" />
      ) : null}
      <div className="grid gap-5 mb-5 sm:grid-cols-2 xl:grid-cols-4">
        <Link to={withRange('/jobs', range, { tab: 'in_progress' })} className="block">
          <Kpi
            label="Jobs in progress"
            icon={BriefcaseBusiness}
            tone="b"
            loading={summary.isPending}
            value={formatNumber(s?.inProgress.count ?? 0)}
            caption={captions?.inProgress}
          />
        </Link>
        <Link to={withRange('/jobs', range, { tab: 'review' })} className="block">
          <Kpi label="Ready for review" icon={ClipboardList} tone="y" loading={summary.isPending} value={formatNumber(s?.readyForReview.count ?? 0)} caption={captions?.review} />
        </Link>
        <Link to={withRange('/jobs', range, { actionNeeded: 'true' })} className="block">
          <Kpi label="Action needed" icon={AlertCircle} tone="r" loading={summary.isPending} value={formatNumber(s?.actionNeeded.count ?? 0)} caption={captions?.action} />
        </Link>
        <div>
        <Link to={withRange('/jobs', range, { sort: 'estimatedStcs:desc' })} className="block" aria-describedby="dashboard-stc-note">
          <Kpi
            label="Estimated STCs"
            icon={TicketCheck}
            tone="g"
            loading={summary.isPending}
            value={formatNumber(s?.estimatedStcs.total ?? 0)}
            caption={
              s ? (
                <>
                  PV and battery combined
                  {s.estimatedStcs.unavailableJobs > 0 ? <b> • {formatNumber(s.estimatedStcs.unavailableJobs)} unavailable</b> : null}
                </>
              ) : null
            }
          />
        </Link>
        {/* BRD p11: visible (not a hover-only title) so keyboard and touch users get it too. */}
        <small id="dashboard-stc-note" className="block mt-1 text-caption text-muted">
          Indicative estimate only. Not a certificate entitlement.
        </small>
        </div>
      </div>

      <div className="grid gap-5 mb-5 xl:grid-cols-[1.52fr_1fr]">
        <Panel>
          <div className="between mb-1">
            <h2>Jobs created</h2>
            <Pill tone="n" icon={CalendarDays}>
              {rangeLabel(range, false)}
            </Pill>
          </div>
          <p className="text-muted mb-3">Daily jobs across all crews</p>
          {created.isError ? (
            <ErrorState error={created.error} thing="jobs created" onRetry={() => void created.refetch()} retrying={created.isFetching} />
          ) : noJobsAtAll ? (
            <EmptyState
              icon={BriefcaseBusiness}
              title="No jobs yet"
              description="Create your first job to see activity here."
              actions={
                canCreate ? (
                  <ButtonLink to="/jobs/new" variant="primary" icon={Plus}>
                    New job
                  </ButtonLink>
                ) : null
              }
              compact
            />
          ) : created.data ? (
            <AreaChart
              data={created.data.points}
              xKey="date"
              series={[{ key: 'count', label: 'Jobs created' }]}
              summary={chartSummary(range, created.data.peak)}
              categoryLabel="Date"
              formatCategory={(d) => formatDate(String(d), { year: false })}
              formatValue={(v) => formatNumber(v)}
              markLast
              height={240}
            />
          ) : (
            <div className="skeleton" style={{ height: 240 }} aria-busy="true">
              <span className="visually-hidden">Loading</span>
            </div>
          )}
        </Panel>

        <Panel>
          <div className="between mb-3">
            <h2>Needs attention</h2>
            {canReview ? (
              <ButtonLink to="/review-queue" variant="link" inline>
                Review all
              </ButtonLink>
            ) : null}
          </div>
          {attention.isError ? (
            <ErrorState error={attention.error} thing="items that need attention" onRetry={() => void attention.refetch()} retrying={attention.isFetching} />
          ) : attention.isPending ? (
            <div className="skeleton" style={{ height: 200 }} aria-busy="true">
              <span className="visually-hidden">Loading</span>
            </div>
          ) : attention.data.items.length === 0 ? (
            <EmptyState icon={CircleCheck} tone="g" title="Nothing needs attention" description="New blockers appear here as soon as they're raised." compact />
          ) : (
            <div role="list" aria-label="Needs attention">
              {attention.data.items.map((a: AttentionItem) => (
                <div role="listitem" key={a.key}>
                  <Item
                    to={a.targetRoute}
                    leading={<Mark icon={ATTENTION_ICONS[a.type]} tone={a.severity} />}
                    title={a.title}
                    description={a.detail}
                    trailing={
                      <Pill tone={a.pill.tone} icon={a.pill.tone === 'y' ? Clock3 : AlertCircle}>
                        {a.pill.label}
                      </Pill>
                    }
                  />
                </div>
              ))}
              {attention.data.total > attention.data.items.length ? (
                <p className="text-caption text-muted mt-2">{`Showing ${attention.data.items.length} of ${formatNumber(attention.data.total)}`}</p>
              ) : null}
            </div>
          )}
        </Panel>
      </div>

      <Panel flush>
        <div className="between p-4">
          <h2>Recent installations</h2>
          {canJobs ? (
            <ButtonLink to={withRange('/jobs', range)} variant="link" inline iconAfter={ArrowUpRight}>
              All jobs
            </ButtonLink>
          ) : null}
        </div>
        {canJobs ? (
          <Table
            caption="Recent installations"
            columns={columns}
            rows={recent.data?.items ?? []}
            getRowId={(j) => j.id}
            getRowHref={(j) => `/jobs/${j.id}`}
            loading={recent.isPending}
            error={recent.isError ? <ErrorState error={recent.error} thing="recent installations" onRetry={() => void recent.refetch()} retrying={recent.isFetching} /> : undefined}
            empty={<EmptyState title="No installations in this date range." actions={<span className="text-caption">Change dates with the period selector above.</span>} compact />}
          />
        ) : (
          <p className="p-4 text-muted">You don't have access to the job list.</p>
        )}
      </Panel>
    </Page>
  );
}
