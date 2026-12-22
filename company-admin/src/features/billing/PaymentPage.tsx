import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { AlertTriangle, CircleCheck, CircleDot, Clock3, Clock4, CreditCard, FileDown, FileText, Loader, Receipt, RefreshCw, RotateCcw, Wallet } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonAnchor,
  ButtonLink,
  ErrorState,
  errorStatus,
  formatDate,
  formatLongDate,
  formatTime,
  KeyValue,
  KeyValueList,
  Mark,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Pill,
  Progress,
  SkeletonText,
} from '@solara/ui';
import { usePageTitle } from '../../app/layout/pageTitle';
import { usePack, useRetryPack, type PackCover } from '../job-report/api';
import { PackSheet } from '../job-report/PackSheet';
import { usePaymentStatus, useRefreshPayment, type PaymentStatusView } from './api';
import { aud, failureText, humanise, rateLabel } from './labels';

const OPEN = ['created', 'pending'];
const FAILED = ['failed', 'cancelled', 'expired'];
const REFUNDED = ['refunded', 'partially_refunded'];

/** C47: automatic refresh stops 30 min after checkout started; "Check status" stays available. */
export const PENDING_POLL_LIMIT_MS = 30 * 60_000;
/** C36: after a failure the page keeps polling for a late success for 10 min. */
export const FAILURE_POLL_WINDOW_MS = 10 * 60_000;

/**
 * Polling cadence (C47, C36): every 3 s for 2 min, then every 30 s, stopping after 30 min while open;
 * after a failure every 30 s for 10 min from the failure (a late success re-renders as C23/C49).
 */
const PACK_PENDING: string[] = ['queued', 'generating', 'pending'];

export function pendingPollingStopped(view: PaymentStatusView, now = Date.now()): boolean {
  return OPEN.includes(view.payment.status) && now - new Date(view.payment.createdAt).getTime() > PENDING_POLL_LIMIT_MS;
}

export function pollInterval(view: PaymentStatusView | undefined, now = Date.now()): number | false {
  if (!view) return 3_000;
  const age = now - new Date(view.payment.createdAt).getTime();
  if (OPEN.includes(view.payment.status)) {
    if (age > PENDING_POLL_LIMIT_MS) return false;
    return age > 2 * 60_000 ? 30_000 : 3_000;
  }
  if (FAILED.includes(view.payment.status)) {
    // Measured from when the attempt closed, not from checkout start (createdAt only as a fallback).
    const since = now - new Date(view.payment.closedAt ?? view.payment.createdAt).getTime();
    return since > FAILURE_POLL_WINDOW_MS ? false : 30_000;
  }
  // The pack row is queued in the settling transaction before the worker marks it generating.
  if (view.report && PACK_PENDING.includes(view.report.status)) return 5_000;
  if (view.payment.purpose === 'export_fee' && !view.report && view.payment.status === 'succeeded') return age > 10 * 60_000 ? false : 5_000;
  if (view.invoice === null || view.invoice.pdfStatus === 'pending') return age > 10 * 60_000 ? false : 5_000;
  return false;
}

/**
 * One route for the payment outcome (company-admin-3): C47 pending, C23 export confirmed, C49 credit
 * purchase receipt and C36 unsuccessful. Status always comes from the API (webhook or provider look-up).
 */
export default function PaymentPage() {
  const { paymentId = '' } = useParams();
  const status = usePaymentStatus(paymentId, (view) => pollInterval(view));

  if (status.isPending) {
    return (
      <Page>
        <PageHeading title="Payment" />
        <SkeletonText lines={6} />
      </Page>
    );
  }
  if (status.isError) {
    return (
      <Page>
        <PageHeading title="Payment" back={{ to: '/billing', label: 'Billing' }} />
        {errorStatus(status.error) === 404 ? <NotFoundState backTo="/billing" backLabel="Back to billing" /> : <ErrorState error={status.error} thing="the payment" onRetry={() => void status.refetch()} />}
      </Page>
    );
  }
  const view = status.data;
  const s = view.payment.status;
  if (OPEN.includes(s)) return <PendingView view={view} />;
  if (FAILED.includes(s)) return <FailedView view={view} />;
  if (view.payment.purpose === 'credit_purchase') return <CreditReceiptView view={view} />;
  return <ConfirmedView view={view} />;
}

