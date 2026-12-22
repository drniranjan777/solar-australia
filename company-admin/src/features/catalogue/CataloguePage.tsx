import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { LockKeyhole, Send } from 'lucide-react';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  DateInput,
  EmptyState,
  ErrorState,
  Field,
  FilterSelect,
  Item,
  Mark,
  Page,
  PageHeading,
  Pagination,
  Panel,
  SearchInput,
  StatusPill,
  Table,
  Tabs,
  formatDate,
  todayIso,
  type TableColumn,
} from '@solara/ui';
import { useCatalogueCounts, useManufacturers, useModelRequests, useProducts, type CompanyProductItem, type EquipmentCategory, type ModelRequestItem } from './api';
import { CATEGORY_LABELS, CATEGORY_PLURALS, EXPIRY_OPTIONS, LISTING_STATUS_OPTIONS, MODEL_REQUEST_KIND_LABELS, modelSubtitle, modelTitle, ratingLabel } from './labels';
import { ModelRequestModal } from './ModelRequestModal';

const PAGE_SIZE = 20;
const TABS = ['all', 'panel', 'inverter', 'battery', 'requests'] as const;
type CatalogueTab = (typeof TABS)[number];

function companyTimeZone(me: unknown): string {
  const m = me as { timezone?: string | null; company?: { timezone?: string | null } | null } | null;
  return m?.company?.timezone ?? m?.timezone ?? 'Australia/Melbourne';
}

