import { useEffect, useState } from 'react';
import { Check, RefreshCw, RotateCcw } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { isStepUpCancelled } from '@solara/web-auth';
import { Alert, Button, DateInput, Field, KeyValue, KeyValueList, Modal, Select, Textarea, formatDate, useToast } from '@solara/ui';
import { useCompanyActions, usePlanOptions, type ChangeReason, type ChangeReasonCode, type CompanyDetail } from './api';
import { CHANGE_REASONS, addDays, defaultValidUntil, serviceFeeLabel, todayIn } from './labels';

/** Reason select plus note (S04 reason modal); the note is required for Other. */
function ReasonFields({
  value,
  onChange,
  errors,
  options = CHANGE_REASONS,
}: {
  value: { code: string; note: string };
  onChange: (next: { code: string; note: string }) => void;
  errors: { code?: string; note?: string };
  options?: Array<{ value: string; label: string }>;
}) {
  return (
    <>
      <Field label="Reason" name="reasonCode" required error={errors.code}>
        <Select placeholder="Choose a reason" options={options} value={value.code} onChange={(e) => onChange({ ...value, code: e.target.value })} />
      </Field>
      <Field label="Note" name="reasonNote" required={value.code === 'other'} optional={value.code !== 'other'} error={errors.note}>
        <Textarea rows={3} maxLength={500} showCount value={value.note} onChange={(e) => onChange({ ...value, note: e.target.value })} />
      </Field>
    </>
  );
}

export function validateReason(value: { code: string; note: string }): { code?: string; note?: string } {
  const errors: { code?: string; note?: string } = {};
  if (!value.code) errors.code = 'Choose a reason.';
  if (value.code === 'other' && !value.note.trim()) errors.note = 'Add a note when the reason is Other.';
  if (value.note.length > 500) errors.note = 'Use 500 characters or fewer.';
  return errors;
}

export function toChangeReason(value: { code: string; note: string }): ChangeReason {
  return { code: value.code as ChangeReasonCode, note: value.note.trim() || undefined };
}

