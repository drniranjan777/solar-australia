import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertTriangle, ArrowLeft, Clock3, CreditCard, Info, Lock } from 'lucide-react';
import { isApiError, newIdempotencyKey } from '@solara/api-client';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  Field,
  formatDate,
  KeyValue,
  KeyValueList,
  NumberInput,
  Page,
  PageHeading,
  Panel,
  SkeletonText,
  TextInput,
  useDebouncedValue,
} from '@solara/ui';
import { useBillingSummary, useBuyCredits, useCreditPreview, type BillingSummary } from './api';
import { aud } from './labels';

/**
 * C46 Buy STC credits (company-admin-3; BRD p12 credits, p11 credits never alter evidence): prepaid
 * service units at the plan's published price. The price, tax and balances come from the preview
 * endpoint; nothing is priced in the browser. Credits are added only after the provider verifies.
 */
export default function BuyCreditsPage() {
  const summary = useBillingSummary();
  if (summary.isPending) {
    return (
      <Page>
        <PageHeading title="Buy STC credits" />
        <SkeletonText lines={6} />
      </Page>
    );
  }
  if (summary.isError) {
    return (
      <Page>
        <PageHeading title="Buy STC credits" back={{ to: '/billing', label: 'Billing' }} />
        <ErrorState error={summary.error} thing="credit pricing" onRetry={() => void summary.refetch()} />
      </Page>
    );
  }
  return <BuyCredits summary={summary.data} />;
}