/** C47 Payment pending. */
function PendingView({ view }: { view: PaymentStatusView }) {
  const refresh = useRefreshPayment(view.payment.id);
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const availableAt = view.payment.refreshAvailableAt ? new Date(view.payment.refreshAvailableAt).getTime() : 0;
  const coolingDown = availableAt > now;
  const purchase = view.payment.purpose === 'credit_purchase';
  const tz = view.timezone;

  useEffect(() => {
    if (!coolingDown) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(250, availableAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [coolingDown, availableAt]);

  usePageTitle('Payment pending');
  const createdAt = new Date(view.payment.createdAt).getTime();
  const stopped = pendingPollingStopped(view, now);
  useEffect(() => {
    // Re-render when automatic refresh stops so the "Still waiting" notice appears.
    if (stopped) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(1_000, createdAt + PENDING_POLL_LIMIT_MS - Date.now() + 1_000));
    return () => window.clearTimeout(timer);
  }, [stopped, createdAt]);

  const step = view.steps.verified ? 3 : view.steps.providerResponded ? 2 : view.steps.checkoutStarted ? 2 : 1;
  const stepText = step >= 2 ? `Step ${step} of 3: waiting for verification` : 'Step 1 of 3: checkout started';

  const check = () => {
    setProblem(null);
    refresh.mutate(undefined, {
      onSuccess: () => setNow(Date.now()),
      onError: (e) => setProblem(isApiError(e) && e.status === 429 ? 'The provider was checked moments ago. Try again in 30 seconds.' : isApiError(e) ? e.message : 'The status check failed. Try again shortly.'),
    });
  };

  return (
    <Page>
      <PageHeading title="Payment pending" description="Waiting for the payment provider to confirm the transaction." />
      {stopped ? (
        <Alert tone="y" icon={Clock3} title="Still waiting for the provider" live="polite">
          This page has stopped refreshing automatically. Use Check status to ask the provider again. We’ll notify you when the payment is confirmed. Don’t start another payment.
        </Alert>
      ) : view.pendingWarning ? (
        <Alert tone="y" icon={Clock3} title="Still waiting for the provider">
          We’ll notify you when the payment is confirmed. Don’t start another payment — we check for a delayed success first.
        </Alert>
      ) : null}
      {problem ? (
        <Alert tone="y" title="Status not checked" live="polite">
          {problem}
        </Alert>
      ) : null}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Verification in progress">
          <div className="stack gap-3">
            <Mark tone="y" icon={Clock4} />
            <p className="big">{aud(view.payment.amountCents)}</p>
            <p>{purchase ? 'Credits are added after the payment reference and amount match.' : 'The export stays locked until the payment reference and amount match.'}</p>
            <Progress value={step === 1 ? 33 : 67} label="Payment verification" valueText={stepText} />
            <div className="row gap-2">
              <Button icon={RefreshCw} onClick={check} pending={refresh.isPending} disabled={coolingDown} aria-describedby={coolingDown ? 'refresh-cooldown' : undefined}>
                Check status
              </Button>
              <ButtonLink to="/billing">Return to billing</ButtonLink>
              {view.payment.checkoutUrl && view.payment.status === 'pending' ? (
                <ButtonAnchor variant="link" href={view.payment.checkoutUrl}>
                  Return to checkout
                </ButtonAnchor>
              ) : null}
            </div>
            {coolingDown ? (
              <p id="refresh-cooldown" className="text-caption text-muted">
                You can check again at {formatTime(view.payment.refreshAvailableAt, tz, { zone: true })}.
              </p>
            ) : null}
          </div>
        </Panel>
        <Panel title="Checkout reference">
          <KeyValueList>
            <KeyValue label="Reference" value={purchase ? (view.creditPurchase?.number ?? view.payment.reference) : (view.quote?.number ?? view.payment.reference)} />
            <KeyValue label="Payment" value={view.payment.reference} />
            <KeyValue label="Company" value={view.company.tradingName} />
            {purchase ? <KeyValue label="Purchase" value="Prepaid credits" /> : <KeyValue label="Job" value={view.job?.number ?? '—'} />}
            <KeyValue label="Currency" value={view.payment.currency} />
            <KeyValue label="Units" value={view.payment.units.toLocaleString('en-AU')} />
            <KeyValue label="Status" value="Awaiting confirmation" />
          </KeyValueList>
        </Panel>
      </div>
    </Page>
  );
}

/** C36 Payment unsuccessful (failed, cancelled or expired). */
function FailedView({ view }: { view: PaymentStatusView }) {
  const purchase = view.payment.purpose === 'credit_purchase';
  const canRetry = useCan(purchase ? 'billing.credits' : 'billing.checkout');
  const text = failureText(view.payment.status, view.payment.failureCategory);
  const creditsValue = view.quote ? view.quote.creditsValueCents : 0;
  const retryTo = purchase ? `/billing/credits/buy?units=${view.creditPurchase?.units ?? view.payment.units}` : view.billingEvent ? `/billing/checkout/${view.billingEvent.id}` : '/billing';
  usePageTitle('Payment unsuccessful');
  return (
    <Page>
      <PageHeading title="Payment unsuccessful" description={purchase ? 'No credits were added.' : 'The report remains approved and locked for export.'} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title={text.title}>
          <div className="stack gap-3">
            <Alert tone="r" icon={AlertTriangle} title="Payment was not completed">
              {view.payment.creditsAppliedUnits > 0 ? 'Reserved credits were returned to your balance. ' : 'No credits were used. '}
              {view.payment.status === 'cancelled' ? 'You can start again when ready.' : 'Check your payment method and retry.'}
            </Alert>
            <KeyValueList>
              <KeyValue label="Reference" value={purchase ? (view.creditPurchase?.number ?? view.payment.reference) : (view.quote?.number ?? view.payment.reference)} />
              <KeyValue label="Payment" value={view.payment.reference} />
              <KeyValue label="Amount" value={aud(view.payment.amountCents + (purchase ? 0 : creditsValue))} />
              <KeyValue label="Payment status" value={text.status} />
              {view.payment.failureMessage ? <KeyValue label="Reason" value={view.payment.failureMessage} /> : null}
            </KeyValueList>
            <div className="row gap-2">
              {canRetry ? (
                <ButtonLink to={retryTo} variant="primary" icon={CreditCard}>
                  Try another method
                </ButtonLink>
              ) : null}
              <ButtonLink to="/billing">Return to billing</ButtonLink>
            </div>
          </div>
        </Panel>
        {purchase ? (
          <Panel title="Purchase status">
            <KeyValueList>
              <KeyValue label="Purchase" value={view.creditPurchase?.number ?? '—'} />
              <KeyValue label="Units" value={(view.creditPurchase?.units ?? view.payment.units).toLocaleString('en-AU')} />
              <KeyValue label="Credits" value="Not added" />
              <KeyValue label="Balance" value={view.creditsAvailable.toLocaleString('en-AU')} />
            </KeyValueList>
          </Panel>
        ) : (
          <Panel title="Job status">
            <KeyValueList>
              <KeyValue label="Job" value={view.job?.number ?? '—'} />
              <KeyValue label="Review" value={view.job ? humanise(view.job.status) : '—'} />
              <KeyValue label="Payment" value="Required" />
              <KeyValue label="Export" value="Locked" />
            </KeyValueList>
          </Panel>
        )}
      </div>
    </Page>
  );
}

/** The frozen pack cover of the payment's report (same fields as C19/C48), when it has been recorded. */
function packCover(view: PaymentStatusView): PackCover | null {
  const cover = view.report?.cover as Partial<PackCover> | null | undefined;
  return cover && typeof cover.jobNumber === 'string' ? (cover as PackCover) : null;
}

/** C23 refund notice (payments can be refunded by the platform after they settle). */
function RefundNotice({ view }: { view: PaymentStatusView }) {
  const partial = view.payment.status === 'partially_refunded';
  return (
    <Alert tone="b" icon={CircleDot} title={partial ? 'Part refunded' : 'Refunded'}>
      {aud(view.payment.refundedCents)} of {aud(view.payment.amountCents)} {partial ? 'has been' : 'was'} refunded by the platform.{' '}
      {view.payment.purpose === 'credit_purchase' ? 'Refunded credits are removed from your balance.' : 'Contact the platform operator about the export.'}
    </Alert>
  );
}

function RefundPill({ status }: { status: string }) {
  return (
    <Pill tone="b" icon={CircleDot}>
      {status === 'partially_refunded' ? 'Part refunded' : 'Refunded'}
    </Pill>
  );
}

/** C23 Payment confirmed (export fee). */
function ConfirmedView({ view }: { view: PaymentStatusView }) {
  const canDownload = useCan('reports.download');
  const canRetry = useCan(['reports.generate', 'reports.download'], { mode: 'any' });
  const tz = view.timezone;
  const creditsOnly = view.payment.method === 'credits';
  const refunded = REFUNDED.includes(view.payment.status);
  const report = view.report;
  const generating = !report || PACK_PENDING.includes(report.status);
  const failedPack = report?.status === 'failed';
  const delivery = view.invoice?.delivery;
  const q = view.quote;
  const jobId = view.job?.id ?? '';
  const cover = packCover(view);
  // Signed cover photo from the pack detail (reports.download); without it the sheet shows "No photo".
  const pack = usePack(jobId, canDownload && jobId && report && report.status === 'ready' ? report.version : 0);
  const retry = useRetryPack(jobId);
  const [retryError, setRetryError] = useState<string | null>(null);
  const verifiedAt = view.payment.verifiedAt ? formatTime(view.payment.verifiedAt, tz, { zone: true }) : null;
  const intro = creditsOnly ? 'Prepaid credits covered this export.' : `The payment provider has verified ${view.payment.reference}.`;
  const title = refunded ? (view.payment.status === 'partially_refunded' ? 'Payment part refunded' : 'Payment refunded') : 'Payment confirmed';
  usePageTitle(title);
  const previewReason = generating ? 'The preview opens once the final pack is generated.' : failedPack ? 'Pack generation failed. Retry generation first.' : null;

  const retryGeneration = () => {
    if (!report) return;
    setRetryError(null);
    retry.mutate(report.version, { onError: (e) => setRetryError(isApiError(e) ? e.message : 'Retry failed. Try again shortly.') });
  };

  return (
    <Page>
      <PageHeading
        title={title}
        description={refunded ? `${view.payment.reference} was refunded after it was verified.` : `${intro} ${generating ? 'Your final pack is being generated.' : failedPack ? 'Your final pack could not be generated yet.' : 'Your final pack is ready.'}`}
        actions={refunded ? <RefundPill status={view.payment.status} /> : undefined}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[1.2fr_1fr]">
        <Panel title={report ? `Evidence pack • v${report.version}` : 'Evidence pack'}>
          <div className="stack gap-3">
            {generating ? (
              <Alert tone="b" icon={Loader} title="Generating final pack">
                This usually takes under a minute.
              </Alert>
            ) : failedPack ? (
              <Alert tone="r" icon={AlertTriangle} title="Pack generation failed">
                Your payment is recorded. Retry generation — you won’t be charged again.
              </Alert>
            ) : null}
            {retryError ? (
              <Alert tone="r" title="Generation not restarted" live="polite">
                {retryError}
              </Alert>
            ) : null}
            {cover ? (
              <PackSheet cover={cover} state="approved" coverUrl={pack.data?.coverUrl ?? null} />
            ) : (
              <div className="sheet" aria-busy={generating || undefined}>
                <SkeletonText lines={7} />
                <span className="visually-hidden">The cover page appears once the final pack is generated.</span>
              </div>
            )}
            <p className="text-caption text-muted">Preview • Cover page only</p>
            {failedPack && view.job ? (
              <div className="row gap-2">
                {canRetry ? (
                  <Button variant="primary" icon={RotateCcw} onClick={retryGeneration} pending={retry.isPending}>
                    Retry generation
                  </Button>
                ) : null}
                <ButtonLink to={`/jobs/${view.job.id}/report`} icon={FileText}>
                  Open report
                </ButtonLink>
              </div>
            ) : null}
          </div>
        </Panel>
        <div className="stack gap-4">
          {refunded ? (
            <RefundNotice view={view} />
          ) : (
            <Alert tone="g" icon={CircleCheck} title="Export unlocked">
              {aud(view.payment.amountCents)} {creditsOnly ? 'settled with prepaid credits' : 'received'}
              {verifiedAt ? ` at ${verifiedAt}` : ''}.{' '}
              {delivery?.status === 'failed'
                ? 'We couldn’t send the receipt. Open the receipt to resend it.'
                : view.invoice
                  ? 'A receipt has been sent.'
                  : 'The receipt is being prepared.'}
            </Alert>
          )}
          <Panel title="Payment record">
            <KeyValueList>
              <KeyValue label="Invoice" value={view.invoice?.number ?? 'Being issued'} />
              <KeyValue label="Fee units" value={(view.billingEvent?.paidUnits ?? view.payment.units).toLocaleString('en-AU')} />
              {q ? <KeyValue label="Rate" value={rateLabel(q.pvRateCents, q.batteryRateCents)} /> : null}
              {view.payment.creditsAppliedUnits > 0 ? <KeyValue label="Prepaid units applied" value={view.payment.creditsAppliedUnits.toLocaleString('en-AU')} /> : null}
              <KeyValue label="Amount" value={aud(view.payment.amountCents)} />
              {refunded ? <KeyValue label="Refunded" value={aud(view.payment.refundedCents)} /> : null}
              {view.billingEvent ? <KeyValue label="Export version" value={`v${view.billingEvent.jobVersion}`} /> : null}
              {view.payment.mode === 'sandbox' ? <KeyValue label="Mode" value="Sandbox" /> : null}
            </KeyValueList>
          </Panel>
          <div className="row gap-2">
            {canDownload && view.job ? (
              report && !previewReason ? (
                <ButtonLink to={`/jobs/${view.job.id}/report/${report.version}`} variant="primary" icon={FileDown}>
                  Open final pack preview
                </ButtonLink>
              ) : (
                <Button variant="primary" icon={FileDown} disabled aria-describedby="preview-reason">
                  Open final pack preview
                </Button>
              )
            ) : null}
            {view.invoice ? (
              <ButtonLink to={`/billing/invoices/${view.invoice.id}`} icon={Receipt}>
                View receipt
              </ButtonLink>
            ) : null}
          </div>
          {canDownload && view.job && previewReason ? (
            <p id="preview-reason" className="text-caption text-muted">
              {previewReason}
            </p>
          ) : null}
        </div>
      </div>
    </Page>
  );
}

/** C49 Credit purchase receipt. */
function CreditReceiptView({ view }: { view: PaymentStatusView }) {
  const p = view.creditPurchase;
  const tz = view.timezone;
  const opening = p?.openingBalance ?? null;
  const refunded = REFUNDED.includes(view.payment.status);
  usePageTitle(refunded ? 'Credit purchase refunded' : 'Credit purchase receipt');
  return (
    <Page>
      <PageHeading
        title={refunded ? 'Credit purchase refunded' : 'Credit purchase receipt'}
        description={`Verified purchase / ${p?.number ?? view.payment.reference}`}
        actions={refunded ? <RefundPill status={view.payment.status} /> : undefined}
      />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Company ledger">
          <div className="stack gap-3">
            {refunded ? (
              <RefundNotice view={view} />
            ) : (
              <Alert tone="g" icon={CircleCheck} title={`${(p?.units ?? view.payment.units).toLocaleString('en-AU')} credits added`}>
                Payment verified{view.payment.verifiedAt ? ` at ${formatTime(view.payment.verifiedAt, tz, { zone: true })} on ${formatLongDate(view.payment.verifiedAt, { timeZone: tz })}` : ''}.
              </Alert>
            )}
            <KeyValueList>
              <KeyValue label="Opening credits" value={opening === null ? '—' : opening.toLocaleString('en-AU')} />
              <KeyValue label="Purchase" value={`+${(p?.units ?? view.payment.units).toLocaleString('en-AU')}`} />
              <KeyValue label="Closing credits" value={p?.closingBalance === null || p?.closingBalance === undefined ? '—' : p.closingBalance.toLocaleString('en-AU')} />
              <KeyValue label="Payment" value={aud(view.payment.amountCents)} />
              {refunded ? <KeyValue label="Refunded" value={aud(view.payment.refundedCents)} /> : null}
              {p?.expiresOn ? <KeyValue label="Credits expire" value={formatDate(p.expiresOn)} /> : null}
            </KeyValueList>
            <div className="row gap-2">
              <ButtonLink to="/billing" variant="primary" icon={Wallet}>
                View billing
              </ButtonLink>
              {view.invoice ? (
                <ButtonLink to={`/billing/invoices/${view.invoice.id}`} icon={Receipt}>
                  View receipt
                </ButtonLink>
              ) : null}
            </div>
          </div>
        </Panel>
        <Panel title="Purchase details">
          <KeyValueList>
            <KeyValue label="Company" value={view.company.tradingName} />
            <KeyValue label="Plan" value={view.plan?.name ?? '—'} />
            <KeyValue label="Rate" value={p ? `${rateLabel(p.unitPriceCents, p.unitPriceCents, 'unit')}` : '—'} />
            <KeyValue label="Currency" value={view.payment.currency} />
            <KeyValue label="Payment reference" value={view.payment.reference} />
          </KeyValueList>
        </Panel>
      </div>
    </Page>
  );
}
