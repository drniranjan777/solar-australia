import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { AlertTriangle, Calculator, CalendarDays, Clock3, Download, Info, Plus, Receipt } from 'lucide-react';
import { downloadExport, isApiError } from '@solara/api-client';
import { useApiClient, useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  Field,
  formatDate,
  formatDateRange,
  formatDateTime,
  formatLongDate,
  KeyValue,
  KeyValueList,
  MoneyInput,
  NumberInput,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  Progress,
  SkeletonText,
  Table,
  Tooltip,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useBillingSummary, useCreditLedger, useFeeEstimate, useInvoices, type BillingSummary, type CreditStatement, type FeeEstimateResult, type InvoiceRow } from './api';
import { aud, InvoiceStatusPill, rateLabel, signedUnits } from './labels';

/**
 * C21 Billing and usage (company-admin-3; BRD p5, p11, p12) with the UI-11 fee estimator panel:
 * plan and published rate, seats, this month's paid usage in the company time zone, the prepaid
 * credit position and statement, receipts and CSV exports. Every figure comes from the API in cents.
 */
export default function BillingPage() {
  const summary = useBillingSummary();
  const canBuy = useCan('billing.credits');
  const canExportInvoices = useCan('billing.invoices');
  // /calculator needs estimates.calculate (Finance has billing.* but not this): hide rather than 403.
  const canCalculate = useCan('estimates.calculate');

  if (summary.isPending) {
    return (
      <Page>
        <PageHeading title="Billing and usage" />
        <SkeletonText lines={6} />
      </Page>
    );
  }
  if (summary.isError) {
    return (
      <Page>
        <PageHeading title="Billing and usage" />
        <ErrorState error={summary.error} thing="billing" onRetry={() => void summary.refetch()} retrying={summary.isFetching} />
      </Page>
    );
  }
  const s = summary.data;
  const tz = s.company.timezone;
  const buyBlocker = s.creditPurchase.pendingPaymentId ? 'A credit purchase is awaiting confirmation.' : s.creditPurchase.blockers[0]?.message;

  return (
    <Page>
      <PageHeading
        title="Billing and usage"
        description={[s.company.tradingName, s.plan.name ? `${s.plan.name} plan` : 'No active plan', s.subscription ? `Valid until ${formatLongDate(s.subscription.endsOn)}` : null].filter(Boolean).join(' / ')}
        actions={
          <>
            {canCalculate ? (
              <ButtonLink to="/calculator" icon={Calculator}>
                Fee estimator
              </ButtonLink>
            ) : null}
            {canBuy ? (
              buyBlocker ? (
                <Tooltip content={buyBlocker}>
                  <Button variant="primary" icon={Plus} aria-disabled="true" aria-describedby="buy-credits-blocked" onClick={(e) => e.preventDefault()}>
                    Buy credits
                  </Button>
                </Tooltip>
              ) : (
                <ButtonLink to="/billing/credits/buy" variant="primary" icon={Plus}>
                  Buy credits
                </ButtonLink>
              )
            ) : null}
          </>
        }
      />
      {canBuy && buyBlocker ? (
        <p id="buy-credits-blocked" className="sr-only">
          Buy credits is unavailable: {buyBlocker}
        </p>
      ) : null}
      <SummaryAlerts summary={s} />
      <div className="grid items-start gap-4 lg:grid-cols-[1.1fr_1fr]">
        <PlanPanel summary={s} />
        <Panel title={`${s.usage.monthName} usage`} description={formatDateRange(s.usage.from, s.usage.to, { timeZone: tz })}>
          <KeyValueList>
            <KeyValue label="Paid STCs" value={s.usage.paidUnits.toLocaleString('en-AU')} />
            <KeyValue label="Service fees" value={aud(s.usage.serviceFeesCents)} />
            <KeyValue label="Available credits" value={s.credits.available.toLocaleString('en-AU')} />
            <KeyValue label="Reserved credits" value={s.credits.reserved.toLocaleString('en-AU')} />
            <KeyValue label="Unpaid exports" value={s.unpaidExports} />
          </KeyValueList>
          <p className="mt-2 text-caption text-muted">{s.taxPolicyLabel}. Pending and failed payments are excluded.</p>
        </Panel>
      </div>
      <InvoicesPanel companyCode={s.company.code} timeZone={tz} canExport={canExportInvoices} />
      <CreditLedgerPanel from={s.usage.from} to={s.usage.to} timeZone={tz} />
      <FeeEstimatorPanel summary={s} />
    </Page>
  );
}

