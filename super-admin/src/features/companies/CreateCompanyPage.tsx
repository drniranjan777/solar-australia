import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Info, Send, TriangleAlert } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  DateInput,
  ErrorState,
  Field,
  FormErrorSummary,
  KeyValue,
  KeyValueList,
  Page,
  PageHeading,
  Panel,
  Select,
  TextInput,
  Textarea,
  formatNumber,
  useToast,
} from '@solara/ui';
import { useUnsavedChangesGuard } from '../../lib/unsaved-changes';
import { newIdempotencyKey, useCompanyActions, usePlanOptions, type CreateCompanyInput } from './api';
import {
  CREATE_REASONS,
  STATE_OPTIONS,
  STATE_TIMEZONES,
  TIMEZONE_OPTIONS,
  addMonths,
  defaultValidUntil,
  isValidAbn,
  serviceFeeLabel,
  todayIn,
} from './labels';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

const schema = z
  .object({
    legalName: z.string().trim().min(2, 'Enter the legal name.').max(160, 'Use 160 characters or fewer.'),
    tradingName: z.string().trim().min(2, 'Enter the trading name.').max(120, 'Use 120 characters or fewer.'),
    abn: z
      .string()
      .trim()
      .refine((v) => v === '' || isValidAbn(v), 'Enter a valid 11-digit ABN.'),
    state: z.string().min(1, 'Choose a state or territory.'),
    timezone: z.string().min(1, 'Choose a time zone.'),
    adminName: z
      .string()
      .trim()
      .min(2, 'Enter the administrator’s full name.')
      .max(120)
      .refine((v) => v.split(/\s+/).filter(Boolean).length >= 2, 'Enter the administrator’s first and last name.'),
    adminEmail: z.string().trim().min(1, 'Enter a work email.').max(254).email('Enter a valid work email.'),
    planId: z.string().min(1, 'Choose a plan.'),
    validFrom: z.string().regex(ISO, 'Enter a date as DD/MM/YYYY.'),
    validUntil: z.string().regex(ISO, 'Enter a date as DD/MM/YYYY.'),
    reasonCode: z.string().min(1, 'Choose a reason.'),
    reasonNote: z.string().trim().max(500, 'Use 500 characters or fewer.'),
  })
  .superRefine((v, ctx) => {
    if (ISO.test(v.validFrom) && ISO.test(v.validUntil) && v.validUntil < v.validFrom) {
      ctx.addIssue({ code: 'custom', path: ['validUntil'], message: 'Valid until must be on or after Valid from.' });
    }
    if (v.reasonCode === 'other' && !v.reasonNote) ctx.addIssue({ code: 'custom', path: ['reasonNote'], message: 'Add a note when the reason is Other.' });
  });
type FormValues = z.infer<typeof schema>;

const FIELD_MAP: Record<string, keyof FormValues> = {
  legalName: 'legalName',
  tradingName: 'tradingName',
  abn: 'abn',
  state: 'state',
  timezone: 'timezone',
  'admin.fullName': 'adminName',
  'admin.email': 'adminEmail',
  'primaryAdmin.email': 'adminEmail',
  planId: 'planId',
  validFrom: 'validFrom',
  validUntil: 'validUntil',
  reasonCode: 'reasonCode',
  reasonNote: 'reasonNote',
};

