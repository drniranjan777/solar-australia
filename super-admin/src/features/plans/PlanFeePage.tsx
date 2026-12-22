import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, CircleCheck, CloudCheck, Coins, DollarSign, Info, Lock, Plus, TriangleAlert } from 'lucide-react';
import { isApiError, newIdempotencyKey } from '@solara/api-client';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  Checkbox,
  ConfirmDialog,
  DateInput,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  Mark,
  Modal,
  NotFoundState,
  NumberInput,
  Page,
  PageHeading,
  Panel,
  Pill,
  Select,
  Skeleton,
  Table,
  TextInput,
  Textarea,
  Tile,
  formatAud,
  formatDate,
  formatNumber,
  formatRateCents,
  useToast,
  type TableColumn,
} from '@solara/ui';
import {
  usePlan,
  usePlanActions,
  usePlanImpact,
  usePlanOptions,
  usePlanVersion,
  type AffectedCompany,
  type PlanFormOptions,
  type PlanVersionDetail,
  type PlanVersionFields,
} from './api';
import { parseRate, previewFee, rateText } from './feePreview';

type Unit = 'cents' | 'aud';

interface FormState {
  name: string;
  validityMonths: number;
  userLimit: number | null;
  includedUnits: number | null;
  effectiveFrom: string;
  billingTrigger: string;
  billingCycle: string;
  eligibleJobTypes: string[];
  overageAllowed: boolean;
  features: string[];
  enteredUnit: Unit;
  pvRate: string;
  batteryRate: string;
  creditPrice: string;
}

type Errors = Partial<Record<string, string>>;

const STATUS_WORD: Record<string, string> = { draft: 'Draft', scheduled: 'Scheduled', active: 'Active', archived: 'Archived', cancelled: 'Cancelled' };
const DRAFT_STATUS_LABEL: Record<string, string> = {
  review_needed: 'Review needed',
  ready: 'Ready to schedule',
  scheduled: 'Scheduled',
  active: 'Active',
  archived: 'Archived',
  cancelled: 'Cancelled',
};

function emptyForm(options: PlanFormOptions | undefined): FormState {
  return {
    name: '',
    validityMonths: 12,
    userLimit: null,
    includedUnits: 0,
    effectiveFrom: '',
    billingTrigger: options?.billingEvents.find((e) => e.enabled)?.value ?? 'first_approved_export',
    billingCycle: 'annual',
    eligibleJobTypes: ['PV', 'PVB'],
    overageAllowed: true,
    features: [],
    enteredUnit: 'cents',
    pvRate: '',
    batteryRate: '',
    creditPrice: '',
  };
}

function formFrom(v: PlanVersionDetail): FormState {
  return {
    name: v.name,
    validityMonths: v.validityMonths,
    userLimit: v.userLimit,
    includedUnits: v.includedUnits,
    effectiveFrom: v.effectiveFrom ?? '',
    billingTrigger: v.billingTrigger,
    billingCycle: v.billingCycle,
    eligibleJobTypes: [...v.eligibleJobTypes],
    overageAllowed: v.overageAllowed,
    features: [...v.features],
    enteredUnit: v.enteredUnit,
    pvRate: rateText(v.pvRateCents, v.enteredUnit),
    batteryRate: rateText(v.batteryRateCents, v.enteredUnit),
    creditPrice: v.creditUnitPriceCents === null ? '' : String(v.creditUnitPriceCents),
  };
}

