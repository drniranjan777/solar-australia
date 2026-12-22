import { useSearchParams } from 'react-router';
import { Bell } from 'lucide-react';
import { useMe } from '@solara/api-client/react';
import { ButtonLink, EmptyState, ErrorState, FilterSelect, Page, PageHeading, Pagination, Panel, Table, type TableColumn } from '@solara/ui';
import { useSupportRequests, type CompanySupportRequestSummary } from './api';
import { SupportStatusPill, companyTimeZone, durationLabel, when } from './labels';

const PAGE_SIZE = 20;

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'pending', label: 'Pending' },
  { value: 'granted', label: 'Active' },
  { value: 'declined', label: 'Declined' },
  { value: 'expired', label: 'Expired' },
  { value: 'revoked', label: 'Revoked' },
  { value: 'ended', label: 'Ended' },
  { value: 'withdrawn', label: 'Withdrawn' },
];

/** Support requests of this company (`/support`), the list behind C51. Requires support.approve. */
export default function SupportListPage() {
  const me = useMe();
  const timeZone = companyTimeZone(me);
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const list = useSupportRequests({ status: status || undefined, page, pageSize: PAGE_SIZE });

  const update = (next: Record<string, string | undefined>) => {
    const merged = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v) merged.set(k, v);
      else merged.delete(k);
    }
    if (!('page' in next)) merged.delete('page');
    setParams(merged, { replace: true });
  };

  const columns: TableColumn<CompanySupportRequestSummary>[] = [
    { id: 'number', header: 'Request', cell: (r) => <b>{r.number}</b>, width: 110 },
    {
      id: 'scope',
      header: 'Scope',
      cell: (r) => (
        <div>
          {r.scopeLabel}
          {r.job ? <small className="block">{r.job.number}</small> : null}
        </div>
      ),
    },
    { id: 'requester', header: 'Requester', cell: (r) => r.requesterLabel },
    { id: 'duration', header: 'Duration', cell: (r) => durationLabel(r.durationMinutes) },
    { id: 'created', header: 'Requested', cell: (r) => when(r.createdAt, timeZone) },
    { id: 'status', header: 'Status', cell: (r) => <SupportStatusPill request={r} /> },
  ];

  return (
    <Page>
      <PageHeading
        title="Support requests"
        description="Temporary platform support access to your company’s records. Nothing is visible to support until you grant it."
        actions={
          <ButtonLink to="/notifications?category=support" icon={Bell}>
            Support notifications
          </ButtonLink>
        }
      />
      <div className="row wrap" role="search" aria-label="Support request filters">
        <FilterSelect label="Status" value={status} onChange={(v) => update({ status: v || undefined })} options={STATUS_OPTIONS} />
      </div>
      <Panel title="Requests" flush>
        {list.isError ? (
          <ErrorState error={list.error} thing="support requests" onRetry={() => void list.refetch()} retrying={list.isFetching} />
        ) : (
          <>
            <Table
              caption="Support requests"
              columns={columns}
              rows={list.data?.items ?? []}
              getRowId={(r) => r.id}
              getRowHref={(r) => `/support/${r.id}`}
              loading={list.isPending}
              empty={<EmptyState title={status ? 'No support requests match this status.' : 'No support requests yet.'} description="Requests from the platform team appear here and in your notifications." />}
            />
            {list.data && list.data.total > PAGE_SIZE ? (
              <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined })} noun="requests" />
            ) : null}
          </>
        )}
      </Panel>
    </Page>
  );
}
