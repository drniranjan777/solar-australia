/** Modal "Calculator fixtures": reference results of a version, add/remove (draft) and Run tests. */
import { useEffect, useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import {
  Alert,
  Button,
  DateInput,
  ErrorState,
  Field,
  IconButton,
  Modal,
  Select,
  Table,
  TextInput,
  formatDateTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useFixtures, useRuleActions, type CreateFixtureBody, type StcFixtureItem, type StcReferenceSourceItem, type StcRuleVersionDetail } from './api';
import { TestStatusPill, errorMessage, fieldError, useErrorToast } from './components';
import { TECHNOLOGY_SHORT, fixtureInputsLabel, shortHash } from './model';

interface FixtureForm {
  name: string;
  installationDate: string;
  postcode: string;
  capacityKw: string;
  deemingYears: string;
  systemClass: string;
  usableKwh: string;
  configuration: string;
  expectedStcs: string;
  referenceCapturedOn: string;
  source: string;
}

const EMPTY: FixtureForm = {
  name: '',
  installationDate: '',
  postcode: '',
  capacityKw: '',
  deemingYears: '',
  systemClass: '',
  usableKwh: '',
  configuration: '',
  expectedStcs: '',
  referenceCapturedOn: '',
  source: '',
};

/** Fixture body for the version's technology; problems keyed by field. */
export function fixtureBody(form: FixtureForm, technology: 'pv' | 'battery'): { body: CreateFixtureBody | null; problems: Record<string, string> } {
  const problems: Record<string, string> = {};
  if (!form.name.trim()) problems.name = 'Enter a name.';
  if (!form.installationDate) problems['inputs.installationDate'] = 'Enter the installation date.';
  if (!/^\d+$/.test(form.expectedStcs.trim())) problems.expectedStcs = 'Enter the expected whole number of STCs from the reference.';
  const decimal = /^\d{1,7}(\.\d{1,6})?$/;
  if (technology === 'pv') {
    if (!/^\d{4}$/.test(form.postcode.trim())) problems['inputs.postcode'] = 'Enter a 4-digit postcode.';
    if (!decimal.test(form.capacityKw.trim())) problems['inputs.capacityKw'] = 'Enter the capacity in kW.';
    if (form.deemingYears.trim() && !/^\d+$/.test(form.deemingYears.trim())) problems['inputs.deemingYears'] = 'Enter whole years.';
  } else if (!decimal.test(form.usableKwh.trim())) {
    problems['inputs.usableKwh'] = 'Enter the usable capacity in kWh.';
  }
  if (Object.keys(problems).length) return { body: null, problems };
  const inputs: CreateFixtureBody['inputs'] =
    technology === 'pv'
      ? {
          installationDate: form.installationDate,
          postcode: form.postcode.trim(),
          capacityKw: form.capacityKw.trim(),
          ...(form.deemingYears.trim() ? { deemingYears: Number(form.deemingYears.trim()) } : {}),
          ...(form.systemClass.trim() ? { systemClass: form.systemClass.trim() } : {}),
        }
      : {
          installationDate: form.installationDate,
          usableKwh: form.usableKwh.trim(),
          ...(form.configuration.trim() ? { configuration: form.configuration.trim() } : {}),
        };
  return {
    body: {
      name: form.name.trim(),
      inputs,
      expectedStcs: Number(form.expectedStcs.trim()),
      ...(form.referenceCapturedOn ? { referenceCapturedOn: form.referenceCapturedOn } : {}),
      ...(form.source.trim() ? { source: form.source.trim() } : {}),
    },
    problems,
  };
}

export interface FixturesModalProps {
  open: boolean;
  onClose: () => void;
  version: StcRuleVersionDetail;
  sources: readonly StcReferenceSourceItem[];
  unsavedChanges: boolean;
}

export function FixturesModal({ open, onClose, version, unsavedChanges }: FixturesModalProps) {
  const toast = useToast();
  const showError = useErrorToast();
  const fixtures = useFixtures(version.id, open);
  const { addFixture, removeFixture, runTests } = useRuleActions();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<FixtureForm>(EMPTY);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const editable = version.actions.canEdit;
  const configurations = Array.isArray(version.validInputs.configurations) ? (version.validInputs.configurations as string[]) : [];
  const systemClasses = Array.isArray(version.validInputs.systemClasses) ? (version.validInputs.systemClasses as string[]) : [];

  useEffect(() => {
    if (!open) {
      setAdding(false);
      setProblems({});
    }
  }, [open]);

  const set = (key: keyof FixtureForm, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const problem = (key: string) => problems[key] ?? fieldError(addFixture.error, key);

  const onAdd = () => {
    const { body, problems: found } = fixtureBody(form, version.technology);
    setProblems(found);
    if (!body) return;
    addFixture.mutate(
      { id: version.id, body },
      {
        onSuccess: () => {
          toast.success('Fixture added');
          setForm({ ...EMPTY, installationDate: form.installationDate, referenceCapturedOn: form.referenceCapturedOn });
          setAdding(false);
        },
      },
    );
  };

  const onRun = () =>
    runTests.mutate(version.id, {
      onSuccess: (run) =>
        run.status === 'passed'
          ? toast.success(`All ${run.totalCount} fixtures matched`)
          : toast.warning(`${run.matchedCount} of ${run.totalCount} fixtures matched. ${run.mismatchCount} mismatched, ${run.errorCount} errors.`),
      onError: showError,
    });

  const columns: TableColumn<StcFixtureItem>[] = [
    { id: 'name', header: 'Name', cell: (f) => <strong>{f.name}</strong> },
    { id: 'inputs', header: 'Inputs', cell: (f) => fixtureInputsLabel(f.inputs) },
    { id: 'expected', header: 'Expected', align: 'right', cell: (f) => <span className="num">{f.expectedStcs}</span> },
    {
      id: 'result',
      header: 'Result',
      align: 'right',
      cell: (f) => (f.lastStatus === 'error' ? <span className="red">{f.lastError}</span> : <span className="num">{f.lastResult ?? '—'}</span>),
    },
    { id: 'status', header: 'Status', cell: (f) => <TestStatusPill status={f.lastStatus} /> },
  ];
  if (editable) {
    columns.push({
      id: 'remove',
      header: 'Remove',
      hideHeader: true,
      align: 'right',
      cell: (f) => (
        <IconButton
          icon={Trash2}
          size="sm"
          label={`Remove fixture ${f.name}`}
          disabled={removeFixture.isPending}
          onClick={() => removeFixture.mutate({ id: version.id, fixtureId: f.id }, { onSuccess: () => toast.success('Fixture removed'), onError: showError })}
        />
      ),
    });
  }

  const run = version.latestTestRun;
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Calculator fixtures"
      description={`${TECHNOLOGY_SHORT[version.technology]} v${version.versionNo}: reference results captured from the source. Every band and date row needs a matching fixture before publication.`}
      footer={
        adding ? (
          <>
            <Button type="button" onClick={() => setAdding(false)} disabled={addFixture.isPending}>
              Cancel
            </Button>
            <Button type="button" variant="primary" icon={Plus} onClick={onAdd} pending={addFixture.isPending}>
              Add fixture
            </Button>
          </>
        ) : (
          <>
            {editable ? (
              <Button type="button" variant="link" icon={Plus} onClick={() => setAdding(true)}>
                Add fixture
              </Button>
            ) : null}
            {version.actions.canRunTests ? (
              <Button type="button" variant="primary" icon={Play} onClick={onRun} pending={runTests.isPending} disabled={unsavedChanges || !fixtures.data?.items.length}>
                Run tests
              </Button>
            ) : null}
            <Button type="button" onClick={onClose}>
              Close
            </Button>
          </>
        )
      }
    >
      <div className="stack">
        {unsavedChanges ? <Alert tone="y">Save the draft first: tests run against the saved parameters.</Alert> : null}
        {run ? (
          <Alert tone={run.status === 'passed' ? (run.current ? 'g' : 'y') : 'r'} title={`Last run ${formatDateTime(run.startedAt)}${run.startedBy ? ` by ${run.startedBy.name}` : ''}`}>
            {run.matchedCount} of {run.totalCount} matched • parameters {shortHash(run.parametersHash)} • {run.engineVersion}
            {run.current ? '' : ' • parameters changed since this run'}
          </Alert>
        ) : null}
        {adding ? (
          <div className="form-grid">
            {addFixture.error && !Object.keys(problems).length && !fieldError(addFixture.error, 'name') ? <Alert tone="r" className="span-all">{errorMessage(addFixture.error)}</Alert> : null}
            <Field label="Name" required className="span-all" error={problem('name')}>
              <TextInput value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={160} placeholder="e.g. Upper bound of the first band" />
            </Field>
            <Field label="Installation date" required error={problem('inputs.installationDate')}>
              <DateInput value={form.installationDate || null} onChange={(v) => set('installationDate', v)} />
            </Field>
            {version.technology === 'pv' ? (
              <>
                <Field label="Postcode" required error={problem('inputs.postcode')}>
                  <TextInput value={form.postcode} onChange={(e) => set('postcode', e.target.value)} inputMode="numeric" maxLength={4} />
                </Field>
                <Field label="Capacity (kW)" required error={problem('inputs.capacityKw')}>
                  <TextInput value={form.capacityKw} onChange={(e) => set('capacityKw', e.target.value)} inputMode="decimal" />
                </Field>
                <Field label="Deeming years" optional hint="Empty uses the full period." error={problem('inputs.deemingYears')}>
                  <TextInput value={form.deemingYears} onChange={(e) => set('deemingYears', e.target.value)} inputMode="numeric" />
                </Field>
                {systemClasses.length ? (
                  <Field label="System class" optional>
                    <Select value={form.systemClass} onChange={(e) => set('systemClass', e.target.value)} placeholder="Choose a class" options={systemClasses.map((c) => ({ value: c, label: c.replace(/_/g, ' ') }))} />
                  </Field>
                ) : null}
              </>
            ) : (
              <>
                <Field label="Usable capacity (kWh)" required error={problem('inputs.usableKwh')}>
                  <TextInput value={form.usableKwh} onChange={(e) => set('usableKwh', e.target.value)} inputMode="decimal" />
                </Field>
                {configurations.length ? (
                  <Field label="Configuration" optional>
                    <Select value={form.configuration} onChange={(e) => set('configuration', e.target.value)} placeholder="Choose a configuration" options={configurations.map((c) => ({ value: c, label: c.replace(/_/g, ' ') }))} />
                  </Field>
                ) : null}
              </>
            )}
            <Field label="Expected STCs" required hint="The reference calculator's result." error={problem('expectedStcs')}>
              <TextInput value={form.expectedStcs} onChange={(e) => set('expectedStcs', e.target.value)} inputMode="numeric" />
            </Field>
            <Field label="Reference captured on" optional>
              <DateInput value={form.referenceCapturedOn || null} onChange={(v) => set('referenceCapturedOn', v)} />
            </Field>
            <Field label="Evidence note" optional className="span-all">
              <TextInput value={form.source} onChange={(e) => set('source', e.target.value)} maxLength={500} />
            </Field>
          </div>
        ) : fixtures.isError ? (
          <ErrorState error={fixtures.error} thing="fixtures" onRetry={() => fixtures.refetch()} retrying={fixtures.isFetching} />
        ) : (
          <Table
            caption="Calculator fixtures"
            size="small"
            columns={columns}
            rows={fixtures.data?.items ?? []}
            getRowId={(f) => f.id}
            loading={fixtures.isLoading}
            empty={<p className="mut">No fixtures yet. Add the reference calculator results for each band and date boundary.</p>}
          />
        )}
      </div>
    </Modal>
  );
}
