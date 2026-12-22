import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { AlertTriangle, ArrowDownLeft, Banknote, Download, Receipt, Settings2 } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Button,
  ButtonLink,
  Combobox,
  DateRangePicker,
  EmptyState,
  ErrorState,
  FilterSelect,
  Kpi,
  LinkTabs,
  NoResultsState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  SearchInput,
  StatusPill,
  Table,
  formatAud,
  formatDateTime,
  formatNumber,
  formatSignedNumber,
  todayIso,
  useToast,
  type ComboboxOption,
  type TableColumn,
} from '@solara/ui';
import {
  TRANSACTION_STATUSES,
  TRANSACTION_STATUS_LABELS,
  TRANSACTION_TYPES,
  TRANSACTION_TYPE_LABELS,
  useAttention,
  useCompanyLoader,
  useTransactionExport,
  useTransactions,
  type AttentionItem,
  type TransactionFilters,
  type TransactionItem,
} from './api';
import { PERIOD_LABELS, PERIOD_PRESETS, presetRange, readPreset } from './period';
import { ResolveItemModal } from './ResolveItemModal';

const PAGE_SIZE = 20;

/** Where an attention row leads: reconciliation items open the resolve dialog, the rest open S16. */
export function attentionAction(row: AttentionItem): { kind: 'resolve'; itemId: string } | { kind: 'open'; href: string } | null {
  if (row.kind === 'reconciliation') return { kind: 'resolve', itemId: row.id };
  return row.paymentId ? { kind: 'open', href: `/transactions/${row.paymentId}` } : null;
}