function BuyCredits({ summary: s }: { summary: BillingSummary }) {
  const [params] = useSearchParams();
  const cp = s.creditPurchase;
  const schema = useMemo(
    () =>
      z.object({
        units: z
          .number({ error: 'Enter a whole number of units' })
          .int('Enter a whole number of units')
          .min(cp.minUnits, `Enter between ${cp.minUnits.toLocaleString('en-AU')} and ${cp.maxUnits.toLocaleString('en-AU')} units`)
          .max(cp.maxUnits, `Enter between ${cp.minUnits.toLocaleString('en-AU')} and ${cp.maxUnits.toLocaleString('en-AU')} units`),
      }),
    [cp.minUnits, cp.maxUnits],
  );
  const initial = Number(params.get('units'));
  const form = useForm<{ units: number }>({
    resolver: zodResolver(schema),
    mode: 'onChange',
    defaultValues: { units: Number.isInteger(initial) && initial > 0 ? initial : undefined },
  });
  const units = form.watch('units');
  const debounced = useDebouncedValue(units, 300);
  const valid = typeof debounced === 'number' && Number.isInteger(debounced) && debounced >= cp.minUnits && debounced <= cp.maxUnits;
  const blocked = cp.blockers.length > 0 || Boolean(cp.pendingPaymentId);
  const preview = useCreditPreview(valid ? debounced : null, valid && !blocked);
  const buy = useBuyCredits();
  const [problem, setProblem] = useState<string | null>(null);
  const keys = useRef(new Map<number, string>());

  const notOffered = cp.blockers.some((b) => b.code === 'credits_not_offered');
  const otherBlockers = cp.blockers.filter((b) => b.code !== 'credits_not_offered');
  const previewError = preview.isError ? (isApiError(preview.error) ? (preview.error.fieldErrors.units?.[0] ?? preview.error.message) : 'The preview failed. Try again.') : null;
  const p = preview.data && valid && preview.data.units === debounced ? preview.data : null;

  const submit = form.handleSubmit(async ({ units: count }) => {
    setProblem(null);
    if (!keys.current.has(count)) keys.current.set(count, newIdempotencyKey());
    try {
      const created = await buy.mutateAsync({ units: count, idempotencyKey: keys.current.get(count)! });
      window.location.assign(created.redirectUrl);
    } catch (e) {
      if (isStepUpCancelled(e)) return;
      if (isApiError(e) && e.code === 'PURCHASE_PENDING') {
        setProblem(e.message);
        return;
      }
      setProblem(isApiError(e) ? (e.fieldErrors.units?.[0] ?? e.message) : 'Checkout couldn’t start. Try again shortly.');
    }
  });

  return (
    <Page>
      <PageHeading
        title="Buy STC credits"
        description={`Purchase service units for future exports${s.plan.name ? ` under the ${s.plan.name} plan` : ''}.`}
        actions={
          <ButtonLink to="/billing" icon={ArrowLeft}>
            Billing
          </ButtonLink>
        }
      />
      {cp.pendingPaymentId ? (
        <Alert tone="y" icon={Clock3} title="A purchase is awaiting confirmation" actions={<Link to={`/billing/payments/${cp.pendingPaymentId}`}>View status</Link>}>
          Wait for the provider to confirm it before buying again.
        </Alert>
      ) : null}
      {notOffered ? (
        <Alert tone="n" icon={Info} title={`Prepaid credits aren’t available on your ${s.plan.name ?? 'current'} plan.`}>
          Contact the platform operator to change plans.
        </Alert>
      ) : null}
      {otherBlockers.map((b) => (
        <Alert key={b.code} tone="r" icon={AlertTriangle} title={b.code === 'gateway_unavailable' ? 'Payment service unavailable' : 'Purchase unavailable'}>
          {b.message}
        </Alert>
      ))}
      {problem ? (
        <Alert tone="r" title="Checkout couldn’t start" live="polite">
          {problem}
        </Alert>
      ) : null}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Prepaid units">
          <form className="stack gap-4" noValidate onSubmit={(e) => void submit(e)}>
            <fieldset className="stack gap-4" disabled={notOffered || buy.isPending}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Units to purchase"
                  name="units"
                  required
                  error={form.formState.errors.units?.message ?? previewError ?? undefined}
                  hint={`${cp.minUnits.toLocaleString('en-AU')} to ${cp.maxUnits.toLocaleString('en-AU')} units`}
                >
                  <Controller
                    control={form.control}
                    name="units"
                    render={({ field }) => <NumberInput integer value={field.value ?? null} onChange={(v) => field.onChange(v === null ? undefined : v)} onBlur={field.onBlur} />}
                  />
                </Field>
                <Field label="Rate per unit" name="rate" hint="Set by your plan.">
                  <TextInput readOnly value={cp.unitPriceCents === null ? 'Not published' : aud(cp.unitPriceCents)} trailingIcon={Lock} />
                </Field>
              </div>
            </fieldset>
            <KeyValueList>
              <KeyValue label="Current balance" value={s.credits.available.toLocaleString('en-AU')} />
              <KeyValue label="After payment" value={p ? p.balanceAfter.toLocaleString('en-AU') : '—'} />
              <KeyValue label="Payment method" value="Hosted checkout" />
              {p?.expiresOn ? <KeyValue label="Credits expire" value={formatDate(p.expiresOn)} /> : null}
            </KeyValueList>
            <Alert tone="b" icon={Info} title="Prepaid service only">
              Credits pay the platform fee. They carry no certificate ownership.
            </Alert>
          </form>
        </Panel>
        <Panel dark eyebrow="Purchase preview">
          <KeyValueList>
            <KeyValue label="Quantity" value={p ? p.units.toLocaleString('en-AU') : '—'} />
            <KeyValue label="Service cost" value={p ? aud(p.amountCents) : '—'} />
            {p && (p.taxPolicy === 'gst_exclusive' || p.taxPolicy === 'gst_inclusive') ? <KeyValue label={p.taxPolicy === 'gst_inclusive' ? 'Includes GST' : 'GST'} value={aud(p.taxCents)} /> : null}
          </KeyValueList>
          <p className="big" aria-live="polite">
            {p ? aud(p.totalCents) : '—'}
          </p>
          <p className="text-caption">{p ? p.taxPolicyLabel : s.taxPolicyLabel}</p>
          <Button className="mt-3" variant="sun" block icon={CreditCard} disabled={blocked || !p || preview.isFetching} pending={buy.isPending} pendingLabel="Opening secure checkout…" onClick={() => void submit()}>
            Continue to checkout
          </Button>
        </Panel>
      </div>
    </Page>
  );
}