/** S04 reason modal shown before saving administrator, email, plan or date changes. */
export function ReasonModal({
  open,
  onClose,
  onConfirm,
  pending,
  changes,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: ChangeReason) => void;
  pending: boolean;
  changes: string[];
}) {
  const [value, setValue] = useState({ code: '', note: '' });
  const [errors, setErrors] = useState<{ code?: string; note?: string }>({});
  useEffect(() => {
    if (open) {
      setValue({ code: '', note: '' });
      setErrors({});
    }
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Reason for this change"
      description={`You changed ${changes.join(', ')}. The reason is kept in the company history and audit log.`}
      busy={pending}
      formProps={{
        noValidate: true,
        onSubmit: (e) => {
          e.preventDefault();
          const found = validateReason(value);
          setErrors(found);
          if (!Object.keys(found).length) onConfirm(toChangeReason(value));
        },
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" icon={Check} pending={pending}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="stack">
        <ReasonFields value={value} onChange={setValue} errors={errors} />
      </div>
    </Modal>
  );
}

function useFail() {
  const toast = useToast();
  return (error: unknown) => {
    if (isStepUpCancelled(error)) return;
    toast.error(isApiError(error) ? error.message : 'Something went wrong. Try again.');
  };
}

/** S04 "Reactivate" for a suspended company (step-up). */
export function ReactivateModal({ open, onClose, company }: { open: boolean; onClose: () => void; company: CompanyDetail }) {
  const { reactivate } = useCompanyActions(company.id);
  const toast = useToast();
  const fail = useFail();
  const [value, setValue] = useState({ code: '', note: '' });
  const [errors, setErrors] = useState<{ code?: string; note?: string }>({});
  useEffect(() => {
    if (open) {
      setValue({ code: '', note: '' });
      setErrors({});
    }
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Reactivate ${company.tradingName}`}
      description="Company users regain full access. Queued field work keeps syncing."
      busy={reactivate.isPending}
      formProps={{
        noValidate: true,
        onSubmit: (e) => {
          e.preventDefault();
          const found = validateReason(value);
          setErrors(found);
          if (Object.keys(found).length) return;
          reactivate.mutate(toChangeReason(value), {
            onSuccess: (res) => {
              toast.success(`${res.tradingName} reactivated`);
              onClose();
            },
            onError: fail,
          });
        },
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" icon={RotateCcw} pending={reactivate.isPending}>
            Reactivate
          </Button>
        </>
      }
    >
      <div className="stack">
        <ReasonFields value={value} onChange={setValue} errors={errors} />
      </div>
    </Modal>
  );
}

/** S04 "Renew" for an expiring or expired company: plan, valid until and reason. */
export function RenewModal({ open, onClose, company, timeZone }: { open: boolean; onClose: () => void; company: CompanyDetail; timeZone: string }) {
  const { renew } = useCompanyActions(company.id);
  const toast = useToast();
  const fail = useFail();
  const today = todayIn(timeZone);
  const startsOn = company.validUntil && company.validUntil >= today ? addDays(company.validUntil, 1) : today;
  const plans = usePlanOptions(startsOn);
  const [planId, setPlanId] = useState(company.subscription?.planId ?? '');
  const [validUntil, setValidUntil] = useState('');
  const [reason, setReason] = useState({ code: 'renewal', note: '' });
  const [errors, setErrors] = useState<{ planId?: string; validUntil?: string; code?: string; note?: string }>({});
  const plan = plans.data?.items.find((p) => p.planId === planId) ?? null;

  useEffect(() => {
    if (open) {
      setPlanId(company.subscription?.planId ?? '');
      setValidUntil('');
      setReason({ code: 'renewal', note: '' });
      setErrors({});
    }
  }, [open, company.subscription?.planId]);
  useEffect(() => {
    if (plan && !validUntil) setValidUntil(defaultValidUntil(startsOn, plan.validityMonths));
  }, [plan, startsOn, validUntil]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Renew ${company.tradingName}`}
      busy={renew.isPending}
      formProps={{
        noValidate: true,
        onSubmit: (e) => {
          e.preventDefault();
          const found: typeof errors = { ...validateReason(reason) };
          if (!planId) found.planId = 'Choose a plan.';
          if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) found.validUntil = 'Enter a date as DD/MM/YYYY.';
          else if (validUntil < startsOn) found.validUntil = 'Valid until must be after the renewal starts.';
          setErrors(found);
          if (Object.keys(found).length) return;
          renew.mutate(
            { planId, validUntil, reason: toChangeReason(reason) },
            {
              onSuccess: (res) => {
                toast.success(`${res.tradingName} renewed`);
                onClose();
              },
              onError: (error) => {
                if (isApiError(error) && error.fieldErrors.validUntil) setErrors({ validUntil: error.fieldErrors.validUntil[0] });
                else if (isApiError(error, 'SEAT_LIMIT_EXCEEDED')) setErrors({ planId: error.message });
                else fail(error);
              },
            },
          );
        },
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" icon={RefreshCw} pending={renew.isPending}>
            Renew
          </Button>
        </>
      }
    >
      <div className="stack">
        <KeyValueList>
          <KeyValue label="Renewal starts" value={formatDate(startsOn)} />
          <KeyValue label="Service fee" value={plan ? serviceFeeLabel(plan.pvRateCents, plan.batteryRateCents) : '—'} />
        </KeyValueList>
        <Field label="Plan" name="renewPlan" required error={errors.planId}>
          <Select
            placeholder="Choose a plan"
            options={(plans.data?.items ?? []).map((p) => ({ value: p.planId, label: p.planName }))}
            value={planId}
            onChange={(e) => {
              setPlanId(e.target.value);
              setValidUntil('');
            }}
          />
        </Field>
        <Field label="Valid until" name="renewValidUntil" required error={errors.validUntil}>
          <DateInput value={validUntil} onChange={setValidUntil} min={startsOn} />
        </Field>
        <ReasonFields value={reason} onChange={setReason} errors={errors} />
        {plans.isError ? <Alert tone="r">We couldn’t load the plans. Close and try again.</Alert> : null}
      </div>
    </Modal>
  );
}
