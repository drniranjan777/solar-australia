import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { BookOpen, Clock4, Download, SlidersHorizontal, Ticket, Undo2, Wallet } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  Combobox,
  DateRangePicker,
  EmptyState,
  ErrorState,
  FilterSelect,
  KeyValue,
  KeyValueList,
  Kpi,
  NoResultsState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  SearchInput,
  StatusPill,
  Table,
  formatDateTime,
  formatNumber,
  formatAud,
  formatSignedNumber,
  todayIso,
  useToast,
  type ComboboxOption,
  type TableColumn,
} from '@solara/ui';
import {
  LEDGER_EVENT_LABELS,
  LEDGER_EVENT_TYPES,
  useCompanyCredits,
  useLedgerCompanyLoader,
  useLedgerEntries,
  useLedgerExport,
  useLedgerSummary,
  type LedgerEntryItem,
  type LedgerFilters,
} from './api';
import { PERIOD_LABELS, PERIOD_PRESETS, presetRange, type PeriodPreset } from './period';

const PAGE_SIZE = 20;

/** Where a row click goes (S16 transaction or S14-A adjustment); null = not clickable. */
export function entryHref(row: Pick<LedgerEntryItem, 'target'>): string | null {
  if (!row.target) return null;
  return row.target.type === 'adjustment' ? `/ledger/adjustments/${row.target.id}` : `/transactions/${row.target.id}`;
}

