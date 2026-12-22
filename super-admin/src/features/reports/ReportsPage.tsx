import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AlertTriangle, ChevronDown, Download, Receipt, Scale, Ticket } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  BarChart,
  Button,
  Combobox,
  DateRangePicker,
  EmptyState,
  ErrorState,
  FilterSelect,
  KeyValue,
  KeyValueList,
  Kpi,
  Menu,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Skeleton,
  StatusPill,
  Table,
  formatAud,
  formatAudWhole,
  formatDate,
  formatNumber,
  formatRateCents,
  todayIso,
  useToast,
  type ComboboxOption,
  type SortState,
  type TableColumn,
} from '@solara/ui';
import {
  COMPANY_REPORT_SORTS,
  JOB_TYPES,
  REPORT_EXPORT_SECTIONS,
  useCompanyLoader,
  useCompanyReport,
  usePlanOptions,
  useRateVersions,
  useReportDaily,
  useReportExport,
  useReportSummary,
  type CompanyReportRow,
  type RateVersionRow,
  type ReportExportSection,
  type ReportFilters,
} from './api';
import { PERIOD_LABELS, PERIOD_PRESETS, presetRange, readPreset } from './period';
import { PilotMeasuresPanel } from './PilotMeasuresPanel';

const PAGE_SIZE = 10;

/** `sort=paidUnits:desc` → table sort state (falls back to company code, newest first). */
export function readSort(value: string | null): { column: string; direction: 'asc' | 'desc' } {
  const [column, direction] = (value ?? '').split(':');
  if ((COMPANY_REPORT_SORTS as readonly string[]).includes(column) && (direction === 'asc' || direction === 'desc')) return { column, direction };
  return { column: 'code', direction: 'desc' };
}

