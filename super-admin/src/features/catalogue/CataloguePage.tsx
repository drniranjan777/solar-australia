import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Download, History, Inbox, Plus, Upload } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useApiClient, useCan, useMe } from '@solara/api-client/react';
import {
  Button,
  ButtonLink,
  ConfirmDialog,
  DateRangePicker,
  EmptyState,
  ErrorState,
  FilterSelect,
  Modal,
  NoResultsState,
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
  parseSort,
  serializeSort,
  useToast,
  type TableColumn,
} from '@solara/ui';
import {
  exportProducts,
  useManufacturers,
  useModelRequestActions,
  useModelRequests,
  useProducts,
  type DisplayStatus,
  type EquipmentCategory,
  type ExpiryFilter,
  type ModelRequestItem,
  type ProductFilters,
  type ProductListItem,
} from './api';
import { MultiFilter } from './components';
import { CATEGORY_LABELS, EXPIRY_OPTIONS, LISTING_STATUS_OPTIONS, ratingOf } from './labels';

const PAGE_SIZE = 25;
const CATEGORIES: EquipmentCategory[] = ['panel', 'inverter', 'battery'];

/** S08 Equipment catalogue (`/catalogue`): filters live in the URL. */
export default function CataloguePage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const client = useApiClient();
  const toast = useToast();
  const canManage = useCan('platform.catalogue.manage');
  const categoryParam = params.get('category');
  const category = CATEGORIES.includes(categoryParam as EquipmentCategory) ? (categoryParam as EquipmentCategory) : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const expiryParam = params.get('expiry') as ExpiryFilter | null;
  const filters: ProductFilters = {
    category,
    q: params.get('q') ?? undefined,
    manufacturer: params.getAll('manufacturer'),
    listingStatus: params.getAll('listingStatus') as DisplayStatus[],
    expiry: EXPIRY_OPTIONS.some((o) => o.value === expiryParam) ? (expiryParam as ExpiryFilter) : 'any',
    expiryFrom: params.get('expiryFrom') ?? undefined,
    expiryTo: params.get('expiryTo') ?? undefined,
    sort: params.get('sort') ?? undefined,
    page,
    pageSize: PAGE_SIZE,
  };
  const list = useProducts(filters);
  const manufacturers = useManufacturers();
  const [exporting, setExporting] = useState(false);
  const [requestsOpen, setRequestsOpen] = useState(params.get('modelRequests') === 'open');

  const update = (next: Record<string, string | string[] | undefined>, resetPage = true) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      merged.delete(key);
      if (Array.isArray(value)) value.forEach((v) => merged.append(key, v));
      else if (value) merged.set(key, value);
    }
    if (resetPage) merged.delete('page');
    setParams(merged, { replace: true });
  };

  const hasFilters = !!(filters.q || filters.manufacturer?.length || filters.listingStatus?.length || filters.expiry !== 'any');
  const clearFilters = () => update({ q: undefined, manufacturer: undefined, listingStatus: undefined, expiry: undefined, expiryFrom: undefined, expiryTo: undefined });
  const counts = list.data?.counts;

  const columns = useMemo<TableColumn<ProductListItem>[]>(
    () => [
      {
        id: 'manufacturer',
        header: 'Manufacturer and model',
        sortable: true,
        cell: (row) => (
          <div>
            <b>
              {row.manufacturer} · {row.model}
            </b>
            <small className="block">{[row.series, row.variant].filter(Boolean).join(' • ') || '—'}</small>
          </div>
        ),
      },
      { id: 'category', header: 'Category', sortable: true, cell: (row) => CATEGORY_LABELS[row.category] },
      { id: 'rating', header: 'Rating', cell: (row) => ratingOf(row) },
      { id: 'approvedOn', header: 'Approved', sortable: true, cell: (row) => formatDate(row.approvedOn) },
      { id: 'expiresOn', header: 'Expires', sortable: true, cell: (row) => formatDate(row.expiresOn) },
      { id: 'status', header: 'Status', cell: (row) => <StatusPill domain="catalogue" value={row.displayStatus} /> },
      {
        id: 'action',
        header: 'Action',
        hideHeader: true,
        align: 'right',
        cell: (row) => (
          <Link className="btn link" to={`/catalogue/${row.id}`} aria-label={`${canManage ? 'Edit' : 'View'} ${row.manufacturer} ${row.model}`}>
            {canManage ? 'Edit' : 'View'}
          </Link>
        ),
      },
    ],
    [canManage],
  );

  const runExport = async () => {
    setExporting(true);
    try {
      const { page: _p, pageSize: _s, ...rest } = filters;
      await exportProducts(client, rest);
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The export failed. Try again.');
    } finally {
      setExporting(false);
    }
  };

  const noProducts = !hasFilters && !category && list.data && list.data.counts.all === 0;
  const empty = noProducts ? (
    <EmptyState
      title="No products yet"
      description="Import the CSV template or add a product."
      actions={
        canManage ? (
          <>
            <ButtonLink to="/catalogue/import" icon={Upload}>
              Import
            </ButtonLink>
            <ButtonLink to="/catalogue/new" variant="primary" icon={Plus}>
              Add product
            </ButtonLink>
          </>
        ) : null
      }
    />
  ) : (
    <NoResultsState description="No models match your search." onClear={clearFilters} />
  );

  return (
    <Page>
      <PageHeading
        title="Equipment catalogue"
        description="Manage the models that every company can select when creating a job."
        actions={
          <>
            <Button icon={Download} onClick={() => void runExport()} pending={exporting}>
              Export CSV
            </Button>
            {canManage ? (
              <>
                <ButtonLink to="/catalogue/import" icon={Upload}>
                  Import
                </ButtonLink>
                <ButtonLink to="/catalogue/new" variant="primary" icon={Plus}>
                  Add product
                </ButtonLink>
              </>
            ) : null}
          </>
        }
      />
      <Tabs
        label="Product types"
        value={category ?? 'all'}
        onChange={(id) => update({ category: id === 'all' ? undefined : id })}
        items={[
          { id: 'all', label: 'All products', count: counts?.all },
          { id: 'panel', label: 'Panels', count: counts?.panel },
          { id: 'inverter', label: 'Inverters', count: counts?.inverter },
          { id: 'battery', label: 'Batteries', count: counts?.battery },
        ]}
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchInput
          defaultValue={filters.q ?? ''}
          placeholder="Search manufacturer, brand, model or series"
          onDebouncedChange={(q) => update({ q: q || undefined })}
        />
        <MultiFilter
          label="Manufacturer"
          value={filters.manufacturer ?? []}
          onChange={(manufacturer) => update({ manufacturer })}
          options={(manufacturers.data?.items ?? []).map((m) => ({ value: m.name, label: m.name, hint: String(m.productCount) }))}
        />
        <MultiFilter label="Listing status" value={filters.listingStatus ?? []} onChange={(listingStatus) => update({ listingStatus })} options={LISTING_STATUS_OPTIONS} />
        <FilterSelect
          label="Expiry date"
          value={filters.expiry ?? 'any'}
          onChange={(expiry) => update({ expiry: expiry === 'any' ? undefined : expiry, expiryFrom: undefined, expiryTo: undefined })}
          options={EXPIRY_OPTIONS}
        />
        {filters.expiry === 'custom' ? (
          <DateRangePicker
            label="Expires"
            value={{ from: filters.expiryFrom ?? null, to: filters.expiryTo ?? null }}
            onChange={(r) => update({ expiryFrom: r.from ?? undefined, expiryTo: r.to ?? undefined })}
          />
        ) : null}
      </div>
      <Panel
        title="Product listings"
        flush
        actions={
          <>
            <ButtonLink variant="link" icon={History} to="/activity?module=equipment&q=catalogue.import&period=all">
              Import history
            </ButtonLink>
            <Button variant="link" icon={Inbox} onClick={() => setRequestsOpen(true)}>
              {`Model requests ${list.data?.openModelRequests ?? ''}`.trim()}
            </Button>
          </>
        }
      >
        {list.isError ? (
          <ErrorState error={list.error} thing="the catalogue" onRetry={() => void list.refetch()} retrying={list.isFetching} />
        ) : (
          <>
            <Table
              caption="Product listings"
              columns={columns}
              rows={list.data?.items ?? []}
              getRowId={(row) => row.id}
              getRowHref={(row) => `/catalogue/${row.id}`}
              onRowClick={(row) => navigate(`/catalogue/${row.id}`)}
              sort={parseSort(filters.sort)}
              onSortChange={(s) => update({ sort: serializeSort(s) || undefined }, false)}
              loading={list.isPending}
              empty={empty}
            />
            {list.data && list.data.total > 0 ? (
              <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="models" />
            ) : null}
          </>
        )}
      </Panel>
      <ModelRequestsModal
        open={requestsOpen}
        onClose={() => {
          setRequestsOpen(false);
          if (params.get('modelRequests')) update({ modelRequests: undefined }, false);
        }}
        canManage={canManage}
      />
    </Page>
  );
}

