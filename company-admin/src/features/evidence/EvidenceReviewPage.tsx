import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { AlertCircle, ArrowRight, ClipboardCheck, Clock3, Images, Minus } from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import {
  ButtonLink,
  DateRangePicker,
  EmptyState,
  ErrorState,
  FilterSelect,
  formatNumber,
  LinkTabs,
  NoResultsState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  Progress,
  SearchInput,
  StatusPill,
  Table,
  type TableColumn,
} from '@solara/ui';
import { useEvidenceReview, type EvidenceReviewRow, type EvidenceReviewTab } from './api';
import { JOB_TYPE_OPTIONS, REVIEW_TABS } from './labels';

const PAGE_SIZE = 25;
const TAB_IDS = REVIEW_TABS.map((t) => t.id);

function FlagsCell({ row }: { row: EvidenceReviewRow }) {
  const missing = Math.max(row.required - row.received, 0);
  const flagged = row.flagged + row.restricted + row.locationFlags + row.duplicateSerials;
  const pills = [];
  if (missing) pills.push(<Pill key="m" tone="r" icon={AlertCircle}>{`${missing} missing`}</Pill>);
  if (flagged) pills.push(<Pill key="f" tone="r" icon={AlertCircle}>{`${flagged} flagged`}</Pill>);
  if (row.pendingReview) pills.push(<Pill key="p" tone="y" icon={Clock3}>{`${row.pendingReview} pending`}</Pill>);
  if (!pills.length) {
    return (
      <Pill tone="n" icon={Minus}>
        None
      </Pill>
    );
  }
  return <span className="row flex-wrap gap-1">{pills}</span>;
}

/**
 * UI-CA-06 Evidence review (company-admin-2; BRD p9–p10, p12, p15): jobs whose field evidence needs office
 * checks, by tab, with the evidence progress and flags of each job. Filters, tab and page live in the URL.
 */
