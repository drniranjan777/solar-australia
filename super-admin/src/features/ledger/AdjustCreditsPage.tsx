import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowLeft, ArrowRight, TriangleAlert } from 'lucide-react';
import { isApiError, newIdempotencyKey } from '@solara/api-client';
import {
  Alert,
  Button,
  Combobox,
  Field,
  FormErrorSummary,
  KeyValue,
  KeyValueList,
  NumberInput,
  Page,
  PageHeading,
  Panel,
  Select,
  TextInput,
  Textarea,
  formatNumber,
  formatSignedNumber,
  useToast,
  type ComboboxOption,
  type FormErrorItem,
} from '@solara/ui';
import { useAdjustmentActions, useCompanyCredits, useLedgerCompanyLoader, useReviewers } from './api';

type Errors = Partial<Record<'companyId' | 'direction' | 'units' | 'reference' | 'reason' | 'secondReviewerId', string>>;

const REFERENCE = /^[A-Z]{2,5}-\d{1,8}$/;

/** Client checks of the S25 form (the API repeats every rule). */
export function validateAdjustment(input: { companyId: string | null; units: number | null; reference: string; reason: string; secondReviewerId: string; direction: 'add' | 'remove' }, available: number | null): Errors {
  const errors: Errors = {};
  if (!input.companyId) errors.companyId = 'Choose a company.';
  if (input.units === null || !Number.isInteger(input.units) || input.units < 1 || input.units > 100_000) errors.units = 'Enter between 1 and 100,000 units.';
  else if (input.direction === 'remove' && available !== null && input.units > available) errors.units = `Cannot remove more than ${formatNumber(available)} available units.`;
  if (!REFERENCE.test(input.reference.trim().toUpperCase())) errors.reference = 'Enter a case reference such as CS-1834.';
  const reason = input.reason.trim();
  if (reason.length < 10 || reason.length > 500) errors.reason = 'Enter a reason of 10 to 500 characters.';
  if (!input.secondReviewerId) errors.secondReviewerId = 'Choose a second reviewer.';
  return errors;
}

