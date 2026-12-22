/**
 * S12 Task definition (`/tasks/:templateId/definitions/:definitionId`, `/tasks/:templateId/definitions/new`;
 * `:templateId` is a checklist template version id). Editable only while the version is a draft.
 */
import { useMemo, useState } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router';
import { ArrowLeft, ArrowRight, Info, Lock, Plus, ScanLine, Shield, Smartphone, Trash2 } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  Checkbox,
  ErrorState,
  Field,
  FormErrorSummary,
  Item,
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
  Progress,
  RadioGroup,
  Select,
  SkeletonText,
  Switch,
  TextInput,
  Textarea,
  UnsavedChangesDialog,
  useToast,
} from '@solara/ui';
import {
  useCreateDraft,
  useRemoveDefinition,
  useSaveDefinition,
  useTaskDefinition,
  useTemplateVersion,
  type TaskDefinitionDetail,
  type TaskDefinitionInput,
  type TemplateVersionDetail,
} from '../api';
import { errorMessage, ReadinessReferences, VersionStatusPill } from '../components';
import {
  APPLICABILITY_OPTIONS,
  CATEGORY_OPTIONS,
  CATEGORY_RULES,
  CHECK_LABELS,
  CHECK_OPTIONS,
  CORRECTION_POLICY_OPTIONS,
  EVIDENCE_LABELS,
  EVIDENCE_OPTIONS,
  JOB_TYPE_OPTIONS,
  LOCATION_EVIDENCE,
  QUANTITY_RULE_OPTIONS,
  REQUIRED_BEFORE_OPTIONS,
  ROLE_OPTIONS,
  STAGE_LABELS,
  STAGE_OPTIONS,
  TEMPLATE_MANAGE,
  exampleCount,
  exampleUnit,
} from '../vocabulary';

const CODE_RE = /^[A-Z]{2,4}-\d{2}$/;
const CONDITION_RE = /^[a-z][a-z0-9_]{1,59}$/;

interface FormState {
  code: string;
  label: string;
  instructions: string;
  displayOrder: number | null;
  jobTypes: string;
  stage: string;
  eligibleRoles: string[];
  requiresAccreditation: boolean;
  evidenceType: string;
  quantityRule: string;
  quantityCategory: string;
  minCount: number | null;
  applicability: string;
  conditionKey: string;
  notRequiredReason: string;
  requiredBefore: string;
  locationRequired: boolean;
  radiusMetres: number | null;
  maxAccuracyMetres: number | null;
  correctionPolicy: string;
  checks: Array<{ code: string; required: boolean }>;
  dependencies: Array<{ dependsOnId: string; required: boolean }>;
}

type Errors = Record<string, string>;

function fromDefinition(d: TaskDefinitionDetail): FormState {
  return {
    code: d.code,
    label: d.label,
    instructions: d.instructions,
    displayOrder: d.displayOrder,
    jobTypes: [...d.jobTypes].sort().join(','),
    stage: d.stage,
    eligibleRoles: d.eligibleRoles,
    requiresAccreditation: d.requiresAccreditation,
    evidenceType: d.evidenceType,
    quantityRule: d.quantityRule,
    quantityCategory: d.quantityCategory ?? '',
    minCount: d.minCount,
    applicability: d.applicability,
    conditionKey: d.conditionKey ?? '',
    notRequiredReason: d.notRequiredReason ?? '',
    requiredBefore: d.requiredBefore,
    locationRequired: d.locationPolicy.required,
    radiusMetres: d.locationPolicy.radiusMetres,
    maxAccuracyMetres: d.locationPolicy.maxAccuracyMetres,
    correctionPolicy: d.correctionPolicy,
    checks: d.checks.map((c) => ({ code: c.code, required: c.required })),
    dependencies: d.dependencies.map((x) => ({ dependsOnId: x.dependsOnId, required: x.required })),
  };
}

function blank(version: TemplateVersionDetail): FormState {
  return {
    code: '',
    label: '',
    instructions: '',
    displayOrder: version.definitions.length + 1,
    jobTypes: version.jobType,
    stage: '',
    eligibleRoles: [],
    requiresAccreditation: false,
    evidenceType: '',
    quantityRule: '',
    quantityCategory: '',
    minCount: 1,
    applicability: 'required',
    conditionKey: '',
    notRequiredReason: '',
    requiredBefore: '',
    locationRequired: false,
    radiusMetres: null,
    maxAccuracyMetres: null,
    correctionPolicy: '',
    checks: [],
    dependencies: [],
  };
}

