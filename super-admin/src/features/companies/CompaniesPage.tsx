import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { CircleCheck, Download, Plus, SearchX } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  FilterSelect,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  SearchInput,
  StatusPill,
  Table,
  formatAud,
  formatDate,
  formatNumber,
  parseSort,
  serializeSort,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useCompanies, useExportCompanies, usePlanOptions, type CompanyFilters, type CompanyListItem } from './api';
import { STATE_OPTIONS, STATUS_FILTER_OPTIONS, stateName } from './labels';

const PAGE_SIZE = 25;

/** S03 Companies (`/companies?q&plan&state&status&sort&page`). */
export default function CompaniesPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const canManage = useCan('platform.companies.manage');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const sort = params.get('sort') ?? undefined;
  const filters: CompanyFilters = {
    q: params.get('q') ?? undefined,
    plan: params.get('plan') ?? undefined,
    state: params.get('state') ?? undefined,
    status: params.get('status') ?? undefined,
    sort,
    page,
    pageSize: PAGE_SIZE,
  };
  const list = useCompanies(filters);
  const plans = usePlanOptions(undefined);
  const exporter = useExportCompanies();

  const update = (next: Record<string, string | undefined>, resetPage = true) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    if (resetPage) merged.delete('page');
    setParams(merged, { replace: true });
  };

  const hasFilters = !!(filters.q || filters.plan || filters.state || filters.status);
  const clearFilters = () => update({ q: undefined, plan: undefined, state: undefined, status: undefined });

  const columns = useMemo<TableColumn<CompanyListItem>[]>(
    () => [
      {
        id: 'company',
        header: 'Company',
        sortable: true,
        sortKey: 'tradingName',
        cell: (row) => (
          <div>
            <b>{row.tradingName}</b>
            <small className="block">
              {stateName(row.state)} • {row.code}
            </small>
          </div>
        ),
      },
      { id: 'plan', header: 'Plan', cell: (row) => row.plan?.name ?? '—' },
      { id: 'validUntil', header: 'Valid until', sortable: true, cell: (row) => (row.validUntil ? formatDate(row.validUntil) : '—') },
      { id: 'paidStcs', header: 'Paid STCs', sortable: true, align: 'right', cell: (row) => formatNumber(row.paidStcsMtd) },
      { id: 'serviceFees', header: 'Service fees', sortable: true, align: 'right', cell: (row) => formatAud(row.serviceFeesMtdCents) },
      { id: 'status', header: 'Status', sortable: true, cell: (row) => <StatusPill domain="company" value={row.status} /> },
    ],
    [],
  );

  const exportCsv = async () => {
    try {
      await exporter.mutateAsync({ q: filters.q, plan: filters.plan, state: filters.state, status: filters.status, sort });
      toast.success('Export downloaded');
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The export failed. Try again.');
    }
  };

  const empty = hasFilters ? (
    <EmptyState icon={SearchX} title="No companies match these filters." description="Try a different search or clear the filters." actions={<Button onClick={clearFilters}>Clear filters</Button>} />
  ) : (
    <EmptyState
      title="No companies yet"
      description="Add the first installer company to start onboarding."
      actions={canManage ? <ButtonLink to="/companies/new" variant="primary" icon={Plus}>Add company</ButtonLink> : undefined}
    />
  );

  return (
    <Page>
      <PageHeading
        title="Companies"
        description="Manage company access, subscription validity and usage."
        actions={
          <>
            <Button icon={Download} onClick={() => void exportCsv()} pending={exporter.isPending}>
              Export CSV
            </Button>
            {canManage ? (
              <ButtonLink to="/companies/new" variant="primary" icon={Plus}>
                Add company
              </ButtonLink>
            ) : null}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchInput
          defaultValue={filters.q ?? ''}
          placeholder="Search name, ABN or code"
          aria-label="Search companies"
          onDebouncedChange={(q) => update({ q: q.trim().length >= 2 ? q : undefined })}
        />
        <FilterSelect
          label="Plan"
          value={filters.plan ?? ''}
          onChange={(plan) => update({ plan: plan || undefined })}
          options={[{ value: '', label: 'All plans' }, ...(plans.data?.items ?? []).map((p) => ({ value: p.planId, label: p.planName }))]}
        />
        <FilterSelect label="State" value={filters.state ?? ''} onChange={(state) => update({ state: state || undefined })} options={[{ value: '', label: 'All states' }, ...STATE_OPTIONS]} />
        <FilterSelect label="Status" value={filters.status ?? ''} onChange={(status) => update({ status: status || undefined })} options={STATUS_FILTER_OPTIONS} />
      </div>
      <Panel
        title="Company directory"
        actions={list.data ? <Pill tone="g" icon={CircleCheck}>{`${formatNumber(list.data.activeCount)} active`}</Pill> : null}
        flush
      >
        {list.isError ? (
          <ErrorState error={list.error} thing="companies" onRetry={() => void list.refetch()} retrying={list.isFetching} />
        ) : (
          <>
            <Table
              caption="Company directory"
              columns={columns}
              rows={list.data?.items ?? []}
              getRowId={(row) => row.id}
              getRowHref={(row) => `/companies/${row.id}`}
              onRowClick={(row) => navigate(`/companies/${row.id}`)}
              sort={parseSort(sort) ?? { key: 'code', direction: 'desc' }}
              onSortChange={(next) => update({ sort: serializeSort(next) })}
              loading={list.isPending}
              empty={empty}
            />
            {list.data && list.data.total > 0 ? (
              <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="companies" />
            ) : null}
          </>
        )}
      </Panel>
    </Page>
  );
}