export default function EvidenceReviewPage() {
  const [params, setParams] = useSearchParams();
  const canSeeQueue = useCan(['evidence.review', 'evidence.return', 'jobs.approve'], { mode: 'any' });
  const tabParam = params.get('tab') as EvidenceReviewTab | null;
  const tab: EvidenceReviewTab = tabParam && TAB_IDS.includes(tabParam) ? tabParam : 'needs_review';
  const page = Number(params.get('page') ?? '1') || 1;
  const q = params.get('q') ?? '';
  const jobType = params.get('jobType') ?? '';
  const installerId = params.get('installerId') ?? '';
  const from = params.get('from');
  const to = params.get('to');
  const query = useMemo(
    () => ({ tab, page, pageSize: PAGE_SIZE, q: q || undefined, jobType: jobType || undefined, installerId: installerId || undefined, installedFrom: from ?? undefined, installedTo: to ?? undefined }),
    [tab, page, q, jobType, installerId, from, to],
  );
  const list = useEvidenceReview(query);
  const data = list.data;

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };
  const tabHref = (id: EvidenceReviewTab) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (id === 'needs_review') next.delete('tab');
    else next.set('tab', id);
    const s = next.toString();
    return `/evidence${s ? `?${s}` : ''}`;
  };
  const rowHref = (r: EvidenceReviewRow) => (tab === 'flagged' ? `/jobs/${r.jobId}/photos?status=flagged` : `/jobs/${r.jobId}/requirements`);

  const columns: TableColumn<EvidenceReviewRow>[] = [
    {
      id: 'job',
      header: 'Job / reference',
      cell: (r) => (
        <span className="stack gap-0">
          <span className="num">{r.jobNumber}</span>
          {r.reference ? <span className="text-caption text-muted">{r.reference}</span> : null}
        </span>
      ),
    },
    {
      id: 'customer',
      header: 'Customer & site',
      cell: (r) => (
        <span className="stack gap-0">
          <span>{r.customerName ?? '—'}</span>
          {r.siteAddress ? <span className="text-caption text-muted">{r.siteAddress}</span> : null}
        </span>
      ),
    },
    { id: 'type', header: 'Type', cell: (r) => r.jobType },
    { id: 'capacity', header: 'PV capacity', align: 'right', cell: (r) => (r.pvCapacityKw === null ? 'Not entered' : `${formatNumber(r.pvCapacityKw, { maximumFractionDigits: 2 })} kW`) },
    {
      id: 'stcs',
      header: 'Est. STCs',
      align: 'right',
      cell: (r) =>
        r.estimatedStcs === null ? (
          <Pill tone="n" icon={Minus}>
            Unavailable
          </Pill>
        ) : (
          formatNumber(r.estimatedStcs)
        ),
    },
    {
      id: 'evidence',
      header: 'Evidence',
      cell: (r) => (
        <span className="stack gap-1">
          <span>{`${r.accepted} of ${r.required}`}</span>
          <span style={{ width: 80 }}>
            <Progress label={`Evidence accepted for ${r.jobNumber}`} value={r.accepted} max={Math.max(r.required, 1)} valueText={`${r.accepted} of ${r.required} accepted`} />
          </span>
        </span>
      ),
    },
    { id: 'flags', header: 'Flags', cell: (r) => <FlagsCell row={r} /> },
    { id: 'status', header: 'Status', cell: (r) => <StatusPill domain="job" value={r.status} /> },
    {
      id: 'action',
      header: 'Action',
      hideHeader: true,
      align: 'right',
      cell: (r) => (
        <ButtonLink to={rowHref(r)} variant="link" iconAfter={ArrowRight} aria-label={`View evidence for ${r.jobNumber}`}>
          View
        </ButtonLink>
      ),
    },
  ];

  const hasFilters = Boolean(q || jobType || installerId || from || to);
  const tabDef = REVIEW_TABS.find((t) => t.id === tab)!;

  return (
    <Page>
      <PageHeading
        title="Evidence review"
        description="Open an installation to review its photos, serials and location records."
        actions={
          canSeeQueue ? (
            <ButtonLink to="/review-queue" icon={ClipboardCheck}>
              Review queue
            </ButtonLink>
          ) : null
        }
      />
      <LinkTabs label="Evidence review tabs" className="mb-4" items={REVIEW_TABS.map((t) => ({ to: tabHref(t.id), label: t.label, count: data?.counts[t.id], active: tab === t.id }))} />
      <Panel flush>
        <div className="row flex-wrap gap-2.5 p-4">
          <SearchInput
            label="Search jobs"
            placeholder="Job ID, reference, customer or site"
            defaultValue={q}
            maxLength={100}
            onDebouncedChange={(v) => update({ q: v.trim() || null })}
            className="min-w-[260px] flex-1"
          />
          <FilterSelect label="Job type" value={jobType} onChange={(v) => update({ jobType: v || null })} options={JOB_TYPE_OPTIONS} />
          <FilterSelect label="Installer" value={installerId} onChange={(v) => update({ installerId: v || null })} options={[{ value: '', label: 'All installers' }, ...(data?.installers ?? [])]} />
          <DateRangePicker label="Installation date" placeholder="Any date" value={{ from: from ?? null, to: to ?? null }} onChange={(r) => update({ from: r.from, to: r.to })} />
        </div>
        <Table
          caption="Jobs with field evidence"
          columns={columns}
          rows={data?.items ?? []}
          getRowId={(r) => r.jobId}
          getRowHref={(r) => rowHref(r)}
          loading={list.isPending}
          error={list.isError ? <ErrorState error={list.error} thing="evidence review" onRetry={() => void list.refetch()} retrying={list.isFetching} /> : undefined}
          empty={hasFilters ? <NoResultsState onClear={() => setParams(tab === 'needs_review' ? new URLSearchParams() : new URLSearchParams({ tab }), { replace: true })} /> : <EmptyState icon={Images} title={tabDef.empty} compact />}
        />
        {data ? (
          <div className="p-4">
            <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} noun="jobs" onPageChange={(p) => update({ page: String(p) })} />
          </div>
        ) : null}
      </Panel>
    </Page>
  );
}