/** Client checks; returns the API body of every valid field plus messages for invalid ones. */
function toFields(form: FormState): { fields: PlanVersionFields; errors: Errors } {
  const errors: Errors = {};
  const fields: PlanVersionFields = {
    validityMonths: form.validityMonths,
    billingTrigger: form.billingTrigger,
    billingCycle: form.billingCycle,
    overageAllowed: form.overageAllowed,
    features: form.features,
    enteredUnit: form.enteredUnit,
  };
  const name = form.name.trim();
  if (name.length < 2 || name.length > 40) errors.name = 'Enter a plan name of 2 to 40 characters.';
  else fields.name = name;
  if (form.userLimit === null) fields.userLimit = null;
  else if (!Number.isInteger(form.userLimit) || form.userLimit < 1 || form.userLimit > 10_000) errors.userLimit = 'Enter a user limit between 1 and 10,000.';
  else fields.userLimit = form.userLimit;
  if (form.includedUnits === null || !Number.isInteger(form.includedUnits) || form.includedUnits < 0) errors.includedUnits = 'Enter a whole number of STCs (0 or more).';
  else fields.includedUnits = form.includedUnits;
  if (form.effectiveFrom === '') fields.effectiveFrom = null;
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(form.effectiveFrom)) errors.effectiveFrom = 'Enter a date as DD/MM/YYYY.';
  else fields.effectiveFrom = form.effectiveFrom;
  if (!form.eligibleJobTypes.length) errors.eligibleJobTypes = 'Choose at least one job type.';
  else fields.eligibleJobTypes = form.eligibleJobTypes;
  const pv = parseRate(form.pvRate, form.enteredUnit);
  if (pv === null) fields.pvRateCents = null;
  else if (!pv.ok) errors.pvRateCents = pv.message;
  else fields.pvRateCents = pv.cents;
  const battery = parseRate(form.batteryRate, form.enteredUnit);
  if (battery === null) fields.batteryRateCents = null;
  else if (!battery.ok) errors.batteryRateCents = battery.message;
  else fields.batteryRateCents = battery.cents;
  const credit = parseRate(form.creditPrice, 'cents');
  if (credit === null) fields.creditUnitPriceCents = null;
  else if (!credit.ok) errors.creditUnitPriceCents = credit.message;
  else if (credit.cents < 1) errors.creditUnitPriceCents = 'Enter a credit price of at least 1 cent, or leave it empty.';
  else fields.creditUnitPriceCents = credit.cents;
  return { fields, errors };
}

function fieldErrorsOf(error: unknown): Errors {
  if (!isApiError(error)) return {};
  return Object.fromEntries(Object.entries(error.fieldErrors).map(([k, v]) => [k, v[0]]));
}