function validate(f: FormState, templateJobType: string): Errors {
  const e: Errors = {};
  if (!f.label.trim()) e.label = 'Enter a task name.';
  else if (f.label.length > 60) e.label = 'Use 60 characters or fewer.';
  if (!CODE_RE.test(f.code)) e.code = 'Use 2–4 capital letters, a hyphen and two digits, for example BAT-03.';
  if (!f.jobTypes.split(',').includes(templateJobType)) e.jobTypes = `This template is for ${templateJobType === 'PVB' ? 'PV + battery' : 'PV'} jobs.`;
  if (!f.stage) e.stage = 'Choose a stage.';
  else if (f.stage === 'storage' && f.jobTypes !== 'PVB') e.stage = 'Storage tasks apply to PV + battery jobs only.';
  if (!f.eligibleRoles.length) e.eligibleRoles = 'Choose at least one role.';
  if (!f.evidenceType) e.evidenceType = 'Choose the evidence.';
  if (!f.quantityRule) e.quantityRule = 'Choose a quantity rule.';
  if (f.quantityRule === 'fixed' && (f.minCount === null || Number.isNaN(f.minCount) || f.minCount < (f.applicability === 'conditional' ? 0 : 1) || f.minCount > 50)) {
    e.minCount = 'Enter a whole number from 1 to 50.';
  }
  if (CATEGORY_RULES.has(f.quantityRule) && !f.quantityCategory) e.quantityCategory = 'Choose what this rule counts.';
  if (!f.requiredBefore) e.requiredBefore = 'Choose when this task is required.';
  if (!f.instructions.trim()) e.instructions = 'Enter the on-screen instruction.';
  else if (f.instructions.length > 280) e.instructions = 'Use 280 characters or fewer.';
  if (!f.correctionPolicy) e.correctionPolicy = 'Choose a correction policy.';
  if (f.displayOrder !== null && (Number.isNaN(f.displayOrder) || f.displayOrder < 1)) e.displayOrder = 'Enter a whole number of 1 or more.';
  if (f.applicability === 'conditional') {
    if (!CONDITION_RE.test(f.conditionKey)) e.conditionKey = 'Use lower-case letters, digits and underscores, for example meter_box_separate.';
    if (!f.notRequiredReason.trim()) e.notRequiredReason = 'Enter the reason shown when the task is not required.';
  }
  if (f.locationRequired) {
    // Blank keeps the platform setting.
    if (f.radiusMetres !== null && (Number.isNaN(f.radiusMetres) || f.radiusMetres < 10 || f.radiusMetres > 1000)) e['locationPolicy.radiusMetres'] = 'Enter 10 to 1,000 metres.';
    if (f.maxAccuracyMetres !== null && (Number.isNaN(f.maxAccuracyMetres) || f.maxAccuracyMetres < 1 || f.maxAccuracyMetres > 200)) e['locationPolicy.maxAccuracyMetres'] = 'Enter 1 to 200 metres.';
    else if (f.maxAccuracyMetres !== null && f.radiusMetres && f.maxAccuracyMetres > f.radiusMetres) e['locationPolicy.maxAccuracyMetres'] = "Accuracy limit can't exceed the site radius.";
  }
  return e;
}

function toInput(f: FormState, codeLocked: boolean): TaskDefinitionInput {
  return {
    ...(codeLocked ? {} : { code: f.code }),
    label: f.label.trim(),
    instructions: f.instructions.trim(),
    displayOrder: f.displayOrder ?? undefined,
    stage: f.stage,
    jobTypes: f.jobTypes.split(','),
    applicability: f.applicability,
    conditionKey: f.applicability === 'conditional' ? f.conditionKey : null,
    notRequiredReason: f.applicability === 'conditional' ? f.notRequiredReason.trim() : null,
    evidenceType: f.evidenceType,
    eligibleRoles: f.eligibleRoles,
    requiresAccreditation: f.requiresAccreditation,
    quantityRule: f.quantityRule,
    quantityCategory: CATEGORY_RULES.has(f.quantityRule) ? f.quantityCategory || null : null,
    minCount: f.minCount ?? 1,
    requiredBefore: f.requiredBefore,
    locationPolicy: f.locationRequired
      ? { required: true, radiusMetres: f.radiusMetres ?? undefined, maxAccuracyMetres: f.maxAccuracyMetres ?? undefined }
      : { required: false },
    correctionPolicy: f.correctionPolicy,
    checks: f.checks,
    dependencies: f.dependencies,
  };
}

