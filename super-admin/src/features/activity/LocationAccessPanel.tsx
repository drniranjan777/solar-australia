import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Download, MapPin } from 'lucide-react';
import { downloadExport, isApiError } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import {
  Button,
  DateRangePicker,
  EmptyState,
  ErrorState,
  FilterSelect,
  Pagination,
  Panel,
  Pill,
  SearchInput,
  Table,
  formatDateTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { exportQuery, useLocationAccess, type LocationAccessItem, type LocationFilters } from './api';
import { DATA_KIND_LABELS, SUBJECT_LABELS } from './labels';

const PAGE_SIZE = 25;
const DATA_KIND_OPTIONS = [
  { value: '', label: 'All location data' },
  { value: 'coordinates', label: 'Coordinates' },
  { value: 'map', label: 'Map' },
  { value: 'distance', label: 'Distance' },
];

const ACTOR_LABELS: Record<string, string> = { user: 'Company user', support: 'Solara support', signer: 'Customer signer', system: 'System service' };

/** Location access log (BRD p14): who read coordinates, maps and distances, for which record and why. */
export function LocationAccessPanel({ timeZone }: { timeZone: string }) {
  const [params, setParams] = useSearchParams();
  const client = useApiClient();
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const filters: LocationFilters = {
    q: params.get('q') ?? undefined,
    dataKind: params.get('dataKind') ?? undefined,
    companyId: params.get('companyId') ?? undefined,
    from: params.get('from') ?? undefined,
    to: params.get('to') ?? undefined,
    page,
    pageSize: PAGE_SIZE,
  };
  const list = useLocationAccess(filters, true);

  const update = (next: Record<string, string | undefined>, resetPage = true) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    if (resetPage) merged.delete('page');
    setParams(merged, { replace: true });
  };

  const columns: TableColumn<LocationAccessItem>[] = [
    { id: 'time', header: 'Time', cell: (row) => formatDateTime(row.occurredAt, timeZone, { zone: true }), width: 150 },
    {
      id: 'actor',
      header: 'Actor',
      cell: (row) => (
        <div>
          <b>{row.actorDisplay}</b>
          <small className="block">{row.supportGrantId ? 'Solara support (approved access)' : (ACTOR_LABELS[row.actorType] ?? row.actorType)}</small>
        </div>
      ),
    },
    {
      id: 'company',
      header: 'Company',
      cell: (row) => (
        <div>
          {row.companyName ?? '—'}
          {row.companyCode ? <small className="block">{row.companyCode}</small> : null}
        </div>
      ),
    },
    {
      id: 'record',
      header: 'Record',
      cell: (row) => (
        <div>
          {row.subjectId ? SUBJECT_LABELS[row.subjectType] ?? row.subjectType : `${row.itemCount} × ${SUBJECT_LABELS[row.subjectType] ?? row.subjectType}`}
          {row.jobNumber ? <small className="block">{row.jobNumber}</small> : null}
        </div>
      ),
    },
    {
      id: 'data',
      header: 'Data',
      cell: (row) => (
        <div className="flex flex-wrap gap-1.5">
          {row.dataKinds.map((kind) => (
            <Pill key={kind} tone="b" icon={MapPin}>
              {DATA_KIND_LABELS[kind] ?? kind}
            </Pill>
          ))}
        </div>
      ),
    },
    {
      id: 'purpose',
      header: 'Purpose',
      cell: (row) => (
        <div>
          {row.purpose.replace(/_/g, ' ')}
          {row.endpoint ? <small className="block">{row.endpoint}</small> : null}
        </div>
      ),
    },
  ];

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadExport(client, '/platform/location-access/export', exportQuery(filters), 'location-access-log.csv');
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The export failed. Try again.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchInput defaultValue={filters.q ?? ''} placeholder="Search actor, job, purpose or company" onDebouncedChange={(q) => update({ q: q || undefined })} />
        <FilterSelect label="Location data" value={filters.dataKind ?? ''} onChange={(v) => update({ dataKind: v || undefined })} options={DATA_KIND_OPTIONS} />
        <DateRangePicker label="Date" value={{ from: filters.from ?? null, to: filters.to ?? null }} onChange={(r) => update({ from: r.from ?? undefined, to: r.to ?? undefined })} />
      </div>
      <Panel
        title="Location data access"
        description="Every read of site coordinates, maps and distances, across all companies."
        flush
        actions={
          <Button icon={Download} onClick={() => void exportCsv()} pending={exporting} disabled={!list.data || list.data.total === 0}>
            Export CSV
          </Button>
        }
      >
        {list.isError ? (
          <ErrorState error={list.error} thing="the location access log" onRetry={() => void list.refetch()} retrying={list.isFetching} />
        ) : (
          <>
            <Table
              caption="Location data access"
              columns={columns}
              rows={list.data?.items ?? []}
              getRowId={(row) => row.id}
              loading={list.isPending}
              empty={<EmptyState title="No location data was accessed in this period." />}
            />
            {list.data && list.data.total > 0 ? (
              <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="entries" />
            ) : null}
          </>
        )}
      </Panel>
    </>
  );
}