/** S06 Set the STC fee (`/plans/:planId/fee?versionId=`, `/plans/new`). */
export default function PlanFeePage() {
  const { planId: routePlanId } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const isNew = !routePlanId;
  const planId = routePlanId ?? null;

  const options = usePlanOptions();
  const plan = usePlan(planId);
  const requestedVersionId = params.get('versionId');
  const shownVersionId = requestedVersionId ?? plan.data?.draftVersionId ?? plan.data?.activeVersion?.id ?? plan.data?.versions[0]?.id ?? null;
  const version = usePlanVersion(planId, shownVersionId);
  const impact = usePlanImpact(planId, version.data ? shownVersionId : null);
  const actions = usePlanActions();

  /** prefill = no draft yet: the form shows the active version and the first change creates a draft. */
  const mode: 'new' | 'draft' | 'prefill' | 'readonly' = isNew
    ? 'new'
    : version.data?.status === 'draft'
      ? 'draft'
      : !requestedVersionId && version.data && !plan.data?.draftVersionId && (version.data.status === 'active' || version.data.status === 'scheduled')
        ? 'prefill'
        : 'readonly';
  const editable = mode !== 'readonly';

  const [form, setForm] = useState<FormState>(() => emptyForm(undefined));
  const [errors, setErrors] = useState<Errors>({});
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const loadedFor = useRef<string | null>(null);
  const formRef = useRef(form);
  formRef.current = form;

  useEffect(() => {
    if (isNew && options.data && loadedFor.current !== 'new') {
      loadedFor.current = 'new';
      setForm(emptyForm(options.data));
    }
  }, [isNew, options.data]);
  useEffect(() => {
    if (version.data && loadedFor.current !== `${version.data.id}:${version.data.status}`) {
      loadedFor.current = `${version.data.id}:${version.data.status}`;
      setForm(formFrom(version.data));
      setErrors({});
      setDirty(false);
    }
  }, [version.data]);

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [companiesOpen, setCompaniesOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const update = <K extends keyof FormState>(key: K, value: FormState[K], saveNow = false) => {
    const next = { ...formRef.current, [key]: value };
    formRef.current = next;
    setForm(next);
    setDirty(true);
    setSaved(false);
    if (saveNow) queueMicrotask(() => void save());
  };

  /** Autosave on blur: creates the plan or draft when needed, then PATCHes every valid field. */
  const save = async (): Promise<PlanVersionDetail | null> => {
    if (!editable || saving) return null;
    const { fields, errors: clientErrors } = toFields(formRef.current);
    setErrors(clientErrors);
    try {
      setSaving(true);
      if (mode === 'new') {
        if (!fields.name) return null;
        const created = await actions.createPlan.mutateAsync({ ...fields, name: fields.name });
        setSaved(true);
        setDirty(false);
        navigate(`/plans/${created.planId}/fee?versionId=${created.versionId}`, { replace: true });
        return created.version;
      }
      let target = version.data!;
      if (mode === 'prefill') {
        target = await actions.createVersion.mutateAsync({ planId: planId!, basedOnVersionId: target.id });
        loadedFor.current = `${target.id}:${target.status}`;
        const next = new URLSearchParams(params);
        next.set('versionId', target.id);
        setParams(next, { replace: true });
      }
      const updated = await actions.updateVersion.mutateAsync({ planId: planId!, versionId: target.id, rowVersion: target.rowVersion, ...fields });
      loadedFor.current = `${updated.id}:${updated.status}`;
      setSaved(true);
      setDirty(Object.keys(clientErrors).length > 0);
      return updated;
    } catch (error) {
      if (isApiError(error, 'DRAFT_EXISTS') && typeof error.details?.versionId === 'string') {
        const next = new URLSearchParams(params);
        next.set('versionId', error.details.versionId);
        setParams(next, { replace: true });
        toast.info('This plan already has a draft. It is open now.');
      } else if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        setErrors((e) => ({ ...e, ...fieldErrorsOf(error) }));
      } else if (isApiError(error, 'STALE_VERSION')) {
        toast.error('Someone else saved this draft. Reloaded the latest values.');
        loadedFor.current = null;
        void version.refetch();
      } else {
        toast.error(isApiError(error) ? error.message : 'The draft could not be saved. Try again.');
      }
      return null;
    } finally {
      setSaving(false);
    }
  };

  const optionsData = options.data;
  const unit = form.enteredUnit;
  const pv = parseRate(form.pvRate, unit);
  const battery = parseRate(form.batteryRate, unit);
  const preview = useMemo(() => {
    if (!optionsData || !pv?.ok || !battery?.ok || form.includedUnits === null || form.includedUnits < 0) return null;
    return previewFee({
      pvUnits: optionsData.feePreviewSample.pvUnits,
      batteryUnits: optionsData.feePreviewSample.batteryUnits,
      pvRateCents: pv.cents,
      batteryRateCents: battery.cents,
      includedUnits: form.includedUnits,
      allocation: optionsData.includedUnitsAllocation,
    });
  }, [optionsData, pv, battery, form.includedUnits]);

  const switchUnit = (next: Unit) => {
    if (next === unit || !editable) return;
    const convert = (text: string) => {
      const parsed = parseRate(text, unit);
      return parsed?.ok ? rateText(parsed.cents, next) : text;
    };
    const f = formRef.current;
    const converted = { ...f, enteredUnit: next, pvRate: convert(f.pvRate), batteryRate: convert(f.batteryRate) };
    formRef.current = converted;
    setForm(converted);
    setDirty(true);
    queueMicrotask(() => void save());
  };

  const toggle = (key: 'eligibleJobTypes' | 'features', value: string, on: boolean) => {
    const current = formRef.current[key];
    update(key, on ? [...current, value] : current.filter((v) => v !== value), true);
  };

  // ------------------------------------------------------------------ loading and errors

  if ((planId && plan.isError) || (shownVersionId && version.isError)) {
    const error = plan.error ?? version.error;
    if (isApiError(error) && error.status === 404) {
      return (
        <Page>
          <NotFoundState backTo="/plans" backLabel="Back to plans" />
        </Page>
      );
    }
    return (
      <Page>
        <ErrorState error={error} thing="this plan" onRetry={() => void (plan.isError ? plan.refetch() : version.refetch())} />
      </Page>
    );
  }
  if (options.isError) {
    return (
      <Page>
        <ErrorState error={options.error} thing="plan options" onRetry={() => void options.refetch()} />
      </Page>
    );
  }
  const loading = options.isPending || (!isNew && (plan.isPending || (shownVersionId !== null && version.isPending)));
  if (loading) {
    return (
      <Page>
        <PageHeading title="Set the STC fee" description="Loading…" />
        <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr]" aria-busy="true">
          <Skeleton className="h-[560px]" />
          <Skeleton className="h-[420px]" />
        </div>
      </Page>
    );
  }

  const v = version.data ?? null;
  const opts = options.data!;
  const versionNo = isNew ? 1 : mode === 'prefill' ? Math.max(...(plan.data?.versions.map((r) => r.versionNo) ?? [0])) + 1 : (v?.versionNo ?? 1);
  const statusWord = mode === 'new' || mode === 'prefill' ? 'Draft' : STATUS_WORD[v?.status ?? 'draft'];
  const planName = isNew ? form.name.trim() || 'New plan' : (plan.data?.name ?? v?.planName ?? '');
  const clientErrors = toFields(form).errors;
  const blocking = Object.keys(clientErrors).length > 0 || dirty || (impact.data?.issues.length ?? 0) > 0 || mode !== 'draft';
  const draftStatus =
    mode === 'draft' || mode === 'new' || mode === 'prefill'
      ? blocking
        ? 'Review needed'
        : 'Ready to schedule'
      : DRAFT_STATUS_LABEL[impact.data?.draftStatus ?? v?.status ?? 'draft'];
  const unitLabel = unit === 'cents' ? 'in cents' : 'in AUD';
  const errorFor = (field: string) => errors[field];
  const blur = () => void save();

  const onSchedule = async () => {
    if (mode !== 'draft') {
      // A new plan or the first change of a new version: save the draft first, then schedule it.
      const created = await save();
      if (created) toast.info('Draft saved. Check the details, then schedule the rate.');
      return;
    }
    const result = await save();
    const current = result ?? v;
    const { errors: errs } = toFields(formRef.current);
    if (Object.keys(errs).length) {
      setErrors(errs);
      toast.error('Fix the highlighted fields before scheduling.');
      return;
    }
    if (current) {
      const fresh = await impact.refetch();
      if (fresh.data && fresh.data.issues.length) {
        setErrors(Object.fromEntries(fresh.data.issues.map((i) => [i.field, i.message])));
        toast.error('Fix the highlighted fields before scheduling.');
        return;
      }
      setScheduleOpen(true);
    }
  };

  const createNewVersion = async () => {
    try {
      const created = await actions.createVersion.mutateAsync({ planId: planId!, basedOnVersionId: v?.id });
      navigate(`/plans/${planId}/fee?versionId=${created.id}`);
    } catch (error) {
      if (isApiError(error, 'DRAFT_EXISTS') && typeof error.details?.versionId === 'string') {
        navigate(`/plans/${planId}/fee?versionId=${error.details.versionId}`);
        toast.info('This plan already has a draft. It is open now.');
      } else {
        toast.error(isApiError(error) ? error.message : 'The new version could not be created.');
      }
    }
  };

  const hasSavedDraft = mode === 'draft' && !!v;
  const overlap = impact.data?.overlaps[0];

  return (
    <Page>
      <PageHeading
        title="Set the STC fee"
        description={`${planName} / ${statusWord} version ${versionNo} / AUD`}
        meta={
          saved ? (
            <Pill tone="n" icon={CloudCheck}>
              Draft saved
            </Pill>
          ) : saving ? (
            <Pill tone="n">Saving…</Pill>
          ) : null
        }
      />
      <div className="grid items-start gap-5 lg:grid-cols-[1.55fr_1fr]">
        <Panel title="Plan settings">
          {mode === 'readonly' && v ? (
            <Alert tone="n" icon={Lock} title={`Version ${v.versionNo} is ${STATUS_WORD[v.status].toLowerCase()}`}>
              Published versions can't be edited. Create a new version to change prices.
              {v.cancelReason ? ` Cancelled: ${v.cancelReason}` : ''}
            </Alert>
          ) : null}
          <fieldset disabled={!editable} className="contents">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Plan name" name="name" required error={errorFor('name')}>
                <TextInput value={form.name} maxLength={40} onChange={(e) => update('name', e.target.value)} onBlur={blur} />
              </Field>
              <Field label="Validity" name="validityMonths">
                <Select
                  value={String(form.validityMonths)}
                  onChange={(e) => update('validityMonths', Number(e.target.value), true)}
                  options={opts.validityMonths.map((m) => ({ value: String(m), label: `${m} ${m === 1 ? 'month' : 'months'}` }))}
                />
              </Field>
              <Field label="User limit" name="userLimit" required error={errorFor('userLimit')}>
                <NumberInput integer value={form.userLimit} onChange={(n) => update('userLimit', n)} onBlur={blur} unit="users" />
              </Field>
              <Field label="Included STCs" name="includedUnits" required error={errorFor('includedUnits')} hint="Units included per subscription period.">
                <NumberInput integer value={form.includedUnits} onChange={(n) => update('includedUnits', n)} onBlur={blur} unit="STCs" />
              </Field>
              <Field label="Effective from" name="effectiveFrom" required error={errorFor('effectiveFrom')}>
                <DateInput value={form.effectiveFrom} min={opts.today} onChange={(d) => update('effectiveFrom', d)} onBlur={blur} />
              </Field>
              <Field
                label="Billing event"
                name="billingTrigger"
                hint={
                  opts.billingTriggerDecision.approved
                    ? undefined
                    : `Other billing events need finance approval${opts.billingTriggerDecision.itemReference ? ` (${opts.billingTriggerDecision.itemReference})` : ''}.`
                }
              >
                <Select
                  value={form.billingTrigger}
                  onChange={(e) => update('billingTrigger', e.target.value, true)}
                  options={opts.billingEvents.map((e) => ({ value: e.value, label: e.disabledReason ? `${e.label} (${e.disabledReason})` : e.label, disabled: !e.enabled }))}
                />
              </Field>
              <Field label="Renewal" name="billingCycle">
                <Select
                  value={form.billingCycle}
                  onChange={(e) => update('billingCycle', e.target.value, true)}
                  options={opts.billingCycles.map((c) => ({ value: c.value, label: c.label, disabled: !c.enabled }))}
                />
              </Field>
              <Field label="Overage" name="overageAllowed">
                <Select
                  value={form.overageAllowed ? 'charge' : 'block'}
                  onChange={(e) => update('overageAllowed', e.target.value === 'charge', true)}
                  options={[
                    { value: 'charge', label: 'Charge the plan rate per STC' },
                    { value: 'block', label: 'Block exports until credits are purchased' },
                  ]}
                />
              </Field>
              <fieldset className="stack" aria-describedby={errorFor('eligibleJobTypes') ? 'eligible-error' : undefined}>
                <legend className="text-xs font-bold">Eligible job types *</legend>
                {opts.jobTypes.map((j) => (
                  <Checkbox
                    key={j.value}
                    label={j.label}
                    description={j.disabledReason ?? undefined}
                    disabled={!editable || !j.enabled}
                    checked={form.eligibleJobTypes.includes(j.value)}
                    onChange={(e) => toggle('eligibleJobTypes', j.value, e.target.checked)}
                  />
                ))}
                {errorFor('eligibleJobTypes') ? (
                  <small id="eligible-error" className="text-[#b42318]">
                    {errorFor('eligibleJobTypes')}
                  </small>
                ) : null}
              </fieldset>
              <fieldset className="stack">
                <legend className="text-xs font-bold">Feature flags</legend>
                {opts.featureFlags.length === 0 ? <small className="mut">No feature flags are configured.</small> : null}
                {opts.featureFlags.map((f) => (
                  <Checkbox
                    key={f.code}
                    label={f.label}
                    description={f.description ?? undefined}
                    checked={form.features.includes(f.code)}
                    onChange={(e) => toggle('features', f.code, e.target.checked)}
                  />
                ))}
                {errorFor('features') ? <small className="text-[#b42318]">{errorFor('features')}</small> : null}
              </fieldset>
            </div>

            <h2 className="mt-6">Price per certificate</h2>
            <div className="grid gap-3 md:grid-cols-2" role="radiogroup" aria-label="Price unit">
              <Tile
                icon={Coins}
                tone={unit === 'cents' ? 'g' : 'n'}
                title="Cents"
                description={pv?.ok ? formatRateCents(pv.cents, 'cents') : 'Whole cents'}
                selected={unit === 'cents'}
                onSelect={() => switchUnit('cents')}
                disabled={!editable}
                trailing={unit === 'cents' ? <CircleCheck aria-hidden size={18} /> : undefined}
              />
              <Tile
                icon={DollarSign}
                tone={unit === 'aud' ? 'g' : 'n'}
                title="Australian dollars"
                description={pv?.ok ? formatRateCents(pv.cents, 'aud') : 'Dollars and cents'}
                selected={unit === 'aud'}
                onSelect={() => switchUnit('aud')}
                disabled={!editable}
                trailing={unit === 'aud' ? <CircleCheck aria-hidden size={18} /> : undefined}
              />
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Field label={`PV rate ${unitLabel}`} name="pvRateCents" required error={errorFor('pvRateCents')} hint={pv?.ok ? `${formatRateCents(pv.cents, 'cents')} • ${formatRateCents(pv.cents, 'aud')}` : undefined}>
                <TextInput inputMode="decimal" value={form.pvRate} onChange={(e) => update('pvRate', e.target.value)} onBlur={blur} />
              </Field>
              <Field
                label={`Battery rate ${unitLabel}`}
                name="batteryRateCents"
                required
                error={errorFor('batteryRateCents')}
                hint={battery?.ok ? `${formatRateCents(battery.cents, 'cents')} • ${formatRateCents(battery.cents, 'aud')}` : undefined}
              >
                <TextInput inputMode="decimal" value={form.batteryRate} onChange={(e) => update('batteryRate', e.target.value)} onBlur={blur} />
              </Field>
              <Field label="Prepaid credit price in cents" name="creditUnitPriceCents" optional error={errorFor('creditUnitPriceCents')} hint="Leave empty if this plan does not sell prepaid STC credits.">
                <TextInput inputMode="numeric" value={form.creditPrice} onChange={(e) => update('creditPrice', e.target.value)} onBlur={blur} />
              </Field>
            </div>
          </fieldset>

          <Alert tone="b" icon={Info} title="Preview before publishing" className="mt-4">
            Only new quotes from the effective date use this version.
          </Alert>

          <div className="between mt-4">
            {editable ? (
              <>
                <Button icon={ArrowLeft} onClick={() => (hasSavedDraft ? setDiscardOpen(true) : navigate('/plans'))}>
                  Discard
                </Button>
                <Button variant="primary" iconAfter={ArrowRight} onClick={() => void onSchedule()} pending={saving} disabled={isNew && !form.name.trim()}>
                  Schedule rate
                </Button>
              </>
            ) : (
              <>
                <Button icon={ArrowLeft} onClick={() => navigate('/plans')}>
                  Back
                </Button>
                {v?.status === 'scheduled' ? (
                  <Button variant="danger" onClick={() => setCancelOpen(true)}>
                    Cancel schedule
                  </Button>
                ) : v && (v.status === 'active' || v.status === 'archived') && plan.data?.status !== 'archived' ? (
                  <Button variant="primary" icon={Plus} onClick={() => void createNewVersion()} pending={actions.createVersion.isPending}>
                    Create new version
                  </Button>
                ) : null}
              </>
            )}
          </div>
        </Panel>

        <div className="stack">
          <Panel dark eyebrow={`Fee preview • ${formatNumber(opts.feePreviewSample.pvUnits + opts.feePreviewSample.batteryUnits)} STCs`}>
            <KeyValueList>
              <KeyValue
                label={`${formatNumber(opts.feePreviewSample.pvUnits)} PV × ${pv?.ok ? formatRateCents(pv.cents, unit) : '—'}`}
                value={preview ? formatAud(preview.pvFeeCents) : '—'}
              />
              <KeyValue
                label={`${formatNumber(opts.feePreviewSample.batteryUnits)} battery × ${battery?.ok ? formatRateCents(battery.cents, unit) : '—'}`}
                value={preview ? formatAud(preview.batteryFeeCents) : '—'}
              />
              <KeyValue label="Included units" value={formatNumber(preview ? preview.includedApplied : (form.includedUnits ?? 0))} />
            </KeyValueList>
            <div className="big" aria-live="polite">
              {preview ? formatAud(preview.totalCents) : '—'}
            </div>
            <p>Illustrative fee before any separate tax.</p>
          </Panel>

          <Panel title="Publication impact">
            <KeyValueList>
              <KeyValue
                label="Companies"
                value={
                  impact.data ? (
                    <Button variant="link" onClick={() => setCompaniesOpen(true)}>
                      {formatNumber(impact.data.count)}
                    </Button>
                  ) : isNew ? (
                    '0'
                  ) : (
                    '—'
                  )
                }
              />
              <KeyValue label="Currency" value="AUD" />
              <KeyValue label="Existing payments" value="Unchanged" />
              <KeyValue label="Draft status" value={draftStatus} />
            </KeyValueList>
            {impact.data && impact.data.seatWarnings > 0 ? (
              <Alert tone="y" icon={TriangleAlert}>
                {`${impact.data.seatWarnings} ${impact.data.seatWarnings === 1 ? 'company exceeds' : 'companies exceed'} this limit.`}
              </Alert>
            ) : null}
            {overlap ? (
              <Alert tone="r">{`Effective date overlaps version ${overlap.versionNo} (${formatDate(overlap.effectiveFrom)}).`}</Alert>
            ) : null}
          </Panel>
        </div>
      </div>

      {impact.data ? <AffectedCompaniesModal open={companiesOpen} onClose={() => setCompaniesOpen(false)} companies={impact.data.companies} /> : null}

      {v && scheduleOpen ? (
        <ScheduleModal
          version={v}
          impactCompanies={impact.data?.companies ?? []}
          pending={actions.schedule.isPending}
          onClose={() => setScheduleOpen(false)}
          onConfirm={async (changeNote, idempotencyKey) => {
            const current = version.data ?? v;
            try {
              const result = await actions.schedule.mutateAsync({ planId: current.planId, versionId: current.id, changeNote, rowVersion: current.rowVersion, idempotencyKey });
              toast.success(`${result.name} version ${result.versionNo} scheduled for ${formatDate(result.effectiveFrom)}`);
              setScheduleOpen(false);
              navigate('/plans');
              return null;
            } catch (error) {
              if (isStepUpCancelled(error)) return null;
              if (isApiError(error) && Object.keys(error.fieldErrors).length) {
                setErrors(fieldErrorsOf(error));
                setScheduleOpen(false);
                return error.fieldErrors.changeNote?.[0] ?? null;
              }
              return isApiError(error) ? error.message : 'The rate could not be scheduled. Try again.';
            }
          }}
        />
      ) : null}

      <ConfirmDialog
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        title={`Discard draft version ${v?.versionNo ?? ''}?`}
        description="Saved changes to this draft will be deleted. Active and scheduled versions are not affected."
        cancelLabel="Keep editing"
        confirmLabel="Discard draft"
        tone="danger"
        pending={actions.discardVersion.isPending}
        onConfirm={async () => {
          if (!v) return;
          try {
            await actions.discardVersion.mutateAsync({ planId: v.planId, versionId: v.id, rowVersion: version.data?.rowVersion ?? v.rowVersion });
            toast.success(`Draft version ${v.versionNo} discarded`);
            navigate('/plans');
          } catch (error) {
            toast.error(isApiError(error) ? error.message : 'The draft could not be discarded.');
          }
        }}
      />

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={`Cancel version ${v?.versionNo ?? ''}?`}
        description={v?.effectiveFrom ? `It was due to start on ${formatDate(v.effectiveFrom)}. The current price stays in place.` : undefined}
        cancelLabel="Keep schedule"
        confirmLabel="Cancel schedule"
        tone="danger"
        requireReason
        reasonLabel="Reason"
        reasonMinLength={3}
        reasonMaxLength={500}
        pending={actions.cancel.isPending}
        onConfirm={async (reason) => {
          if (!v) return;
          try {
            await actions.cancel.mutateAsync({ planId: v.planId, versionId: v.id, reason: reason ?? '', rowVersion: v.rowVersion });
            toast.success(`Version ${v.versionNo} cancelled`);
          } catch (error) {
            if (!isStepUpCancelled(error)) toast.error(isApiError(error) ? error.message : 'The schedule could not be cancelled.');
          }
        }}
      />
    </Page>
  );
}

