import { useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  AlertTriangle,
  ArrowDownLeft,
  CircleCheck,
  CircleDot,
  Clock4,
  CreditCard,
  FileText,
  RefreshCw,
  Undo2,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ConfirmDialog,
  ErrorState,
  KeyValue,
  KeyValueList,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Pill,
  Skeleton,
  StatusPill,
  Timeline,
  formatAud,
  formatDateTime,
  formatNumber,
  formatRateCents,
  useToast,
  type TimelineEntry,
  type Tone,
} from '@solara/ui';
import { useTransaction, useTransactionActions, type RefundRequestView, type TimelineItem, type TransactionDetail } from './api';
import { RefundRequestModal } from './RefundRequestModal';

const TIMELINE_ICONS: Record<string, LucideIcon> = {
  checkout_started: CreditCard,
  credits_reserved: Clock4,
  credits_used: CircleCheck,
  reservation_released: Undo2,
  payment_verified: CircleCheck,
  payment_declined: XCircle,
  payment_failed: XCircle,
  receipt_generated: FileText,
  refund_requested: ArrowDownLeft,
  refund_approved: CircleCheck,
  refund_confirmed: ArrowDownLeft,
  refund_rejected: XCircle,
  refund_failed: AlertTriangle,
  provider_event: AlertTriangle,
};

const TONES: readonly string[] = ['g', 'y', 'r', 'b', 'n', 'v'];

/** Maps API timeline items to the design-system timeline (newest last, as recorded). */
export function toTimeline(items: TimelineItem[], timeZone: string): TimelineEntry[] {
  return items.map((t) => ({
    id: t.id,
    icon: TIMELINE_ICONS[t.kind] ?? CircleDot,
    tone: (TONES.includes(t.tone) ? t.tone : 'n') as Tone,
    title: t.title,
    description: t.auditEventId ? (
      <>
        {t.reference ? `${t.reference} • ` : null}
        <Link to={`/activity/${t.auditEventId}`}>View activity</Link>
      </>
    ) : (
      (t.reference ?? undefined)
    ),
    time: formatDateTime(t.occurredAt, timeZone),
    dateTime: t.occurredAt,
    trailing: <Pill tone={(TONES.includes(t.tone) ? t.tone : 'n') as Tone}>{t.statusLabel}</Pill>,
  }));
}

function errorMessage(error: unknown, fallback: string): string {
  if (isApiError(error, 'SELF_APPROVAL_NOT_ALLOWED')) return 'A different person must approve a refund you requested.';
  return isApiError(error) ? error.message : fallback;
}