/** S08 "Model requests" modal: pending requests from every company. */
function ModelRequestsModal({ open, onClose, canManage }: { open: boolean; onClose: () => void; canManage: boolean }) {
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const navigate = useNavigate();
  const toast = useToast();
  const [status, setStatus] = useState<'pending' | 'all'>('pending');
  const requests = useModelRequests(status, open);
  const { decline } = useModelRequestActions();
  const [declining, setDeclining] = useState<ModelRequestItem | null>(null);

  const columns: TableColumn<ModelRequestItem>[] = [
    {
      id: 'company',
      header: 'Company',
      cell: (r) => (
        <div>
          {r.company?.tradingName ?? '—'}
          <small className="block">
            {r.reference}
            {r.requestedBy ? ` • ${r.requestedBy.name}` : ''}
          </small>
        </div>
      ),
    },
    {
      id: 'model',
      header: 'Requested model',
      cell: (r) => (
        <div>
          <b>
            {r.brand} {r.model}
            {r.variant ? ` ${r.variant}` : ''}
          </b>
          {r.notes ? <small className="block">{r.notes}</small> : null}
          {r.kind === 'correction' ? <small className="block">Correction to an existing record</small> : null}
        </div>
      ),
    },
    { id: 'category', header: 'Category', cell: (r) => CATEGORY_LABELS[r.category] },
    { id: 'requested', header: 'Requested', cell: (r) => formatDateTime(r.createdAt, timeZone) },
    { id: 'status', header: 'Status', cell: (r) => <StatusPill domain="modelRequest" value={r.status} /> },
    {
      id: 'actions',
      header: 'Actions',
      hideHeader: true,
      align: 'right',
      cell: (r) =>
        canManage && (r.status === 'open' || r.status === 'in_review') ? (
          <div className="flex justify-end gap-2">
            <Button
              variant="link"
              onClick={() => {
                onClose();
                navigate(r.kind === 'correction' && r.targetProductId ? `/catalogue/${r.targetProductId}?requestId=${r.id}` : `/catalogue/new?requestId=${r.id}`);
              }}
            >
              {r.kind === 'correction' ? 'Open product' : 'Create product'}
            </Button>
            <Button variant="link" style={{ color: 'var(--red)' }} onClick={() => setDeclining(r)}>
              Decline
            </Button>
          </div>
        ) : r.productId ? (
          <Link className="btn link" to={`/catalogue/${r.productId}`} onClick={onClose}>
            View product
          </Link>
        ) : null,
    },
  ];

  return (
    <>
      <Modal open={open} onClose={onClose} title="Model requests" size="lg" footer={<Button onClick={onClose}>Close</Button>}>
        <div className="stack">
          <Tabs
            label="Request status"
            value={status}
            onChange={(id) => setStatus(id === 'all' ? 'all' : 'pending')}
            items={[
              { id: 'pending', label: 'Pending', count: requests.data ? requests.data.counts.open + requests.data.counts.in_review : undefined },
              { id: 'all', label: 'All requests' },
            ]}
          />
          {requests.isError ? (
            <ErrorState error={requests.error} thing="model requests" onRetry={() => void requests.refetch()} />
          ) : (
            <Table
              caption="Model requests"
              columns={columns}
              rows={requests.data?.items ?? []}
              getRowId={(r) => r.id}
              loading={requests.isPending}
              empty={<EmptyState title={status === 'pending' ? 'No pending requests' : 'No model requests yet'} description="Companies request missing models from their equipment catalogue." compact />}
            />
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={!!declining}
        onClose={() => setDeclining(null)}
        title={declining ? `Decline ${declining.reference}?` : 'Decline request'}
        description="The company sees this reason with the request."
        tone="danger"
        confirmLabel="Decline request"
        requireReason
        reasonLabel="Reason"
        reasonMinLength={3}
        reasonMaxLength={500}
        pending={decline.isPending}
        onConfirm={async (reason) => {
          if (!declining) return;
          // Errors stay in the dialog (ConfirmDialog shows the API message).
          await decline.mutateAsync({ id: declining.id, reason: reason ?? '', rowVersion: declining.rowVersion });
          toast.success(`${declining.reference} declined. The company has been notified.`);
          setDeclining(null);
        }}
      />
    </>
  );
}
