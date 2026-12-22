import { useEffect, useState } from 'react';
import { isApiError, newIdempotencyKey } from '@solara/api-client';
import {
  Alert,
  Button,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  Modal,
  RadioGroup,
  SearchInput,
  Skeleton,
  Textarea,
  formatAud,
  formatDateTime,
  formatNumber,
  useToast,
} from '@solara/ui';
import { RESOLUTION_LABELS, useBillingEventCandidates, useReconciliationItem, useResolveItem } from './api';

export interface ResolveItemModalProps {
  itemId: string | null;
  timeZone: string;
  onClose: () => void;
}

/** Client checks before "Resolve" (the API re-verifies company, currency and amount on a match). */
export function validateResolution(input: { resolution: string; billingEventId: string | null; reason: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.resolution) errors.resolution = 'Choose a resolution.';
  if (input.resolution === 'matched_to_billing_event' && !input.billingEventId) errors.billingEventId = 'Choose the billing event this payment belongs to.';
  if (input.reason.trim().length < 5) errors.reason = 'Enter a reason of at least 5 characters.';
  return errors;
}

/** UI-05 "Resolve payment event": match to a billing event, mark for refund, or close with a reason. */
export function ResolveItemModal({ itemId, timeZone, onClose }: ResolveItemModalProps) {
  const toast = useToast();
  const item = useReconciliationItem(itemId);
  const resolve = useResolveItem();
  const [resolution, setResolution] = useState('');
  const [billingEventId, setBillingEventId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [search, setSearch] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const candidates = useBillingEventCandidates(itemId, search, resolution === 'matched_to_billing_event');

  useEffect(() => {
    setResolution('');
    setBillingEventId(null);
    setReason('');
    setSearch('');
    setErrors({});
    setFormError(null);
    setIdempotencyKey(newIdempotencyKey());
  }, [itemId]);

  const data = item.data;
  const resolved = data && data.status !== 'open';

  const submit = async () => {
    if (!data) return;
    const found = validateResolution({ resolution, billingEventId, reason });
    setErrors(found);
    if (Object.keys(found).length) return;
    setFormError(null);
    try {
      await resolve.mutateAsync({
        itemId: data.id,
        resolution,
        billingEventId: resolution === 'matched_to_billing_event' ? (billingEventId ?? undefined) : undefined,
        reason: reason.trim(),
        rowVersion: data.rowVersion,
        idempotencyKey,
      });
      toast.success(`${data.reference} resolved`);
      onClose();
    } catch (error) {
      if (isApiError(error)) {
        const fields = Object.fromEntries(Object.entries(error.fieldErrors).map(([k, v]) => [k, v[0]]));
        setErrors(fields);
        setFormError(Object.keys(fields).length ? null : error.message);
        if (error.status === 409) void item.refetch();
      } else {
        setFormError('The resolution could not be saved. Try again.');
      }
    }
  };

  return (
    <Modal
      open={!!itemId}
      onClose={onClose}
      title={data ? `Resolve ${data.reference}` : 'Resolve payment event'}
      description={data ? data.reasonLabel : undefined}
      size="lg"
      busy={resolve.isPending}
      footer={
        resolved ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button onClick={onClose} disabled={resolve.isPending}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void submit()} pending={resolve.isPending} disabled={!data}>
              Resolve
            </Button>
          </>
        )
      }
    >
      {item.isError ? (
        <ErrorState error={item.error} title="Item unavailable" onRetry={() => void item.refetch()} retrying={item.isFetching} />
      ) : !data ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="grid gap-4">
          <KeyValueList>
            <KeyValue label="Provider reference" value={data.providerReference} />
            <KeyValue label="Received" value={formatDateTime(data.receivedAt, timeZone)} />
            <KeyValue label="Amount" value={`${formatAud(data.amountCents)} ${data.currency}`} />
            {data.expectedAmountCents !== null ? <KeyValue label="Expected" value={formatAud(data.expectedAmountCents)} /> : null}
            <KeyValue label="Signature" value={data.signature === 'verified' ? 'Verified' : 'From reconciliation run'} />
            <KeyValue label="Company" value={data.company ? `${data.company.tradingName} (${data.company.code})` : 'Not identified'} />
            {data.payment ? <KeyValue label="Payment" value={data.payment.reference} /> : null}
          </KeyValueList>
          {data.note ? <Alert tone="b">{data.note}</Alert> : null}
          {resolved ? (
            <Alert tone="g" title={data.resolutionLabel ?? 'Resolved'}>
              {data.resolvedBy ? `${data.resolvedBy.name}, ${formatDateTime(data.resolvedAt, timeZone)}. ` : null}
              {data.resolutionNote}
            </Alert>
          ) : (
            <>
              {formError ? <Alert tone="r">{formError}</Alert> : null}
              <RadioGroup
                name="resolution"
                label="Resolution"
                value={resolution}
                onValueChange={(value) => {
                  setResolution(value);
                  setBillingEventId(null);
                }}
                options={data.allowedResolutions.map((r) => ({ value: r, label: RESOLUTION_LABELS[r] ?? r }))}
                error={errors.resolution}
                required
              />
              {resolution === 'matched_to_billing_event' ? (
                <Field label="Billing event" error={errors.billingEventId} required>
                  <div className="grid gap-2">
                    <SearchInput defaultValue="" placeholder="Search job or quote number" onDebouncedChange={(q) => setSearch(q.length >= 2 ? q : '')} />
                    {candidates.isPending ? (
                      <Skeleton className="h-16" />
                    ) : candidates.isError ? (
                      <Alert tone="r">Billing events could not be loaded.</Alert>
                    ) : candidates.data.items.length === 0 ? (
                      <Alert tone="y">No unpaid billing events match.</Alert>
                    ) : (
                      <RadioGroup
                        name="billingEventId"
                        label="Matching billing events"
                        labelHidden
                        value={billingEventId}
                        onValueChange={setBillingEventId}
                        options={candidates.data.items.map((c) => ({
                          value: c.id,
                          disabled: !c.amountMatches,
                          label: `${c.jobNumber ?? 'Billing event'} • ${c.company.tradingName}`,
                          description: `${formatNumber(c.totalUnits)} units • quote ${c.quoteNumber ?? '—'} ${formatAud(c.quoteTotalCents)}${c.amountMatches ? '' : ' • amount differs'}`,
                        }))}
                      />
                    )}
                  </div>
                </Field>
              ) : null}
              <Field label="Reason" error={errors.reason} required hint="Recorded in the activity log.">
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} />
              </Field>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