function SummaryAlerts({ summary: s }: { summary: BillingSummary }) {
  return (
    <>
      {s.company.restricted ? (
        <Alert tone="r" icon={AlertTriangle} title="Account restricted">
          New assignments and exports are blocked. Contact the platform operator.
        </Alert>
      ) : null}
      {s.subscription?.renewalDue ? (
        <Alert tone="y" icon={Clock3} title="Plan renewal due">
          Your {s.plan.name} plan ends on {formatLongDate(s.subscription.endsOn)}. Contact the platform operator to renew.
        </Alert>
      ) : null}
      {!s.plan.rate ? (
        <Alert tone="y" icon={Info} title="No published price">
          Your plan has no published fee per STC yet, so exports and credit purchases can’t be charged. Contact the platform operator.
        </Alert>
      ) : null}
      {!s.invoicing.issuerConfigured && s.invoicing.awaitingReceipt > 0 ? (
        <Alert tone="y" icon={Receipt} title="Receipts are waiting">
          {s.invoicing.awaitingReceipt === 1 ? '1 verified payment is' : `${s.invoicing.awaitingReceipt} verified payments are`} waiting for a receipt. The platform operator hasn’t
          configured the invoice issuer yet; receipts are issued automatically once it is.
        </Alert>
      ) : null}
    </>
  );
}

function PlanPanel({ summary: s }: { summary: BillingSummary }) {
  const rate = s.plan.rate;
  const upcoming = s.plan.upcomingRate;
  const seatPercent = s.seats.limit ? Math.min(100, Math.round((s.seats.used / s.seats.limit) * 100)) : 0;
  return (
    <Panel dark eyebrow={`Current plan • ${s.plan.name ?? 'None'}`}>
      <KeyValueList>
        {rate && rate.pvRateCents !== rate.batteryRateCents ? (
          <>
            <KeyValue label="PV fee per STC" value={aud(rate.pvRateCents)} />
            <KeyValue label="Battery fee per STC" value={aud(rate.batteryRateCents)} />
          </>
        ) : (
          <KeyValue
            label="Fee per STC"
            value={
              rate ? (
                <span>
                  {aud(rate.pvRateCents)}
                  {upcoming ? (
                    <small className="block text-caption">
                      {upcoming.pvRateCents === upcoming.batteryRateCents
                        ? aud(upcoming.pvRateCents)
                        : `PV ${aud(upcoming.pvRateCents)} • Battery ${aud(upcoming.batteryRateCents)}`}{' '}
                      from {formatDate(upcoming.effectiveFrom)}
                    </small>
                  ) : null}
                </span>
              ) : (
                <span className="text-muted">Not published</span>
              )
            }
          />
        )}
        <KeyValue label="Users" value={s.seats.limit ? `${s.seats.used} of ${s.seats.limit}` : `${s.seats.used}`} />
        {s.subscription && s.subscription.includedUnits > 0 ? <KeyValue label="Included STCs" value={`${s.subscription.includedUnitsUsed.toLocaleString('en-AU')} of ${s.subscription.includedUnits.toLocaleString('en-AU')}`} /> : null}
        <KeyValue label="Renewal" value={s.subscription ? formatDate(s.subscription.endsOn) : 'No active subscription'} />
        <KeyValue label="Prepaid credit price" value={s.plan.creditUnitPriceCents === null ? 'Not offered' : `${aud(s.plan.creditUnitPriceCents)} per unit`} />
      </KeyValueList>
      {s.seats.limit ? <Progress className="mt-3" value={seatPercent} label={`${s.seats.used} of ${s.seats.limit} user seats used`} tone={seatPercent >= 100 ? 'warn' : 'default'} /> : null}
    </Panel>
  );
}