function bucketLabel(date: string, interval: 'day' | 'week' | 'month'): string {
  if (interval === 'month') {
    const [y, m] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-AU', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  return formatDate(date, { year: false });
}

/** S19 Platform reports (`/reports`). Filters live in the URL. */
export default function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const today = todayIso(timeZone);
  const toast = useToast();
  const canSeeCompanies = useCan('platform.companies.read');
  const canSeePayments = useCan('platform.payments.read');

  const preset = readPreset(params.get('period'));
  const range = preset === 'custom' ? { from: params.get('from') ?? undefined, to: params.get('to') ?? undefined } : (presetRange(preset, today) ?? {});
  const companyId = params.get('companyId') ?? undefined;
  const filters: ReportFilters = {
    from: range.from,
    to: range.to,
    planId: params.get('planId') ?? undefined,
    jobType: params.get('jobType') ?? undefined,
    companyId,
    basis: params.get('basis') === 'installation' ? 'installation' : undefined,
  };
  const page = Math.max(1, Number(params.get('page')) || 1);
  const sort = readSort(params.get('sort'));
  const summary = useReportSummary(filters);
  const daily = useReportDaily(filters);
  const companies = useCompanyReport({ ...filters, page, pageSize: PAGE_SIZE, sort: `${sort.column}:${sort.direction}` });
  const rates = useRateVersions(filters);
  const planOptions = usePlanOptions(canSeeCompanies);
  const loadCompanies = useCompanyLoader();
  const exportCsv = useReportExport();
  const [pickedCompany, setPickedCompany] = useState<ComboboxOption | null>(null);

  const update = (next: Record<string, string | undefined>, resetPage = true) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    if (resetPage) merged.delete('page');
    setParams(merged, { replace: true });
  };

  const companyRow = companies.data?.items.find((c) => c.companyId === companyId);
  const companyOption: ComboboxOption | null =
    pickedCompany?.value === companyId ? pickedCompany : companyRow ? { value: companyRow.companyId, label: `${companyRow.tradingName} (${companyRow.code})` } : null;

  const s = summary.data;
  const v = (text: string) => (summary.isError ? '—' : text);

  const chartData = useMemo(() => (daily.data?.points ?? []).map((p) => ({ ...p, label: bucketLabel(p.date, daily.data!.interval) })), [daily.data]);

  const companyColumns = useMemo<TableColumn<CompanyReportRow>[]>(
    () => [
      {
        id: 'code',
        header: 'Company',
        sortable: true,
        cell: (r) => (
          <div>
            {canSeeCompanies ? <Link to={`/companies/${r.companyId}`}>{r.tradingName}</Link> : <b>{r.tradingName}</b>}
            <small className="block">
              {r.code}
              {r.state ? ` • ${r.state}` : ''}
            </small>
          </div>
        ),
      },
      { id: 'plan', header: 'Plan', cell: (r) => r.planName ?? 'No plan' },
      { id: 'validUntil', header: 'Valid until', sortable: true, cell: (r) => (r.validUntil ? formatDate(r.validUntil) : '—') },
      { id: 'paidUnits', header: 'Paid STCs', sortable: true, align: 'right', firstSortDirection: 'desc', cell: (r) => formatNumber(r.paidStcs) },
      { id: 'estimated', header: 'Estimated (not billed)', align: 'right', cell: (r) => formatNumber(r.estimatedStcs) },
      { id: 'serviceFees', header: 'Service fees', sortable: true, align: 'right', firstSortDirection: 'desc', cell: (r) => formatAud(r.serviceFeesCents) },
      { id: 'status', header: 'Status', sortable: true, cell: (r) => <StatusPill domain="company" value={r.displayStatus} /> },
    ],
    [canSeeCompanies],
  );

  const rateColumns: TableColumn<RateVersionRow>[] = [
    { id: 'label', header: 'Rate version', cell: (r) => <b>{r.label}</b> },
    { id: 'pv', header: 'PV rate', align: 'right', cell: (r) => (r.pvRateCents === null ? '—' : formatRateCents(r.pvRateCents)) },
    { id: 'battery', header: 'Battery rate', align: 'right', cell: (r) => (r.batteryRateCents === null ? '—' : formatRateCents(r.batteryRateCents)) },
    { id: 'units', header: 'Paid STCs', align: 'right', cell: (r) => formatNumber(r.paidUnits) },
    { id: 'captured', header: 'Captured', align: 'right', cell: (r) => formatAud(r.capturedCents) },
    { id: 'refunds', header: 'Refunds', align: 'right', cell: (r) => formatAud(-r.refundsCents) },
    { id: 'net', header: 'Net', align: 'right', cell: (r) => formatAud(r.netCents) },
  ];

  const onExport = async (section: ReportExportSection) => {
    try {
      await exportCsv.mutateAsync({ section, ...filters });
      toast.success('Report export downloaded');
    } catch (error) {
      toast.error(isApiError(error, 'EXPORT_TOO_LARGE') ? 'Narrow the date range to export fewer rows.' : isApiError(error) ? error.message : 'The export failed. Try again.');
    }
  };

  const sortState: SortState = { key: sort.column, direction: sort.direction };

  return (
    <Page>
      <PageHeading
        title="Platform reports"
        description="Review paid volume, net receipts and adjustments by rate version."
        actions={
          <Menu
            label="Export CSV"
            items={REPORT_EXPORT_SECTIONS.map((section) => ({ id: section.id, label: section.label, onSelect: () => void onExport(section.id) }))}
            trigger={(props) => (
              <Button {...props} icon={Download} iconAfter={ChevronDown} pending={exportCsv.isPending}>
                Export CSV
              </Button>
            )}
          />
        }
      />

      <div className="flex flex-wrap items-center gap-2.5">
        <FilterSelect
          label="Period"
          value={preset}
          onChange={(value) => update({ period: value === 'month' ? undefined : value, from: undefined, to: undefined })}
          options={PERIOD_PRESETS.map((p) => ({ value: p, label: p === 'month' ? 'Month to date' : PERIOD_LABELS[p] }))}
        />
        {preset === 'custom' ? (
          <DateRangePicker label="Dates" value={{ from: range.from ?? null, to: range.to ?? null }} max={today} onChange={(r) => update({ from: r.from ?? undefined, to: r.to ?? undefined })} />
        ) : null}
        {canSeeCompanies ? (
          <>
            <FilterSelect
              label="Plan"
              value={filters.planId ?? ''}
              onChange={(planId) => update({ planId: planId || undefined })}
              options={[{ value: '', label: 'All plans' }, ...(planOptions.data?.items ?? []).map((p) => ({ value: p.planId, label: p.planName }))]}
            />
            <div className="w-72">
              <Combobox
                aria-label="Company"
                placeholder="All companies"
                value={companyId ?? null}
                selectedOption={companyOption}
                minChars={0}
                loadOptions={async (q) => (await loadCompanies(q)).map((c) => ({ value: c.id, label: `${c.tradingName} (${c.code})` }))}
                onChange={(value, option) => {
                  setPickedCompany(option);
                  update({ companyId: value ?? undefined });
                }}
              />
            </div>
          </>
        ) : null}
        <FilterSelect
          label="Job type"
          value={filters.jobType ?? ''}
          onChange={(jobType) => update({ jobType: jobType || undefined })}
          options={[{ value: '', label: 'All job types' }, ...JOB_TYPES.map((t) => ({ value: t.value, label: t.label }))]}
        />
        <FilterSelect
          label="Units by"
          value={filters.basis ?? 'transaction'}
          onChange={(basis) => update({ basis: basis === 'installation' ? basis : undefined })}
          options={[
            { value: 'transaction', label: 'Payment date' },
            { value: 'installation', label: 'Installation date' },
          ]}
        />
      </div>

      {summary.isError ? <ErrorState error={summary.error} title="Report unavailable" onRetry={() => void summary.refetch()} retrying={summary.isFetching} /> : null}
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Paid STCs" icon={Ticket} tone="b" loading={summary.isPending} value={v(formatNumber(s?.paidStcs ?? 0))} caption={`PV ${formatNumber(s?.pvStcs ?? 0)} • battery ${formatNumber(s?.batteryStcs ?? 0)}`} />
        <Kpi label="Net receipts" icon={Receipt} tone="g" loading={summary.isPending} value={v(formatAudWhole(s?.netReceiptsCents ?? 0))} caption={`${formatNumber(s?.activeCompanies ?? 0)} active companies`} />
        <Kpi
          label="Failed payments"
          icon={AlertTriangle}
          tone={s && s.needInvestigation > 0 ? 'r' : 'g'}
          loading={summary.isPending}
          value={v(formatNumber(s?.failedPayments ?? 0))}
          caption={`${formatNumber(s?.needInvestigation ?? 0)} need investigation`}
        />
        <Kpi
          label="Open discrepancies"
          icon={Scale}
          tone={s && s.openDiscrepancies > 0 ? 'y' : 'g'}
          loading={summary.isPending}
          value={v(formatNumber(s?.openDiscrepancies ?? 0))}
          caption={canSeePayments && s && s.openDiscrepancies > 0 ? <Link to="/transactions?tab=attention">Resolve in Transactions</Link> : 'Reconciliation items'}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <Panel
          title={filters.basis === 'installation' ? 'Paid STCs by installation date' : 'Paid STCs'}
          description={`Estimated STCs (not billed) in the period: ${formatNumber(s?.estimatedStcs ?? 0)}. Estimates are never added to paid usage.`}
        >
          {daily.isError ? (
            <ErrorState error={daily.error} title="Chart unavailable" onRetry={() => void daily.refetch()} retrying={daily.isFetching} />
          ) : !daily.data ? (
            <Skeleton className="h-56" />
          ) : (
            <BarChart
              data={chartData}
              xKey="label"
              stacked
              categoryLabel={daily.data.interval === 'month' ? 'Month' : daily.data.interval === 'week' ? 'Week starting' : 'Date'}
              series={[
                { key: 'pvUnits', label: 'PV' },
                { key: 'batteryUnits', label: 'Battery' },
              ]}
              summary={`Paid STCs per ${daily.data.interval}: ${formatNumber(chartData.reduce((n, p) => n + p.paidUnits, 0))} in total.`}
              showLegend
            />
          )}
        </Panel>
        <Panel title="Revenue reconciliation" description="Cash basis, by transaction date.">
          {s ? (
            <KeyValueList>
              <KeyValue label="Captured" value={formatAud(s.capturedCents)} />
              <KeyValue label="Refunds" value={formatAud(-s.refundsCents)} />
              <KeyValue label="Net receipts" value={<b>{formatAud(s.netReceiptsCents)}</b>} />
              <KeyValue label="GST" value={s.taxCents === null ? 'Not shown until the tax treatment is confirmed' : formatAud(s.taxCents)} />
              <KeyValue label="Failed attempts" value={formatNumber(s.failedPayments)} />
              <KeyValue label="Open discrepancies" value={formatNumber(s.openDiscrepancies)} />
            </KeyValueList>
          ) : (
            <Skeleton className="h-48" />
          )}
        </Panel>
      </div>

      <Panel title="Company breakdown" flush>
        {companies.isError ? (
          <ErrorState error={companies.error} title="Breakdown unavailable" onRetry={() => void companies.refetch()} retrying={companies.isFetching} />
        ) : (
          <>
            <Table
              caption="Company breakdown"
              columns={companyColumns}
              rows={companies.data?.items ?? []}
              getRowId={(r) => r.companyId}
              sort={sortState}
              onSortChange={(next) => update({ sort: `${next.key}:${next.direction}` })}
              loading={companies.isPending}
              skeletonRows={5}
              empty={<EmptyState title="No companies match these filters." compact />}
            />
            {companies.data && companies.data.total > 0 ? (
              <Pagination page={page} pageSize={PAGE_SIZE} total={companies.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="companies" />
            ) : null}
          </>
        )}
      </Panel>

      <Panel title="Rate versions" description="Paid usage and receipts by the plan rate version recorded on each quote and payment." flush>
        {rates.isError ? (
          <ErrorState error={rates.error} title="Rate versions unavailable" onRetry={() => void rates.refetch()} retrying={rates.isFetching} />
        ) : (
          <Table
            caption="Rate versions"
            columns={rateColumns}
            rows={rates.data?.items ?? []}
            getRowId={(r) => r.planVersionId}
            loading={rates.isPending}
            skeletonRows={3}
            empty={<EmptyState title="No paid usage in this period." compact />}
          />
        )}
      </Panel>

      <PilotMeasuresPanel from={range.from} to={range.to} companyId={companyId} />
    </Page>
  );
}
