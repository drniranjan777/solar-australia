import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowLeft, Check, Clock3 } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Skeleton,
  StatusPill,
  Textarea,
  formatDate,
  formatNumber,
  formatSignedNumber,
  formatTime,
  useToast,
} from '@solara/ui';
import { useAdjustment, useAdjustmentActions, type CreditAdjustmentDetail } from './api';

function units(n: number): string {
  return `${formatNumber(n)} ${Math.abs(n) === 1 ? 'unit' : 'units'}`;
}

function signedUnits(n: number): string {
  return `${formatSignedNumber(n)} ${Math.abs(n) === 1 ? 'unit' : 'units'}`;
}

/** S14-A Credit adjustment review (`/ledger/adjustments/:adjustmentId`). */
export default function AdjustmentReviewPage() {
  const { adjustmentId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const adjustment = useAdjustment(adjustmentId);
  const actions = useAdjustmentActions();
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (adjustment.isError) {
    return (
      <Page>
        {isApiError(adjustment.error) && adjustment.error.status === 404 ? (
          <NotFoundState backTo="/ledger" backLabel="Back to ledger" />
        ) : (
          <ErrorState error={adjustment.error} thing="this adjustment" onRetry={() => void adjustment.refetch()} />
        )}
      </Page>
    );
  }
  if (adjustment.isPending) {
    return (
      <Page>
        <PageHeading title="Credit adjustment" description="Loading…" />
        <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr]" aria-busy="true">
          <Skeleton className="h-96" />
          <Skeleton className="h-72" />
        </div>
      </Page>
    );
  }

  const a: CreditAdjustmentDetail = adjustment.data;
  const pending = a.status === 'pending';
  const reviewing = pending && (a.viewer.canApprove || a.viewer.canReject);
  const requested = new Date(a.requestedAt);

  const handle = async (run: () => Promise<CreditAdjustmentDetail>, success: (d: CreditAdjustmentDetail) => string) => {
    setActionError(null);
    try {
      const result = await run();
      toast.success(success(result));
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      if (isApiError(error) && error.fieldErrors.note) setNoteError(error.fieldErrors.note[0]);
      else setActionError(isApiError(error) ? error.message : 'Something went wrong. Try again.');
      if (isApiError(error, 'STALE_VERSION') || isApiError(error, 'ADJUSTMENT_DECIDED')) void adjustment.refetch();
    }
  };

  const approve = () =>
    handle(
      () => actions.approve.mutateAsync({ id: a.id, rowVersion: a.rowVersion, note: note.trim() || undefined }),
      (d) => `Adjustment approved. ${d.company.tradingName} now has ${units(d.availableAfter ?? d.currentAvailableUnits)}.`,
    );
  const reject = () => {
    const trimmed = note.trim();
    if (!trimmed) {
      setNoteError('Enter a decision note to reject.');
      return;
    }
    if (trimmed.length > 500) {
      setNoteError('Keep the decision note to 500 characters.');
      return;
    }
    setNoteError(null);
    void handle(() => actions.reject.mutateAsync({ id: a.id, rowVersion: a.rowVersion, note: trimmed }), () => `Adjustment ${a.reference} rejected`);
  };
  const withdraw = () => handle(() => actions.withdraw.mutateAsync({ id: a.id, rowVersion: a.rowVersion }), () => `Adjustment ${a.reference} withdrawn`);

  const newBalance = pending ? a.projectedAvailableUnits : (a.availableAfter ?? a.currentAvailableUnits);

  return (
    <Page>
      <PageHeading title="Credit adjustment" description={`${a.reference} / ${a.company.tradingName} / ${a.statusLabel}`} meta={<StatusPill domain="ledger" value={a.displayStatus} />} />
      {reviewing ? (
        <Alert tone="y" icon={Clock3} title="Second review required">
          Approving posts a ledger entry. Certificate estimates and evidence stay unchanged.
        </Alert>
      ) : null}
      {actionError ? <Alert tone="r">{actionError}</Alert> : null}
      <div className="grid items-start gap-5 lg:grid-cols-[1.55fr_1fr]">
        <Panel title="Adjustment request">
          <KeyValueList>
            <KeyValue label="Company" value={`${a.company.tradingName} (${a.company.code})`} />
            <KeyValue label="Adjustment" value={a.direction === 'add' ? 'Add credit' : 'Remove credit'} />
            <KeyValue label="STC units" value={formatNumber(Math.abs(a.units))} />
            <KeyValue label="Reference" value={a.reference} />
            <KeyValue label="Reason" value={a.reason} />
            <KeyValue label="Requested by" value={a.requestedBy.name} />
            <KeyValue label="Requested" value={`${formatDate(requested, { timeZone })} at ${formatTime(requested, timeZone, { zone: true })}`} />
            <KeyValue label="Second reviewer" value={a.secondReviewer.name} />
            {a.decisionNote ? <KeyValue label="Decision note" value={a.decisionNote} /> : null}
          </KeyValueList>
          {reviewing ? (
            <Field label="Decision note" name="note" error={noteError ?? undefined} hint="Required to reject; up to 500 characters.">
              <Textarea value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />
            </Field>
          ) : null}
          <div className="between mt-4">
            <Button icon={ArrowLeft} onClick={() => navigate('/ledger')}>
              Back to ledger
            </Button>
            <div className="flex gap-2.5">
              {pending && a.viewer.canReject ? (
                <Button variant="danger" onClick={reject} pending={actions.reject.isPending}>
                  Reject
                </Button>
              ) : null}
              {pending && a.viewer.canApprove ? (
                <Button variant="primary" icon={Check} onClick={() => void approve()} pending={actions.approve.isPending}>
                  Approve adjustment
                </Button>
              ) : null}
              {pending && a.viewer.canWithdraw ? (
                <Button variant="danger" onClick={() => void withdraw()} pending={actions.withdraw.isPending}>
                  Withdraw request
                </Button>
              ) : null}
            </div>
          </div>
        </Panel>
        <Panel dark eyebrow="Balance after approval">
          <KeyValueList>
            <KeyValue label="Available" value={units(pending ? a.currentAvailableUnits : (a.availableBefore ?? a.currentAvailableUnits))} />
            <KeyValue label="Adjustment" value={signedUnits(a.units)} />
            <KeyValue label="New balance" value={a.status === 'approved' || pending ? units(newBalance) : '—'} />
            <KeyValue label="Status" value={a.statusLabel} />
            {a.decidedBy ? <KeyValue label="Decided by" value={a.decidedBy.name} /> : null}
            {a.ledgerEntry ? <KeyValue label="Ledger entry" value={a.ledgerEntry.reference} /> : null}
          </KeyValueList>
        </Panel>
      </div>
    </Page>
  );
}