function InvoicesPanel({ companyCode, timeZone, canExport }: { companyCode: string; timeZone: string; canExport: boolean }) {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('invoicePage') ?? '1') || 1);
  const invoices = useInvoices(page);
  const client = useApiClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [exporting, setExporting] = useState(false);

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadExport(client, '/billing/invoices/export', {}, `invoices_${companyCode}.csv`);
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The export failed. Try again.');
    } finally {
      setExporting(false);
    }
  };

  const columns: TableColumn<InvoiceRow>[] = [
    { id: 'number', header: 'Invoice', cell: (r) => <b>{r.number}</b> },
    { id: 'job', header: 'Job', cell: (r) => (r.creditPurchaseNumber ? `Credits • ${r.creditPurchaseNumber}` : (r.jobNumber ?? '—')) },
    { id: 'date', header: 'Issued', cell: (r) => formatDate(r.issuedOn, { timeZone }) },
    { id: 'units', header: 'Units', align: 'right', cell: (r) => r.units.toLocaleString('en-AU') },
    { id: 'rate', header: 'Rate', align: 'right', cell: (r) => (r.unitPriceCents === null ? 'Mixed' : aud(r.unitPriceCents)) },
    { id: 'amount', header: 'Amount', align: 'right', cell: (r) => aud(r.totalCents) },
    { id: 'status', header: 'Status', cell: (r) => <InvoiceStatusPill status={r.status} /> },
  ];

  return (
    <Panel
      title="Invoices"
      actions={
        canExport ? (
          <Button icon={Download} onClick={() => void exportCsv()} pending={exporting} disabled={!invoices.data || invoices.data.total === 0}>
            Export CSV
          </Button>
        ) : null
      }
    >
      <Table
        caption="Invoices"
        columns={columns}
        rows={invoices.data?.items ?? []}
        getRowId={(r) => r.id}
        getRowHref={(r) => `/billing/invoices/${r.id}`}
        onRowClick={(r) => void navigate(`/billing/invoices/${r.id}`)}
        loading={invoices.isPending}
        error={invoices.isError ? <ErrorState error={invoices.error} thing="invoices" onRetry={() => void invoices.refetch()} /> : undefined}
        empty={<p className="text-muted">No invoices yet. A receipt is created after each paid export or credit purchase.</p>}
      />
      {invoices.data ? (
        <Pagination
          className="mt-3"
          page={page}
          pageSize={invoices.data.pageSize}
          total={invoices.data.total}
          noun="invoices"
          hideWhenSinglePage
          onPageChange={(next) =>
            setParams(
              (prev) => {
                const copy = new URLSearchParams(prev);
                copy.set('invoicePage', String(next));
                return copy;
              },
              { replace: true },
            )
          }
        />
      ) : null}
    </Panel>
  );
}

type LedgerItem = CreditStatement['items'][number];

/** UI-11 credits panel / C21 "Credit ledger": this month's statement from the ledger module. */
function CreditLedgerPanel({ from, to, timeZone }: { from: string; to: string; timeZone: string }) {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('ledgerPage') ?? '1') || 1);
  const setPage = (next: number) =>
    setParams(
      (prev) => {
        const copy = new URLSearchParams(prev);
        if (next > 1) copy.set('ledgerPage', String(next));
        else copy.delete('ledgerPage');
        return copy;
      },
      { replace: true },
    );
  const ledger = useCreditLedger(from, to, page);
  const client = useApiClient();
  const toast = useToast();
  const [exporting, setExporting] = useState(false);

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadExport(client, '/billing/credits/ledger/export', { from, to }, 'credit-ledger.csv');
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The export failed. Try again.');
    } finally {
      setExporting(false);
    }
  };

  const columns: TableColumn<LedgerItem>[] = [
    { id: 'date', header: 'Date', cell: (r) => formatDateTime(r.occurredAt, timeZone) },
    { id: 'entry', header: 'Entry', cell: (r) => r.label },
    { id: 'reference', header: 'Reference', cell: (r) => (r.jobNumber ? `${r.reference} • ${r.jobNumber}` : r.reference) },
    // Signed by the change to available credits; rows that leave availability unchanged (credits used
    // from an earlier hold) show the plain unit count, so "Credits used" never reads as an increase.
    { id: 'units', header: 'Units', align: 'right', cell: (r) => (r.availableDelta !== 0 ? signedUnits(r.availableDelta) : n(Math.abs(r.units))) },
    { id: 'balance', header: 'Balance', align: 'right', cell: (r) => r.availableAfter.toLocaleString('en-AU') },
  ];

  return (
    <Panel
      title="Credit ledger"
      description={
        <Pill tone="n" icon={CalendarDays}>
          {formatDateRange(from, to, { timeZone, year: false })}
        </Pill>
      }
      actions={
        <Button icon={Download} onClick={() => void exportCsv()} pending={exporting} disabled={!ledger.data || ledger.data.total === 0}>
          Export CSV
        </Button>
      }
    >
      <Table
        caption="Credit ledger"
        columns={columns}
        rows={ledger.data?.items ?? []}
        getRowId={(r) => r.id}
        loading={ledger.isPending}
        error={ledger.isError ? <ErrorState error={ledger.error} thing="the credit ledger" onRetry={() => void ledger.refetch()} /> : undefined}
        empty={<p className="text-muted">No credit movements this month.</p>}
        size="small"
      />
      {ledger.data ? (
        <>
          <Pagination className="mt-3" page={page} pageSize={ledger.data.pageSize} total={ledger.data.total} noun="entries" hideWhenSinglePage onPageChange={setPage} />
          <KeyValueList className="mt-3 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-4" aria-label="Credit movements this month">
            <KeyValue label="Opening credits" value={n(ledger.data.totals.openingAvailable)} />
            <KeyValue label="Purchases" value={signedUnits(ledger.data.totals.purchases)} />
            <KeyValue label="Grants" value={signedUnits(ledger.data.totals.grants)} />
            <KeyValue label="Holds" value={n(ledger.data.totals.holds)} />
            <KeyValue label="Used units" value={n(ledger.data.totals.usedUnits)} />
            <KeyValue label="Reversals" value={n(ledger.data.totals.reversals + ledger.data.totals.releases)} />
            <KeyValue label="Expired" value={n(ledger.data.totals.expired)} />
            <KeyValue label="Closing availability" value={n(ledger.data.totals.closingAvailable)} />
          </KeyValueList>
          <p className="mt-2 text-caption text-muted">
            Reversals include released holds{ledger.data.totals.adjustments ? ` • Adjustments ${signedUnits(ledger.data.totals.adjustments)}` : ''} • Reserved now {n(ledger.data.balance.reservedUnits)}
          </p>
        </>
      ) : null}
    </Panel>
  );
}