/** UI-CA-05 Equipment catalogue (`/catalogue`): read-only platform catalogue plus this company's model requests. */
export default function CataloguePage() {
  const me = useMe();
  const timeZone = companyTimeZone(me);
  const canRequest = useCan('catalogue.request');
  const [params, setParams] = useSearchParams();
  const [requesting, setRequesting] = useState(false);
  const rawTab = params.get('tab');
  const tab: CatalogueTab = (TABS as readonly string[]).includes(rawTab ?? '') ? (rawTab as CatalogueTab) : 'all';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const shared = {
    q: params.get('q') ?? undefined,
    manufacturer: params.get('manufacturer') ?? undefined,
    listingStatus: params.get('status') ?? undefined,
    expiry: params.get('expiry') ?? undefined,
    validOn: params.get('validOn') ?? undefined,
  };
  const productTab = tab !== 'requests';
  const products = useProducts({ ...shared, category: productTab && tab !== 'all' ? (tab as EquipmentCategory) : undefined, page, pageSize: PAGE_SIZE }, productTab);
  const counts = useCatalogueCounts(shared);
  const manufacturers = useManufacturers();
  const requests = useModelRequests(page, tab === 'requests');

  const update = (next: Record<string, string | undefined>, resetPage = true) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    if (resetPage) merged.delete('page');
    setParams(merged, { replace: true });
  };

  const validOn = shared.validOn ?? todayIso(timeZone);
  const searchTooShort = !!shared.q && shared.q.trim().length < 2;

  const columns: TableColumn<CompanyProductItem>[] = [
    {
      id: 'model',
      header: 'Manufacturer and model',
      cell: (p) => (
        <div>
          <b>{modelTitle(p)}</b>
          {modelSubtitle(p) ? <small className="block">{modelSubtitle(p)}</small> : null}
        </div>
      ),
    },
    { id: 'category', header: 'Category', cell: (p) => CATEGORY_LABELS[p.category] ?? p.category },
    { id: 'rating', header: 'Rating', cell: (p) => ratingLabel(p) },
    { id: 'approved', header: 'Approved', cell: (p) => formatDate(p.approvedOn) },
    { id: 'expires', header: 'Expires', cell: (p) => formatDate(p.expiresOn) },
    { id: 'status', header: 'Status', cell: (p) => <StatusPill domain="catalogue" value={p.status} /> },
    {
      id: 'action',
      header: 'Action',
      hideHeader: true,
      cell: (p) => (
        <Link to={`/catalogue/${p.id}${shared.validOn ? `?validOn=${shared.validOn}` : ''}`} aria-label={`View ${modelTitle(p)}`} onClick={(e) => e.stopPropagation()}>
          View
        </Link>
      ),
    },
  ];

  const requestColumns: TableColumn<ModelRequestItem>[] = [
    { id: 'reference', header: 'Reference', cell: (r) => <b>{r.reference}</b> },
    {
      id: 'model',
      header: 'Model',
      cell: (r) => (
        <div>
          <b>{`${r.brand} ${r.model}`}</b>
          <small className="block">{`${CATEGORY_LABELS[r.category] ?? r.category} • ${MODEL_REQUEST_KIND_LABELS[r.kind] ?? r.kind}`}</small>
        </div>
      ),
    },
    {
      id: 'requested',
      header: 'Requested',
      cell: (r) => (
        <div>
          {formatDate(r.createdAt, { timeZone })}
          {r.requestedBy ? <small className="block">{r.requestedBy.name}</small> : null}
        </div>
      ),
    },
    { id: 'job', header: 'Related job', cell: (r) => (r.jobId && r.jobNumber ? <Link to={`/jobs/${r.jobId}`}>{r.jobNumber}</Link> : '—') },
    { id: 'status', header: 'Status', cell: (r) => <StatusPill domain="modelRequest" value={r.status} /> },
    {
      id: 'outcome',
      header: 'Outcome',
      cell: (r) => (r.productId ? <Link to={`/catalogue/${r.productId}`}>View product</Link> : (r.resolutionNote ?? '—')),
    },
  ];

  const tabItems = TABS.map((id) => ({
    id,
    label: id === 'all' ? 'All products' : id === 'requests' ? 'Your requests' : CATEGORY_PLURALS[id]!,
    count: counts.data ? (id === 'requests' ? counts.data.requests : counts.data[id]) : undefined,
  }));

  return (
    <Page>
      <PageHeading
        title="Equipment catalogue"
        description="Approved models your team can select on jobs. Maintained by the Solara platform team."
        actions={
          canRequest ? (
            <Button icon={Send} onClick={() => setRequesting(true)}>
              Request a missing model
            </Button>
          ) : null
        }
      />
      {counts.data && !counts.data.selectionEnabled ? (
        <Alert tone="y" title="Demonstration catalogue" live="off">
          The platform has no active product data licence yet, so these records are for demonstration and can’t be used on real jobs.
        </Alert>
      ) : null}
      <Tabs label="Catalogue views" value={tab} onChange={(id) => update({ tab: id === 'all' ? undefined : id })} items={tabItems}>
        {tab === 'requests' ? (
          <Panel title="Model requests" flush>
            {requests.isError ? (
              <ErrorState error={requests.error} thing="your model requests" onRetry={() => void requests.refetch()} />
            ) : (
              <>
                <Table
                  caption="Model requests"
                  columns={requestColumns}
                  rows={requests.data?.items ?? []}
                  getRowId={(r) => r.id}
                  loading={requests.isPending}
                  empty={
                    <EmptyState
                      title="Your team hasn’t requested any models."
                      actions={canRequest ? <Button onClick={() => setRequesting(true)}>Request a missing model</Button> : undefined}
                    />
                  }
                />
                {requests.data && requests.data.total > PAGE_SIZE ? (
                  <Pagination page={page} pageSize={PAGE_SIZE} total={requests.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="requests" />
                ) : null}
              </>
            )}
          </Panel>
        ) : (
          <div className="stack">
            <div className="flex flex-wrap items-end gap-2.5" role="search" aria-label="Catalogue filters">
              <SearchInput defaultValue={shared.q ?? ''} placeholder="Search manufacturer, brand, model or series" onDebouncedChange={(q) => update({ q: q || undefined })} />
              <FilterSelect
                label="Manufacturer"
                value={shared.manufacturer ?? ''}
                onChange={(v) => update({ manufacturer: v || undefined })}
                options={[{ value: '', label: 'All manufacturers' }, ...(manufacturers.data ?? []).map((m) => ({ value: m.name, label: m.name }))]}
              />
              <FilterSelect label="Listing status" value={shared.listingStatus ?? ''} onChange={(v) => update({ status: v || undefined })} options={LISTING_STATUS_OPTIONS} />
              <FilterSelect label="Expiry date" value={shared.expiry ?? 'any'} onChange={(v) => update({ expiry: v === 'any' ? undefined : v })} options={EXPIRY_OPTIONS} />
              <Field label="Valid on" name="validOn" hint="Statuses are checked for this date.">
                <DateInput value={validOn} onChange={(v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) || v === '' ? update({ validOn: v && v !== todayIso(timeZone) ? v : undefined }) : undefined)} />
              </Field>
            </div>
            {searchTooShort ? <small role="status">Type at least 2 characters to search.</small> : null}
            <Panel title="Product listings" flush actions={<Item leading={<Mark icon={LockKeyhole} size="sm" />} title="Read-only" description="Maintained by Super Admin" />}>
              {products.isError ? (
                <ErrorState error={products.error} thing="the catalogue" onRetry={() => void products.refetch()} retrying={products.isFetching} />
              ) : (
                <>
                  <Table
                    caption="Product listings"
                    columns={columns}
                    rows={products.data?.items ?? []}
                    getRowId={(p) => p.id}
                    getRowHref={(p) => `/catalogue/${p.id}${shared.validOn ? `?validOn=${shared.validOn}` : ''}`}
                    loading={products.isPending}
                    empty={
                      <EmptyState
                        title={shared.q && !searchTooShort ? `No models match '${shared.q}'.` : 'No models match these filters.'}
                        actions={canRequest ? <Button variant="link" onClick={() => setRequesting(true)}>Request a missing model</Button> : undefined}
                      />
                    }
                  />
                  {products.data && products.data.total > 0 ? (
                    <Pagination page={page} pageSize={PAGE_SIZE} total={products.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="models" />
                  ) : null}
                </>
              )}
            </Panel>
          </div>
        )}
      </Tabs>
      {canRequest ? <ModelRequestModal open={requesting} onClose={() => setRequesting(false)} /> : null}
    </Page>
  );
}