export default function TaskDefinitionPage() {
  const { templateId = '', definitionId } = useParams();
  const isNew = !definitionId || definitionId === 'new';
  const version = useTemplateVersion(templateId);
  const definition = useTaskDefinition(templateId, isNew ? null : definitionId!);

  if (version.isLoading || (!isNew && definition.isLoading)) {
    return (
      <Page>
        <PageHeading title="Task definition" />
        <Panel>
          <SkeletonText lines={8} />
        </Panel>
      </Page>
    );
  }
  const notFound = (isApiError(version.error) && version.error.status === 404) || (isApiError(definition.error) && definition.error.status === 404);
  if (notFound) {
    return (
      <Page>
        <NotFoundState backTo="/tasks" backLabel="Back to task library" />
      </Page>
    );
  }
  if (version.isError || definition.isError || !version.data || (!isNew && !definition.data)) {
    return (
      <Page>
        <PageHeading title="Task definition" />
        <ErrorState error={version.error ?? definition.error} thing="this task" onRetry={() => (version.isError ? version.refetch() : definition.refetch())} />
      </Page>
    );
  }
  return <DefinitionEditor key={`${templateId}-${definition.data?.id ?? 'new'}-${definition.data?.rowVersion ?? 0}`} version={version.data} definition={definition.data ?? null} />;
}

