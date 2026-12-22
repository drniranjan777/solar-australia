import { useMemo, useState } from 'react';
import { BookCheck, Calculator, Hash, Info, AlertTriangle } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import {
  Alert,
  Button,
  DateInput,
  ErrorState,
  Field,
  formatAud,
  formatLongDate,
  KeyValue,
  KeyValueList,
  MoneyInput,
  NumberInput,
  Page,
  PageHeading,
  Panel,
  Select,
  SkeletonText,
  TextInput,
  Tile,
} from '@solara/ui';
import { useCalculate, useCalculatorContext, type CalculatorEstimateResponse, type CalculatorInputs, type CalculatorRuleOption } from './api';
import { BASIS_LABELS, rateText } from './labels';

type Mode = 'rules' | 'quantities';
type Errors = Record<string, string | undefined>;

const DECIMAL_3 = /^\d+(\.\d{1,3})?$/;

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function humanise(value: string): string {
  return value.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * UI-CA-10 STC calculator (company-admin-2; BRD p11; T09): an indicative quantity from the published
 * rule versions (or entered verified quantities), the optional external value and the platform fee from
 * the company's plan. Nothing here is a certificate entitlement; every run is stored for the audit trail.
 */
export default function CalculatorPage() {
  const [mode, setMode] = useState<Mode>('rules');
  const [jobType, setJobType] = useState<'PV' | 'PVB'>('PVB');
  const [installationDate, setInstallationDate] = useState(todayIso);
  const [postcode, setPostcode] = useState('');
  const [state, setState] = useState('');
  const [pvKw, setPvKw] = useState('');
  const [deemingYears, setDeemingYears] = useState('');
  const [systemClass, setSystemClass] = useState('');
  const [batteryKwh, setBatteryKwh] = useState('');
  const [configuration, setConfiguration] = useState('');
  const [pvQuantity, setPvQuantity] = useState<number | null>(null);
  const [batteryQuantity, setBatteryQuantity] = useState<number | null>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<CalculatorEstimateResponse | null>(null);

  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(installationDate) ? installationDate : undefined;
  const context = useCalculatorContext(validDate, state || undefined);
  const calculate = useCalculate();
  const pvRule = context.data?.rules.find((r) => r.technology === 'pv');
  const batteryRule = context.data?.rules.find((r) => r.technology === 'battery');
  const pvb = jobType === 'PVB';

  const invalidate = () => setResult(null);
  const stateOptions = useMemo(() => (context.data?.states ?? []).map((s) => ({ value: s, label: s })), [context.data?.states]);

  if (context.isError && !context.data) return <ErrorState error={context.error} thing="calculator" onRetry={() => void context.refetch()} retrying={context.isFetching} />;

  const submit = async () => {
    const next: Errors = {};
    if (!validDate) next.installationDate = 'Enter the installation date.';
    if (rate !== null && Number.isNaN(rate)) next.rate = 'Enter an amount with up to 2 decimals.';
    if (mode === 'rules') {
      if (!/^\d{4}$/.test(postcode)) next.postcode = 'Enter a four-digit postcode.';
      if (!state) next.state = 'Choose the state.';
      if (!DECIMAL_3.test(pvKw) || Number(pvKw) <= 0) next.pvCapacityKw = 'Enter the PV capacity in kW, up to 3 decimals.';
      if (pvRule?.available && pvRule.deemingYears.length && !deemingYears) next.deemingYears = 'Choose the deeming period.';
      if (pvRule?.available && pvRule.systemClasses.length && !systemClass) next.systemClass = 'Choose the system class.';
      if (pvb) {
        if (!DECIMAL_3.test(batteryKwh) || Number(batteryKwh) <= 0) next.batteryUsableKwh = 'Enter the usable battery capacity in kWh, up to 3 decimals.';
        if (batteryRule?.available && batteryRule.configurations.length && !configuration) next.batteryConfiguration = 'Choose the battery configuration.';
      }
    } else {
      if (pvQuantity === null || !Number.isInteger(pvQuantity) || pvQuantity < 0) next.pvQuantity = 'Enter the verified PV certificates.';
      if (pvb && (batteryQuantity === null || !Number.isInteger(batteryQuantity) || batteryQuantity < 0)) next.batteryQuantity = 'Enter the verified battery certificates.';
    }
    setErrors(next);
    setProblem(null);
    if (Object.values(next).some(Boolean)) return;
    const inputs: CalculatorInputs =
      mode === 'rules'
        ? {
            jobType,
            installationDate: validDate,
            postcode,
            state,
            pvCapacityKw: pvKw,
            deemingYears: deemingYears ? Number(deemingYears) : undefined,
            systemClass: systemClass || undefined,
            ...(pvb ? { batteryUsableKwh: batteryKwh, batteryConfiguration: configuration || undefined } : {}),
          }
        : { jobType, installationDate: validDate, pvQuantity: pvQuantity!, ...(pvb ? { batteryQuantity: batteryQuantity! } : {}) };
    try {
      setResult(await calculate.mutateAsync({ mode, inputs, referenceRateCents: rate }));
    } catch (e) {
      if (isApiError(e) && Object.keys(e.fieldErrors).length) {
        setErrors(Object.fromEntries(Object.entries(e.fieldErrors).map(([k, v]) => [k.replace(/^inputs\./, ''), v.join(' ')])));
        setProblem('Fix the highlighted fields.');
      } else setProblem(isApiError(e) ? e.message : 'The estimate couldn’t be calculated. Check your connection and try again.');
    }
  };

  const change =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      invalidate();
    };

  return (
    <Page>
      <PageHeading title="STC calculator" description="Indicative certificate quantities from the published rule versions. This is not a certificate entitlement." />
      <div className="grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Inputs">
          <form
            className="stack gap-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Calculation method">
              <Tile icon={BookCheck} title="Published rules" description="Calculate from the rule versions for the installation date." selected={mode === 'rules'} onSelect={() => change(setMode)('rules')} />
              <Tile icon={Hash} title="Verified quantities" description="Enter quantities verified elsewhere to see the value and fee." selected={mode === 'quantities'} onSelect={() => change(setMode)('quantities')} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Job type" name="jobType" required>
                <Select
                  value={jobType}
                  onChange={(e) => change(setJobType)(e.target.value as 'PV' | 'PVB')}
                  options={[
                    { value: 'PV', label: 'Solar PV' },
                    { value: 'PVB', label: 'Solar PV and battery' },
                  ]}
                />
              </Field>
              <Field label="Installation date" name="installationDate" error={errors.installationDate} required>
                <DateInput value={installationDate} onChange={change(setInstallationDate)} />
              </Field>
              {mode === 'rules' ? (
                <>
                  <Field label="Postcode" name="postcode" error={errors.postcode} required>
                    <TextInput value={postcode} onChange={(e) => change(setPostcode)(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="postal-code" />
                  </Field>
                  <Field label="State" name="state" error={errors.state} required>
                    <Select value={state} onChange={(e) => change(setState)(e.target.value)} options={stateOptions} placeholder="Choose a state" />
                  </Field>
                  <Field label="PV capacity" name="pvCapacityKw" error={errors.pvCapacityKw} required>
                    <TextInput value={pvKw} onChange={(e) => change(setPvKw)(e.target.value)} inputMode="decimal" suffix="kW" />
                  </Field>
                  {pvRule?.deemingYears.length ? (
                    <Field label="Deeming period" name="deemingYears" error={errors.deemingYears} required>
                      <Select value={deemingYears} onChange={(e) => change(setDeemingYears)(e.target.value)} options={pvRule.deemingYears.map((y) => ({ value: String(y), label: `${y} ${y === 1 ? 'year' : 'years'}` }))} placeholder="Choose a period" />
                    </Field>
                  ) : null}
                  {pvRule?.systemClasses.length ? (
                    <Field label="System class" name="systemClass" error={errors.systemClass} required>
                      <Select value={systemClass} onChange={(e) => change(setSystemClass)(e.target.value)} options={pvRule.systemClasses.map((c) => ({ value: c, label: humanise(c) }))} placeholder="Choose a class" />
                    </Field>
                  ) : null}
                  {pvb ? (
                    <>
                      <Field label="Usable battery capacity" name="batteryUsableKwh" error={errors.batteryUsableKwh} required hint={batteryRule?.minUsableKwh && batteryRule.maxUsableKwh ? `${batteryRule.minUsableKwh}–${batteryRule.maxUsableKwh} kWh under the current rule.` : undefined}>
                        <TextInput value={batteryKwh} onChange={(e) => change(setBatteryKwh)(e.target.value)} inputMode="decimal" suffix="kWh" />
                      </Field>
                      {batteryRule?.configurations.length ? (
                        <Field label="Battery configuration" name="batteryConfiguration" error={errors.batteryConfiguration} required>
                          <Select value={configuration} onChange={(e) => change(setConfiguration)(e.target.value)} options={batteryRule.configurations.map((c) => ({ value: c, label: humanise(c) }))} placeholder="Choose a configuration" />
                        </Field>
                      ) : null}
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  <Field label="Verified PV certificates" name="pvQuantity" error={errors.pvQuantity} required>
                    <NumberInput value={pvQuantity} onChange={change(setPvQuantity)} min={0} integer />
                  </Field>
                  {pvb ? (
                    <Field label="Verified battery certificates" name="batteryQuantity" error={errors.batteryQuantity} required>
                      <NumberInput value={batteryQuantity} onChange={change(setBatteryQuantity)} min={0} integer />
                    </Field>
                  ) : null}
                </>
              )}
              <Field label="Reference rate per STC (AUD)" name="referenceRateCents" error={errors.rate} optional hint="Only for the illustrative external value.">
                <MoneyInput value={rate} onChange={change(setRate)} />
              </Field>
            </div>
            {mode === 'rules' && context.data ? <RuleNotes rules={context.data.rules.filter((r) => pvb || r.technology === 'pv')} /> : null}
            {problem ? <Alert tone="r">{problem}</Alert> : null}
            <div className="row justify-end">
              <Button type="submit" variant="primary" icon={Calculator} pending={calculate.isPending} pendingLabel="Calculating…">
                Calculate
              </Button>
            </div>
          </form>
        </Panel>
        <div className="stack gap-4">
          {context.isPending ? <SkeletonText lines={4} /> : <Results result={result} pvb={pvb} plan={context.data?.plan ?? null} />}
        </div>
      </div>
    </Page>
  );
}

function RuleNotes({ rules }: { rules: CalculatorRuleOption[] }) {
  return (
    <ul className="stack gap-1 text-caption text-muted" aria-label="Rule versions">
      {rules.map((r) => (
        <li key={r.technology}>
          {r.available ? `${r.ruleLabel}${r.isIllustrative ? ' (example only)' : ''}${r.maxEligibleKw ? ` • up to ${r.maxEligibleKw} kW eligible` : ''}` : `${r.technology === 'pv' ? 'PV' : 'Battery'}: ${r.message ?? 'No verified rule for this date.'}`}
        </li>
      ))}
    </ul>
  );
}

function Results({ result, pvb, plan }: { result: CalculatorEstimateResponse | null; pvb: boolean; plan: { name: string; pvRateCents: number | null; batteryRateCents: number | null } | null }) {
  if (!result) {
    return (
      <>
        <Panel title="Certificate quantity">
          <p className="text-muted">Enter the inputs and calculate to see the indicative quantity.</p>
        </Panel>
        <Panel dark eyebrow="Platform service fee">
          <p>{plan ? `${plan.name} plan • ${rateText(plan, pvb ? 'PVB' : 'PV')}` : 'No active plan. The fee is unavailable.'}</p>
        </Panel>
      </>
    );
  }
  const unavailable = result.status === 'unavailable';
  return (
    <>
      {unavailable ? (
        <Alert tone="r" icon={AlertTriangle} title="Estimate unavailable">
          {result.reasons.map((r) => r.message).join(' ')}
        </Alert>
      ) : result.basis === 'example_only' ? (
        <Alert tone="b" icon={Info} title="Discussion example">
          The rule version used is an illustrative example. Verify entitlement against the applicable rule version before billing.
        </Alert>
      ) : null}
      <Panel title="Certificate quantity" eyebrow={BASIS_LABELS[result.basis]}>
        <KeyValueList>
          <KeyValue label="Solar PV" value={result.pvQuantity ?? '—'} />
          {pvb ? <KeyValue label="Battery" value={result.batteryQuantity ?? '—'} /> : null}
          <KeyValue label="Total" value={<b>{result.totalQuantity ?? '—'}</b>} />
          {result.ruleVersions.length ? <KeyValue label="Rules" value={result.ruleVersions.map((r) => r.ruleLabel).join(' • ')} /> : null}
          {result.externalValueCents !== null ? <KeyValue label="Illustrative external value" value={formatAud(result.externalValueCents)} /> : null}
        </KeyValueList>
        <p className="mt-2 text-caption text-muted">Calculated {formatLongDate(result.calculatedAt)}. Indicative only, not a certificate entitlement.</p>
      </Panel>
      <Panel dark eyebrow="Platform service fee">
        {result.fee.available && result.fee.amountCents !== null ? (
          <>
            <KeyValueList>
              <KeyValue label="Billable units" value={result.fee.billableUnits ?? '—'} />
              <KeyValue label={`${result.fee.planName} plan`} value={rateText(result.fee, pvb ? 'PVB' : 'PV')} />
            </KeyValueList>
            <p className="big">{formatAud(result.fee.amountCents)}</p>
            <p className="text-caption">Before any separate tax.</p>
          </>
        ) : (
          <>
            <p className="font-semibold">Fee unavailable</p>
            <p className="text-caption">{result.fee.unavailableReason ?? 'The fee can’t be calculated without a certificate quantity.'}</p>
          </>
        )}
      </Panel>
    </>
  );
}
