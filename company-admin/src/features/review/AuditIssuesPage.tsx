import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { AlertTriangle, ArrowRight, ClipboardCheck, Flag } from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import {
  ButtonLink,
  DateRangePicker,
  EmptyState,
  ErrorState,
  FilterSelect,
  LinkTabs,
  NoResultsState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  SearchInput,
  StatusPill,
  Table,
  type TableColumn,
} from '@solara/ui';
import { useHistoryText } from '../../lib/historyText';
import { useIssuesPage, type IssueSummary, type IssueTab } from './api';
import { ISSUE_TABS } from './labels';

const PAGE_SIZE = 25;
const TAB_IDS = ISSUE_TABS.map((t) => t.id);

const issueHref = (i: IssueSummary) => (i.displayStatus === 'resubmitted' ? `/jobs/${i.jobId}/audit/${i.issueId}/review` : `/jobs/${i.jobId}/audit/${i.issueId}`);

/**
 * UI-CA-09 Audit issues (company-admin-1; BRD p9–p10): corrections and compliance holds across the jobs
 * in scope, by tab with counts. Search text is kept in history state; tab, due dates and page in the URL.
 */
export default function AuditIssuesPage() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useHistoryText();
  const tabParam = params.get('tab') as IssueTab | null;
  const tab: IssueTab = tabParam && TAB_IDS.includes(tabParam) ? tabParam : 'open';
  const page = Number(params.get('page') ?? '1') || 1;
  const from = params.get('from');
  const to = params.get('to');
  const reasonCode = params.get('reasonCode') ?? '';
  const assigneeId = params.get('assigneeId') ?? '';
  const canSeeQueue = useCan(['evidence.review', 'evidence.return', 'jobs.approve'], { mode: 'any' });
  const query = useMemo(
    () => ({ tab, q: q || undefined, reasonCode: reasonCode || undefined, assigneeId: assigneeId || undefined, dueFrom: from ?? undefined, dueTo: to ?? undefined, page, pageSize: PAGE_SIZE }),
    [tab, q, reasonCode, assigneeId, from, to, page],
  );
  const list = useIssuesPage(query);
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
  const tabHref = (id: IssueTab) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (id === 'open') next.delete('tab');
    else next.set('tab', id);
    const s = next.toString();
    return `/audit-issues${s ? `?${s}` : ''}`;
  };

  const columns: TableColumn<IssueSummary>[] = [
    {
      id: 'issue',
      header: 'Issue',
      cell: (i) => (
        <span className="stack gap-0">
          <span className="num">{i.issueNumber}</span>
          <span className="text-caption text-muted">{i.kind === 'hold' ? 'Compliance hold' : 'Correction'}</span>
        </span>
      ),
    },
    {
      id: 'job',
      header: 'Job ID',
      cell: (i) => (
        <span className="stack gap-0">
          <span className="num">{i.jobNumber}</span>
          {i.suburb ? <span className="text-caption text-muted">{i.suburb}</span> : null}
        </span>
      ),
    },
    {
      id: 'item',
      header: 'Item',
      cell: (i) => (
        <span className="stack gap-0">
          <span>{i.targetLabel ?? i.taskLabel ?? '—'}</span>
          <span className="text-caption text-muted">{i.reasonLabel}</span>
        </span>
      ),
    },
    { id: 'assignee', header: 'Assignee', cell: (i) => i.assignee?.name ?? '—' },
    {
      id: 'due',
      header: 'Due',
      cell: (i) =>
        i.overdue ? (
          <Pill tone="r" icon={AlertTriangle}>
            {`Overdue • ${i.dueLocal ?? ''}`}
          </Pill>
        ) : (
          (i.dueLocal ?? '—')
        ),
    },
    { id: 'status', header: 'Status', cell: (i) => <StatusPill domain="issue" value={i.displayStatus} /> },
    {
      id: 'action',
      header: 'Action',
      hideHeader: true,
      align: 'right',
      cell: (i) => (
        <ButtonLink to={issueHref(i)} variant="secondary" iconAfter={ArrowRight} aria-label={`View ${i.issueNumber}`}>
          View
        </ButtonLink>
      ),
    },
  ];

  const hasFilters = Boolean(q || reasonCode || assigneeId || from || to);
  const tabDef = ISSUE_TABS.find((t) => t.id === tab)!;
  return (
    <Page>
      <PageHeading
        title="Audit issues"
        description="Track returned items, compliance holds and corrections across jobs."
        actions={
          canSeeQueue ? (
            <ButtonLink to="/review-queue" icon={ClipboardCheck}>
              Review queue
            </ButtonLink>
          ) : null
        }
      />
      <LinkTabs label="Audit issue tabs" className="mb-4" items={ISSUE_TABS.map((t) => ({ to: tabHref(t.id), label: t.label, count: data?.counts[t.id], active: tab === t.id }))} />
      <Panel flush>
        <div className="row flex-wrap gap-2.5 p-4">
          <SearchInput label="Search issues" placeholder="Issue, job, task or assignee" defaultValue={q} maxLength={100} onDebouncedChange={(v) => setQ(v.trim())} className="min-w-[260px] flex-1" />
          <FilterSelect label="Reason" value={reasonCode} onChange={(v) => update({ reasonCode: v || null })} options={[{ value: '', label: 'All reasons' }, ...(data?.reasons ?? []).map((r) => ({ value: r.code, label: r.label }))]} />
          <FilterSelect label="Assignee" value={assigneeId} onChange={(v) => update({ assigneeId: v || null })} options={[{ value: '', label: 'All assignees' }, ...(data?.assignees ?? []).map((a) => ({ value: a.membershipId, label: a.name }))]} />
          <DateRangePicker label="Due date" placeholder="Any date" value={{ from: from ?? null, to: to ?? null }} onChange={(r) => update({ from: r.from, to: r.to })} />
        </div>
        <Table
          caption="Audit issues"
          columns={columns}
          rows={data?.items ?? []}
          getRowId={(i) => i.issueId}
          getRowHref={issueHref}
          loading={list.isPending}
          error={list.isError ? <ErrorState error={list.error} thing="audit issues" onRetry={() => void list.refetch()} retrying={list.isFetching} /> : undefined}
          empty={
            hasFilters ? (
              <NoResultsState
                onClear={() => {
                  setQ('');
                  setParams(tab === 'open' ? new URLSearchParams() : new URLSearchParams({ tab }), { replace: true });
                }}
              />
            ) : (
              <EmptyState icon={Flag} title={tabDef.empty} compact />
            )
          }
        />
        {data ? (
          <div className="p-4">
            <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} noun="issues" onPageChange={(p) => update({ page: String(p) })} />
          </div>
        ) : null}
      </Panel>
    </Page>
  );
}