function DefinitionEditor({ version, definition }: { version: TemplateVersionDetail; definition: TaskDefinitionDetail | null }) {
  const navigate = useNavigate();
  const toast = useToast();
  const canManage = useCan(TEMPLATE_MANAGE);
  const editable = version.status === 'draft' && canManage;
  const initial = useMemo(() => (definition ? fromDefinition(definition) : blank(version)), [definition, version]);
  const [form, setForm] = useState<FormState>(initial);
  const [submitCount, setSubmitCount] = useState(0);
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [saveError, setSaveError] = useState<unknown>(null);
  const [showPhone, setShowPhone] = useState(false);
  const [addingDependency, setAddingDependency] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const save = useSaveDefinition(version.id);
  const remove = useRemoveDefinition(version.id);
  const createDraft = useCreateDraft();
  const codeLocked = definition?.codeLocked ?? false;
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => editable && dirty && !save.isPending && currentLocation.pathname !== nextLocation.pathname);

  const localErrors = submitCount ? validate(form, version.jobType) : {};
  const errors: Errors = { ...serverErrors, ...localErrors };
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setServerErrors((s) => {
      const { [key as string]: _removed, ...rest } = s;
      return rest;
    });
  };

  const defaults = definition?.locationDefaults;

  const submit = async () => {
    setSubmitCount((n) => n + 1);
    const problems = validate(form, version.jobType);
    if (Object.keys(problems).length) return;
    setSaveError(null);
    try {
      const saved = await save.mutateAsync({ definitionId: definition?.id ?? null, rowVersion: definition?.rowVersion, body: toInput(form, codeLocked) });
      toast.success(`${saved.code} saved.`);
      navigate(`/tasks/${version.id}/preview`, { state: { fromDefinitionId: saved.id } });
    } catch (e) {
      if (isApiError(e) && e.fieldErrors) {
        setServerErrors(Object.fromEntries(Object.entries(e.fieldErrors).map(([k, v]) => [k, v[0]])));
      }
      setSaveError(e);
    }
  };

  const startDraft = async () => {
    try {
      const draft = await createDraft.mutateAsync({ templateId: version.templateId, fromVersionId: version.id });
      const copy = definition ? draft.definitions.find((d) => d.code === definition.code) : undefined;
      navigate(copy ? `/tasks/${draft.id}/definitions/${copy.id}` : `/tasks/${draft.id}/preview`);
    } catch (e) {
      const existing = isApiError(e) && e.code === 'DRAFT_EXISTS' ? (e.details as { versionId?: string } | undefined)?.versionId : undefined;
      if (existing) navigate(`/checklist-templates/${version.templateId}?version=${existing}`);
      else toast.error(errorMessage(e));
    }
  };

  // Example panel (illustration only, computed from the definition and the version's preview sample).
  const n = exampleCount(form.quantityRule || 'fixed', form.quantityCategory || null, form.minCount ?? 1, version.previewDefaults);
  const unit = exampleUnit(form.quantityRule || 'fixed', form.quantityCategory || null, form.evidenceType, n);
  const captured = Math.max(n - 1, 0);
  const otherDefinitions = version.definitions.filter((d) => d.id !== definition?.id);
  const locationBearing = LOCATION_EVIDENCE.has(form.evidenceType);
  const conflict = isApiError(saveError) && saveError.code === 'STALE_VERSION';
  const readiness = definition?.readiness ?? version.readiness.filter((r) => ['location_tolerances', 'battery_evidence', 'checklist_version'].includes(r.kind));

  return (
    <Page>
      <PageHeading
        title="Task definition"
        description={`${version.templateName} / ${version.statusLabel} v${version.versionNo} / Shared across all companies`}
        meta={<VersionStatusPill status={version.status} />}
        back={{ to: '/tasks', label: 'Back to task library' }}
      />

      {!editable && version.status !== 'draft' ? (
        <Alert
          tone="n"
          icon={Lock}
          title={`${version.statusLabel} v${version.versionNo} is locked`}
          actions={
            canManage && (version.status === 'published' || version.status === 'scheduled') ? (
              <Button variant="primary" icon={Plus} pending={createDraft.isPending} onClick={startDraft}>
                Start a new draft
              </Button>
            ) : null
          }
        >
          Start a new draft to change this task.
        </Alert>
      ) : null}
      {conflict ? (
        <Alert tone="y" title="This task was changed by someone else">
          Reload the page to see the latest version, then make your changes again.
        </Alert>
      ) : null}
      {submitCount > 0 && Object.keys(errors).length ? <FormErrorSummary errors={Object.entries(errors).map(([name, message]) => ({ name, message }))} submitCount={submitCount} /> : null}
      {saveError && !conflict && !(isApiError(saveError) && saveError.fieldErrors) ? (
        <Alert tone="r" title="Task not saved">
          {errorMessage(saveError)}
        </Alert>
      ) : null}

      <div className="grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr)', gap: 21, alignItems: 'start' }}>
        <Panel title="Capture rules">
          <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
            <div className="grid form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 16 }}>
              <Field label="Task name" name="label" required error={errors.label}>
                <TextInput value={form.label} maxLength={60} onChange={(e) => set('label', e.target.value)} />
              </Field>
              <Field label="Task code" name="code" required error={errors.code} hint={codeLocked ? "Codes can't change after publication." : undefined}>
                <TextInput value={form.code} disabled={codeLocked} maxLength={7} onChange={(e) => set('code', e.target.value.toUpperCase())} />
              </Field>
              <Field label="Job type" name="jobTypes" required error={errors.jobTypes}>
                <Select value={form.jobTypes} onChange={(e) => set('jobTypes', e.target.value)} options={JOB_TYPE_OPTIONS} />
              </Field>
              <Field label="Stage" name="stage" required error={errors.stage}>
                <Select value={form.stage} onChange={(e) => set('stage', e.target.value)} options={STAGE_OPTIONS} placeholder="Choose a stage" />
              </Field>
              <Field label="Evidence" name="evidenceType" required error={errors.evidenceType}>
                <Select
                  value={form.evidenceType}
                  onChange={(e) => {
                    set('evidenceType', e.target.value);
                    if (!LOCATION_EVIDENCE.has(e.target.value)) set('locationRequired', false);
                  }}
                  options={EVIDENCE_OPTIONS}
                  placeholder="Choose the evidence"
                />
              </Field>
              <Field label="Required before" name="requiredBefore" required error={errors.requiredBefore}>
                <Select value={form.requiredBefore} onChange={(e) => set('requiredBefore', e.target.value)} options={REQUIRED_BEFORE_OPTIONS} placeholder="Choose a step" />
              </Field>
              <Field label="Quantity rule" name="quantityRule" required error={errors.quantityRule}>
                <Select value={form.quantityRule} onChange={(e) => set('quantityRule', e.target.value)} options={QUANTITY_RULE_OPTIONS} placeholder="Choose a rule" />
              </Field>
              {form.quantityRule === 'fixed' ? (
                <Field label="Minimum count" name="minCount" required error={errors.minCount}>
                  <NumberInput integer value={form.minCount} onChange={(v) => set('minCount', v)} />
                </Field>
              ) : CATEGORY_RULES.has(form.quantityRule) ? (
                <Field label="Counts" name="quantityCategory" required error={errors.quantityCategory}>
                  <Select value={form.quantityCategory} onChange={(e) => set('quantityCategory', e.target.value)} options={CATEGORY_OPTIONS} placeholder="Choose equipment" />
                </Field>
              ) : (
                <Field label="Minimum count" name="minCount" optional error={errors.minCount} hint="Floor applied to the counted quantity.">
                  <NumberInput integer value={form.minCount} onChange={(v) => set('minCount', v)} />
                </Field>
              )}
              <Field label="Applicability" name="applicability">
                <Select value={form.applicability} onChange={(e) => set('applicability', e.target.value)} options={APPLICABILITY_OPTIONS} />
              </Field>
              <Field label="Display order" name="displayOrder" error={errors.displayOrder} hint="Other tasks move to make room.">
                <NumberInput integer value={form.displayOrder} onChange={(v) => set('displayOrder', v)} />
              </Field>
              {form.applicability === 'conditional' ? (
                <>
                  <Field label="Condition" name="conditionKey" required error={errors.conditionKey} hint="The job fact that makes this task required.">
                    <TextInput value={form.conditionKey} onChange={(e) => set('conditionKey', e.target.value.trim())} />
                  </Field>
                  <Field label="Reason when not required" name="notRequiredReason" required error={errors.notRequiredReason}>
                    <TextInput value={form.notRequiredReason} maxLength={200} onChange={(e) => set('notRequiredReason', e.target.value)} />
                  </Field>
                </>
              ) : null}
            </div>

            <Field label="Allowed role" name="eligibleRoles" required error={errors.eligibleRoles}>
              <div role="group" className="grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                {ROLE_OPTIONS.map((r) => (
                  <Checkbox
                    key={r.value}
                    label={r.label}
                    checked={form.eligibleRoles.includes(r.value)}
                    onChange={(e) => set('eligibleRoles', e.target.checked ? [...form.eligibleRoles, r.value] : form.eligibleRoles.filter((x) => x !== r.value))}
                  />
                ))}
              </div>
            </Field>
            <Checkbox
              label="Requires an authorised person"
              description="Assignment checks the person's recorded accreditation."
              checked={form.requiresAccreditation}
              onChange={(e) => set('requiresAccreditation', e.target.checked)}
            />

            {locationBearing ? (
              <div className="stack-sm">
                <Switch
                  label="Check location at capture"
                  description="Camera-only capture with a GPS fix inside the site radius."
                  checked={form.locationRequired}
                  onChange={(e) => set('locationRequired', e.target.checked)}
                />
                {form.locationRequired ? (
                  <div className="grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 16 }}>
                    <Field
                      label="Site radius"
                      name="locationPolicy.radiusMetres"
                      optional
                      error={errors['locationPolicy.radiusMetres']}
                      hint={defaults ? `Blank uses the platform setting (${defaults.radiusMetres} metres).` : 'Blank uses the platform setting.'}
                    >
                      <NumberInput integer unit="metres" value={form.radiusMetres} onChange={(v) => set('radiusMetres', v)} />
                    </Field>
                    <Field
                      label="GPS accuracy limit"
                      name="locationPolicy.maxAccuracyMetres"
                      optional
                      error={errors['locationPolicy.maxAccuracyMetres']}
                      hint={defaults ? `Blank uses the platform setting (${defaults.maxAccuracyMetres} metres).` : 'Blank uses the platform setting.'}
                    >
                      <NumberInput integer unit="metres" value={form.maxAccuracyMetres} onChange={(v) => set('maxAccuracyMetres', v)} />
                    </Field>
                  </div>
                ) : null}
              </div>
            ) : null}

            <Field label="On-screen instruction" name="instructions" required error={errors.instructions}>
              <Textarea value={form.instructions} maxLength={280} showCount rows={3} onChange={(e) => set('instructions', e.target.value)} />
            </Field>
            <Field label="Correction policy" name="correctionPolicy" required error={errors.correctionPolicy}>
              <Select value={form.correctionPolicy} onChange={(e) => set('correctionPolicy', e.target.value)} options={CORRECTION_POLICY_OPTIONS} placeholder="Choose a policy" />
            </Field>
          </fieldset>
          <div className="between" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 21, gap: 8 }}>
            <Button icon={ArrowLeft} onClick={() => navigate('/tasks')}>
              Cancel
            </Button>
            <div style={{ display: 'flex', gap: 8 }}>
              {editable && definition ? (
                <Button variant="danger" icon={Trash2} onClick={() => setConfirmRemove(true)}>
                  Remove task
                </Button>
              ) : null}
              {editable ? (
                <Button variant="primary" iconAfter={ArrowRight} pending={save.isPending} onClick={submit}>
                  Preview task
                </Button>
              ) : (
                <Button variant="primary" iconAfter={ArrowRight} onClick={() => navigate(`/tasks/${version.id}/preview`)}>
                  Preview checklist
                </Button>
              )}
            </div>
          </div>
        </Panel>

        <div className="stack">
          <Panel dark eyebrow={`Example • ${n} ${unit}`}>
            <KeyValueList>
              <KeyValue label="Captured" value={`${captured} of ${n}`} />
              <KeyValue label="Missing" value={String(n - captured)} />
              <KeyValue label="Stage" value={STAGE_LABELS[form.stage] ?? '—'} />
            </KeyValueList>
            <Progress value={captured} max={n} label="Example capture progress" valueText={`${captured} of ${n} captured`} />
            <Button variant="sun" icon={Smartphone} onClick={() => setShowPhone(true)} style={{ marginTop: 12 }}>
              View mobile task
            </Button>
          </Panel>

          <Panel
            title="Dependencies"
            actions={
              editable ? (
                <Button variant="link" icon={Plus} onClick={() => setAddingDependency(true)}>
                  Add dependency
                </Button>
              ) : null
            }
          >
            <div className="stack-sm">
              {form.dependencies.map((dep) => {
                const target = version.definitions.find((d) => d.id === dep.dependsOnId);
                return (
                  <Item
                    key={dep.dependsOnId}
                    leading={<Mark icon={ScanLine} tone="g" />}
                    title={target?.label ?? 'Task'}
                    description={target?.code}
                    to={target ? `/tasks/${version.id}/definitions/${target.id}` : undefined}
                    trailing={
                      <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <Pill tone={dep.required ? 'g' : 'n'}>{dep.required ? 'Required' : 'Optional'}</Pill>
                        {editable ? (
                          <Button variant="link" onClick={(e) => { e.preventDefault(); set('dependencies', form.dependencies.filter((x) => x.dependsOnId !== dep.dependsOnId)); }}>
                            Remove
                          </Button>
                        ) : null}
                      </span>
                    }
                  />
                );
              })}
              {form.checks.map((check) => (
                <Item
                  key={check.code}
                  leading={<Mark icon={Shield} tone="g" />}
                  title="Serial check"
                  description={CHECK_LABELS[check.code] ?? check.code}
                  trailing={
                    <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <Pill tone={check.required ? 'g' : 'n'}>{check.required ? 'Required' : 'Optional'}</Pill>
                      {editable ? (
                        <Button variant="link" onClick={() => set('checks', form.checks.filter((x) => x.code !== check.code))}>
                          Remove
                        </Button>
                      ) : null}
                    </span>
                  }
                />
              ))}
              {!form.dependencies.length && !form.checks.length ? <small className="muted">No dependencies.</small> : null}
              {errors.dependencies ? (
                <Alert tone="r" title={errors.dependencies} />
              ) : null}
            </div>
          </Panel>

          <Panel title="Release readiness">
            <ReadinessReferences items={readiness} emptyText="No readiness approval is linked to this task's checklist yet." />
          </Panel>

          <Alert tone="b" icon={Info} title="Version control">
            Publication affects new jobs only. Existing evidence stays on its original checklist.
          </Alert>
        </div>
      </div>

      <Modal open={showPhone} onClose={() => setShowPhone(false)} title="Mobile preview" size="sm">
        <MobileTaskPreview form={form} n={n} captured={captured} unit={unit} />
      </Modal>

      {addingDependency ? (
        <AddDependencyDialog
          options={otherDefinitions.filter((d) => !form.dependencies.some((x) => x.dependsOnId === d.id)).map((d) => ({ value: d.id, label: `${d.code} • ${d.label}` }))}
          checkOptions={CHECK_OPTIONS.filter((c) => !form.checks.some((x) => x.code === c.value))}
          onClose={() => setAddingDependency(false)}
          onAdd={(dep) => {
            if (dep.type === 'task') set('dependencies', [...form.dependencies, { dependsOnId: dep.value, required: dep.required }]);
            else set('checks', [...form.checks, { code: dep.value, required: dep.required }]);
            setAddingDependency(false);
          }}
        />
      ) : null}

      <Modal
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        busy={remove.isPending}
        role="alertdialog"
        title={`Remove ${definition?.code ?? 'task'} from this draft?`}
        footer={
          <>
            <Button onClick={() => setConfirmRemove(false)}>Keep task</Button>
            <Button
              variant="danger-solid"
              icon={Trash2}
              pending={remove.isPending}
              onClick={async () => {
                try {
                  await remove.mutateAsync(definition!.id);
                  toast.success(`${definition!.code} removed from v${version.versionNo}.`);
                  navigate(`/tasks/${version.id}/preview`);
                } catch (e) {
                  setConfirmRemove(false);
                  toast.error(errorMessage(e));
                }
              }}
            >
              Remove task
            </Button>
          </>
        }
      >
        <p>The task is removed from this draft only. Published versions keep it.</p>
      </Modal>

      <UnsavedChangesDialog open={blocker.state === 'blocked'} onCancel={() => blocker.reset?.()} onDiscard={() => blocker.proceed?.()} />
    </Page>
  );
}