/** S16 Transaction review (`/transactions/:transactionId`). */
export default function TransactionReviewPage() {
  const { transactionId } = useParams();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const toast = useToast();
  const query = useTransaction(transactionId);
  const actions = useTransactionActions(transactionId ?? '');
  const [refundOpen, setRefundOpen] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [approving, setApproving] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) return <NotFoundState backTo="/transactions" backLabel="Back to transactions" />;
    return <ErrorState error={query.error} title="Transaction unavailable" onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  }
  const d = query.data;
  if (!d) {
    return (
      <Page>
        <Skeleton className="h-12 w-80" />
        <Skeleton className="h-64" />
      </Page>
    );
  }

  const run = async (action: () => Promise<unknown>, success: string, fallback: string) => {
    try {
      await action();
      toast.success(success);
      return true;
    } catch (error) {
      if (isStepUpCancelled(error)) return false;
      toast.error(errorMessage(error, fallback));
      if (isApiError(error) && error.status === 409) void query.refetch();
      return false;
    }
  };

  const open = d.openRefund;
  const lookupWait = d.nextLookupAt && new Date(d.nextLookupAt) > new Date() ? d.nextLookupAt : null;

  return (
    <Page>
      <PageHeading
        back={{ to: '/transactions', label: 'Back to transactions' }}
        eyebrow={d.eventLabel}
        title={d.reference}
        description={`${d.company.tradingName} (${d.company.code}) • ${d.typeLabel}`}
        meta={
          <div className="flex flex-wrap gap-1.5">
            <StatusPill domain="payment" value={d.status} params={{ label: d.statusLabel }} />
            {d.mode === 'sandbox' ? <Pill tone="b">Sandbox</Pill> : <Pill tone="g">Live</Pill>}
          </div>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {d.viewer.canVerify ? (
              <Button
                icon={RefreshCw}
                pending={actions.verify.isPending}
                disabled={!!lookupWait}
                title={lookupWait ? `Available after ${formatDateTime(lookupWait, timeZone)}` : undefined}
                onClick={() => void run(() => actions.verify.mutateAsync(), 'Checked with the provider', 'The provider could not be reached. Try again shortly.')}
              >
                Check with provider
              </Button>
            ) : null}
            {d.viewer.canRequestRefund ? (
              <Button variant="primary" icon={ArrowDownLeft} onClick={() => setRefundOpen(true)}>
                Request refund
              </Button>
            ) : null}
          </div>
        }
      />

      {d.failureLabel ? (
        <Alert tone="r" title={d.failureLabel}>
          {d.failureMessage}
        </Alert>
      ) : null}
      {!d.refundable.refundable && d.refundable.reason && d.kind === 'payment' && d.status !== 'failed' ? <Alert tone="n">{d.refundable.reason}</Alert> : null}

      {open ? (
        <Panel title={`Refund ${open.reference}`} description={`${formatAud(open.amountCents)} • ${open.reasonLabel}`} actions={<StatusPill domain="refund" value={open.displayStatus} />}>
          <KeyValueList>
            <KeyValue label="Requested by" value={`${open.requestedBy.name}, ${formatDateTime(open.requestedAt, timeZone)}`} />
            <KeyValue label="Approver" value={open.approver.name} />
            <KeyValue label="Units concerned" value={formatNumber(open.unitsConcerned)} />
            {open.reason ? <KeyValue label="Reason details" value={open.reason} /> : null}
          </KeyValueList>
          {d.viewer.canDecide || d.viewer.canWithdraw ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {d.viewer.canDecide ? (
                <>
                  <Button variant="primary" icon={CircleCheck} onClick={() => setApproving(true)}>
                    Approve refund
                  </Button>
                  <Button variant="danger" onClick={() => setRejecting(true)}>
                    Reject
                  </Button>
                </>
              ) : null}
              {d.viewer.canWithdraw ? <Button onClick={() => setWithdrawing(true)}>Withdraw request</Button> : null}
            </div>
          ) : (
            <p className="mt-3 text-sm">Waiting for {open.approver.name} to decide.</p>
          )}
        </Panel>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[2fr_3fr]">
        <Panel title="Payment details">
          <TransactionFacts d={d} timeZone={timeZone} />
        </Panel>
        <Panel title="Timeline" description="Every step recorded for this payment, oldest first.">
          {d.timeline.length ? <Timeline items={toTimeline(d.timeline, timeZone)} label="Payment timeline" /> : <p className="text-sm">No events recorded yet.</p>}
        </Panel>
      </div>

      {d.refunds.length ? (
        <Panel title="Refunds" flush>
          <RefundList refunds={d.refunds} timeZone={timeZone} />
        </Panel>
      ) : null}

      {d.viewer.canRequestRefund ? <RefundRequestModal open={refundOpen} detail={d} onClose={() => setRefundOpen(false)} /> : null}
      {open ? (
        <>
          <ConfirmDialog
            open={approving}
            onClose={() => setApproving(false)}
            title={`Approve refund ${open.reference}?`}
            description={`${formatAud(open.amountCents)} goes back to ${d.company.tradingName} through ${d.providerLabel ?? 'the provider'}. You will confirm with your authenticator code.`}
            confirmLabel="Approve refund"
            pending={actions.approve.isPending}
            onConfirm={async () => {
              if (await run(() => actions.approve.mutateAsync({ refundId: open.id, rowVersion: open.rowVersion }), `Refund ${open.reference} approved`, 'The refund could not be approved.')) setApproving(false);
            }}
            closeOnConfirm={false}
          />
          <ConfirmDialog
            open={rejecting}
            onClose={() => setRejecting(false)}
            title={`Reject refund ${open.reference}?`}
            confirmLabel="Reject refund"
            tone="danger"
            requireReason
            reasonLabel="Reason for rejecting"
            reasonMinLength={5}
            reasonMaxLength={500}
            pending={actions.reject.isPending}
            onConfirm={async (note) => {
              if (await run(() => actions.reject.mutateAsync({ refundId: open.id, rowVersion: open.rowVersion, note: note ?? '' }), `Refund ${open.reference} rejected`, 'The refund could not be rejected.')) setRejecting(false);
            }}
            closeOnConfirm={false}
          />
          <ConfirmDialog
            open={withdrawing}
            onClose={() => setWithdrawing(false)}
            title={`Withdraw refund ${open.reference}?`}
            description="The request closes and no money moves."
            confirmLabel="Withdraw request"
            pending={actions.withdraw.isPending}
            onConfirm={async () => {
              if (await run(() => actions.withdraw.mutateAsync({ refundId: open.id, rowVersion: open.rowVersion }), `Refund ${open.reference} withdrawn`, 'The request could not be withdrawn.')) setWithdrawing(false);
            }}
            closeOnConfirm={false}
          />
        </>
      ) : null}
    </Page>
  );
}

