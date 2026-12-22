import { useState } from 'react';
import { Download, MapPin } from 'lucide-react';
import { downloadExport, isApiError } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { Button, DateRangePicker, EmptyState, ErrorState, FilterSelect, Pagination, Panel, Pill, SearchInput, Table, formatDateTime, useToast, type TableColumn } from '@solara/ui';
import { cleanQuery, useLocationAccess, type LocationAccessItem, type LocationFilters } from './api';
import { DATA_KIND_LABELS, DATA_KIND_OPTIONS, LOCATION_ACTOR_LABELS, SUBJECT_LABELS } from './labels';

const PAGE_SIZE = 25;

interface Props {
  timeZone: string;
  canExport: boolean;
  params: URLSearchParams;
  update: (next: Record<string, string | undefined>, resetPage?: boolean) => void;
}

/** Who read this company's location data (coordinates, maps, distances) and why (BRD p14). */
export function LocationAccessPanel({ timeZone, canExport, params, update }: Props) {
  const client = useApiClient();
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const filters: LocationFilters = {
    q: params.get('q') ?? undefined,
    dataKind: params.get('dataKind') ?? undefined,
    actorUserId: params.get('actorId') ?? undefined,
    from: params.get('from') ?? undefined,
    to: params.get('to') ?? undefined,
    page,
    pageSize: PAGE_SIZE,
  };
  const list = useLocationAccess(filters);

  const columns: TableColumn<LocationAccessItem>[] = [
    { id: 'time', header: 'Time', cell: (row) => formatDateTime(row.occurredAt, timeZone, { zone: true }), width: 160 },
    {
      id: 'actor',
      header: 'Person',
      cell: (row) => (
        <div>
          <b>{row.actorDisplay}</b>
          <small className="block">{row.supportGrantId ? LOCATION_ACTOR_LABELS.support : (LOCATION_ACTOR_LABELS[row.actorType] ?? row.actorType)}</small>
        </div>
      ),
    },
    {
      id: 'record',
      header: 'Record',
      cell: (row) => (
        <div>
          {row.subjectId ? (SUBJECT_LABELS[row.subjectType] ?? row.subjectType) : `${row.itemCount} × ${SUBJECT_LABELS[row.subjectType] ?? row.subjectType}`}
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
    { id: 'purpose', header: 'Purpose', cell: (row) => row.purpose.replace(/_/g, ' ') },
  ];

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadExport(client, '/activity/location-access/export', cleanQuery(filters, true), 'location-access-log.csv');
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The export failed. Try again.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5" role="search" aria-label="Location access filters">
        <SearchInput defaultValue={filters.q ?? ''} placeholder="Search person, job or purpose" onDebouncedChange={(q) => update({ q: q || undefined })} />
        <FilterSelect label="Location data" value={filters.dataKind ?? ''} onChange={(v) => update({ dataKind: v || undefined })} options={DATA_KIND_OPTIONS} />
        <DateRangePicker label="Date" value={{ from: filters.from ?? null, to: filters.to ?? null }} onChange={(r) => update({ from: r.from ?? undefined, to: r.to ?? undefined })} />
      </div>
      <Panel
        title="Location data access"
        description="Every read of site coordinates, maps and distances in your company, including approved platform support."
        flush
        actions={
          canExport ? (
            <Button icon={Download} onClick={() => void exportCsv()} pending={exporting} disabled={!list.data || list.data.total === 0}>
              Export CSV
            </Button>
          ) : null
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