/** S14 STC usage ledger (`/ledger`). Search, filters, period and page live in the URL. */
export default function LedgerPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const canAdjust = useCan('platform.ledger.adjust');
  const today = todayIso(timeZone);

  const preset = (PERIOD_PRESETS as readonly string[]).includes(params.get('period') ?? '') ? (params.get('period') as PeriodPreset) : 'month';
  const range = preset === 'custom' ? { from: params.get('from') ?? undefined, to: params.get('to') ?? undefined } : (presetRange(preset, today) ?? {});
  const page = Math.max(1, Number(params.get('page')) || 1);
  const companyId = params.get('companyId') ?? undefined;
  const filters: LedgerFilters = {
    q: params.get('q') ?? undefined,
    eventType: params.get('eventType') ?? undefined,
    companyId,
    from: range.from,
    to: range.to,
    page,
    pageSize: PAGE_SIZE,
  };
  const summary = useLedgerSummary({ companyId, from: range.from, to: range.to });
  const entries = useLedgerEntries(filters);
  const credits = useCompanyCredits(companyId ?? null);
  const exportCsv = useLedgerExport();
  const loadCompanies = useLedgerCompanyLoader();

  const update = (next: Record<string, string | undefined>, resetPage = true) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    if (resetPage) merged.delete('page');
    setParams(merged, { replace: true });
  };
  const hasFilters = !!(filters.q || filters.eventType || companyId || preset !== 'month');
  const clearFilters = () => update({ q: undefined, eventType: undefined, companyId: undefined, period: undefined, from: undefined, to: undefined });

  const companyOption: ComboboxOption | null = summary.data?.company
    ? { value: summary.data.company.id, label: `${summary.data.company.tradingName} (${summary.data.company.code})` }
    : null;

  const columns = useMemo<TableColumn<LedgerEntryItem>[]>(
    () => [
      {
        id: 'entry',
        header: 'Entry',
        cell: (r) => (
          <div>
            <b>{r.reference}</b>
            <small className="block">{formatDateTime(r.occurredAt, timeZone)}</small>
          </div>
        ),
      },
      {
        id: 'company',
        header: 'Company',
        cell: (r) => (
          <div>
            {r.company.tradingName}
            {r.jobNumber ? <small className="block">{r.jobNumber}</small> : null}
          </div>
        ),
      },
      { id: 'event', header: 'Event', cell: (r) => r.eventLabel },
      { id: 'units', header: 'Units', align: 'right', cell: (r) => (r.eventType === 'credit_adjustment' ? formatSignedNumber(r.units) : formatNumber(r.units)) },
      { id: 'amount', header: 'Amount', align: 'right', cell: (r) => formatAud(r.amountCents) },
      { id: 'status', header: 'Status', cell: (r) => <StatusPill domain="ledger" value={r.status} /> },
    ],
    [timeZone],
  );

  const kpiValue = (value: number | undefined) => (summary.isError ? '—' : formatNumber(value ?? 0));
  const kpiCaption = (text: string) => (summary.isError ? 'Unavailable' : text);
  const adjustHref = companyId ? `/companies/${companyId}/credits/adjust` : '/ledger/adjust';

  const onExport = async () => {
    try {
      await exportCsv.mutateAsync({ q: filters.q, eventType: filters.eventType, companyId, from: range.from, to: range.to });
      toast.success('Ledger export downloaded');
    } catch (error) {
      toast.error(isApiError(error, 'EXPORT_TOO_LARGE') ? 'Narrow the date range to export fewer rows.' : isApiError(error) ? error.message : 'The export failed. Try again.');
    }
  };

  return (
    <Page>
      <PageHeading
        title="STC usage ledger"
        description="Trace every paid unit, reservation, reversal and credit adjustment."
        actions={
          canAdjust ? (
            <ButtonLink to={adjustHref} variant="primary" icon={SlidersHorizontal}>
              Adjust credits
            </ButtonLink>
          ) : null
        }
      />
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi label="Paid STCs" icon={Ticket} tone="g" loading={summary.isPending} value={kpiValue(summary.data?.paidUnits)} caption={kpiCaption(summary.data?.company?.tradingName ?? 'All companies')} />
        <Kpi
          label="Reserved"
          icon={Clock4}
          tone="b"
          loading={summary.isPending}
          value={kpiValue(summary.data?.reservedUnits)}
          caption={kpiCaption(`Across ${formatNumber(summary.data?.reservedJobCount ?? 0)} ${summary.data?.reservedJobCount === 1 ? 'job' : 'jobs'}`)}
        />
        <Kpi label="Reversed" icon={Undo2} tone="y" loading={summary.isPending} value={kpiValue(summary.data?.reversedUnits)} caption={kpiCaption('This period')} />
        <Kpi label="Active credits" icon={Wallet} tone="n" loading={summary.isPending} value={kpiValue(summary.data?.availableCredits)} caption={kpiCaption('Available to use')} />
        <Kpi label="Estimated STCs" icon={BookOpen} tone="v" loading={summary.isPending} value={kpiValue(summary.data?.estimatedUnits)} caption={kpiCaption('Current job estimates • not billed')} />
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <SearchInput defaultValue={filters.q ?? ''} placeholder="Search reference or company" onDebouncedChange={(q) => update({ q: q.length >= 2 ? q : undefined })} />
        <FilterSelect
          label="Event type"
          value={filters.eventType ?? ''}
          onChange={(eventType) => update({ eventType: eventType || undefined })}
          options={[{ value: '', label: 'Event type' }, ...LEDGER_EVENT_TYPES.map((t) => ({ value: t, label: LEDGER_EVENT_LABELS[t] }))]}
        />
        <div className="w-72">
          <Combobox
            aria-label="Company"
            placeholder="Company"
            value={companyId ?? null}
            selectedOption={companyOption}
            minChars={0}
            loadOptions={async (q) => (await loadCompanies(q)).map((c) => ({ value: c.id, label: `${c.tradingName} (${c.code})`, description: c.status === 'active' ? undefined : c.status }))}
            onChange={(value) => update({ companyId: value ?? undefined })}
          />
        </div>
        <FilterSelect
          label="Period"
          value={preset}
          onChange={(value) => update({ period: value === 'month' ? undefined : value, from: undefined, to: undefined })}
          options={PERIOD_PRESETS.map((p) => ({ value: p, label: PERIOD_LABELS[p] })).sort((a, b) => (a.value === 'month' ? -1 : b.value === 'month' ? 1 : 0))}
        />
        {preset === 'custom' ? (
          <DateRangePicker
            label="Dates"
            value={{ from: range.from ?? null, to: range.to ?? null }}
            max={today}
            onChange={(r) => update({ from: r.from ?? undefined, to: r.to ?? undefined })}
          />
        ) : null}
      </div>

      {companyId && credits.data ? (
        <Panel title="Company position" description={`${credits.data.company.tradingName} (${credits.data.company.code})`}>
          <KeyValueList>
            <KeyValue label="Available credits" value={`${formatNumber(credits.data.availableUnits)} units`} />
            <KeyValue label="Reserved" value={`${formatNumber(credits.data.reservedUnits)} units`} />
            <KeyValue label="Used" value={`${formatNumber(credits.data.usedUnits)} units`} />
            <KeyValue label="Estimated STCs (not billed)" value={formatNumber(credits.data.estimatedUnits)} />
          </KeyValueList>
          {credits.data.pendingAdjustments.length ? (
            <Alert tone="y" title="Adjustments awaiting approval">
              {credits.data.pendingAdjustments.map((a) => `${a.reference} (${formatSignedNumber(a.units)} units)`).join(', ')}
            </Alert>
          ) : null}
        </Panel>
      ) : null}

      <Panel
        title="Ledger entries"
        actions={
          <Button icon={Download} onClick={() => void onExport()} pending={exportCsv.isPending} disabled={!entries.data || entries.data.total === 0}>
            Export CSV
          </Button>
        }
        flush
      >
        {entries.isError ? (
          <ErrorState error={entries.error} title="Ledger unavailable" onRetry={() => void entries.refetch()} retrying={entries.isFetching} />
        ) : (
          <>
            <Table
              caption="Ledger entries"
              columns={columns}
              rows={entries.data?.items ?? []}
              getRowId={(r) => `${r.rowType}:${r.id}`}
              getRowHref={(r) => entryHref(r)}
              onRowClick={(r) => {
                const href = entryHref(r);
                if (href) navigate(href);
              }}
              loading={entries.isPending}
              skeletonRows={5}
              empty={
                hasFilters ? (
                  <NoResultsState description="No ledger entries match these filters." onClear={clearFilters} />
                ) : (
                  <EmptyState title="No ledger entries in this period." compact />
                )
              }
            />
            {entries.data && entries.data.total > 0 ? (
              <Pagination page={page} pageSize={PAGE_SIZE} total={entries.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="entries" />
            ) : null}
          </>
        )}
      </Panel>
    </Page>
  );
}
