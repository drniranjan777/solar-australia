import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { BriefcaseBusiness, CalendarDays, Download, HardHat, SlidersHorizontal, X } from 'lucide-react';
import { downloadExport, isApiError } from '@solara/api-client';
import { useApiClient, useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  FilterSelect,
  formatAud,
  formatDate,
  formatNumber,
  LinkTabs,
  NoResultsState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  parseSort,
  Pill,
  SearchInput,
  serializeSort,
  StatusPill,
  Table,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useJobCounts, useJobFilterOptions, useJobs, useSelectionSummary, type JobListItem, type JobTab } from './api';
import { useHistoryText, withHistoryText } from '../../lib/historyText';
import { rememberJobsListSearch } from '../../lib/listReturn';
import { activeFilterCount, filtersFromSearch, filtersToQuery, JOB_TABS, JOB_TYPE_LABELS, STEP_LABELS, stepPath, systemSizes } from './labels';

/** Installation-date presets of the C02 "Date range" chip, as from/to in the company's time zone. */
function datePresets(timeZone: string | null | undefined): Array<{ value: string; label: string; from?: string; to?: string }> {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: timeZone ?? 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const shift = (days: number) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  return [
    { value: '', label: 'Any installation date' },
    { value: 'next7', label: 'Next 7 days', from: today, to: shift(7) },
    { value: 'next30', label: 'Next 30 days', from: today, to: shift(30) },
    { value: 'last30', label: 'Last 30 days', from: shift(-30), to: today },
    { value: 'custom', label: 'Custom range…' },
  ];
}

const PAGE_SIZE = 20;