function TransactionFacts({ d, timeZone }: { d: TransactionDetail; timeZone: string }) {
  return (
    <KeyValueList>
      <KeyValue label="Amount" value={`${formatAud(d.amountCents)} AUD`} />
      {d.refundedCents > 0 ? <KeyValue label="Refunded" value={`${formatAud(d.refundedCents)} • ${formatNumber(d.refundedUnits)} units`} /> : null}
      <KeyValue label={d.type === 'credit_purchase' ? 'Credits bought' : 'Units'} value={formatNumber(d.units)} />
      {d.creditsAppliedUnits > 0 ? <KeyValue label="Credits applied" value={formatNumber(d.creditsAppliedUnits)} /> : null}
      {d.pvRateCents !== null ? <KeyValue label="PV rate" value={`${formatRateCents(d.pvRateCents)} per STC`} /> : null}
      {d.batteryRateCents !== null ? <KeyValue label="Battery rate" value={`${formatRateCents(d.batteryRateCents)} per STC`} /> : null}
      {d.job ? <KeyValue label="Job" value={d.job.reference} /> : null}
      {d.quote ? <KeyValue label="Fee quote" value={d.quote.reference} /> : null}
      {d.creditPurchase ? <KeyValue label="Credit purchase" value={d.creditPurchase.reference} /> : null}
      {d.original ? <KeyValue label="Reverses" value={<Link to={`/transactions/${d.original.id}`}>{d.original.reference}</Link>} /> : null}
      <KeyValue label="Provider" value={d.providerLabel ?? 'Not sent to a provider'} />
      {d.providerPaymentId ? <KeyValue label="Provider reference" value={<code>{d.providerPaymentId}</code>} /> : null}
      <KeyValue label="Created" value={formatDateTime(d.createdAt, timeZone)} />
      {d.confirmedAt ? <KeyValue label="Confirmed" value={formatDateTime(d.confirmedAt, timeZone)} /> : null}
      {d.verifiedVia ? <KeyValue label="Verified by" value={VERIFIED_VIA[d.verifiedVia] ?? d.verifiedVia} /> : null}
      <KeyValue label="Company" value={<Link to={`/companies/${d.company.id}`}>{d.company.tradingName}</Link>} />
    </KeyValueList>
  );
}

const VERIFIED_VIA: Record<string, string> = {
  webhook: 'Signed provider webhook',
  provider_lookup: 'Provider lookup',
  manual_reconciliation: 'Manual reconciliation',
  credits_only: 'Credits (no card payment)',
};

function RefundList({ refunds, timeZone }: { refunds: RefundRequestView[]; timeZone: string }) {
  return (
    <ul className="divide-y">
      {refunds.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div>
            <b>{r.reference}</b> • {formatAud(r.amountCents)} • {r.reasonLabel}
            <small className="block">
              Requested by {r.requestedBy.name}, {formatDateTime(r.requestedAt, timeZone)} • approver {r.approver.name}
              {r.transactionReference ? ` • ${r.transactionReference}` : ''}
              {r.decisionNote ? ` • ${r.decisionNote}` : ''}
              {r.failureMessage ? ` • ${r.failureMessage}` : ''}
            </small>
          </div>
          <StatusPill domain="refund" value={r.displayStatus} params={{ label: r.statusLabel }} />
        </li>
      ))}
    </ul>
  );
}
