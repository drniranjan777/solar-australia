import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertTriangle, ArrowLeft, Clock3, CreditCard, Handshake, Info, LockKeyhole, RefreshCw, Wallet } from 'lucide-react';
import { isApiError, newIdempotencyKey } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  Field,
  formatLongDate,
  KeyValue,
  KeyValueList,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  RadioGroup,
  SkeletonText,
  TextInput,
  errorStatus,
} from '@solara/ui';
import { useAgreeCredit, useBillingEvent, useCheckout, useRequote, type BillingEventView } from './api';
import { aud, expiryLabel, rateLabel } from './labels';

const schema = z.object({
  method: z.enum(['hosted', 'credits']),
  billingName: z.string().trim().min(2, 'Enter the billing company (at least 2 characters).').max(200, 'Use 200 characters or fewer.'),
  receiptEmail: z.string().trim().min(1, 'Enter the receipt email.').max(254, 'Use 254 characters or fewer.').email('Enter a valid email address.'),
});
type FormValues = z.infer<typeof schema>;

/** Blocker copy (C22 states); the server decides, the page explains. */
const BLOCKER_ALERTS: Record<string, { tone: 'r' | 'y'; title: string; body?: string }> = {
  quote_expired: { tone: 'y', title: 'Quote expired', body: 'Quantities or prices may have changed. Refresh the quote to continue.' },
  estimate_unavailable: { tone: 'r', title: 'Estimate unavailable', body: 'The applicable STC rule is missing or unverified. Charging is blocked until the platform publishes a verified rule.' },
  job_changed: { tone: 'r', title: 'Job changed', body: 'This job was reopened for review. A new quote is created after approval.' },
  company_restricted: { tone: 'r', title: 'Exports are blocked', body: 'Your subscription is restricted. Contact the platform operator.' },
  gateway_unavailable: { tone: 'r', title: 'Payment service unavailable' },
  tax_not_configured: { tone: 'r', title: 'Tax treatment not configured' },
  no_active_plan: { tone: 'r', title: 'No active plan' },
  no_published_rate: { tone: 'r', title: 'No published price' },
  job_type_not_eligible: { tone: 'r', title: 'Not billable on your plan' },
};

/**
 * C22 Review payment (company-admin-3; BRD p12 Quote/Reserve/Pending, p11, T10): confirm the fee quote of
 * a job's approved export, choose hosted checkout or prepaid units and start the provider-hosted session.
 * The browser return never marks anything paid; the payment page waits for the verified provider event.
 */
export default function CheckoutPage() {
  const { billingEventId = '' } = useParams();
  const view = useBillingEvent(billingEventId);

  if (view.isPending) {
    return (
      <Page>
        <PageHeading title="Review payment" />
        <SkeletonText lines={8} />
      </Page>
    );
  }
  if (view.isError) {
    return (
      <Page>
        <PageHeading title="Review payment" back={{ to: '/billing', label: 'Billing' }} />
        {errorStatus(view.error) === 404 ? <NotFoundState backTo="/billing" backLabel="Back to billing" /> : <ErrorState error={view.error} thing="the payment" onRetry={() => void view.refetch()} />}
      </Page>
    );
  }
  const v = view.data;
  if (v.paidPaymentId) return <Navigate to={`/billing/payments/${v.paidPaymentId}`} replace />;
  if (v.pendingPaymentId) return <Navigate to={`/billing/payments/${v.pendingPaymentId}`} replace />;
  return <Checkout key={v.event.id} view={v} />;
}

