import { useMemo } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { Check, Plus, UserRound } from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import {
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  FilterSelect,
  formatAuMobile,
  NoResultsState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  parseSort,
  SearchInput,
  serializeSort,
  StatusPill,
  Table,
  type TableColumn,
} from '@solara/ui';
import { useHistoryText } from '../../lib/historyText';
import { MISSING_REASON_LABELS } from './CustomerForm';
import { useCustomers, useSuburbs, type CustomerListItem, type MissingChannelCode } from './api';

const PAGE_SIZE = 25;

/**
 * C32 Customers (`/customers`). Browse mode lists the tenant's customers; select mode
 * (`?select=job&jobId=…` or `?select=job` for a new job) adds "Use customer", which returns to the
 * job wizard's customer step with the choice (C03).
 */
export default function CustomersPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  // Names, mobiles and emails typed into search stay in history state, never in the URL (C32, BRD p14).
  const [q, setQ] = useHistoryText();
  const canCreateJob = useCan('jobs.create');
  const selectMode = params.get('select') === 'job';
  const selectJobId = params.get('jobId');
  const page = Number(params.get('page') ?? '1') || 1;
  const sort = parseSort(params.get('sort'));
  const query = useMemo(
    () => ({
      q: q || undefined,
      type: params.get('type') ?? undefined,
      suburbs: params.getAll('suburbs'),
      recent: params.get('recent') ?? undefined,
      page,
      pageSize: PAGE_SIZE,
      sort: params.get('sort') ?? undefined,
    }),
    [params, page, q],
  );
  const customers = useCustomers(query);
  const suburbs = useSuburbs();

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true, state: location.state });
  };

  const chooseCustomer = (row: CustomerListItem) => {
    const target = selectJobId ? `/jobs/${selectJobId}/edit/customer` : '/jobs/new';
    void navigate(`${target}?customerId=${row.id}`);
  };

  const contactVisible = customers.data?.contactDetailsVisible ?? true;
  const columns: TableColumn<CustomerListItem>[] = [
    {
      id: 'name',
      header: 'Customer',
      sortable: true,
      cell: (row) => (
        <div className="stack gap-0.5">
          <span className="font-semibold">{row.displayName ?? 'Unnamed customer'}</span>
          <span className="text-caption text-muted">
            {row.type === 'organisation' ? 'Organisation' : 'Individual'}
            {row.archived ? ' • Archived' : ''}
          </span>
        </div>
      ),
    },
    {
      id: 'contact',
      header: 'Contact',
      cell: (row) =>
        !contactVisible ? (
          <span className="text-muted">Hidden for your role</span>
        ) : (
          <div className="stack gap-0.5">
            <span>{row.mobile ? formatAuMobile(row.mobile) : row.mobileMissingReason ? `No mobile (${MISSING_REASON_LABELS[row.mobileMissingReason as MissingChannelCode]?.toLowerCase() ?? row.mobileMissingReason})` : 'No mobile'}</span>
            {row.email ? <span className="text-caption text-muted">{row.email}</span> : null}
          </div>
        ),
    },
    {
      id: 'site',
      header: 'Site',
      cell: (row) => (row.siteSummary ? `${row.siteSummary.suburb ?? 'Address incomplete'}${row.siteSummary.count > 1 ? ` + ${row.siteSummary.count - 1} more` : ''}` : 'No site yet'),
    },
    {
      id: 'latestJob',
      header: 'Latest job',
      sortable: true,
      firstSortDirection: 'desc',
      cell: (row) =>
        row.latestJob ? (
          <span className="row gap-2">
            <span className="num">{row.latestJob.jobNumber}</span>
            <StatusPill domain="job" value={row.latestJob.status} />
          </span>
        ) : (
          'None'
        ),
    },
    { id: 'jobCount', header: 'Jobs', sortable: true, align: 'right', firstSortDirection: 'desc', cell: (row) => <span className="num">{row.jobCount}</span> },
  ];
  if (selectMode) {
    columns.push({
      id: 'use',
      header: 'Use customer',
      hideHeader: true,
      align: 'right',
      cell: (row) => (
        <Button variant="primary" icon={Check} disabled={row.archived} onClick={() => chooseCustomer(row)} aria-label={`Use ${row.displayName ?? 'this customer'}`}>
          Use customer
        </Button>
      ),
    });
  }

  const hasFilters = Boolean(q || params.get('type') || params.getAll('suburbs').length || params.get('recent'));

  return (
    <Page>
      <PageHeading
        title={selectMode ? 'Choose a customer' : 'Customers'}
        description={selectMode ? 'Pick an existing customer for this job. Their sites are offered on the next step.' : 'Every customer and installation site in your company.'}
        back={selectMode ? { to: selectJobId ? `/jobs/${selectJobId}/edit/customer` : '/jobs/new', label: 'Back to the job' } : undefined}
        actions={
          !selectMode && canCreateJob ? (
            <ButtonLink to="/jobs/new" variant="primary" icon={Plus}>
              New job
            </ButtonLink>
          ) : null
        }
      />
      <Panel flush>
        <div className="row flex-wrap gap-2.5 p-4">
          <SearchInput
            label="Search customers"
            placeholder={contactVisible ? 'Name, mobile, email or suburb' : 'Name or suburb'}
            defaultValue={q}
            maxLength={100}
            onDebouncedChange={(v) => setQ(v)}
            className="min-w-[260px] flex-1"
          />
          <FilterSelect
            label="Type"
            value={params.get('type') ?? ''}
            onChange={(v) => update({ type: v || null })}
            options={[
              { value: '', label: 'All types' },
              { value: 'individual', label: 'Individuals' },
              { value: 'organisation', label: 'Organisations' },
            ]}
          />
          <FilterSelect
            label="Suburb"
            value={params.get('suburbs') ?? ''}
            onChange={(v) => update({ suburbs: v || null })}
            options={[{ value: '', label: 'All suburbs' }, ...(suburbs.data?.items ?? []).map((s) => ({ value: s, label: s }))]}
          />
          <FilterSelect
            label="Latest job"
            value={params.get('recent') ?? ''}
            onChange={(v) => update({ recent: v || null })}
            options={[
              { value: '', label: 'Any time' },
              { value: '30', label: 'Last 30 days' },
              { value: '90', label: 'Last 90 days' },
              { value: '365', label: 'Last 12 months' },
              { value: 'none', label: 'No jobs yet' },
            ]}
          />
        </div>
        <Table
          caption="Customers"
          columns={columns}
          rows={customers.data?.items ?? []}
          getRowId={(row) => row.id}
          getRowHref={selectMode ? undefined : (row) => `/customers/${row.id}`}
          loading={customers.isPending}
          sort={sort}
          onSortChange={(s) => update({ sort: serializeSort(s) })}
          error={customers.isError ? <ErrorState error={customers.error} thing="customers" onRetry={() => void customers.refetch()} retrying={customers.isFetching} /> : undefined}
          empty={
            hasFilters ? (
              <NoResultsState onClear={() => setParams(selectMode ? new URLSearchParams({ select: 'job', ...(selectJobId ? { jobId: selectJobId } : {}) }) : new URLSearchParams(), { replace: true, state: null })} />
            ) : (
              <EmptyState
                icon={UserRound}
                title="No customers yet"
                description="Customers are added when you create a job."
                actions={
                  canCreateJob ? (
                    <ButtonLink to="/jobs/new" variant="primary" icon={Plus}>
                      New job
                    </ButtonLink>
                  ) : null
                }
              />
            )
          }
        />
        {customers.data ? (
          <div className="p-4">
            <Pagination page={page} pageSize={PAGE_SIZE} total={customers.data.total} noun="customers" hideWhenSinglePage onPageChange={(p) => update({ page: String(p) })} />
          </div>
        ) : null}
      </Panel>
      {selectMode ? (
        <p className="mt-3 text-caption text-muted">Need someone new? Go back to the job and enter their details instead.</p>
      ) : null}
    </Page>
  );
}