/** UI-05 Transactions (`/transactions?tab=all|attention&status=&companyId=&type=&from=&to=`). */
export default function TransactionsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const today = todayIso(timeZone);
  const canManage = useCan('platform.payments.manage');
  const canReconcile = useCan('platform.payments.reconcile');

  const tab = params.get('tab') === 'attention' ? 'attention' : 'all';
  // Explicit from/to (deep links from S02/S14) win over the preset.
  const hasDates = !!(params.get('from') || params.get('to'));
  const preset = hasDates ? 'custom' : readPreset(params.get('period'));
  const range = preset === 'custom' ? { from: params.get('from') ?? undefined, to: params.get('to') ?? undefined } : (presetRange(preset, today) ?? {});
  const page = Math.max(1, Number(params.get('page')) || 1);
  const companyId = params.get('companyId') ?? undefined;
  const filters: TransactionFilters = {
    q: params.get('q') ?? undefined,
    companyId,
    type: params.get('type') ?? undefined,
    status: params.get('status') ?? undefined,
    environment: params.get('environment') ?? undefined,
    from: range.from,
    to: range.to,
    page: tab === 'all' ? page : 1,
    pageSize: PAGE_SIZE,
  };
  const attentionFilters = { companyId, from: range.from, to: range.to, page: tab === 'attention' ? page : 1, pageSize: PAGE_SIZE };
  const transactions = useTransactions(filters);
  const attention = useAttention(attentionFilters, tab === 'attention');
  const exportCsv = useTransactionExport();
  const loadCompanies = useCompanyLoader();
  const [resolving, setResolving] = useState<string | null>(null);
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
  const hasFilters = !!(filters.q || filters.type || filters.status || filters.environment || companyId || preset !== 'month');
  const clearFilters = () =>
    update({ q: undefined, type: undefined, status: undefined, environment: undefined, companyId: undefined, period: undefined, from: undefined, to: undefined });

  const companyFromRows = transactions.data?.items.find((r) => r.company.id === companyId)?.company;
  const companyOption: ComboboxOption | null =
    pickedCompany?.value === companyId ? pickedCompany : companyFromRows ? { value: companyFromRows.id, label: `${companyFromRows.tradingName} (${companyFromRows.code})` } : null;

  const totals = transactions.data?.totals;
  const tabQuery = (t: string) => {
    const next = new URLSearchParams(params);
    next.delete('page');
    if (t === 'all') next.delete('tab');
    else next.set('tab', t);
    const s = next.toString();
    return `/transactions${s ? `?${s}` : ''}`;
  };

  const columns = useMemo<TableColumn<TransactionItem>[]>(
    () => [
      {
        id: 'reference',
        header: 'Transaction',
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
            <small className="block">{r.company.code}</small>
          </div>
        ),
      },
      {
        id: 'type',
        header: 'Type',
        cell: (r) => (
          <div>
            {r.typeLabel}
            {r.subjectLabel ? <small className="block">{r.subjectLabel}</small> : null}
          </div>
        ),
      },
      { id: 'units', header: 'Units', align: 'right', cell: (r) => (r.units < 0 ? formatSignedNumber(r.units) : formatNumber(r.units)) },
      { id: 'amount', header: 'Amount', align: 'right', cell: (r) => formatAud(r.amountCents) },
      {
        id: 'status',
        header: 'Status',
        cell: (r) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill domain="payment" value={r.status} params={{ label: r.statusLabel }} />
            {r.mode === 'sandbox' ? <Pill tone="b">Sandbox</Pill> : null}
          </div>
        ),
      },
    ],
    [timeZone],
  );

  const attentionColumns = useMemo<TableColumn<AttentionItem>[]>(
    () => [
      {
        id: 'source',
        header: 'Source',
        cell: (r) => (
          <div>
            <b>{r.sourceLabel}</b>
            <small className="block">{formatDateTime(r.receivedAt, timeZone)}</small>
          </div>
        ),
      },
      { id: 'company', header: 'Company', cell: (r) => (r.company ? r.company.tradingName : 'Not identified') },
      { id: 'amount', header: 'Amount', align: 'right', cell: (r) => formatAud(r.amountCents) },
      {
        id: 'reason',
        header: 'Reason',
        cell: (r) => (
          <Pill tone={r.kind === 'refund_approval' ? 'y' : 'r'} icon={r.kind === 'refund_approval' ? undefined : AlertTriangle}>
            {r.reasonLabel}
          </Pill>
        ),
      },
      {
        id: 'action',
        header: 'Action',
        hideHeader: true,
        align: 'right',
        cell: (r) => {
          const action = attentionAction(r);
          if (!action) return null;
          if (action.kind === 'resolve') {
            return canReconcile ? (
              <Button onClick={() => setResolving(action.itemId)}>
                Resolve
              </Button>
            ) : (
              <Button variant="link" onClick={() => setResolving(action.itemId)}>
                View
              </Button>
            );
          }
          return (
            <ButtonLink variant="link" to={action.href}>
              {r.kind === 'refund_approval' ? 'Review refund' : 'Open'}
            </ButtonLink>
          );
        },
      },
    ],
    [timeZone, canReconcile],
  );

  const onExport = async () => {
    try {
      await exportCsv.mutateAsync({ ...filters, page: undefined, pageSize: undefined } as Omit<TransactionFilters, 'page' | 'pageSize'>);
      toast.success('Transactions export downloaded');
    } catch (error) {
      toast.error(isApiError(error, 'EXPORT_TOO_LARGE') ? 'Narrow the date range to export fewer rows.' : isApiError(error) ? error.message : 'The export failed. Try again.');
    }
  };

  const kpi = (cents: number | undefined) => (transactions.isError ? '—' : formatAud(cents ?? 0));

  return (
    <Page>
      <PageHeading
        title="Transactions"
        description="Card payments, credit purchases and refunds across all companies, with the items that need attention."
        actions={
          canManage ? (
            <ButtonLink to="/payments/settings" icon={Settings2}>
              Payment settings
            </ButtonLink>
          ) : null
        }
      />
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Captured" icon={Banknote} tone="g" loading={transactions.isPending} value={kpi(totals?.capturedCents)} caption={`${formatNumber(totals?.capturedCount ?? 0)} payments`} />
        <Kpi label="Refunds" icon={ArrowDownLeft} tone="b" loading={transactions.isPending} value={kpi(totals?.refundedCents)} caption={`${formatNumber(totals?.refundCount ?? 0)} refunds`} />
        <Kpi label="Net receipts" icon={Receipt} tone="n" loading={transactions.isPending} value={kpi(totals?.netCents)} caption="Captured less refunds" />
        <Kpi
          label="Needs attention"
          icon={AlertTriangle}
          tone={totals && totals.needsAttention > 0 ? 'r' : 'g'}
          loading={transactions.isPending}
          value={transactions.isError ? '—' : formatNumber(totals?.needsAttention ?? 0)}
          caption={`${formatNumber(totals?.failedCount ?? 0)} failed • ${formatNumber(totals?.unmatchedCount ?? 0)} unmatched • ${formatNumber(totals?.refundApprovals ?? 0)} refunds`}
        />
      </div>

      <LinkTabs
        label="Transaction views"
        items={[
          { to: tabQuery('all'), label: 'All transactions', count: transactions.data?.total, active: tab === 'all' },
          { to: tabQuery('attention'), label: 'Needs attention', count: totals?.needsAttention, active: tab === 'attention' },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2.5">
        {tab === 'all' ? (
          <SearchInput defaultValue={filters.q ?? ''} placeholder="Search reference, job or provider id" onDebouncedChange={(q) => update({ q: q.length >= 2 ? q : undefined })} />
        ) : null}
        <div className="w-72">
          <Combobox
            aria-label="Company"
            placeholder="Company"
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
        {tab === 'all' ? (
          <>
            <FilterSelect
              label="Type"
              value={filters.type ?? ''}
              onChange={(type) => update({ type: type || undefined })}
              options={[{ value: '', label: 'Type' }, ...TRANSACTION_TYPES.map((t) => ({ value: t, label: TRANSACTION_TYPE_LABELS[t] }))]}
            />
            <FilterSelect
              label="Status"
              value={filters.status ?? ''}
              onChange={(status) => update({ status: status || undefined })}
              options={[{ value: '', label: 'Status' }, ...TRANSACTION_STATUSES.map((s) => ({ value: s, label: TRANSACTION_STATUS_LABELS[s] }))]}
            />
            <FilterSelect
              label="Environment"
              value={filters.environment ?? ''}
              onChange={(environment) => update({ environment: environment || undefined })}
              options={[
                { value: '', label: 'Environment' },
                { value: 'live', label: 'Live' },
                { value: 'sandbox', label: 'Sandbox' },
              ]}
            />
          </>
        ) : null}
        <FilterSelect
          label="Period"
          value={preset}
          onChange={(value) => update({ period: value === 'month' ? undefined : value, from: undefined, to: undefined })}
          options={PERIOD_PRESETS.map((p) => ({ value: p, label: PERIOD_LABELS[p] }))}
        />
        {preset === 'custom' ? (
          <DateRangePicker
            label="Dates"
            value={{ from: range.from ?? null, to: range.to ?? null }}
            max={today}
            onChange={(r) => update({ period: 'custom', from: r.from ?? undefined, to: r.to ?? undefined })}
          />
        ) : null}
      </div>

      {tab === 'all' ? (
        <Panel
          title="All transactions"
          actions={
            <Button icon={Download} onClick={() => void onExport()} pending={exportCsv.isPending} disabled={!transactions.data || transactions.data.total === 0}>
              Export CSV
            </Button>
          }
          flush
        >
          {transactions.isError ? (
            <ErrorState error={transactions.error} title="Transactions unavailable" onRetry={() => void transactions.refetch()} retrying={transactions.isFetching} />
          ) : (
            <>
              <Table
                caption="Transactions"
                columns={columns}
                rows={transactions.data?.items ?? []}
                getRowId={(r) => `${r.kind}:${r.id}`}
                getRowHref={(r) => `/transactions/${r.id}`}
                onRowClick={(r) => navigate(`/transactions/${r.id}`)}
                loading={transactions.isPending}
                skeletonRows={5}
                empty={
                  hasFilters ? (
                    <NoResultsState description="No transactions match these filters." onClear={clearFilters} />
                  ) : (
                    <EmptyState title="No transactions in this period." compact />
                  )
                }
              />
              {transactions.data && transactions.data.total > 0 ? (
                <Pagination page={page} pageSize={PAGE_SIZE} total={transactions.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="transactions" />
              ) : null}
            </>
          )}
        </Panel>
      ) : (
        <Panel title="Needs attention" description="Unmatched provider events, failed payments still unpaid and refunds awaiting approval." flush>
          {attention.isError ? (
            <ErrorState error={attention.error} title="Queue unavailable" onRetry={() => void attention.refetch()} retrying={attention.isFetching} />
          ) : (
            <>
              <Table
                caption="Needs attention"
                columns={attentionColumns}
                rows={attention.data?.items ?? []}
                getRowId={(r) => `${r.kind}:${r.id}`}
                loading={attention.isPending}
                skeletonRows={4}
                empty={<EmptyState title="Nothing needs attention." description="Every payment event is matched and no refund is waiting." compact />}
              />
              {attention.data && attention.data.total > 0 ? (
                <Pagination page={page} pageSize={PAGE_SIZE} total={attention.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="items" />
              ) : null}
            </>
          )}
        </Panel>
      )}

      <ResolveItemModal itemId={resolving} timeZone={timeZone} onClose={() => setResolving(null)} />
    </Page>
  );
}