/** Field-app task card (as on M10) rendered from the definition: illustration only. */
function MobileTaskPreview({ form, n, captured, unit }: { form: FormState; n: number; captured: number; unit: string }) {
  const slotNoun = unit.replace(/s$/, '');
  const slots = Array.from({ length: Math.min(n, 12) }, (_, i) => i);
  return (
    <div style={{ width: 390, maxWidth: '100%', margin: '0 auto', border: '8px solid var(--ink, #10231f)', borderRadius: 32, padding: 16 }} aria-label="Phone preview">
      <div className="stack-sm">
        <b>{form.label || 'Task name'}</b>
        <small className="muted">{EVIDENCE_LABELS[form.evidenceType] ?? 'Evidence'}</small>
        <Pill tone={captured === n ? 'g' : 'y'}>{`${captured} of ${n} synced`}</Pill>
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }} className="stack-sm">
          {slots.map((i) => {
            const missing = i >= captured;
            return (
              <li key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{`${slotNoun.charAt(0).toUpperCase()}${slotNoun.slice(1)} ${String(i + 1).padStart(2, '0')}`}</span>
                <Pill tone={missing ? 'r' : 'g'}>{missing ? 'Missing' : 'Captured'}</Pill>
              </li>
            );
          })}
          {n > slots.length ? <li className="muted">{`+${n - slots.length} more`}</li> : null}
        </ul>
        <p style={{ margin: 0 }}>{form.instructions || 'On-screen instruction.'}</p>
      </div>
    </div>
  );
}