function Checkout({ view: v }: { view: BillingEventView }) {
  const canPay = useCan('billing.checkout');
  const navigate = useNavigate();
  const requote = useRequote(v.event.id);
  const checkout = useCheckout(v.event.id);
  const agree = useAgreeCredit(v.event.id);
  const [notice, setNotice] = useState<{ tone: 'b' | 'y' | 'r'; title: string; body: string } | null>(null);
  const [expired, setExpired] = useState(false);
  const previousTotal = useRef<number | null>(v.quote?.totalCents ?? null);
  const requoted = useRef(false);
  const keys = useRef(new Map<string, string>());
  const tz = v.timezone;
  const settled = ['paid', 'covered', 'refunded', 'partially_refunded'].includes(v.event.status);
  const agreementNeeded = v.event.creditUnits > 0 && !v.event.agreedAt && !settled;
  const blockerCodes = v.blockers.map((b) => b.code);
  const hardBlocked = blockerCodes.some((c) => c !== 'quote_expired' && c !== 'gateway_unavailable');

  // C22 on load: no active quote (or an expired one) → create one once.
  const quoteUsable = v.quote?.status === 'active' && new Date(v.quote.expiresAt).getTime() > Date.now();
  useEffect(() => {
    if (requoted.current || !canPay || settled || agreementNeeded || hardBlocked || quoteUsable) return;
    requoted.current = true;
    requote.mutate(undefined, { onError: (e) => setNotice({ tone: 'r', title: 'The quote couldn’t be created', body: isApiError(e) ? e.message : 'Try again shortly.' }) });
  }, [canPay, settled, agreementNeeded, hardBlocked, quoteUsable, requote]);

  // Client timer at expiresAt (C22 quote_expired).
  useEffect(() => {
    setExpired(false);
    if (!v.quote) return;
    const ms = new Date(v.quote.expiresAt).getTime() - Date.now();
    if (ms <= 0) {
      setExpired(true);
      return;
    }
    const timer = window.setTimeout(() => setExpired(true), Math.min(ms, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [v.quote]);

  // "Quote updated": the amount changed after a refresh.
  useEffect(() => {
    const total = v.quote?.totalCents ?? null;
    if (previousTotal.current !== null && total !== null && total !== previousTotal.current) {
      setNotice({ tone: 'b', title: 'Quote updated', body: `The amount changed from ${aud(previousTotal.current)} to ${aud(total)}. Check the details before you continue.` });
    }
    previousTotal.current = total;
  }, [v.quote?.totalCents]);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { method: 'hosted', billingName: v.defaults.billingName, receiptEmail: v.defaults.receiptEmail ?? '' },
  });
  const method = form.watch('method');

  const quote = v.quote;
  const creditsPayable = v.credits.payableWithCreditsCents ?? (quote ? quote.totalCents - v.credits.applicableValueCents : null);
  const payable = method === 'credits' ? creditsPayable : (quote?.totalCents ?? null);
  const gatewayDown = !v.gatewayAvailable || blockerCodes.includes('gateway_unavailable');
  const needsGateway = (payable ?? 0) > 0;
  const quoteExpired = expired || blockerCodes.includes('quote_expired') || (quote !== null && quote.status !== 'active');
  const disabledReason = !canPay
    ? 'You need permission to pay for exports.'
    : hardBlocked
      ? v.blockers.find((b) => b.code !== 'quote_expired' && b.code !== 'gateway_unavailable')?.message
      : !quote
        ? 'Preparing the quote…'
        : quoteExpired
          ? 'Refresh the quote to continue.'
          : gatewayDown && needsGateway
            ? 'The payment service is unavailable.'
            : null;

  const keyFor = (quoteId: string, m: string) => {
    const id = `${quoteId}:${m}`;
    if (!keys.current.has(id)) keys.current.set(id, newIdempotencyKey());
    return keys.current.get(id)!;
  };

  const submit = form.handleSubmit(async (values) => {
    if (!quote || disabledReason) return;
    setNotice(null);
    try {
      const result = await checkout.mutateAsync({ quoteId: quote.id, method: values.method, billingName: values.billingName.trim(), receiptEmail: values.receiptEmail.trim(), idempotencyKey: keyFor(quote.id, values.method) });
      if (result.redirectUrl) {
        window.location.assign(result.redirectUrl);
      } else if (result.paymentId) {
        void navigate(`/billing/payments/${result.paymentId}`);
      } else {
        void navigate(`/jobs/${v.job.id}/report`);
      }
    } catch (e) {
      if (isStepUpCancelled(e)) return;
      if (!isApiError(e)) {
        setNotice({ tone: 'r', title: 'Checkout couldn’t start', body: 'Try again shortly.' });
        return;
      }
      const paymentId = typeof e.details?.paymentId === 'string' ? e.details.paymentId : null;
      if ((e.code === 'PAYMENT_PENDING' || e.code === 'ALREADY_PAID') && paymentId) {
        void navigate(`/billing/payments/${paymentId}`);
        return;
      }
      if (e.code === 'CREDITS_CHANGED' || e.code === 'QUOTE_EXPIRED') {
        await requote.mutateAsync().catch(() => undefined);
        setNotice({ tone: 'y', title: e.code === 'CREDITS_CHANGED' ? 'Your credit balance changed' : 'Quote expired', body: 'The quote has been refreshed. Check the details before you continue.' });
        return;
      }
      if (e.code === 'GATEWAY_UNAVAILABLE' || e.status === 503) {
        setNotice({ tone: 'r', title: 'Payment service unavailable', body: `Try again shortly.${e.retryReference ? ` Reference ${e.retryReference}.` : ''}` });
        return;
      }
      setNotice({ tone: 'r', title: 'Checkout couldn’t start', body: e.message });
    }
  });

  const subtitle = [v.job.number, v.event.triggerLabel, quote ? `Quote valid until ${expiryLabel(quote.expiresAt, tz)}` : null].filter(Boolean).join(' / ');

  return (
    <Page>
      <PageHeading
        title="Review payment"
        description={subtitle}
        actions={
          <ButtonLink to={`/jobs/${v.job.id}/report`} icon={ArrowLeft}>
            Back to report
          </ButtonLink>
        }
      />
      {v.blockers
        .filter((b) => b.code !== 'agreement_required')
        .map((b) => {
          const known = BLOCKER_ALERTS[b.code];
          return (
            <Alert
              key={b.code}
              tone={known?.tone ?? 'r'}
              icon={b.code === 'quote_expired' ? Clock3 : AlertTriangle}
              title={known?.title ?? 'Payment blocked'}
              actions={
                b.code === 'quote_expired' && canPay ? (
                  <Button icon={RefreshCw} pending={requote.isPending} onClick={() => requote.mutate()}>
                    Refresh quote
                  </Button>
                ) : undefined
              }
            >
              {known?.body ?? b.message}
            </Alert>
          );
        })}
      {expired && !blockerCodes.includes('quote_expired') && quote ? (
        <Alert
          tone="y"
          icon={Clock3}
          title="Quote expired"
          actions={
            canPay ? (
              <Button icon={RefreshCw} pending={requote.isPending} onClick={() => requote.mutate()}>
                Refresh quote
              </Button>
            ) : undefined
          }
        >
          Quantities or prices may have changed. Refresh the quote to continue.
        </Alert>
      ) : null}
      {notice ? (
        <Alert tone={notice.tone} title={notice.title} live="polite">
          {notice.body}
        </Alert>
      ) : null}

      {settled ? (
        <Panel title="No payment needed">
          <p>{v.event.settlement === 'no_charge' ? 'This version of the job adds no billable units, so the export is released at no charge.' : 'This export is already covered.'}</p>
          <ButtonLink className="mt-3" to={`/jobs/${v.job.id}/report`} variant="primary">
            Open the report
          </ButtonLink>
        </Panel>
      ) : agreementNeeded ? (
        <AgreementPanel view={v} canPay={canPay} pending={agree.isPending} error={agree.error} onAgree={() => agree.mutate(v.event.rowVersion)} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[1.35fr_1fr]">
          <Panel title="Payment method">
            <form className="stack gap-4" noValidate onSubmit={(e) => void submit(e)} aria-busy={checkout.isPending}>
              <fieldset disabled={checkout.isPending} className="stack gap-4">
                <Controller
                  control={form.control}
                  name="method"
                  render={({ field }) => (
                    <RadioGroup
                      name="method"
                      label="Payment method"
                      labelHidden
                      variant="tiles"
                      value={field.value}
                      onValueChange={(value) => field.onChange(value)}
                      options={[
                        { value: 'hosted', label: 'Hosted checkout', description: 'Pay in Australian dollars', icon: CreditCard, disabled: gatewayDown },
                        {
                          value: 'credits',
                          label: 'Use prepaid units',
                          description:
                            v.credits.available > 0 ? (
                              `${v.credits.available.toLocaleString('en-AU')} credits available • pay the balance`
                            ) : (
                              <>
                                No prepaid credits • <Link to="/billing/credits/buy">Buy credits</Link>
                              </>
                            ),
                          icon: Wallet,
                          disabled: v.credits.available === 0,
                        },
                      ]}
                    />
                  )}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Billing company" name="billingName" required error={form.formState.errors.billingName?.message}>
                    <TextInput {...form.register('billingName')} autoComplete="organization" maxLength={200} />
                  </Field>
                  <Field label="Receipt email" name="receiptEmail" required error={form.formState.errors.receiptEmail?.message}>
                    <TextInput {...form.register('receiptEmail')} type="email" autoComplete="email" maxLength={254} />
                  </Field>
                </div>
                <Alert tone="b" icon={Info} title="One charge per approved export">
                  A verified payment unlocks the report. Re-downloading the same paid version is free.
                </Alert>
              </fieldset>
            </form>
          </Panel>
          <QuotePanel view={v} method={method} payable={payable} disabledReason={disabledReason ?? null} pending={checkout.isPending || requote.isPending} onSubmit={() => void submit()} />
        </div>
      )}
    </Page>
  );
}

function QuotePanel({
  view: v,
  method,
  payable,
  disabledReason,
  pending,
  onSubmit,
}: {
  view: BillingEventView;
  method: 'hosted' | 'credits';
  payable: number | null;
  disabledReason: string | null;
  pending: boolean;
  onSubmit: () => void;
}) {
  const q = v.quote;
  const unavailable = v.blockers.some((b) => b.code === 'estimate_unavailable');
  return (
    <Panel dark eyebrow={q ? `Fee quote • ${q.number}` : 'Fee quote'}>
      {q ? (
        <KeyValueList>
          {v.event.kind === 'delta' ? <KeyValue label="Already paid" value={`${v.event.priorPaidUnits.toLocaleString('en-AU')} units`} /> : null}
          {q.pvUnits > 0 || q.batteryUnits === 0 ? <KeyValue label={`PV • ${q.pvUnits.toLocaleString('en-AU')} units`} value={aud(q.pvAmountCents)} /> : null}
          {q.batteryUnits > 0 ? <KeyValue label={`Battery • ${q.batteryUnits.toLocaleString('en-AU')} units`} value={aud(q.batteryAmountCents)} /> : null}
          {q.includedUnitsApplied > 0 ? <KeyValue label="Included units applied" value={`−${q.includedUnitsApplied.toLocaleString('en-AU')}`} /> : null}
          <KeyValue label="Prepaid units applied" value={method === 'credits' ? v.credits.applicableUnits.toLocaleString('en-AU') : '0'} />
          <KeyValue label="Rate" value={rateLabel(q.pvRateCents, q.batteryRateCents)} />
          {q.taxPolicy !== 'to_be_confirmed' && q.taxPolicy !== 'gst_free' ? (
            <KeyValue label={q.taxPolicy === 'gst_inclusive' ? 'Includes GST' : 'GST'} value={aud(method === 'credits' ? (v.credits.taxWithCreditsCents ?? q.taxCents) : q.taxCents)} />
          ) : null}
        </KeyValueList>
      ) : (
        <SkeletonText lines={4} />
      )}
      <p className="big" aria-live="polite">
        {unavailable ? 'Estimate unavailable' : payable === null ? '—' : aud(payable)}
      </p>
      <p className="text-caption">{v.taxPolicyLabel}</p>
      <Button
        className="mt-3"
        variant="sun"
        block
        icon={LockKeyhole}
        disabled={Boolean(disabledReason)}
        pending={pending}
        pendingLabel="Opening secure checkout…"
        onClick={onSubmit}
        aria-describedby={disabledReason ? 'checkout-disabled-reason' : undefined}
      >
        {payable === 0 ? 'Confirm and release export' : 'Continue to checkout'}
      </Button>
      {disabledReason ? (
        <p id="checkout-disabled-reason" className="mt-2 text-caption">
          {disabledReason}
        </p>
      ) : null}
    </Panel>
  );
}

/** BRD-p12-20: fewer units after a paid export → a credit the company must agree before release. */
function AgreementPanel({ view: v, canPay, pending, error, onAgree }: { view: BillingEventView; canPay: boolean; pending: boolean; error: Error | null; onAgree: () => void }) {
  const message = useMemo(() => (error ? (isApiError(error) ? error.message : 'The agreement couldn’t be saved. Try again.') : null), [error]);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.35fr_1fr]">
      <Panel title="Changed job credit">
        <p>
          The approved version {v.event.jobVersion} of {v.job.number} has fewer billable units than the version already paid for. The difference is returned as prepaid credits once you agree.
        </p>
        <KeyValueList className="mt-3">
          <KeyValue label="Units already paid" value={v.event.priorPaidUnits.toLocaleString('en-AU')} />
          <KeyValue label="Units to credit" value={v.event.creditUnits.toLocaleString('en-AU')} />
          <KeyValue label="Credit value" value={aud(v.event.creditValueCents)} />
        </KeyValueList>
        {message ? (
          <Alert className="mt-3" tone="r" title="Agreement not saved">
            {message}
          </Alert>
        ) : null}
        <Button className="mt-3" variant="primary" icon={Handshake} disabled={!canPay} pending={pending} onClick={onAgree}>
          Agree and add credits
        </Button>
        {!canPay ? <p className="mt-2 text-caption text-muted">You need permission to pay for exports.</p> : null}
      </Panel>
      <Panel dark eyebrow="After agreement">
        <p className="big">+{v.event.creditUnits.toLocaleString('en-AU')}</p>
        <p className="text-caption">prepaid credits, valued at the rates paid. No new payment is taken.</p>
        <p className="mt-3 text-caption">Agreed changes are recorded in the audit log{v.event.agreedAt ? ` on ${formatLongDate(v.event.agreedAt)}` : ''}.</p>
      </Panel>
    </div>
  );
}
