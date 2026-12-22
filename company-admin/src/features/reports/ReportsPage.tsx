import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowRight, CalendarDays, Check, Clock4, Download, RotateCcw, Ticket, Users } from 'lucide-react';
import { downloadExport, isApiError, type Query } from '@solara/api-client';
import { useApiClient, useAuth, useCan } from '@solara/api-client/react';
import {
  AreaChart,
  Button,
  ButtonLink,
  DonutChart,
  EmptyState,
  ErrorState,
  Kpi,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  StatusPill,
  Table,
  formatDate,
  formatDateRange,
  formatDecimal,
  formatNumber,
  formatPercent,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { kw } from '../jobs/labels';
import { chartSummary, companyTimeZone, rangeFromParams, rangeLabel, REPORT_PRESETS, type IsoRange } from '../dashboard/range';
import { RangeControl } from '../dashboard/RangeControl';
import { PILOT_ROWS, REASONS, useInstallations, useOperationsReport, type CrewRow, type InstallationRow, type OperationsReport, type PilotBaseline } from './api';

const PAGE_SIZE = 20;

const days = (n: number | null) => (n === null ? '—' : `${formatDecimal(n, { maxDecimals: 1, minDecimals: 1 })} days`);

/** A recorded baseline value in its unit ("62.5%", "57.6 hours", "0.06 per job"). */
export function formatBaseline(b: Pick<PilotBaseline, 'value' | 'unit'>): string {
  const v = Number(b.value);
  if (!Number.isFinite(v)) return '—';
  switch (b.unit) {
    case 'percent':
      return `${formatDecimal(v, { maxDecimals: 1 })}%`;
    case 'hours':
      return `${formatDecimal(v, { maxDecimals: 1 })} hours`;
    case 'per_job':
      return `${formatDecimal(v, { maxDecimals: 2 })} per job`;
    case 'ratio':
      return formatDecimal(v, { maxDecimals: 2 });
    default:
      return formatNumber(v);
  }
}

/** Current values of the pilot measures for the range (BRD p2-43, p2-46, p2-49). */
export function pilotCurrent(r: OperationsReport): Record<(typeof PILOT_ROWS)[number]['measure'], { value: string; detail: string }> {
  const k = r.kpis;
  const p = r.pilotMeasures;
  const totalReturns = r.returnReasons.reduce((a, x) => a + x.count, 0);
  return {
    first_pass_approval_rate: {
      value: k.firstPass.rate === null ? '—' : formatPercent(k.firstPass.rate * 100, { maxDecimals: 1 }),
      detail: `${formatNumber(k.firstPass.approved)} of ${formatNumber(k.firstPass.submissions)} submissions`,
    },
    returns_by_reason: {
      value: formatNumber(totalReturns),
      detail: `Across ${formatNumber(k.returnedJobs.count)} ${k.returnedJobs.count === 1 ? 'job' : 'jobs'}`,
    },
    median_assignment_to_export_hours: {
      value: p.medianAssignmentToExportHours === null ? '—' : `${formatDecimal(p.medianAssignmentToExportHours, { maxDecimals: 1 })} hours`,
      detail: `${formatNumber(k.exportedJobs)} exported ${k.exportedJobs === 1 ? 'job' : 'jobs'}`,
    },
    incomplete_serial_sets_per_job: {
      value: p.incompleteSerialSets.perJob === null ? '—' : `${formatDecimal(p.incompleteSerialSets.perJob, { maxDecimals: 2 })} per job`,
      detail: `${formatNumber(p.incompleteSerialSets.jobs)} of ${formatNumber(p.incompleteSerialSets.submittedJobs)} submitted jobs`,
    },
    upload_retries: {
      value: formatNumber(p.uploadRetries.retries),
      detail: `${formatNumber(p.uploadRetries.uploadsWithRetries)} of ${formatNumber(p.uploadRetries.uploads)} uploads retried`,
    },
  };
}

/** C27 Operations reports with the UI-12 "Installation reports" panel (company-admin-3). */
export default function ReportsPage() {
  const { me } = useAuth();
  const timeZone = companyTimeZone(me);
  const client = useApiClient();
  const toast = useToast();
  const canOperations = useCan('operations.read');
  const canExport = useCan('operations.export');
  const [params, setParams] = useSearchParams();
  const { today, ...range } = rangeFromParams(params, timeZone);
  const page = Math.max(1, Number(params.get('page')) || 1);
  const rangeQuery = useMemo<Query>(() => ({ from: range.from, to: range.to }), [range.from, range.to]);
  const report = useOperationsReport(rangeQuery, canOperations);
  const installations = useInstallations(useMemo(() => ({ ...rangeQuery, page, pageSize: PAGE_SIZE }), [rangeQuery, page]));
  const [exporting, setExporting] = useState<null | 'operations' | 'installations'>(null);

  const setRange = (r: IsoRange) =>
    setParams(new URLSearchParams({ from: r.from, to: r.to }), {
      replace: true,
    });
  const setPage = (p: number) => {
    const next = new URLSearchParams(params);
    if (p > 1) next.set('page', String(p));
    else next.delete('page');
    setParams(next, { replace: true });
  };

  const exportCsv = async (kind: 'operations' | 'installations') => {
    setExporting(kind);
    try {
      await downloadExport(client, `/reports/${kind}/export`, rangeQuery, `${kind}_${range.from}_${range.to}.csv`);
      toast.success(kind === 'operations' ? 'Operations report exported.' : 'Installation report exported.');
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'The export couldn’t be created. Try again.');
    } finally {
      setExporting(null);
    }
  };

  const r = report.data;
  const k = r?.kpis;
  const loading = canOperations && report.isPending;
  const noSubmissions = k ? k.firstPass.submissions === 0 : false;
  const reasons = (r?.returnReasons ?? [])
    .filter((x) => x.count > 0)
    .map((x) => ({
      label: REASONS[x.reason].label,
      value: x.count,
      color: REASONS[x.reason].color,
    }));
  const totalReturns = reasons.reduce((a, x) => a + x.value, 0);
  const current = r ? pilotCurrent(r) : null;

  const crewColumns: TableColumn<CrewRow>[] = [
    {
      id: 'lead',
      header: 'Lead installer',
      cell: (c) => (c.leadInstallerId ? c.name : <span className="text-muted">{c.name}</span>),
    },
    {
      id: 'submitted',
      header: 'Submitted',
      align: 'right',
      cell: (c) => <span className="num">{formatNumber(c.submitted)}</span>,
    },
    {
      id: 'first',
      header: 'First pass',
      align: 'right',
      cell: (c) => <span className="num">{formatNumber(c.firstPass)}</span>,
    },
    {
      id: 'returned',
      header: 'Returned',
      align: 'right',
      cell: (c) => <span className="num">{formatNumber(c.returned)}</span>,
    },
    {
      id: 'median',
      header: 'Median time',
      align: 'right',
      cell: (c) => days(c.medianDays),
    },
  ];

  const installationColumns: TableColumn<InstallationRow>[] = [
    {
      id: 'job',
      header: 'Job',
      cell: (i) => <span className="num font-bold text-brand">{i.jobNumber}</span>,
    },
    {
      id: 'customer',
      header: 'Customer / site',
      cell: (i) => (
        <span className="stack gap-0">
          <b>{i.customerName ?? '—'}</b>
          <span className="text-caption text-muted">{[i.suburb, i.state].filter(Boolean).join(', ') || '—'}</span>
        </span>
      ),
    },
    {
      id: 'date',
      header: 'Installed',
      cell: (i) => formatDate(i.installationDate),
    },
    { id: 'type', header: 'Type', cell: (i) => i.jobType },
    { id: 'pv', header: 'PV capacity', cell: (i) => kw(i.dcKw) ?? 'Not entered' },
    {
      id: 'stcs',
      header: 'Est. STCs',
      align: 'right',
      cell: (i) => (i.indicativeStcs === null ? <span className="text-muted">Unavailable</span> : <span className="num">{formatNumber(i.indicativeStcs)}</span>),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (i) => <StatusPill domain="job" value={i.status} />,
    },
    {
      id: 'view',
      header: 'Action',
      hideHeader: true,
      align: 'right',
      cell: (i) => (
        <ButtonLink to={`/jobs/${i.jobId}/report`} variant="secondary" iconAfter={ArrowRight} aria-label={`View ${i.jobNumber}`}>
          View
        </ButtonLink>
      ),
    },
  ];

  return (
    <Page>
      <PageHeading
        title="Operations reports"
        description="Track job progress, evidence completeness and rework by crew."
        actions={
          canExport && canOperations ? (
            <Button icon={Download} onClick={() => void exportCsv('operations')} pending={exporting === 'operations'} disabled={loading || exporting !== null}>
              Export CSV
            </Button>
          ) : null
        }
      />
      <div className="mb-4">
        <RangeControl range={range} today={today} presets={REPORT_PRESETS} onChange={setRange} maxDays={r?.range.maxDays ?? 366} />
      </div>

      {canOperations ? (
        <>
          {report.isError ? (
            <ErrorState error={report.error} thing="the operations report" onRetry={() => void report.refetch()} retrying={report.isFetching} className="mb-4" />
          ) : null}
          <div className="grid gap-5 mb-5 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              label="First-pass approval"
              icon={Check}
              tone="g"
              loading={loading}
              value={k && k.firstPass.rate !== null ? formatPercent(k.firstPass.rate * 100, { maxDecimals: 0 }) : '—'}
              caption={
                k ? (noSubmissions ? 'No submissions in this period' : `${formatNumber(k.firstPass.approved)} of ${formatNumber(k.firstPass.submissions)} submissions`) : null
              }
            />
            <Kpi
              label="Returned jobs"
              icon={RotateCcw}
              tone="r"
              loading={loading}
              value={k ? (noSubmissions && k.returnedJobs.count === 0 ? '—' : formatNumber(k.returnedJobs.count)) : '—'}
              caption={
                k
                  ? k.returnedJobs.topReason
                    ? `${formatNumber(k.returnedJobs.topReasonCount)} ${REASONS[k.returnedJobs.topReason].label.toLowerCase()} issues`
                    : 'No returns in this period'
                  : null
              }
            />
            <Kpi
              label="Median export time"
              icon={Clock4}
              tone="y"
              loading={loading}
              value={k ? days(k.medianExportDays) : '—'}
              caption={k ? (k.medianExportDays === null ? 'No exports in this period' : 'From assignment') : null}
            />
            <div>
              <Kpi
                label="Total STCs"
                icon={Ticket}
                tone="b"
                loading={loading}
                value={k ? formatNumber(k.totalStcs) : '—'}
                caption={k ? `Indicative quantity${k.unavailableEstimates ? ` • +${formatNumber(k.unavailableEstimates)} unavailable` : ''}` : null}
              />
              <small className="block mt-1 text-caption text-muted">Indicative estimate only. Not a certificate entitlement.</small>
            </div>
          </div>

          <div className="grid gap-5 mb-5 xl:grid-cols-[1.5fr_1fr]">
            <Panel>
              <div className="between mb-1">
                <h2>Jobs created</h2>
                <Pill tone="n" icon={CalendarDays}>
                  {rangeLabel(range, false)}
                </Pill>
              </div>
              <p className="text-muted mb-3">Daily jobs across all crews</p>
              {r ? (
                <AreaChart
                  data={r.jobsCreated}
                  xKey="date"
                  series={[{ key: 'count', label: 'Jobs created' }]}
                  summary={chartSummary(
                    range,
                    r.jobsCreated.reduce<{
                      date: string;
                      count: number;
                    } | null>((best, p) => (p.count > 0 && (!best || p.count > best.count) ? p : best), null),
                  )}
                  categoryLabel="Date"
                  formatCategory={(d) => formatDate(String(d), { year: false })}
                  formatValue={(v) => formatNumber(v)}
                  markLast
                  height={240}
                />
              ) : (
                <div className="skeleton" style={{ height: 240 }} aria-busy="true">
                  <span className="visually-hidden">Loading</span>
                </div>
              )}
            </Panel>
            <Panel>
              <h2 className="mb-3">Reasons for return</h2>
              {r ? (
                totalReturns > 0 ? (
                  <DonutChart
                    data={reasons}
                    total={totalReturns}
                    totalLabel="Total"
                    summary={`Returns by reason: ${reasons.map((x) => `${x.label} ${x.value}`).join(', ')}. Total ${totalReturns}.`}
                  />
                ) : (
                  <DonutChart data={[]} total={0} totalLabel="Total" summary="No returns in this period." />
                )
              ) : (
                <div className="skeleton" style={{ height: 200 }} aria-busy="true">
                  <span className="visually-hidden">Loading</span>
                </div>
              )}
              {r && totalReturns === 0 ? <p className="text-caption text-muted text-center">No returns in this period</p> : null}
            </Panel>
          </div>

          <div className="grid gap-5 mb-5 xl:grid-cols-[1.5fr_1fr]">
            <Panel flush>
              <h2 className="p-4">Crew breakdown</h2>
              <Table
                caption="Crew breakdown"
                columns={crewColumns}
                rows={(r?.crew ?? []).filter((c) => c.submitted > 0 || c.returned > 0)}
                getRowId={(c) => c.leadInstallerId ?? 'none'}
                loading={loading}
                empty={<EmptyState icon={Users} title="No submissions in this period." compact />}
              />
            </Panel>
            <Panel>
              <h2 className="mb-1">Pilot measures</h2>
              <p className="text-muted mb-3">This period beside your approved baselines.</p>
              {r && current ? (
                <div className="table-wrap">
                  <table className="smalltable">
                    <caption className="visually-hidden">Pilot measures and baselines</caption>
                    <thead>
                      <tr>
                        <th scope="col">Measure</th>
                        <th scope="col">This period</th>
                        <th scope="col">Baseline</th>
                      </tr>
                    </thead>
                    <tbody>
                      {PILOT_ROWS.map((row) => {
                        const baseline = r.pilotMeasures.baselines.find((b) => b.measure === row.measure && b.dimension === null);
                        return (
                          <tr key={row.measure}>
                            <th scope="row" className="font-normal">
                              {row.label}
                            </th>
                            <td>
                              <span className="stack gap-0">
                                <b className="num">{current[row.measure].value}</b>
                                <span className="text-caption text-muted">{current[row.measure].detail}</span>
                              </span>
                            </td>
                            <td>
                              {baseline ? (
                                <span className="stack gap-0">
                                  <span className="num">{formatBaseline(baseline)}</span>
                                  <span className="text-caption text-muted">{formatDateRange(baseline.periodStart, baseline.periodEnd)}</span>
                                </span>
                              ) : (
                                <span className="text-muted">Not configured</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="skeleton" style={{ height: 200 }} aria-busy="true">
                  <span className="visually-hidden">Loading</span>
                </div>
              )}
            </Panel>
          </div>
        </>
      ) : null}

      <Panel flush>
        <div className="between p-4">
          <h2>Installation reports</h2>
          {canExport ? (
            <Button
              icon={Download}
              onClick={() => void exportCsv('installations')}
              pending={exporting === 'installations'}
              disabled={installations.isPending || exporting !== null}
            >
              Export CSV
            </Button>
          ) : null}
        </div>
        <Table
          caption="Installation reports"
          columns={installationColumns}
          rows={installations.data?.items ?? []}
          getRowId={(i) => i.jobId}
          getRowHref={(i) => `/jobs/${i.jobId}/report`}
          loading={installations.isPending}
          error={
            installations.isError ? (
              <ErrorState error={installations.error} thing="installation reports" onRetry={() => void installations.refetch()} retrying={installations.isFetching} />
            ) : undefined
          }
          empty={<EmptyState title="No submissions in this period." compact />}
        />
        {installations.data && installations.data.total > 0 ? (
          <div className="p-4">
            <Pagination page={page} pageSize={PAGE_SIZE} total={installations.data.total} noun="installations" onPageChange={setPage} />
          </div>
        ) : null}
      </Panel>
    </Page>
  );
}
