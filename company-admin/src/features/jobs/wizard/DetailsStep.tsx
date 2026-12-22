import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Alert, Button, Checkbox, Field, NumberInput, Panel, RadioGroup, Select, Textarea, TextInput } from '@solara/ui';
import { useRuleOptions, useUpdateJob, type JobFieldsInput, type JobView } from '../api';
import { BUILDING_STATUS_LABELS, CLASSIFICATION_LABELS, GRID_LABELS, MOUNTING_LABELS, PROPERTY_USE_LABELS } from '../labels';
import { useWizard } from './context';
import { fieldError, saveProblem } from './saveErrors';
import { StepFooter } from './StepFooter';
import { useUnsavedChangesGuard } from './unsavedChanges';

interface DetailsValues {
  gridConnection: string;
  nmi: string;
  meterNumber: string;
  gridApplicationRef: string;
  classification: string;
  previousDescription: string;
  previousYear: number | null;
  previousCapacity: number | null;
  buildingStatus: string;
  propertyUse: string;
  storeys: number | null;
  mounting: string;
  deeming: string;
  pvSystemClass: string;
  previousFailedClaim: '' | 'true' | 'false';
  previousFailedClaimNotes: string;
  multipleSystemsAtAddress: '' | 'true' | 'false';
  meterBoxSeparate: '' | 'true' | 'false';
  requiredBoardCount: number | null;
  coesRequired: boolean;
  notes: string;
}

const yn = (v: boolean | null): '' | 'true' | 'false' => (v === null ? '' : v ? 'true' : 'false');
const fromYn = (v: '' | 'true' | 'false') => (v === '' ? null : v === 'true');
const nul = (s: string) => (s.trim() ? s.trim() : null);

function valuesFrom(job: JobView): DetailsValues {
  return {
    gridConnection: job.gridConnection ?? '',
    nmi: job.nmiMasked ? '' : (job.nmi ?? ''),
    meterNumber: job.meterNumber ?? '',
    gridApplicationRef: job.gridApplicationRef ?? '',
    classification: job.classification ?? '',
    previousDescription: job.previousSystem?.description ?? '',
    previousYear: job.previousSystem?.installedYear ?? null,
    previousCapacity: job.previousSystem?.capacityKw ?? null,
    buildingStatus: job.buildingStatus ?? '',
    propertyUse: job.propertyUse ?? '',
    storeys: job.storeys,
    mounting: job.mounting ?? '',
    deeming: job.deemingPeriodMode === 'maximum' ? 'maximum' : job.deemingPeriodYears ? `specified:${job.deemingPeriodYears}` : '',
    pvSystemClass: job.pvSystemClass ?? '',
    previousFailedClaim: yn(job.previousFailedClaim),
    previousFailedClaimNotes: job.previousFailedClaimNotes ?? '',
    multipleSystemsAtAddress: yn(job.multipleSystemsAtAddress),
    meterBoxSeparate: yn(job.meterBoxSeparate),
    requiredBoardCount: job.requiredBoardCount,
    coesRequired: job.coesRequired,
    notes: job.notes ?? '',
  };
}

