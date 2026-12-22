import { useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { Check, Info, RefreshCcw, RotateCcw } from 'lucide-react';
import { Alert, Button, ButtonLink, Checkbox, DateInput, Field, formatNumber, KeyValue, KeyValueList, Page, PageHeading, Panel, Select, SkeletonText, useDebouncedValue } from '@solara/ui';
import { historyText, withHistoryText } from '../../lib/historyText';
import { useJobCounts, useJobFilterOptions, useJobs, type JobFilters, type JobTab } from './api';
import { applyFilters, filtersFromSearch, filtersToQuery, JOB_TABS, JOB_TYPE_LABELS, STATUS_FILTER_OPTIONS } from './labels';

function CheckList({
  legend,
  options,
  value,
  onChange,
  empty,
  disabled,
}: {
  legend: string;
  options: Array<{ value: string; label: string }>;
  value: string[];
  onChange: (v: string[]) => void;
  empty: ReactNode;
  disabled?: boolean;
}) {
  return (
    <fieldset className="stack gap-1.5" disabled={disabled}>
      <legend className="mb-1 font-semibold">{legend}</legend>
      {options.length === 0 ? <p className="text-caption text-muted">{empty}</p> : null}
      {options.map((o) => (
        <Checkbox
          key={o.value}
          label={o.label}
          checked={value.includes(o.value)}
          onChange={(e) => onChange(e.target.checked ? [...value, o.value] : value.filter((v) => v !== o.value))}
        />
      ))}
    </fieldset>
  );
}

const YES_NO = [
  { value: '', label: 'Any' },
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

/**
 * C33 Job filters (`/jobs/filters`): every C02 filter on one page with live counts; "Show {n} jobs" returns
 * to the list with the filters in the URL. The search text travels in history state, never in the URL.
 */
export default function JobFiltersPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const q = historyText(location);
  const options = useJobFilterOptions();
  const [filters, setFilters] = useState<JobFilters>(() => ({ ...filtersFromSearch(params), ...(q ? { q } : {}) }));
  const tab = (JOB_TABS.find((t) => t.id === params.get('tab'))?.id ?? 'all') as JobTab;
  // Current results (debounced 300 ms): the matching total for the list's tab and the count per tab.
  const debounced = useDebouncedValue(filters, 300);
  const countQuery = useMemo(() => filtersToQuery(debounced), [debounced]);
  const counts = useJobCounts(countQuery);
  const matching = useJobs(useMemo(() => ({ ...countQuery, tab, page: 1, pageSize: 1 }), [countQuery, tab]));
  const matchingTotal = matching.data?.total;
  const optionsUnavailable = options.isError;
  const [dateError, setDateError] = useState<string | null>(null);
  const set = <K extends keyof JobFilters>(key: K, value: JobFilters[K]) => setFilters((f) => ({ ...f, [key]: value }));
  // Opened from C01 with `?returnTo=dashboard`: both buttons return to the dashboard with the filters.
  const toDashboard = params.get('returnTo') === 'dashboard';
  const target = toDashboard ? '/dashboard' : '/jobs';
  const withoutReturn = (p: URLSearchParams) => {
    const next = new URLSearchParams(p);
    next.delete('returnTo');
    if (toDashboard) next.delete('tab');
    return next.toString();
  };
  const backQuery = withoutReturn(params);
  const backHref = `${target}${backQuery ? `?${backQuery}` : ''}`;
  const backState = withHistoryText(q);

  const apply = () => {
    if (filters.from && filters.to && filters.from > filters.to) {
      setDateError('The end date must be on or after the start date.');
      return;
    }
    const next = withoutReturn(applyFilters(params, filters));
    void navigate(`${target}${next ? `?${next}` : ''}`, { state: withHistoryText(filters.q ?? '') });
  };

  const o = options.data;
  return (
    <Page>
      <PageHeading title="Job filters" back={{ to: backHref, label: toDashboard ? 'Dashboard' : 'STC jobs' }} description="Choose the jobs to show. Filters stay in the page address, so you can bookmark the view; search text isn’t saved there." />
      <Alert tone="b" icon={Info} className="mb-4" title="Selection resets">
        Applying filters clears any jobs you selected on the list.
      </Alert>
      {optionsUnavailable ? (
        <Alert
          tone="r"
          className="mb-4"
          actions={
            <Button icon={RefreshCcw} onClick={() => void options.refetch()} pending={options.isFetching}>
              Try again
            </Button>
          }
        >
          Filter options couldn’t be loaded. Partner, installer and status lists are unavailable until they load.
        </Alert>
      ) : null}
      <Panel title="Current results" className="mb-4">
        <div aria-live="polite">
          {counts.isError || matching.isError ? (
            <p className="text-muted">Counts couldn’t be loaded. You can still apply the filters.</p>
          ) : (
            <KeyValueList>
              <KeyValue label="Matching jobs" value={matchingTotal === undefined ? 'Counting…' : formatNumber(matchingTotal)} />
              {JOB_TABS.filter((t) => t.id !== 'all').map((t) => (
                <KeyValue key={t.id} label={t.label} value={counts.data ? formatNumber(counts.data[t.countKey]) : 'Counting…'} />
              ))}
            </KeyValueList>
          )}
        </div>
      </Panel>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Panel title="Job">
            <div className="stack">
              <Field label="Job type" htmlFor="f-jobType">
                <Select
                  id="f-jobType"
                  value={filters.jobType ?? ''}
                  onChange={(e) => set('jobType', e.target.value || undefined)}
                  options={[{ value: '', label: 'PV and PVB' }, ...Object.entries(JOB_TYPE_LABELS).map(([value, label]) => ({ value, label }))]}
                />
              </Field>
              <Field label="Client type" htmlFor="f-clientType">
                <Select
                  id="f-clientType"
                  value={filters.clientType ?? ''}
                  onChange={(e) => set('clientType', e.target.value || undefined)}
                  options={[
                    { value: '', label: 'All clients' },
                    { value: 'individual', label: 'Individual' },
                    { value: 'organisation', label: 'Organisation' },
                  ]}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Installation from" htmlFor="f-from" error={dateError ?? undefined}>
                  <DateInput id="f-from" value={filters.from ?? ''} onChange={(v) => (setDateError(null), set('from', v || undefined))} />
                </Field>
                <Field label="Installation to" htmlFor="f-to">
                  <DateInput id="f-to" value={filters.to ?? ''} onChange={(v) => (setDateError(null), set('to', v || undefined))} />
                </Field>
              </div>
              <CheckList legend="Status" options={STATUS_FILTER_OPTIONS} value={filters.status ?? []} onChange={(v) => set('status', v)} empty="" />
            </div>
          </Panel>
          <Panel title="People and partners">
            {options.isPending ? (
              <SkeletonText lines={8} />
            ) : (
              <div className="stack">
                <CheckList disabled={optionsUnavailable} legend="Installer" options={(o?.installers ?? []).map((m) => ({ value: m.memberId, label: m.name }))} value={filters.installerIds ?? []} onChange={(v) => set('installerIds', v)} empty="No installers in your team yet." />
                <CheckList disabled={optionsUnavailable} legend="Account manager" options={(o?.accountManagers ?? []).map((m) => ({ value: m.memberId, label: m.name }))} value={filters.accountManagerIds ?? []} onChange={(v) => set('accountManagerIds', v)} empty="No team members yet." />
                <CheckList disabled={optionsUnavailable} legend="Partner" options={(o?.partners ?? []).map((p) => ({ value: p.id, label: p.name }))} value={filters.partnerIds ?? []} onChange={(v) => set('partnerIds', v)} empty="No partners set up in Settings." />
                <CheckList disabled={optionsUnavailable} legend="Retailer" options={(o?.retailers ?? []).map((p) => ({ value: p.id, label: p.name }))} value={filters.retailerIds ?? []} onChange={(v) => set('retailerIds', v)} empty="No retailers set up in Settings." />
              </div>
            )}
          </Panel>
          <Panel title="Checks">
            <div className="stack">
              <Field label="Equipment verified on the installation date" htmlFor="f-productVerified">
                <Select id="f-productVerified" value={filters.productVerified ?? ''} onChange={(e) => set('productVerified', e.target.value || undefined)} options={YES_NO} />
              </Field>
              <Field label="Installation verified (evidence approved)" htmlFor="f-installationVerified">
                <Select id="f-installationVerified" value={filters.installationVerified ?? ''} onChange={(e) => set('installationVerified', e.target.value || undefined)} options={YES_NO} />
              </Field>
              <Field label="Audit issues" htmlFor="f-auditIssues">
                <Select
                  id="f-auditIssues"
                  value={filters.auditIssues ?? ''}
                  onChange={(e) => set('auditIssues', e.target.value || undefined)}
                  options={[
                    { value: '', label: 'Any' },
                    { value: 'none', label: 'No open issues' },
                    { value: 'open', label: 'Open issues' },
                    { value: 'escalated', label: 'Escalated issues' },
                  ]}
                />
              </Field>
              <Field label="Action needed" htmlFor="f-actionNeeded" hint="Correction needed, on hold, or an open blocker issue (the dashboard card).">
                <Select
                  id="f-actionNeeded"
                  value={filters.actionNeeded ?? ''}
                  onChange={(e) => set('actionNeeded', e.target.value || undefined)}
                  options={[
                    { value: '', label: 'Any' },
                    { value: 'true', label: 'Action needed only' },
                  ]}
                />
              </Field>
            </div>
          </Panel>
          <Panel title="External status">
            {options.isPending ? (
              <SkeletonText lines={4} />
            ) : (
              <CheckList disabled={optionsUnavailable} legend="Registry status" options={(o?.externalStatuses ?? []).map((s) => ({ value: s.code, label: s.label }))} value={filters.externalStatus ?? []} onChange={(v) => set('externalStatus', v)} empty="No external statuses are configured." />
            )}
          </Panel>
        </div>
        <div className="row mt-4 justify-end gap-2">
          <Button icon={RotateCcw} onClick={() => setFilters(filters.q ? { q: filters.q } : {})}>
            Reset filters
          </Button>
          <ButtonLink to={backHref} state={backState}>
            Cancel
          </ButtonLink>
          <Button type="submit" variant="primary" icon={Check} disabled={matchingTotal === 0}>
            {matchingTotal === 0 ? 'No matching jobs' : matchingTotal === undefined ? 'Show jobs' : `Show ${formatNumber(matchingTotal)} ${matchingTotal === 1 ? 'job' : 'jobs'}`}
          </Button>
        </div>
      </form>
    </Page>
  );
}
