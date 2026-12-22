import { useMemo, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AlertTriangle, ArrowUpRight, Building2, Plus, Receipt, Ticket } from 'lucide-react';
import { useCan, useMe } from '@solara/api-client/react';
import {
  AreaChart,
  ButtonLink,
  DateRangePicker,
  DonutChart,
  EmptyState,
  ErrorState,
  FilterSelect,
  Kpi,
  Page,
  PageHeading,
  Panel,
  Skeleton,
  StatusPill,
  Table,
  formatAud,
  formatAudWhole,
  formatDate,
  formatNumber,
  todayIso,
  type TableColumn,
} from '@solara/ui';
import {
  JOB_TYPES,
  useCompaniesByPlan,
  useCompanyActivity,
  useDashboardSummary,
  useJobsByStatus,
  usePaidUnitsSeries,
  usePlanOptions,
  type CompanyActivityRow,
  type DashboardFilters,
  type PaidUnitsPoint,
} from './api';
import { PERIOD_LABELS, PERIOD_PRESETS, presetRange, readPreset } from './period';
import { STATE_NAMES } from '../companies/labels';

/** Chart category label for a bucket start date. */
export function bucketLabel(date: string, interval: 'day' | 'week' | 'month'): string {
  if (interval === 'month') {
    const [y, m] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-AU', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  return formatDate(date, { year: false });
}

/** S02 description: "{Month} performance across all Australian companies." for a range inside one month. */
export function overviewDescription(from: string | undefined, to: string | undefined): string {
  if (from && to && from.slice(0, 7) === to.slice(0, 7)) {
    const [y, m] = from.split('-').map(Number);
    const month = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-AU', { month: 'long', timeZone: 'UTC' });
    return `${month} performance across all Australian companies.`;
  }
  return 'Performance across all Australian companies for the selected period.';
}

/** Query string of the selected range for drill-down links ("&from=…&to=…"). */
function rangeQuery(range: { from?: string; to?: string }): string {
  return `${range.from ? `&from=${range.from}` : ''}${range.to ? `&to=${range.to}` : ''}`;
}

/** S02 Platform overview (`/dashboard`): platform aggregates only, never job or customer details. */
export default function DashboardPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const today = todayIso(timeZone);
  const canSeePayments = useCan('platform.payments.read');
  const canSeeCompanies = useCan('platform.companies.read');
  const canSeeReports = useCan('platform.reports.read');
  const canSeeLedger = useCan('platform.ledger.read');
  const canAddCompany = useCan('platform.companies.manage');

  const preset = readPreset(params.get('period'));
  const range = preset === 'custom' ? { from: params.get('from') ?? undefined, to: params.get('to') ?? undefined } : (presetRange(preset, today) ?? {});
  const filters: DashboardFilters = { from: range.from, to: range.to, planId: params.get('planId') ?? undefined, jobType: params.get('jobType') ?? undefined };
  const summary = useDashboardSummary(filters);
  const series = usePaidUnitsSeries(filters);
  const plans = useCompaniesByPlan(filters);
  const jobs = useJobsByStatus(filters);
  const activity = useCompanyActivity(filters);
  const planOptions = usePlanOptions(canSeeCompanies);

  const update = (next: Record<string, string | undefined>) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    setParams(merged, { replace: true });
  };

  const s = summary.data;
  const value = (v: string) => (summary.isError ? '—' : v);

  const chartData = useMemo(
    () => (series.data?.points ?? []).map((p: PaidUnitsPoint) => ({ ...p, label: bucketLabel(p.date, series.data!.interval) })),
    [series.data],
  );

  const columns = useMemo<TableColumn<CompanyActivityRow>[]>(
    () => [
      {
        id: 'company',
        header: 'Company',
        cell: (r) => (
          <div>
            <b>{r.tradingName}</b>
            <small className="block">{r.state ? `${STATE_NAMES[r.state] ?? r.state} • ${r.code}` : r.code}</small>
          </div>
        ),
      },
      { id: 'plan', header: 'Plan', cell: (r) => r.planName ?? 'No plan' },
      { id: 'valid', header: 'Valid until', cell: (r) => (r.validUntil ? formatDate(r.validUntil) : '—') },
      { id: 'paid', header: 'Paid STCs', align: 'right', cell: (r) => formatNumber(r.paidStcs) },
      { id: 'fees', header: 'Service fees', align: 'right', cell: (r) => formatAud(r.serviceFeesCents) },
      { id: 'status', header: 'Status', cell: (r) => <StatusPill domain="company" value={r.displayStatus} /> },
    ],
    [],
  );

  return (
    <Page>
      <PageHeading
        title="Platform overview"
        description={overviewDescription(range.from, range.to)}
        actions={
          canAddCompany ? (
            <ButtonLink variant="primary" icon={Plus} to="/companies/new">
              Add company
            </ButtonLink>
          ) : null
        }
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <FilterSelect
          label="Period"
          value={preset}
          onChange={(v) => update({ period: v === 'month' ? undefined : v, from: undefined, to: undefined })}
          options={PERIOD_PRESETS.map((p) => ({ value: p, label: p === 'month' ? 'Month to date' : PERIOD_LABELS[p] }))}
        />
        {preset === 'custom' ? (
          <DateRangePicker label="Dates" value={{ from: range.from ?? null, to: range.to ?? null }} max={today} onChange={(r) => update({ from: r.from ?? undefined, to: r.to ?? undefined })} />
        ) : null}
        {canSeeCompanies ? (
          <FilterSelect
            label="Plan"
            value={filters.planId ?? ''}
            onChange={(planId) => update({ planId: planId || undefined })}
            options={[{ value: '', label: 'All plans' }, ...(planOptions.data?.items ?? []).map((p) => ({ value: p.planId, label: p.planName }))]}
          />
        ) : null}
        <FilterSelect
          label="Job type"
          value={filters.jobType ?? ''}
          onChange={(jobType) => update({ jobType: jobType || undefined })}
          options={[{ value: '', label: 'All job types' }, ...JOB_TYPES.map((t) => ({ value: t.value, label: t.label }))]}
        />
      </div>

      {summary.isError ? <ErrorState error={summary.error} title="Overview unavailable" onRetry={() => void summary.refetch()} retrying={summary.isFetching} /> : null}
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiLink to={canSeeCompanies ? '/companies?status=active' : null} label="Active companies">
          <Kpi
            label="Active companies"
            icon={Building2}
            tone="g"
            loading={summary.isPending}
            value={value(formatNumber(s?.activeCompanies ?? 0))}
            caption={`Across ${formatNumber(s?.regions ?? 0)} ${s?.regions === 1 ? 'state' : 'states'}`}
          />
        </KpiLink>
        <KpiLink to={canSeeLedger ? `/ledger?eventType=export_paid&period=custom${rangeQuery(range)}` : null} label="Paid STCs">
          <Kpi
            label="Paid STCs"
            icon={Ticket}
            tone="b"
            loading={summary.isPending}
            value={value(formatNumber(s?.paidStcs ?? 0))}
            caption={`PV ${formatNumber(s?.pvStcs ?? 0)} • battery ${formatNumber(s?.batteryStcs ?? 0)}`}
          />
        </KpiLink>
        <KpiLink to={canSeeReports ? `/reports?period=custom${rangeQuery(range)}` : null} label="Net receipts">
          <Kpi
            label="Net receipts"
            icon={Receipt}
            tone="y"
            loading={summary.isPending}
            value={value(formatAudWhole(s?.netReceiptsCents ?? 0))}
            caption={`After ${formatAudWhole(s?.refundsCents ?? 0)} in refunds`}
          />
        </KpiLink>
        <KpiLink to={canSeePayments ? `/transactions?status=failed${rangeQuery(range)}` : null} label="Failed payments">
          <Kpi
            label="Failed payments"
            icon={AlertTriangle}
            tone={s && s.needInvestigation > 0 ? 'r' : 'g'}
            loading={summary.isPending}
            value={value(formatNumber(s?.failedPayments ?? 0))}
            caption={`${formatNumber(s?.needInvestigation ?? 0)} need investigation`}
          />
        </KpiLink>
      </div>

      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <Panel title="Paid STCs" description={`Estimated STCs (not billed): ${formatNumber(s?.estimatedStcs ?? 0)}. Estimates are never added to paid totals.`}>
          {series.isError ? (
            <ErrorState error={series.error} title="Chart unavailable" onRetry={() => void series.refetch()} retrying={series.isFetching} />
          ) : !series.data ? (
            <Skeleton className="h-56" />
          ) : (
            <AreaChart
              data={chartData}
              xKey="label"
              categoryLabel={series.data.interval === 'month' ? 'Month' : series.data.interval === 'week' ? 'Week starting' : 'Date'}
              series={[
                { key: 'paidUnits', label: 'Paid STCs' },
                { key: 'estimatedUnits', label: 'Estimated (not billed)' },
              ]}
              summary={`Paid STCs per ${series.data.interval} from ${formatDate(series.data.range.from)} to ${formatDate(series.data.range.to)}: ${formatNumber(chartData.reduce((n, p) => n + p.paidUnits, 0))} in total.`}
              showLegend
            />
          )}
        </Panel>
        <Panel title="Companies by plan">
          {plans.isError ? (
            <ErrorState error={plans.error} title="Unavailable" onRetry={() => void plans.refetch()} retrying={plans.isFetching} />
          ) : !plans.data ? (
            <Skeleton className="h-56" />
          ) : plans.data.total === 0 ? (
            <EmptyState title="No companies yet." compact />
          ) : (
            <DonutChart
              data={plans.data.items.map((p) => ({ label: p.planName, value: p.companies }))}
              totalLabel="Companies"
              summary={plans.data.items.map((p) => `${p.planName}: ${p.companies}`).join(', ')}
            />
          )}
        </Panel>
      </div>

      <Panel title="Jobs by status" description="Counts only, across all companies.">
        {jobs.isError ? (
          <ErrorState error={jobs.error} title="Unavailable" onRetry={() => void jobs.refetch()} retrying={jobs.isFetching} />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {(jobs.data?.items ?? []).map((j) => (
              <li key={j.state} className="grid gap-1.5 rounded-lg border p-3">
                <StatusPill domain="jobAggregate" value={j.state} params={{ label: j.label }} />
                <b className="text-2xl">{formatNumber(j.count)}</b>
              </li>
            ))}
            {jobs.isPending ? <Skeleton className="h-20 sm:col-span-3 xl:col-span-6" /> : null}
          </ul>
        )}
      </Panel>

      <Panel
        title="Company activity"
        description="Companies with the latest payments and refunds in the period."
        flush
        actions={
          canSeeCompanies ? (
            <ButtonLink variant="link" icon={ArrowUpRight} to="/companies">
              All companies
            </ButtonLink>
          ) : null
        }
      >
        {activity.isError ? (
          <ErrorState error={activity.error} title="Unavailable" onRetry={() => void activity.refetch()} retrying={activity.isFetching} />
        ) : (
          <Table
            caption="Company activity"
            columns={columns}
            rows={activity.data?.items ?? []}
            getRowId={(r) => r.companyId}
            getRowHref={canSeeCompanies ? (r) => `/companies/${r.companyId}` : undefined}
            onRowClick={canSeeCompanies ? (r) => navigate(`/companies/${r.companyId}`) : undefined}
            loading={activity.isPending}
            skeletonRows={4}
            empty={<EmptyState title="No billable activity in this period." compact />}
          />
        )}
      </Panel>
    </Page>
  );
}

/** KPI card that drills down to the filtered list (S02 "Click →"); plain when the user cannot open the target. */
function KpiLink({ to, children }: { to: string | null; label: string; children: ReactNode }) {
  if (!to) return <>{children}</>;
  return (
    <Link to={to} className="block no-underline" style={{ color: 'inherit' }}>
      {children}
    </Link>
  );
}