/** Only the fields that differ from the job, as the PATCH body. */
function diff(job: JobView, a: DetailsValues, b: DetailsValues): JobFieldsInput {
  const out: JobFieldsInput = {};
  if (a.gridConnection !== b.gridConnection) out.gridConnection = b.gridConnection || null;
  if (!job.nmiMasked && a.nmi !== b.nmi) out.nmi = nul(b.nmi);
  if (a.meterNumber !== b.meterNumber) out.meterNumber = nul(b.meterNumber);
  if (a.gridApplicationRef !== b.gridApplicationRef) out.gridApplicationRef = nul(b.gridApplicationRef);
  if (a.classification !== b.classification) out.classification = b.classification || null;
  if (a.previousDescription !== b.previousDescription || a.previousYear !== b.previousYear || a.previousCapacity !== b.previousCapacity || a.classification !== b.classification) {
    out.previousSystem =
      !b.classification || b.classification === 'new'
        ? null
        : {
            ...(b.previousDescription.trim() ? { description: b.previousDescription.trim() } : {}),
            ...(b.previousYear !== null ? { installedYear: b.previousYear } : {}),
            ...(b.previousCapacity !== null ? { capacityKw: b.previousCapacity } : {}),
          };
  }
  if (a.buildingStatus !== b.buildingStatus) out.buildingStatus = b.buildingStatus || null;
  if (a.propertyUse !== b.propertyUse) out.propertyUse = b.propertyUse || null;
  if (a.storeys !== b.storeys) out.storeys = b.storeys;
  if (a.mounting !== b.mounting) out.mounting = b.mounting || null;
  if (a.deeming !== b.deeming) {
    if (!b.deeming) Object.assign(out, { deemingPeriodMode: null, deemingPeriodYears: null });
    else if (b.deeming === 'maximum') out.deemingPeriodMode = 'maximum';
    else Object.assign(out, { deemingPeriodMode: 'specified', deemingPeriodYears: Number(b.deeming.split(':')[1]) });
  }
  if (a.pvSystemClass !== b.pvSystemClass) out.pvSystemClass = nul(b.pvSystemClass);
  if (a.previousFailedClaim !== b.previousFailedClaim) out.previousFailedClaim = fromYn(b.previousFailedClaim);
  if (a.previousFailedClaimNotes !== b.previousFailedClaimNotes) out.previousFailedClaimNotes = nul(b.previousFailedClaimNotes);
  if (a.multipleSystemsAtAddress !== b.multipleSystemsAtAddress) out.multipleSystemsAtAddress = fromYn(b.multipleSystemsAtAddress);
  if (a.meterBoxSeparate !== b.meterBoxSeparate) out.meterBoxSeparate = fromYn(b.meterBoxSeparate);
  if (a.requiredBoardCount !== b.requiredBoardCount && b.requiredBoardCount !== null) out.requiredBoardCount = b.requiredBoardCount;
  if (a.coesRequired !== b.coesRequired) out.coesRequired = b.coesRequired;
  if (a.notes !== b.notes) out.notes = nul(b.notes);
  return out;
}

const AUTOSAVE_MS = 1500;
const YES_NO = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

/** C06 Job details (`/jobs/:jobId/edit/details`): grid, property and claim answers. Drafts autosave. */
export default function DetailsStep() {
  const wizard = useWizard();
  const job = wizard.job!;
  return <DetailsForm key={job.id} job={job} />;
}