function AddDependencyDialog({
  options,
  checkOptions,
  onClose,
  onAdd,
}: {
  options: Array<{ value: string; label: string }>;
  checkOptions: Array<{ value: string; label: string }>;
  onClose: () => void;
  onAdd: (dep: { type: 'task' | 'check'; value: string; required: boolean }) => void;
}) {
  const [type, setType] = useState<'task' | 'check'>('task');
  const [value, setValue] = useState('');
  const [required, setRequired] = useState(true);
  const [touched, setTouched] = useState(false);
  const list = type === 'task' ? options : checkOptions;
  return (
    <Modal
      open
      onClose={onClose}
      title="Add dependency"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            icon={Plus}
            onClick={() => {
              setTouched(true);
              if (value) onAdd({ type, value, required });
            }}
          >
            Add dependency
          </Button>
        </>
      }
    >
      <div className="stack">
        <RadioGroup
          name="dependencyType"
          label="Type"
          variant="inline"
          value={type}
          onValueChange={(v) => {
            setType(v as 'task' | 'check');
            setValue('');
          }}
          options={[
            { value: 'task', label: 'Task' },
            { value: 'check', label: 'Check' },
          ]}
        />
        <Field label={type === 'task' ? 'Task' : 'Check'} name="dependency" required error={touched && !value ? `Choose a ${type}.` : undefined} hint={type === 'task' ? 'Tasks from this checklist version.' : undefined}>
          <Select value={value} onChange={(e) => setValue(e.target.value)} options={list} placeholder={list.length ? `Choose a ${type}` : 'Nothing left to add'} />
        </Field>
        <Switch label="Required" checked={required} onChange={(e) => setRequired(e.target.checked)} />
      </div>
    </Modal>
  );
}