/** C02 STC jobs (`/jobs`, UI-CA-02): tabs with counts, search, filters (C33), selection summary and CSV export. */
export default function JobsListPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  // The search text stays in history state, never in the address bar (§0.7, BRD p14).
  const [q, setQ] = useHistoryText();
  const me = useMe();
  const tz = me.timezone;
  const client = useApiClient();
  const toast = useToast();
  const canCreate = useCan('jobs.create');
  const canExport = useCan(['jobs.read', 'reports.download']);
  const canSeeFees = useCan('billing.read');
  useEffect(() => rememberJobsListSearch(location.search), [location.search]);
  const tab = (JOB_TABS.find((t) => t.id === params.get('tab'))?.id ?? 'all') as JobTab;
  const page = Number(params.get('page') ?? '1') || 1;
  const filters = useMemo(() => ({ ...filtersFromSearch(params), ...(q ? { q } : {}) }), [params, q]);
  const filterQuery = useMemo(() => filtersToQuery(filters), [filters]);
  const listQuery = useMemo(() => ({ ...filterQuery, tab, page, pageSize: PAGE_SIZE, sort: params.get('sort') ?? undefined }), [filterQuery, tab, page, params]);
  const jobs = useJobs(listQuery);
  const counts = useJobCounts(filterQuery);
  const options = useJobFilterOptions();
  const [selected, setSelected] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const summary = useSelectionSummary(selected, selected.length > 0);

  // A new tab, page or filter set starts with an empty selection.
  const listKey = JSON.stringify(listQuery);
  useEffect(() => setSelected([]), [listKey]);

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true, state: location.state });
  };

  // Tab links keep the search text (history state) when switching tabs.
  const keepSearchOnTabClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!q || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as HTMLElement).closest('a');
    const anchors = Array.from(event.currentTarget.querySelectorAll('a'));
    const index = anchor ? anchors.indexOf(anchor) : -1;
    const tabItem = visibleTabs[index];
    if (!tabItem) return;
    event.preventDefault();
    event.stopPropagation();
    void navigate(tabHref(tabItem.id), { state: withHistoryText(q) });
  };

  const tabHref = (id: JobTab) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (id === 'all') next.delete('tab');
    else next.set('tab', id);
    const s = next.toString();
    return `/jobs${s ? `?${s}` : ''}`;
  };

  const exportCsv = async (ids?: string[]) => {
    setExporting(true);
    try {
      await downloadExport(client, '/jobs/export', ids ? { ids } : { ...filterQuery, tab, sort: params.get('sort') ?? undefined }, 'stc-jobs.csv');
      toast.success(ids ? `Exported ${ids.length} selected ${ids.length === 1 ? 'job' : 'jobs'}.` : 'Jobs exported.');
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'The export couldn’t be created. Try again.');
    } finally {
      setExporting(false);
    }
  };

  const filterCount = activeFilterCount(filters);
  const filtersHref = `/jobs/filters${params.toString() ? `?${params.toString()}` : ''}`;
  const isDrafts = tab === 'drafts';
  const visibleTabs = JOB_TABS;
  const presets = datePresets(tz);
  const datePreset = filters.from || filters.to ? (presets.find((p) => p.from === filters.from && p.to === filters.to)?.value ?? 'custom') : '';
  const installers = options.data?.installers ?? [];
  const installerValue = filters.installerIds?.length === 1 ? filters.installerIds[0]! : filters.installerIds?.length ? '__many' : '';

  const columns: TableColumn<JobListItem>[] = [
    {
      id: 'jobNumber',
      header: 'Job / reference',
      sortable: true,
      cell: (row) => (
        <div className="stack gap-0.5">
          <span className="num font-semibold">{row.jobNumber}</span>
          <span className="text-caption text-muted">{[row.reference, row.name].filter(Boolean).join(' • ') || JOB_TYPE_LABELS[row.jobType]}</span>
        </div>
      ),
    },
    {
      id: 'customer',
      header: 'Customer & site',
      cell: (row) => (
        <div className="stack gap-0.5">
          <span>{row.customer?.displayName ?? 'No customer yet'}</span>
          <span className="text-caption text-muted">{row.site?.shortAddress ?? 'No site yet'}</span>
        </div>
      ),
    },
    {
      id: 'installationDate',
      header: 'Installation',
      sortable: true,
      cell: (row) => formatDate(row.installationDate, { fallback: 'Not set' }),
    },
    {
      id: 'system',
      header: 'System',
      cell: (row) => {
        const size = systemSizes(row.system);
        return size.length ? [row.jobType, ...size].join(' • ') : <span className="text-muted">No equipment</span>;
      },
    },
  ];
  if (isDrafts) {
    columns.push({
      id: 'progress',
      header: 'Progress',
      cell: (row) => (
        <div className="stack gap-0.5">
          <span>Step: {STEP_LABELS[row.wizardStep ?? 'customer']}</span>
          {row.missingCount ? (
            <Link to={`/jobs/${row.id}/edit/validation`} className="link text-caption" onClick={(e) => e.stopPropagation()}>
              {row.missingCount} required {row.missingCount === 1 ? 'item' : 'items'}
            </Link>
          ) : (
            <span className="text-caption text-muted">Ready to assign</span>
          )}
        </div>
      ),
    });
  } else {
    columns.push(
      {
        id: 'estimatedStcs',
        header: 'Est. STCs',
        sortable: true,
        align: 'right',
        firstSortDirection: 'desc',
        cell: (row) =>
          row.estimate.status === 'current' && row.estimate.totalStcs !== null ? (
            <span className="num">{formatNumber(row.estimate.totalStcs)}</span>
          ) : (
            <span className="text-muted">{row.estimate.status === 'invalidated' ? 'Recalculate' : 'Not calculated'}</span>
          ),
      },
      { id: 'installer', header: 'Installer', cell: (row) => row.leadInstaller?.name ?? <span className="text-muted">Not assigned</span> },
    );
  }
  columns.push({
    id: 'status',
    header: 'Status',
    cell: (row) => (
      <div className="stack items-start gap-1">
        <StatusPill domain="job" value={row.status} />
        {row.externalStatus ? (
          <Pill tone="n" title={`External status updated ${formatDate(row.externalStatus.updatedAt, { timeZone: tz })}`}>
            {row.externalStatus.label}
          </Pill>
        ) : null}
      </div>
    ),
  });

  const hasFilters = filterCount > 0 || Boolean(filters.q);
  const total = jobs.data?.total ?? 0;

  return (
    <Page>
      <PageHeading
        title="STC jobs"
        description="View installations, check evidence status and prepare export packs."
        actions={
          <>
            {canExport ? (
              <Button icon={Download} onClick={() => void exportCsv()} pending={exporting && selected.length === 0} pendingLabel="Exporting…" disabled={total === 0}>
                Export CSV
              </Button>
            ) : null}
            {canCreate ? (
              <ButtonLink to="/jobs/new" variant="primary" icon={BriefcaseBusiness}>
                New job
              </ButtonLink>
            ) : null}
          </>
        }
      />
      <div onClickCapture={keepSearchOnTabClick}>
        <LinkTabs
          label="Job status"
          className="mb-3"
          items={visibleTabs.map((t) => ({ to: tabHref(t.id), label: t.label, count: counts.data?.[t.countKey], active: t.id === tab }))}
        />
      </div>
      <Panel flush>
        <div className="row flex-wrap gap-2.5 p-4">
          <SearchInput
            label="Search jobs"
            placeholder="Job ID, reference, customer or site"
            defaultValue={q}
            maxLength={100}
            onDebouncedChange={(v) => setQ(v)}
            className="min-w-[280px] flex-1"
          />
          <FilterSelect
            label="Job type"
            value={filters.jobType ?? ''}
            onChange={(v) => update({ jobType: v || null })}
            options={[{ value: '', label: 'All job types' }, ...Object.entries(JOB_TYPE_LABELS).map(([value, label]) => ({ value, label }))]}
          />
          <FilterSelect
            label={filters.installerIds && filters.installerIds.length > 1 ? `Installers: ${filters.installerIds.length}` : 'Installer'}
            icon={HardHat}
            value={installerValue}
            onChange={(v) => {
              if (v === '__many') return;
              const next = new URLSearchParams(params);
              next.delete('installerIds');
              next.delete('page');
              if (v) next.append('installerIds', v);
              setParams(next, { replace: true, state: location.state });
            }}
            options={[
              { value: '', label: 'All installers' },
              ...installers.map((m) => ({ value: m.memberId, label: m.name })),
              ...(installerValue === '__many' ? [{ value: '__many', label: `${filters.installerIds!.length} installers (edit in All filters)` }] : []),
            ]}
          />
          <FilterSelect
            label="Date range"
            icon={CalendarDays}
            value={datePreset}
            onChange={(v) => {
              if (v === 'custom') {
                void navigate(filtersHref, { state: withHistoryText(q) });
                return;
              }
              const preset = presets.find((p) => p.value === v);
              update({ from: preset?.from ?? null, to: preset?.to ?? null });
            }}
            options={presets}
          />
          <ButtonLink to={filtersHref} state={withHistoryText(q)} icon={SlidersHorizontal}>
            {filterCount ? `All filters (${filterCount})` : 'All filters'}
          </ButtonLink>
          {filterCount ? (
            <Button
              variant="link"
              icon={X}
              onClick={() => {
                const next = new URLSearchParams();
                if (params.get('tab')) next.set('tab', params.get('tab')!);
                setParams(next, { replace: true, state: location.state });
              }}
            >
              Clear filters
            </Button>
          ) : null}
        </div>
        {selected.length === 0 && !isDrafts ? (
          <p className="border-y border-border px-4 py-2 text-caption text-muted" aria-live="polite">
            Select jobs to total their STCs{canSeeFees ? ' and estimated fees' : ''}.
          </p>
        ) : null}
        {selected.length > 0 ? (
          <div className="between flex-wrap gap-3 border-y border-border bg-soft-green px-4 py-3" role="region" aria-label="Selected jobs" aria-live="polite">
            <div className="row flex-wrap gap-4">
              <strong>
                {selected.length} {selected.length === 1 ? 'job' : 'jobs'} selected
              </strong>
              {summary.data ? (
                <>
                  <span>
                    {formatNumber(summary.data.stcs)} STCs
                    {summary.data.unavailableCount ? ` (${summary.data.unavailableCount} without a current estimate)` : ''}
                  </span>
                  {canSeeFees ? (
                    <span title="Excludes GST.">{summary.data.feeAvailable && summary.data.feeCents !== null && summary.data.feeCents !== undefined ? `Estimated fee ${formatAud(summary.data.feeCents)}` : 'Estimated fee unavailable'}</span>
                  ) : null}
                </>
              ) : summary.isError ? (
                <span>Totals couldn’t be loaded.</span>
              ) : (
                <span>Calculating totals…</span>
              )}
            </div>
            <div className="row gap-2">
              {canExport ? (
                <Button icon={Download} onClick={() => void exportCsv(selected)} pending={exporting} pendingLabel="Exporting…">
                  Export selected
                </Button>
              ) : null}
              <Button variant="link" onClick={() => setSelected([])}>
                Clear selection
              </Button>
            </div>
          </div>
        ) : null}
        {options.isError ? (
          <Alert tone="y" className="mx-4 mb-3">
            Filter options couldn’t be loaded. The list still works.
          </Alert>
        ) : null}
        <Table
          caption="STC jobs"
          columns={columns}
          rows={jobs.data?.items ?? []}
          getRowId={(row) => row.id}
          getRowHref={(row) => (row.status === 'draft' ? stepPath(row.id, row.wizardStep ?? 'customer') : `/jobs/${row.id}`)}
          loading={jobs.isPending}
          sort={parseSort(params.get('sort'))}
          onSortChange={(s) => update({ sort: serializeSort(s) })}
          selection={
            isDrafts
              ? undefined
              : {
                  selectedIds: selected,
                  onChange: setSelected,
                  rowLabel: (id) => `Select ${jobs.data?.items.find((j) => j.id === id)?.jobNumber ?? 'job'}`,
                  isSelectable: (id) => jobs.data?.items.find((j) => j.id === id)?.selectable ?? false,
                }
          }
          error={jobs.isError ? <ErrorState error={jobs.error} thing="jobs" onRetry={() => void jobs.refetch()} retrying={jobs.isFetching} /> : undefined}
          empty={
            hasFilters ? (
              <NoResultsState
                onClear={() => {
                  const next = new URLSearchParams();
                  if (params.get('tab')) next.set('tab', params.get('tab')!);
                  setParams(next, { replace: true, state: null });
                }}
              />
            ) : (
              <EmptyState
                icon={BriefcaseBusiness}
                title={(counts.data?.all ?? 0) + (counts.data?.drafts ?? 0) === 0 ? 'No jobs yet' : 'No jobs in this tab.'}
                description={canCreate ? 'Start a job to add the customer, site and equipment.' : 'Jobs you can see will appear here.'}
                actions={
                  canCreate ? (
                    <ButtonLink to="/jobs/new" variant="primary" icon={BriefcaseBusiness}>
                      New job
                    </ButtonLink>
                  ) : null
                }
              />
            )
          }
        />
        {jobs.data ? (
          <div className="p-4">
            <Pagination page={page} pageSize={PAGE_SIZE} total={jobs.data.total} noun="jobs" hideWhenSinglePage onPageChange={(p) => update({ page: String(p) })} />
          </div>
        ) : null}
      </Panel>
    </Page>
  );
}