/** S25 Adjust company credits (`/companies/:companyId/credits/adjust`, alias `/ledger/adjust`). */
export default function AdjustCreditsPage() {
  const { companyId: routeCompanyId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const loadCompanies = useLedgerCompanyLoader();
  const [companyId, setCompanyId] = useState<string | null>(routeCompanyId ?? null);
  const credits = useCompanyCredits(companyId);
  const reviewers = useReviewers();
  const { request } = useAdjustmentActions();
  const idempotencyKey = useRef(newIdempotencyKey());

  const [direction, setDirection] = useState<'add' | 'remove'>('add');
  const [unitsValue, setUnits] = useState<number | null>(null);
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [reviewerId, setReviewerId] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const available = credits.data?.availableUnits ?? null;
  const signed = unitsValue && unitsValue > 0 ? (direction === 'add' ? unitsValue : -unitsValue) : null;
  const companyOption: ComboboxOption | null = credits.data ? { value: credits.data.company.id, label: `${credits.data.company.tradingName} (${credits.data.company.code})` } : null;
  const noReviewer = reviewers.data && reviewers.data.items.length === 0;

  const changeCompany = (id: string | null) => {
    setCompanyId(id);
    idempotencyKey.current = newIdempotencyKey();
    if (id) navigate(`/companies/${id}/credits/adjust`, { replace: true });
    else navigate('/ledger/adjust', { replace: true });
  };

  const submit = async () => {
    const input = { companyId, units: unitsValue, reference, reason, secondReviewerId: reviewerId, direction };
    const found = validateAdjustment(input, available);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    try {
      const created = await request.mutateAsync({
        companyId: companyId!,
        direction,
        units: unitsValue!,
        reference: reference.trim().toUpperCase(),
        reason: reason.trim(),
        secondReviewerId: reviewerId,
        idempotencyKey: idempotencyKey.current,
      });
      toast.success(`Adjustment sent to ${created.secondReviewer.name} for approval`);
      navigate(`/activity?ref=${encodeURIComponent(created.reference)}`);
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        setErrors(Object.fromEntries(Object.entries(error.fieldErrors).map(([k, v]) => [k, v[0]])) as Errors);
      } else if (isApiError(error, 'REFERENCE_IN_USE')) {
        setErrors({ reference: error.message });
      } else if (isApiError(error, 'INSUFFICIENT_CREDITS')) {
        setErrors({ units: error.message });
      } else {
        setFormError(isApiError(error) ? error.message : 'The request could not be sent. Try again.');
      }
      idempotencyKey.current = newIdempotencyKey();
    }
  };

  const summaryItems: FormErrorItem[] = Object.entries(errors)
    .filter(([, m]) => !!m)
    .map(([name, message]) => ({ name, message: message! }));

  return (
    <Page>
      <PageHeading title="Adjust company credits" description="Create a traceable correction. Certificate estimates remain unchanged." />
      {noReviewer ? (
        <Alert tone="r" title="No second reviewer available">
          Another Super Admin with approval rights must review adjustments.
        </Alert>
      ) : null}
      {credits.data?.pendingAdjustments.length ? (
        <Alert tone="y" icon={TriangleAlert}>
          {`${credits.data.pendingAdjustments.map((p) => p.reference).join(', ')} ${credits.data.pendingAdjustments.length === 1 ? 'is' : 'are'} still awaiting approval for this company.`}
        </Alert>
      ) : null}
      {formError ? <Alert tone="r">{formError}</Alert> : null}
      {summaryItems.length ? <FormErrorSummary errors={summaryItems} /> : null}
      <div className="grid items-start gap-5 lg:grid-cols-[1.55fr_1fr]">
        <Panel title="Adjustment request">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Company" name="companyId" required error={errors.companyId}>
              <Combobox
                value={companyId}
                selectedOption={companyOption}
                placeholder="Find a company"
                minChars={0}
                searchIcon
                loadOptions={async (q) => (await loadCompanies(q, true)).map((c) => ({ value: c.id, label: `${c.tradingName} (${c.code})` }))}
                onChange={(value) => changeCompany(value)}
              />
            </Field>
            <Field label="Adjustment" name="direction" required>
              <Select
                value={direction}
                onChange={(e) => setDirection(e.target.value as 'add' | 'remove')}
                options={[
                  { value: 'add', label: 'Add credit' },
                  { value: 'remove', label: 'Remove credit' },
                ]}
              />
            </Field>
            <Field label="STC units" name="units" required error={errors.units}>
              <NumberInput integer value={unitsValue} onChange={setUnits} unit="units" />
            </Field>
            <Field label="Reference" name="reference" required error={errors.reference} hint="External case reference, e.g. CS-1834.">
              <TextInput value={reference} maxLength={14} onChange={(e) => setReference(e.target.value.toUpperCase())} />
            </Field>
          </div>
          <div className="mt-4 grid gap-4">
            <Field label="Reason" name="reason" required error={errors.reason}>
              <Textarea value={reason} maxLength={500} rows={3} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <Field label="Second reviewer" name="secondReviewerId" required error={errors.secondReviewerId}>
              <Select
                value={reviewerId}
                placeholder={reviewers.isPending ? 'Loading…' : 'Choose a reviewer'}
                onChange={(e) => setReviewerId(e.target.value)}
                options={(reviewers.data?.items ?? []).map((r) => ({ value: r.id, label: r.title ? `${r.name} (${r.title})` : r.name }))}
              />
            </Field>
          </div>
          <div className="between mt-4">
            <Button icon={ArrowLeft} onClick={() => navigate('/ledger')}>
              Cancel
            </Button>
            <Button variant="primary" iconAfter={ArrowRight} onClick={() => void submit()} pending={request.isPending} disabled={!!noReviewer}>
              Request approval
            </Button>
          </div>
        </Panel>
        <Panel dark eyebrow="Balance after approval">
          <KeyValueList>
            <KeyValue label="Available" value={available === null ? '—' : `${formatNumber(available)} units`} />
            <KeyValue label="Adjustment" value={signed === null || !companyId ? '—' : `${formatSignedNumber(signed)} units`} />
            <KeyValue label="New balance" value={available === null || signed === null ? '—' : `${formatNumber(available + signed)} units`} />
            <KeyValue label="Status" value={companyId ? 'Awaiting approval' : '—'} />
          </KeyValueList>
          <p>Credits are platform service units only and carry no certificate ownership.</p>
        </Panel>
      </div>
    </Page>
  );
}