const companyColumns: TableColumn<AffectedCompany>[] = [
  {
    id: 'company',
    header: 'Company',
    cell: (c) => (
      <div>
        <b>{c.tradingName}</b>
        <small className="block">{c.code}</small>
      </div>
    ),
  },
  { id: 'state', header: 'State', cell: (c) => c.state ?? '—' },
  { id: 'validUntil', header: 'Valid until', cell: (c) => formatDate(c.validUntil) },
  {
    id: 'seats',
    header: 'Seats in use',
    align: 'right',
    cell: (c) => (c.exceedsUserLimit ? <Pill tone="y" icon={TriangleAlert}>{`${formatNumber(c.seatsUsed)} over limit`}</Pill> : formatNumber(c.seatsUsed)),
  },
];

function AffectedCompaniesModal({ open, onClose, companies }: { open: boolean; onClose: () => void; companies: AffectedCompany[] }) {
  return (
    <Modal open={open} onClose={onClose} title="Affected companies" size="lg" footer={<Button onClick={onClose}>Close</Button>}>
      <Table caption="Affected companies" columns={companyColumns} rows={companies} getRowId={(c) => c.id} empty={<p className="mut">No companies are on this plan.</p>} />
    </Modal>
  );
}

function ScheduleModal({
  version,
  impactCompanies,
  pending,
  onClose,
  onConfirm,
}: {
  version: PlanVersionDetail;
  impactCompanies: AffectedCompany[];
  pending: boolean;
  onClose: () => void;
  onConfirm: (changeNote: string, idempotencyKey: string) => Promise<string | null>;
}) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const idempotencyKey = useRef(newIdempotencyKey());
  const submit = async () => {
    const trimmed = note.trim();
    if (!trimmed) return setError('Enter a change note.');
    if (trimmed.length > 500) return setError('Keep the change note to 500 characters.');
    setError(await onConfirm(trimmed, idempotencyKey.current));
  };
  const rate = (c: number | null) => (c === null ? '—' : `${formatRateCents(c, 'cents')} • ${formatRateCents(c, 'aud')}`);
  return (
    <Modal
      open
      onClose={onClose}
      busy={pending}
      size="lg"
      title={`Schedule ${version.name} version ${version.versionNo}`}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Back
          </Button>
          <Button variant="primary" iconAfter={ArrowRight} pending={pending} onClick={() => void submit()}>
            Schedule rate
          </Button>
        </>
      }
    >
      <div className="stack">
        <KeyValueList>
          <KeyValue label="Effective from" value={formatDate(version.effectiveFrom)} />
          <KeyValue label="PV rate" value={rate(version.pvRateCents)} />
          <KeyValue label="Battery rate" value={rate(version.batteryRateCents)} />
          <KeyValue label="Included units" value={formatNumber(version.includedUnits)} />
        </KeyValueList>
        <h3>{`Affected companies (${impactCompanies.length})`}</h3>
        <Table caption="Affected companies" columns={companyColumns.slice(0, 3)} rows={impactCompanies} getRowId={(c) => c.id} empty={<p className="mut">No companies are on this plan yet.</p>} />
        <Field label="Change note" name="changeNote" required error={error ?? undefined} hint="Shown in the price history and the activity log.">
          <Textarea value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="mut flex items-center gap-2">
          <Mark icon={Lock} tone="n" size="sm" />
          You'll confirm with your authenticator code. The version can't be edited once scheduled.
        </p>
      </div>
    </Modal>
  );
}