function DetailsForm({ job }: { job: JobView }) {
  const wizard = useWizard();
  const navigate = useNavigate();
  const update = useUpdateJob(job.id);
  const rules = useRuleOptions(job.id);
  const [saved, setSaved] = useState<DetailsValues>(() => valuesFrom(job));
  const [values, setValues] = useState<DetailsValues>(saved);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [banner, setBanner] = useState<{ message: string; stale: boolean } | null>(null);
  const version = useRef(job.version);
  version.current = Math.max(version.current, job.version);
  const changes = useMemo(() => diff(job, saved, values), [job, saved, values]);
  const dirty = Object.keys(changes).length > 0;
  const guard = useUnsavedChangesGuard(dirty && !update.isPending);
  const set = <K extends keyof DetailsValues>(key: K, value: DetailsValues[K]) => setValues((v) => ({ ...v, [key]: value }));
  const autosave = job.status === 'draft';

  const save = async (next: boolean, wizardStep?: 'details' | 'team' | 'review') => {
    setBanner(null);
    if (!dirty) {
      if (next && wizard.nextPath) void navigate(wizard.nextPath);
      return;
    }
    if (wizard.reasonRequired && !wizard.reason.trim()) {
      setBanner({ message: 'Enter the reason for the change at the top of the page.', stale: false });
      return;
    }
    const snapshot = values;
    wizard.setSaveState('saving');
    try {
      const res = await update.mutateAsync({ expectedVersion: version.current, ...changes, ...(wizardStep ? { wizardStep } : {}), ...(wizard.reasonRequired ? { reason: wizard.reason.trim() } : {}) });
      version.current = res.job.version;
      setSaved(snapshot);
      setErrors({});
      wizard.setSaveState('saved');
      if (next) {
        guard.release();
        if (wizard.nextPath) void navigate(wizard.nextPath);
      }
    } catch (e) {
      const p = saveProblem(e);
      wizard.setSaveState('failed');
      setErrors(p.fieldErrors);
      setBanner(p.message ? { message: p.message, stale: p.stale } : null);
    }
  };

  // Drafts save a moment after the last change (company-admin-1 §0.8 autosave).
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!autosave || !dirty || update.isPending || Object.keys(errors).length) return undefined;
    const t = window.setTimeout(() => void saveRef.current(false), AUTOSAVE_MS);
    return () => window.clearTimeout(t);
  }, [autosave, dirty, values, update.isPending, errors]);

  const deemingOptions = rules.data?.available ? rules.data.deemingPeriods.map((d) => ({ value: d.mode === 'maximum' ? 'maximum' : `specified:${d.years}`, label: d.label })) : [];
  // PV system classes come from the rule version in force (BRD p11); the field shows only when the rule lists them.
  const classOptions = rules.data?.available ? rules.data.systemClasses.filter((c) => c.trim()).map((c) => ({ value: c, label: c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase()) })) : [];
  if (values.pvSystemClass && !classOptions.some((o) => o.value === values.pvSystemClass)) classOptions.push({ value: values.pvSystemClass, label: `${values.pvSystemClass} (not offered)` });
  const err = (f: string) => fieldError(errors, f);
  const select = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void save(true);
      }}
    >
      {banner ? (
        <Alert tone="r" actions={banner.stale ? <Button onClick={() => void wizard.reload()}>Reload the job</Button> : undefined}>
          {banner.message}
        </Alert>
      ) : null}
      <Panel title="Grid connection">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Connection type" htmlFor="d-grid" error={err('gridConnection')} hint="Needed before the job can be assigned.">
            <Select id="d-grid" value={values.gridConnection} placeholder="Choose" options={select(GRID_LABELS)} onChange={(e) => set('gridConnection', e.target.value)} />
          </Field>
          <Field
            label="NMI"
            htmlFor="d-nmi"
            error={err('nmi')}
            optional={values.gridConnection === 'stand_alone'}
            hint={job.nmiMasked ? 'Only people who can edit jobs see the full NMI.' : values.gridConnection === 'stand_alone' ? '10 or 11 characters, from the electricity bill.' : '10 or 11 characters, from the electricity bill. Needed before the job can be assigned.'}
          >
            {job.nmiMasked ? <TextInput id="d-nmi" value={job.nmi ?? ''} disabled /> : <TextInput id="d-nmi" value={values.nmi} maxLength={11} autoComplete="off" onChange={(e) => set('nmi', e.target.value.toUpperCase())} />}
          </Field>
          <Field label="Meter number" htmlFor="d-meter" error={err('meterNumber')} optional>
            <TextInput id="d-meter" value={values.meterNumber} maxLength={20} onChange={(e) => set('meterNumber', e.target.value)} />
          </Field>
          <Field label="Grid application reference" htmlFor="d-gridref" error={err('gridApplicationRef')} optional>
            <TextInput id="d-gridref" value={values.gridApplicationRef} maxLength={40} onChange={(e) => set('gridApplicationRef', e.target.value)} />
          </Field>
          <RadioGroup name="d-meterbox" label="Is the meter box separate from the main switchboard?" variant="inline" value={values.meterBoxSeparate || null} onValueChange={(v) => set('meterBoxSeparate', v as 'true' | 'false')} options={YES_NO} error={err('meterBoxSeparate')} />
          <Field label="Switchboards to photograph" htmlFor="d-boards" error={err('requiredBoardCount')}>
            <NumberInput id="d-boards" integer min={1} max={10} value={values.requiredBoardCount} onChange={(v) => set('requiredBoardCount', v)} />
          </Field>
        </div>
      </Panel>
      <Panel title="Property and system">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="System" htmlFor="d-class" error={err('classification')}>
            <Select id="d-class" value={values.classification} placeholder="Choose" options={select(CLASSIFICATION_LABELS)} onChange={(e) => set('classification', e.target.value)} />
          </Field>
          <Field label="Building" htmlFor="d-building" error={err('buildingStatus')}>
            <Select id="d-building" value={values.buildingStatus} placeholder="Choose" options={select(BUILDING_STATUS_LABELS)} onChange={(e) => set('buildingStatus', e.target.value)} />
          </Field>
          {values.classification && values.classification !== 'new' ? (
            <>
              <Field label="Existing system" htmlFor="d-prev-desc" error={err('previousSystem.description')} hint="What is already installed, e.g. 3 kW system with 12 panels.">
                <TextInput id="d-prev-desc" value={values.previousDescription} maxLength={200} onChange={(e) => set('previousDescription', e.target.value)} />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Year installed" htmlFor="d-prev-year" error={err('previousSystem.installedYear')} optional>
                  <NumberInput id="d-prev-year" integer value={values.previousYear} onChange={(v) => set('previousYear', v)} />
                </Field>
                <Field label="Capacity" htmlFor="d-prev-kw" error={err('previousSystem.capacityKw')} optional>
                  <NumberInput id="d-prev-kw" unit="kW" value={values.previousCapacity} onChange={(v) => set('previousCapacity', v)} />
                </Field>
              </div>
            </>
          ) : null}
          <Field label="Property use" htmlFor="d-use" error={err('propertyUse')}>
            <Select id="d-use" value={values.propertyUse} placeholder="Choose" options={select(PROPERTY_USE_LABELS)} onChange={(e) => set('propertyUse', e.target.value)} />
          </Field>
          <Field label="Storeys" htmlFor="d-storeys" error={err('storeys')}>
            <NumberInput id="d-storeys" integer min={1} max={60} value={values.storeys} onChange={(v) => set('storeys', v)} />
          </Field>
          <Field label="Mounting" htmlFor="d-mounting" error={err('mounting')}>
            <Select id="d-mounting" value={values.mounting} placeholder="Choose" options={select(MOUNTING_LABELS)} onChange={(e) => set('mounting', e.target.value)} />
          </Field>
          <RadioGroup
            name="d-multiple"
            label="Is there more than one system at this address?"
            variant="inline"
            value={values.multipleSystemsAtAddress || null}
            onValueChange={(v) => set('multipleSystemsAtAddress', v as 'true' | 'false')}
            options={YES_NO}
            error={err('multipleSystemsAtAddress')}
          />
        </div>
      </Panel>
      <Panel title="Certificate claim">
        <div className="grid gap-4 md:grid-cols-2">
          <Field
            label="Deeming period"
            htmlFor="d-deeming"
            error={err('deemingPeriodYears') ?? err('deemingPeriodMode')}
            hint={rules.data && !rules.data.available ? (rules.data.message ?? 'No rule version applies yet, so periods can’t be offered.') : 'Periods offered by the rule version in force on the installation date.'}
          >
            <Select id="d-deeming" value={values.deeming} placeholder={deemingOptions.length ? 'Choose' : 'Not available yet'} disabled={!deemingOptions.length} options={deemingOptions} onChange={(e) => set('deeming', e.target.value)} />
          </Field>
          {classOptions.length ? (
            <Field label="PV system class" htmlFor="d-system-class" error={err('pvSystemClass')} hint="Classes eligible under the rule version in force on the installation date.">
              <Select id="d-system-class" value={values.pvSystemClass} placeholder="Choose" options={classOptions} onChange={(e) => set('pvSystemClass', e.target.value)} />
            </Field>
          ) : null}
          <RadioGroup
            name="d-failed"
            label="Has an earlier certificate claim for this system failed?"
            variant="inline"
            value={values.previousFailedClaim || null}
            onValueChange={(v) => set('previousFailedClaim', v as 'true' | 'false')}
            options={YES_NO}
            error={err('previousFailedClaim')}
          />
          {values.previousFailedClaim === 'true' ? (
            <Field label="What happened?" htmlFor="d-failed-notes" error={err('previousFailedClaimNotes')}>
              <Textarea id="d-failed-notes" value={values.previousFailedClaimNotes} maxLength={1000} rows={2} onChange={(e) => set('previousFailedClaimNotes', e.target.value)} />
            </Field>
          ) : null}
          <Checkbox label="A certificate of electrical safety is required" checked={values.coesRequired} onChange={(e) => set('coesRequired', e.target.checked)} />
        </div>
      </Panel>
      <Panel title="Notes">
        <Field label="Notes for the team" htmlFor="d-notes" optional error={err('notes')}>
          <Textarea id="d-notes" value={values.notes} maxLength={2000} showCount rows={3} onChange={(e) => set('notes', e.target.value)} />
        </Field>
      </Panel>
      <StepFooter onSave={(next) => void save(next)} pending={update.isPending} />
      {guard.dialog}
    </form>
  );
}
