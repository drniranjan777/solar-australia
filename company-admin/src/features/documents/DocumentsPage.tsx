import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { Files, Upload } from 'lucide-react';
import { useCan, useMe } from '@solara/api-client/react';
import {
  ButtonLink,
  DateRangePicker,
  EmptyState,
  ErrorState,
  FilterSelect,
  formatDateTime,
  formatFileSize,
  LinkTabs,
  NoResultsState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  SearchInput,
  StatusPill,
  Table,
  type TableColumn,
} from '@solara/ui';
import { useCompanyDocuments, useMissingDocuments, type CompanyDocumentRow, type DocumentListGroup, type MissingDocumentRow, type ReviewFilter } from './api';
import { LIST_TABS, REVIEW_FILTER_OPTIONS } from './labels';

const PAGE_SIZE = 25;
type Tab = DocumentListGroup | 'missing';
const TABS: readonly Tab[] = ['all', 'coes', 'stc_form', 'other', 'missing'];

/**
 * UI-CA-08 Documents (company-admin-2; BRD p10; DOC-01, DOC-02): external certificates, STC forms and
 * supporting files across jobs, and the jobs still missing a required document.
 */
export default function DocumentsPage() {
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const canUpload = useCan('documents.upload');
  const tabParam = params.get('tab') as Tab | null;
  const tab: Tab = tabParam && TABS.includes(tabParam) ? tabParam : 'all';
  const page = Number(params.get('page') ?? '1') || 1;
  const q = params.get('q') ?? '';
  const reviewStatus = (params.get('reviewStatus') as ReviewFilter | null) ?? 'current';
  const uploadedBy = params.get('uploadedBy') ?? '';
  const from = params.get('from');
  const to = params.get('to');

  const query = useMemo(
    () => ({
      page,
      pageSize: PAGE_SIZE,
      q: q || undefined,
      group: tab === 'missing' ? undefined : tab,
      reviewStatus,
      uploadedBy: uploadedBy || undefined,
      from: from ?? undefined,
      to: to ?? undefined,
    }),
    [page, q, tab, reviewStatus, uploadedBy, from, to],
  );
  const files = useCompanyDocuments(query, tab !== 'missing');
  const missing = useMissingDocuments({ page, pageSize: PAGE_SIZE, q: q || undefined }, tab === 'missing');
  const counts = (tab === 'missing' ? missing.data?.counts : files.data?.counts) ?? null;

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };
  const tabHref = (id: Tab) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (id === 'all') next.delete('tab');
    else next.set('tab', id);
    const s = next.toString();
    return `/documents${s ? `?${s}` : ''}`;
  };

  const fileColumns: TableColumn<CompanyDocumentRow>[] = [
    {
      id: 'document',
      header: 'Document',
      cell: (r) => (
        <span className="stack gap-0">
          <b>{r.fileName}</b>
          <span className="text-caption text-muted">
            {r.versionLabel} • {formatFileSize(r.sizeBytes)}
          </span>
        </span>
      ),
    },
    {
      id: 'job',
      header: 'Job / site',
      cell: (r) => (
        <span className="stack gap-0">
          <span className="num">{r.job.jobNumber}</span>
          <span className="text-caption text-muted">{r.job.suburb ?? r.job.name ?? '—'}</span>
        </span>
      ),
    },
    { id: 'group', header: 'Group', cell: (r) => r.groupLabel },
    { id: 'uploadedBy', header: 'Uploaded by', cell: (r) => r.uploadedBy.name ?? '—' },
    { id: 'created', header: 'Created', cell: (r) => formatDateTime(r.uploadedAt, me.timezone) },
    { id: 'default', header: 'Default', cell: (r) => (r.isDefault ? 'Yes' : 'No') },
    { id: 'review', header: 'Review', cell: (r) => <StatusPill domain="document" value={r.displayState} /> },
  ];

  const missingColumns: TableColumn<MissingDocumentRow>[] = [
    {
      id: 'job',
      header: 'Job / reference',
      cell: (r) => (
        <span className="stack gap-0">
          <span className="num">{r.jobNumber}</span>
          {r.jobName ? <span className="text-caption text-muted">{r.jobName}</span> : null}
        </span>
      ),
    },
    {
      id: 'customer',
      header: 'Customer & site',
      cell: (r) => (
        <span className="stack gap-0">
          <span>{r.customerName ?? '—'}</span>
          {r.suburb ? <span className="text-caption text-muted">{r.suburb}</span> : null}
        </span>
      ),
    },
    { id: 'missing', header: 'Missing document', cell: (r) => r.groupLabel },
    { id: 'requiredFor', header: 'Required for', cell: (r) => r.requiredFor },
    { id: 'status', header: 'Status', cell: (r) => <StatusPill domain="document" value={r.state} /> },
    {
      id: 'action',
      header: 'Action',
      hideHeader: true,
      align: 'right',
      cell: (r) =>
        r.documentId ? (
          <ButtonLink to={`/jobs/${r.jobId}/documents/${r.documentId}`} variant="link">
            Review
          </ButtonLink>
        ) : canUpload ? (
          <ButtonLink to={`/jobs/${r.jobId}/documents/new?group=${r.group}`} icon={Upload} aria-label={`Upload ${r.groupLabel} for ${r.jobNumber}`}>
            Upload
          </ButtonLink>
        ) : null,
    },
  ];

  const hasFilters = Boolean(q || uploadedBy || from || to || reviewStatus !== 'current');
  const active = tab === 'missing' ? missing : files;

  return (
    <Page>
      <PageHeading title="Documents" description="Review external certificates, STC forms and supporting files across jobs." />
      <LinkTabs
        label="Document groups"
        className="mb-4"
        items={[
          ...LIST_TABS.map((t) => ({ to: tabHref(t.id), label: t.label, count: counts?.[t.id], active: tab === t.id })),
          { to: tabHref('missing'), label: 'Missing', count: counts?.missing, active: tab === 'missing' },
        ]}
      />
      <Panel flush>
        <div className="row flex-wrap gap-2.5 p-4">
          <SearchInput
            label="Search documents"
            placeholder={tab === 'missing' ? 'Job, customer or suburb' : 'File name, job or certificate reference'}
            defaultValue={q}
            maxLength={100}
            onDebouncedChange={(v) => update({ q: v.trim() || null })}
            className="min-w-[260px] flex-1"
          />
          {tab !== 'missing' ? (
            <>
              <FilterSelect label="Review" value={reviewStatus === 'current' ? '' : reviewStatus} onChange={(v) => update({ reviewStatus: v || null })} options={REVIEW_FILTER_OPTIONS.map((o) => ({ value: o.value === 'current' ? '' : o.value, label: o.label }))} />
              <FilterSelect
                label="Uploaded by"
                value={uploadedBy}
                onChange={(v) => update({ uploadedBy: v || null })}
                options={[{ value: '', label: 'Anyone' }, ...(files.data?.uploaders ?? []).filter((u) => u.userId).map((u) => ({ value: u.userId!, label: u.name ?? 'Unknown' }))]}
              />
              <DateRangePicker label="Created" placeholder="Any date" value={{ from: from ?? null, to: to ?? null }} onChange={(r) => update({ from: r.from, to: r.to })} />
            </>
          ) : null}
        </div>
        {tab === 'missing' ? (
          <Table
            caption="Missing documents"
            columns={missingColumns}
            rows={missing.data?.items ?? []}
            getRowId={(r) => `${r.jobId}:${r.group}`}
            loading={missing.isPending}
            error={missing.isError ? <ErrorState error={missing.error} thing="missing documents" onRetry={() => void missing.refetch()} retrying={missing.isFetching} /> : undefined}
            empty={q ? <NoResultsState onClear={() => update({ q: null })} /> : <EmptyState icon={Files} title="No missing documents." compact />}
          />
        ) : (
          <Table
            caption="Documents"
            columns={fileColumns}
            rows={files.data?.items ?? []}
            getRowId={(r) => r.id}
            getRowHref={(r) => `/jobs/${r.jobId}/documents/${r.id}`}
            loading={files.isPending}
            error={files.isError ? <ErrorState error={files.error} thing="documents" onRetry={() => void files.refetch()} retrying={files.isFetching} /> : undefined}
            empty={hasFilters ? <NoResultsState onClear={() => setParams(tab === 'all' ? new URLSearchParams() : new URLSearchParams({ tab }), { replace: true })} /> : <EmptyState icon={Files} title="No documents uploaded yet." compact />}
          />
        )}
        {active.data ? (
          <div className="p-4">
            <Pagination page={page} pageSize={PAGE_SIZE} total={active.data.total} noun={tab === 'missing' ? 'missing documents' : 'documents'} hideWhenSinglePage onPageChange={(p) => update({ page: String(p) })} />
          </div>
        ) : null}
      </Panel>
    </Page>
  );
}