/**
 * UI-11 estimator semantics: entered whole quantities, an optional illustrative external value, and
 * the read-only published fee. The server multiplies; nothing here derives certificate quantities.
 */
function FeeEstimatorPanel({ summary: s }: { summary: BillingSummary }) {
  const [pv, setPv] = useState<number | null>(null);
  const [battery, setBattery] = useState<number | null>(null);
  const [externalCents, setExternalCents] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FeeEstimateResult | null>(null);
  const estimate = useFeeEstimate();
  const rate = s.plan.rate;

  const submit = async () => {
    setError(null);
    if (pv === null && battery === null) {
      setError('Enter at least one certificate quantity.');
      return;
    }
    if (externalCents !== null && (Number.isNaN(externalCents) || externalCents < 0)) {
      setError('Enter the external value as a dollar amount, for example 37.00.');
      return;
    }
    try {
      setResult(await estimate.mutateAsync({ pvUnits: pv ?? 0, batteryUnits: battery ?? 0, ...(externalCents !== null ? { externalValuePerUnitCents: externalCents } : {}) }));
    } catch (e) {
      setError(isApiError(e) ? e.message : 'The estimate failed. Try again.');
    }
  };

  return (
    <Panel title="Fee estimate" description="Illustrative certificate value and separate platform fees.">
      <Alert tone="b" icon={Info}>
        Enter externally verified certificate quantities. This is not an official STC eligibility calculator or payment service.
      </Alert>
      {!rate ? (
        <p className="mt-3 text-muted">No published fee per STC for your plan, so fees can’t be estimated.</p>
      ) : (
        <form
          className="mt-3 grid items-end gap-4 md:grid-cols-[1fr_1fr_1fr_1fr_auto]"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label="PV certificates" name="pvUnits">
            <NumberInput integer min={0} value={pv} onChange={setPv} />
          </Field>
          <Field label="Battery certificates" name="batteryUnits">
            <NumberInput integer min={0} value={battery} onChange={setBattery} />
          </Field>
          <Field label="External value per STC" name="externalValue" optional hint="Illustrative only; never used for billing.">
            <MoneyInput value={externalCents} onChange={setExternalCents} />
          </Field>
          <Field label="Platform fee per STC" name="platformFee" hint="From your plan.">
            <span className="block py-2 font-semibold">{rateLabel(rate.pvRateCents, rate.batteryRateCents)}</span>
          </Field>
          <Button type="submit" pending={estimate.isPending} icon={Calculator}>
            Estimate
          </Button>
        </form>
      )}
      {error ? (
        <p className="mt-2 text-caption text-danger" role="alert">
          {error}
        </p>
      ) : null}
      {result ? (
        <KeyValueList className="mt-3" aria-live="polite">
          <KeyValue label="Certificates" value={`${result.totalUnits.toLocaleString('en-AU')} STCs`} />
          {result.externalValueCents !== null ? <KeyValue label="External certificate value" value={aud(result.externalValueCents)} /> : null}
          <KeyValue label="Platform fee" value={<b>{aud(result.totalFeeCents)}</b>} />
          <KeyValue label="Tax" value={s.taxPolicyLabel} />
        </KeyValueList>
      ) : null}
    </Panel>
  );
}

const n = (units: number) => units.toLocaleString('en-AU');