/** S22 Add a company (`/companies/new`): create the tenant and invite its primary administrator. */
export default function CreateCompanyPage() {
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const today = todayIn(timeZone);
  const navigate = useNavigate();
  const toast = useToast();
  const { create } = useCompanyActions();
  const idempotencyKey = useRef(newIdempotencyKey());
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const timezoneTouched = useRef(false);
  const untilTouched = useRef(false);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      legalName: '',
      tradingName: '',
      abn: '',
      state: '',
      timezone: 'Australia/Melbourne',
      adminName: '',
      adminEmail: '',
      planId: '',
      validFrom: today,
      validUntil: '',
      reasonCode: 'new_company',
      reasonNote: '',
    },
  });
  const { register, handleSubmit, formState, setValue, setError, control } = form;
  const guard = useUnsavedChangesGuard(formState.isDirty);
  const [state, planId, validFrom, reasonCode] = useWatch({ control, name: ['state', 'planId', 'validFrom', 'reasonCode'] });
  const plans = usePlanOptions(ISO.test(validFrom) ? validFrom : undefined);
  const plan = plans.data?.items.find((p) => p.planId === planId) ?? null;

  useEffect(() => {
    if (state && !timezoneTouched.current && STATE_TIMEZONES[state]) setValue('timezone', STATE_TIMEZONES[state]);
  }, [state, setValue]);
  useEffect(() => {
    if (plan && ISO.test(validFrom) && !untilTouched.current) setValue('validUntil', defaultValidUntil(validFrom, plan.validityMonths));
  }, [plan, validFrom, setValue]);

  const send = async (values: FormValues, confirmDuplicate: boolean) => {
    setFormError(null);
    const body: CreateCompanyInput = {
      legalName: values.legalName,
      tradingName: values.tradingName,
      abn: values.abn ? values.abn.replace(/\s+/g, '') : undefined,
      state: values.state,
      timezone: values.timezone,
      admin: { fullName: values.adminName, email: values.adminEmail },
      planId: values.planId,
      validFrom: values.validFrom,
      validUntil: values.validUntil,
      reasonCode: values.reasonCode as CreateCompanyInput['reasonCode'],
      reasonNote: values.reasonNote || undefined,
      confirmDuplicate: confirmDuplicate || undefined,
    };
    try {
      const created = await create.mutateAsync({ ...body, idempotencyKey: idempotencyKey.current });
      toast.success(`${created.tradingName} created. Invitation sent to ${created.invitationSentTo}.`);
      guard.release();
      navigate(`/companies/${created.id}`);
    } catch (error) {
      idempotencyKey.current = newIdempotencyKey();
      if (isApiError(error, 'POSSIBLE_DUPLICATE')) {
        setDuplicate(error.message);
        return;
      }
      if (isApiError(error, 'ABN_IN_USE')) {
        setError('abn', { message: error.message });
        return;
      }
      if (isApiError(error, 'TRADING_NAME_IN_USE')) {
        setError('tradingName', { message: error.message });
        return;
      }
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        for (const [field, messages] of Object.entries(error.fieldErrors)) {
          const target = FIELD_MAP[field];
          if (target) setError(target, { message: messages[0] });
        }
        return;
      }
      setFormError(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  const submit = handleSubmit((values) => send(values, false));
  const createAnyway = handleSubmit((values) => send(values, true));
  const e = formState.errors;

  return (
    <Page>
      <PageHeading title="Add a company" description="Onboard a new organisation and invite its primary administrator." back={{ to: '/companies', label: 'Back to companies' }} />
      <form noValidate onSubmit={(ev) => void submit(ev)}>
        <FormErrorSummary errors={formState.errors} submitCount={formState.submitCount} labels={SUMMARY_LABELS} className="mb-4" />
        <div className="grid" style={{ gridTemplateColumns: '1.65fr 1fr' }}>
          <Panel title="Company details">
            <div className="stack">
              {formError ? <Alert tone="r" title="The company was not created">{formError}</Alert> : null}
              {duplicate ? (
                <Alert
                  tone="y"
                  icon={TriangleAlert}
                  title="Possible duplicate"
                  actions={
                    <Button variant="secondary" onClick={() => void createAnyway()} pending={create.isPending}>
                      Create anyway
                    </Button>
                  }
                >
                  {duplicate}
                </Alert>
              ) : null}
              <div className="grid" style={{ ['--cols' as string]: 2 }}>
                <Field label="Legal name" name="legalName" required error={e.legalName?.message}>
                  <TextInput autoComplete="off" {...register('legalName')} />
                </Field>
                <Field label="Trading name" name="tradingName" required error={e.tradingName?.message}>
                  <TextInput autoComplete="off" {...register('tradingName')} />
                </Field>
                <Field label="ABN" name="abn" optional hint="11 digits. Checked with the ATO checksum." error={e.abn?.message}>
                  <TextInput inputMode="numeric" autoComplete="off" {...register('abn')} />
                </Field>
                <Field label="State" name="state" required error={e.state?.message}>
                  <Select placeholder="Choose a state" options={STATE_OPTIONS} {...register('state')} />
                </Field>
                <Field label="Administrator" name="adminName" required error={e.adminName?.message}>
                  <TextInput autoComplete="off" {...register('adminName')} />
                </Field>
                <Field label="Work email" name="adminEmail" required error={e.adminEmail?.message}>
                  <TextInput type="email" autoComplete="off" {...register('adminEmail')} />
                </Field>
                <Field label="Subscription" name="planId" required error={e.planId?.message}>
                  <Select
                    placeholder={plans.isPending ? 'Loading plans…' : 'Choose a plan'}
                    options={(plans.data?.items ?? []).map((p) => ({ value: p.planId, label: p.planName }))}
                    {...register('planId')}
                  />
                </Field>
                <Field label="Company time zone" name="timezone" required error={e.timezone?.message}>
                  <Select options={TIMEZONE_OPTIONS} {...register('timezone', { onChange: () => (timezoneTouched.current = true) })} />
                </Field>
                <Field label="Valid from" name="validFrom" required hint="Onboard companies one at a time; at most 12 months ahead." error={e.validFrom?.message}>
                  <Controller
                    control={control}
                    name="validFrom"
                    render={({ field }) => <DateInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} max={addMonths(today, 12)} />}
                  />
                </Field>
                <Field label="Valid until" name="validUntil" required error={e.validUntil?.message}>
                  <Controller
                    control={control}
                    name="validUntil"
                    render={({ field }) => (
                      <DateInput
                        value={field.value}
                        onChange={(v) => {
                          untilTouched.current = true;
                          field.onChange(v);
                        }}
                        onBlur={field.onBlur}
                        min={ISO.test(validFrom) ? validFrom : undefined}
                      />
                    )}
                  />
                </Field>
                <Field label="Reason" name="reasonCode" required error={e.reasonCode?.message}>
                  <Select options={CREATE_REASONS} {...register('reasonCode')} />
                </Field>
              </div>
              <Field label="Note" name="reasonNote" optional={reasonCode !== 'other'} required={reasonCode === 'other'} error={e.reasonNote?.message}>
                <Textarea rows={2} maxLength={500} showCount {...register('reasonNote')} />
              </Field>
              <div className="between">
                <ButtonLink to="/companies">Cancel</ButtonLink>
                <Button type="submit" variant="primary" icon={Send} pending={create.isPending}>
                  Create and invite
                </Button>
              </div>
            </div>
          </Panel>
          <div className="stack">
            <Panel title="Plan preview">
              {plans.isError ? (
                <ErrorState error={plans.error} thing="plans" onRetry={() => void plans.refetch()} />
              ) : (
                <KeyValueList>
                  <KeyValue label="Plan" value={plan?.planName ?? '—'} />
                  <KeyValue label="Seat limit" value={plan ? (plan.userLimit === null ? 'Unlimited' : `${formatNumber(plan.userLimit)} users`) : '—'} />
                  <KeyValue label="Billing" value={plan ? plan.billingTriggerLabel : '—'} />
                  <KeyValue label="Service fee" value={plan ? serviceFeeLabel(plan.pvRateCents, plan.batteryRateCents) : '—'} />
                  <KeyValue label="Job types" value={plan && plan.eligibleJobTypes.length ? plan.eligibleJobTypes.map((c) => PLAN_JOB_TYPE_LABELS[c] ?? c).join(' and ') : '—'} />
                </KeyValueList>
              )}
            </Panel>
            <Alert tone="b" icon={Info} title="One-time invitation">
              The administrator receives a one-time link and code to set a password and enrol in multi-factor authentication. The company stays Invited until they activate.
            </Alert>
          </div>
        </div>
      </form>
      {guard.dialog}
    </Page>
  );
}

/** S22 plan preview: job type codes as the design names them ("PV and PV + battery"). */
const PLAN_JOB_TYPE_LABELS: Record<string, string> = { PV: 'PV', PVB: 'PV + battery', BAT: 'Battery only' };

/** S22 error summary labels ("Work email: Enter an email address."). */
const SUMMARY_LABELS: Record<string, string> = {
  legalName: 'Legal name',
  tradingName: 'Trading name',
  abn: 'ABN',
  state: 'State',
  adminName: 'Administrator',
  adminEmail: 'Work email',
  planId: 'Subscription',
  validFrom: 'Valid from',
  validUntil: 'Valid until',
  reasonCode: 'Reason',
};
