import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CalendarDays, Download, Send } from 'lucide-react';
import { downloadExport, isApiError } from '@solara/api-client';
import { useApiClient, useCan, useMe } from '@solara/api-client/react';
import {
  addDaysIso,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  FilterSelect,
  formatDate,
  formatDateTime,
  LinkTabs,
  NoResultsState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  SearchInput,
  statusPill,
  Table,
  todayIso,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { listQuery, useSignatureList, type SignatureListCell, type SignatureListItem, type SignatureListQuery, type SignatureListTab } from './api';
import { CELL_LABELS, CHANNEL_FILTERS, expiryText, LIST_TABS, ROLE_FILTERS } from './labels';

const PAGE_SIZE = 25;
const ROLES = [
  { key: 'installer', label: 'Installer' },
  { key: 'designer', label: 'Designer' },
  { key: 'electrician', label: 'Electrician' },
  { key: 'customer', label: 'Customer' },
] as const;

function datePresets(timeZone: string) {
  const today = todayIso(timeZone);
  return [
    { value: '', label: 'Any installation date' },
    { value: 'past30', label: 'Last 30 days', from: addDaysIso(today, -30), to: today },
    { value: 'next7', label: 'Next 7 days', from: today, to: addDaysIso(today, 7) },
    { value: 'next30', label: 'Next 30 days', from: today, to: addDaysIso(today, 30) },
  ];
}

function RoleCell({ cell, timeZone }: { cell: SignatureListCell; timeZone: string }) {
  const spec = statusPill('signature', cell.displayStatus);
  const label = CELL_LABELS[cell.displayStatus] ?? spec.label;
  const detail = [cell.signerName, cell.at ? formatDateTime(cell.at, timeZone) : null].filter(Boolean).join(' • ');
  return (
    <Pill tone={spec.tone} icon={spec.icon} title={detail || undefined}>
      {label}
      {cell.count > 1 ? ` (${cell.count})` : ''}
      {detail ? <span className="sr-only">: {detail}</span> : null}
    </Pill>
  );
}

/** UI-CA-07 Signatures (`/signatures`): declarations and customer links across jobs. */
export default function SignaturesListPage() {
  const client = useApiClient();
  const toast = useToast();
  const me = useMe();
  const canRequest = useCan('signatures.request');
  const [params, setParams] = useSearchParams();
  const [exporting, setExporting] = useState(false);
  const tz = me.company?.timezone ?? me.timezone;
  const tab = (LIST_TABS.find((t) => t.id === params.get('tab'))?.id ?? 'awaiting') as SignatureListTab;
  const presets = datePresets(tz);
  const preset = params.get('installed') ?? '';
  const range = presets.find((p) => p.value === preset);
  const query: SignatureListQuery = {
    tab,
    q: params.get('q') ?? undefined,
    role: params.get('role') ?? undefined,
    channel: params.get('channel') ?? undefined,
    installedFrom: range?.from,
    installedTo: range?.to,
    page: Number(params.get('page') ?? '1') || 1,
    pageSize: PAGE_SIZE,
  };
  const list = useSignatureList(query);
  const timeZone = list.data?.timezone ?? tz;

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  const tabHref = (id: SignatureListTab) => {
    const next = new URLSearchParams(params);
    next.set('tab', id);
    next.delete('page');
    return `/signatures?${next.toString()}`;
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { page: _p, pageSize: _s, ...rest } = listQuery(query);
      await downloadExport(client, '/signatures/export', rest, 'signatures.csv');
      toast.success('Signatures exported.');
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'The export couldn’t be created. Try again.');
    } finally {
      setExporting(false);
    }
  };

  const filtered = !!(query.q || query.role || query.channel || preset);
  const columns: TableColumn<SignatureListItem>[] = [
    {
      id: 'job',
      header: 'Job / reference',
      cell: (r) => (
        <div className="stack gap-0">
          <Link to={`/jobs/${r.jobId}/signatures`} className="font-bold">
            {r.jobNumber}
          </Link>
          <small className="text-caption text-muted">{r.jobName ?? '—'}</small>
        </div>
      ),
    },
    {
      id: 'customer',
      header: 'Customer & site',
      cell: (r) => (
        <div className="stack gap-0">
          <span>{r.customerName ?? '—'}</span>
          <small className="text-caption text-muted">
            {[r.suburb, r.installationDate ? `Installed ${formatDate(r.installationDate, { timeZone })}` : null].filter(Boolean).join(' • ') || '—'}
          </small>
        </div>
      ),
    },
    ...ROLES.map((role) => ({ id: role.key, header: role.label, cell: (r: SignatureListItem) => <RoleCell cell={r[role.key]} timeZone={timeZone} /> })),
    {
      id: 'expires',
      header: 'Link expires',
      cell: (r) => {
        const e = expiryText(r.linkExpiresAt, timeZone);
        return <span className={e.soon ? 'red' : undefined}>{e.text}</span>;
      },
    },
    {
      id: 'action',
      header: 'Action',
      hideHeader: true,
      cell: (r) =>
        canRequest && r.canResend ? (
          <ButtonLink variant="link" icon={Send} to={`/jobs/${r.jobId}/signatures/customer/send`} onClick={(e) => e.stopPropagation()}>
            Resend link
          </ButtonLink>
        ) : null,
    },
  ];

  const tabMeta = LIST_TABS.find((t) => t.id === tab)!;
  return (
    <Page>
      <PageHeading
        title="Signatures"
        description="Track declarations and customer signing links across jobs."
        actions={
          <Button icon={Download} onClick={() => void exportCsv()} pending={exporting} pendingLabel="Exporting…" disabled={!list.data?.total}>
            Export CSV
          </Button>
        }
      />
      <LinkTabs label="Signature status" className="mb-3" items={LIST_TABS.map((t) => ({ to: tabHref(t.id), label: t.label, count: list.data?.counts[t.id], active: t.id === tab }))} />
      <Panel flush>
        <div className="row flex-wrap gap-2.5 p-4">
          <SearchInput
            label="Search signatures"
            placeholder="Job ID, customer or signer"
            defaultValue={query.q ?? ''}
            maxLength={100}
            onDebouncedChange={(v) => update({ q: v || null })}
            className="min-w-[260px] flex-1"
          />
          <FilterSelect label="Role" value={query.role ?? ''} onChange={(v) => update({ role: v || null })} options={ROLE_FILTERS} />
          <FilterSelect label="Channel" value={query.channel ?? ''} onChange={(v) => update({ channel: v || null })} options={CHANNEL_FILTERS} />
          <FilterSelect label="Installation date" icon={CalendarDays} value={preset} onChange={(v) => update({ installed: v || null })} options={presets} />
        </div>
        <Table
          caption="Signatures"
          size="small"
          columns={columns}
          rows={list.data?.items ?? []}
          getRowId={(r) => r.jobId}
          getRowHref={(r) => `/jobs/${r.jobId}/signatures`}
          loading={list.isPending}
          error={list.isError ? <ErrorState error={list.error} thing="signatures" onRetry={() => void list.refetch()} /> : undefined}
          empty={filtered ? <NoResultsState onClear={() => setParams(new URLSearchParams({ tab }), { replace: true })} /> : <EmptyState title={tabMeta.empty} />}
        />
        {list.data ? (
          <div className="p-4">
            <Pagination page={query.page ?? 1} pageSize={PAGE_SIZE} total={list.data.total} noun="jobs" hideWhenSinglePage onPageChange={(p) => update({ page: String(p) })} />
          </div>
        ) : null}
      </Panel>
    </Page>
  );
}
