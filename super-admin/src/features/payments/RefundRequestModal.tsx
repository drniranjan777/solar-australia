import { useEffect, useState } from 'react';
import { isApiError, newIdempotencyKey } from '@solara/api-client';
import { Alert, Button, Field, Modal, MoneyInput, NumberInput, Select, TextInput, Textarea, formatAud, formatNumber, useToast } from '@solara/ui';
import { REFUND_REASONS, REFUND_REASON_LABELS, useRefundApprovers, useTransactionActions, type RefundReason, type TransactionDetail } from './api';

export interface RefundDraft {
  amountCents: number | null;
  unitsConcerned: number | null;
  reasonCode: string;
  reason: string;
  approverId: string;
  reference: string;
}

/** Client checks matching the API (it re-checks the refundable amount inside the transaction). */
export function validateRefund(draft: RefundDraft, limits: { maximumCents: number; unitsRemaining: number }): Record<string, string> {
  const errors: Record<string, string> = {};
  if (draft.amountCents === null || draft.amountCents <= 0) errors.amountCents = 'Enter an amount greater than $0.00.';
  else if (draft.amountCents > limits.maximumCents) errors.amountCents = `Cannot exceed ${formatAud(limits.maximumCents)}.`;
  if (draft.unitsConcerned !== null && (Number.isNaN(draft.unitsConcerned) || !Number.isInteger(draft.unitsConcerned) || draft.unitsConcerned < 0 || draft.unitsConcerned > limits.unitsRemaining)) {
    errors.unitsConcerned = `Enter between 0 and ${formatNumber(limits.unitsRemaining)} units.`;
  }
  if (!draft.reasonCode) errors.reasonCode = 'Choose a reason.';
  if (draft.reasonCode === 'other' && draft.reason.trim().length < 5) errors.reason = 'Describe the reason in at least 5 characters.';
  if (!draft.approverId) errors.approverId = 'Choose who approves this refund.';
  if (!/^[A-Z]{2,5}-\d{1,8}$/.test(draft.reference.trim().toUpperCase())) errors.reference = 'Use a case reference like CS-1942.';
  return errors;
}

const empty = (): RefundDraft => ({ amountCents: null, unitsConcerned: null, reasonCode: '', reason: '', approverId: '', reference: '' });

/** S16 "Request refund": a different named person approves (with step-up) before the provider is called. */
export function RefundRequestModal({ open, detail, onClose }: { open: boolean; detail: TransactionDetail; onClose: () => void }) {
  const toast = useToast();
  const approvers = useRefundApprovers(detail.paymentId, open);
  const { request } = useTransactionActions(detail.id);
  const [draft, setDraft] = useState<RefundDraft>(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);

  useEffect(() => {
    if (open) {
      setDraft(empty());
      setErrors({});
      setFormError(null);
      setIdempotencyKey(newIdempotencyKey());
    }
  }, [open]);

  const set = <K extends keyof RefundDraft>(key: K, value: RefundDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const limits = { maximumCents: detail.refundable.maximumCents, unitsRemaining: detail.refundable.unitsRemaining };

  const submit = async () => {
    const found = validateRefund(draft, limits);
    setErrors(found);
    if (Object.keys(found).length) return;
    setFormError(null);
    try {
      const created = await request.mutateAsync({
        transactionId: detail.paymentId,
        amountCents: draft.amountCents!,
        unitsConcerned: draft.unitsConcerned ?? undefined,
        reasonCode: draft.reasonCode as RefundReason,
        reason: draft.reason.trim() || undefined,
        approverId: draft.approverId,
        reference: draft.reference.trim().toUpperCase(),
        idempotencyKey,
      });
      toast.success(`Refund ${created.reference} sent to ${created.approver.name} for approval`);
      onClose();
    } catch (error) {
      if (isApiError(error)) {
        const fields = Object.fromEntries(Object.entries(error.fieldErrors).map(([k, v]) => [k, v[0]]));
        setErrors(fields);
        setFormError(Object.keys(fields).length ? null : error.message);
      } else {
        setFormError('The refund request could not be sent. Try again.');
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Request refund on ${detail.reference}`}
      description={`Up to ${formatAud(detail.refundable.maximumCents)} can be refunded. A different person approves before any money moves.`}
      busy={request.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={request.isPending}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} pending={request.isPending}>
            Send for approval
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {formError ? <Alert tone="r">{formError}</Alert> : null}
        {detail.refundable.unusedCreditUnits !== null ? (
          <Alert tone="b">Credit purchases refund unused credits only: {formatNumber(detail.refundable.unusedCreditUnits)} units are unused.</Alert>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount" error={errors.amountCents} required>
            <MoneyInput value={draft.amountCents} onChange={(cents) => set('amountCents', cents)} />
          </Field>
          <Field label="Units concerned" error={errors.unitsConcerned} optional hint={`${formatNumber(detail.refundable.unitsRemaining)} units can be reversed.`}>
            <NumberInput value={draft.unitsConcerned} onChange={(n) => set('unitsConcerned', n)} integer min={0} max={detail.refundable.unitsRemaining} />
          </Field>
        </div>
        <Field label="Reason" error={errors.reasonCode} required>
          <Select
            value={draft.reasonCode}
            onChange={(e) => set('reasonCode', e.target.value)}
            placeholder="Choose a reason"
            options={REFUND_REASONS.map((r) => ({ value: r, label: REFUND_REASON_LABELS[r] }))}
          />
        </Field>
        <Field label="Reason details" error={errors.reason} required={draft.reasonCode === 'other'} optional={draft.reasonCode !== 'other'}>
          <Textarea value={draft.reason} onChange={(e) => set('reason', e.target.value)} maxLength={500} rows={3} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Approver" error={errors.approverId} required hint="Must be a different person with refund permission.">
            <Select
              value={draft.approverId}
              onChange={(e) => set('approverId', e.target.value)}
              placeholder={approvers.isPending ? 'Loading…' : 'Choose an approver'}
              options={(approvers.data?.items ?? []).map((a) => ({ value: a.id, label: a.title ? `${a.name} — ${a.title}` : a.name }))}
            />
          </Field>
          <Field label="Case reference" error={errors.reference} required hint="Support case, e.g. CS-1942.">
            <TextInput value={draft.reference} onChange={(e) => set('reference', e.target.value.toUpperCase())} maxLength={14} autoComplete="off" />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
