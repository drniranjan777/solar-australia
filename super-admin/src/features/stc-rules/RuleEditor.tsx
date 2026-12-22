/** S07 left panel: the selected rule version, its parameter tables (generic, from the method schema) and its actions. */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { CircleCheck, CircleDot, Clock3, FlaskConical, Lock, Plus, Save, Send, Trash2, Undo2, Archive, TriangleAlert } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import {
  Alert,
  Button,
  Checkbox,
  ConfirmDialog,
  DateInput,
  Field,
  IconButton,
  KeyValue,
  KeyValueList,
  Panel,
  Select,
  StaleDataAlert,
  Table,
  TextInput,
  Textarea,
  formatDateTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import {
  useRuleActions,
  type MethodItem,
  type MethodTable,
  type StcReferenceSourceItem,
  type StcRuleControls,
  type StcRuleVersionDetail,
} from './api';
import { ApproveModal, IllustrativePill, RuleStatusPill, TestStatusPill, useErrorToast } from './components';
import { FixturesModal } from './FixturesModal';
import {
  STATUS_WORDS,
  TECHNOLOGY_LABELS,
  TECHNOLOGY_SHORT,
  bandLabel,
  emptyRow,
  formFromDetail,
  formProblems,
  optionLabel,
  payloadFromForm,
  periodLabel,
  shareLabel,
  shortHash,
  type RuleForm,
  type TableRows,
} from './model';

export interface RuleEditorProps {
  version: StcRuleVersionDetail;
  method: MethodItem | undefined;
  controls: StcRuleControls | undefined;
  sources: readonly StcReferenceSourceItem[];
  onDirtyChange: (dirty: boolean) => void;
  onCreateVersion: () => void;
  onReload: () => void;
}

export function RuleEditor({ version, method, controls, sources, onDirtyChange, onCreateVersion, onReload }: RuleEditorProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const showError = useErrorToast();
  const { save, submit, decide, retire, remove } = useRuleActions();
  const editable = version.actions.canEdit;
  const initial = useMemo(() => formFromDetail(version, method), [version, method]);
  const [form, setForm] = useState<RuleForm>(initial);
  const [showProblems, setShowProblems] = useState(false);
  const [stale, setStale] = useState(false);
  const [fixturesOpen, setFixturesOpen] = useState(false);
  const [dialog, setDialog] = useState<'approve' | 'return' | 'retire' | 'delete' | null>(null);

  // A new server version (save, submit, approval) replaces the form.
  useEffect(() => {
    setForm(initial);
    setShowProblems(false);
    setStale(false);
  }, [initial]);

  const dirty = editable && JSON.stringify(form) !== JSON.stringify(initial);
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const problems = formProblems(form, method);
  const serverErrors = isApiError(save.error) ? save.error.fieldErrors : {};
  const problemFor = (path: string): string | undefined => (showProblems ? problems[path] : undefined) ?? serverErrors[path]?.[0];
  const serverIssue = new Map(version.validationIssues.map((i) => [i.path, i.message]));
  const set = <K extends keyof RuleForm>(key: K, value: RuleForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  const onSave = () => {
    if (!method) return;
    if (Object.keys(problems).length) {
      setShowProblems(true);
      toast.error('Fix the highlighted fields before saving.');
      return;
    }
    save.mutate(
      { id: version.id, body: payloadFromForm(form, method, version.rowVersion) },
      {
        onSuccess: (detail) => {
          const reset = detail.fixturesSummary.notRun > 0 && detail.fixturesSummary.notRun === detail.fixturesSummary.total && version.fixturesSummary.notRun !== version.fixturesSummary.total;
          toast.success(reset ? 'Draft saved. Fixture results were reset to Not run: run the tests again.' : 'Draft saved');
        },
        onError: (error) => {
          if (isApiError(error) && error.code === 'STALE_VERSION') setStale(true);
          else if (!(isApiError(error) && error.status === 400)) showError(error);
        },
      },
    );
  };

  const onSubmit = () =>
    submit.mutate(
      { id: version.id, rowVersion: version.rowVersion },
      { onSuccess: () => toast.success(`Submitted for review. ${version.requiredApprovals} approval${version.requiredApprovals === 1 ? '' : 's'} required.`), onError: showError },
    );

  const label = `${TECHNOLOGY_SHORT[version.technology]} v${version.versionNo}`;
  const referenceOptions = sources
    .filter((s) => s.active || s.id === form.referenceSourceId)
    .map((s) => ({ value: s.id, label: s.active ? s.name : `${s.name} (inactive)` }));

  return (
    <Panel
      title={
        <span className="row">
          {TECHNOLOGY_SHORT[version.technology]} rule • {version.status === 'draft' ? 'draft' : `v${version.versionNo} ${STATUS_WORDS[version.status]}`}
        </span>
      }
      actions={
        <span className="row">
          {version.isIllustrative ? <IllustrativePill /> : null}
          <RuleStatusPill status={version.status} />
        </span>
      }
    >
      <div className="stack">
        {stale ? (
          <StaleDataAlert
            onReload={() => {
              setStale(false);
              save.reset();
              onReload();
            }}
          />
        ) : null}
        {version.isIllustrative ? (
          <Alert tone="y" icon={FlaskConical} title="Illustrative values">
            This version holds illustrative values for development and staging. It is never used for estimates in production and is not a verified regulatory rule.
          </Alert>
        ) : null}

        <div className="form-grid">
          <Field label="Technology">
            <Select value={version.technology} disabled options={[{ value: version.technology, label: TECHNOLOGY_LABELS[version.technology] }]} />
          </Field>
          <Field label="Region" required>
            <Select value={form.region} disabled={!editable} onChange={(e) => set('region', e.target.value)} options={controls?.regions ?? [{ value: 'AU', label: 'Australia' }]} />
          </Field>
          <Field label="Effective date" required error={problemFor('effectiveFrom')}>
            <DateInput value={form.effectiveFrom} disabled={!editable} onChange={(v) => set('effectiveFrom', v)} />
          </Field>
          <Field label="Effective to" optional hint="Leave empty for open-ended. A successor closes it when published." error={problemFor('effectiveTo')}>
            <DateInput value={form.effectiveTo || null} disabled={!editable} onChange={(v) => set('effectiveTo', v)} />
          </Field>
          <Field label="Reference" required error={problemFor('referenceSourceId')}>
            <Select
              value={form.referenceSourceId}
              disabled={!editable}
              onChange={(e) => set('referenceSourceId', e.target.value)}
              placeholder="Choose a reference source"
              options={referenceOptions}
            />
          </Field>
          <Field label="Citation" required hint="Where in the reference the values come from." error={problemFor('sourceReference')}>
            <TextInput value={form.sourceReference} disabled={!editable} onChange={(e) => set('sourceReference', e.target.value)} maxLength={500} />
          </Field>
          <Field label="Rounding" required>
            <Select value={form.roundingMode} disabled={!editable} onChange={(e) => set('roundingMode', e.target.value as RuleForm['roundingMode'])} options={controls?.roundingModes ?? []} />
          </Field>
          <Field label="Revision reason" required error={problemFor('revisionReason')}>
            <Select
              value={form.revisionReason}
              disabled={!editable}
              onChange={(e) => set('revisionReason', e.target.value as RuleForm['revisionReason'])}
              placeholder="Choose a reason"
              options={controls?.revisionReasons ?? []}
            />
          </Field>
          {form.revisionReason === 'other' ? (
            <Field label="Revision note" required className="span-all" error={problemFor('revisionNote')}>
              <Textarea value={form.revisionNote} disabled={!editable} onChange={(e) => set('revisionNote', e.target.value)} maxLength={500} rows={2} />
            </Field>
          ) : null}
          <Field label="Source web address" optional error={problemFor('sourceUrl')}>
            <TextInput type="url" value={form.sourceUrl} disabled={!editable} onChange={(e) => set('sourceUrl', e.target.value)} placeholder="https://" maxLength={500} />
          </Field>
          <Field label="Change note" optional>
            <TextInput value={form.changeNote} disabled={!editable} onChange={(e) => set('changeNote', e.target.value)} maxLength={1000} />
          </Field>
          <div className="span-all stack">
            <Checkbox
              label="Rounding confirmed against the reference"
              description={version.roundingConfirmedBy && version.roundingConfirmed ? `Confirmed by ${version.roundingConfirmedBy.name} ${formatDateTime(version.roundingConfirmedAt)}` : undefined}
              checked={form.roundingConfirmed}
              disabled={!editable}
              onChange={(e) => set('roundingConfirmed', e.target.checked)}
            />
            {editable ? (
              <Checkbox
                label="Illustrative values (development and staging only)"
                description="Illustrative versions are labelled everywhere and never serve estimates in production."
                checked={form.isIllustrative}
                onChange={(e) => set('isIllustrative', e.target.checked)}
              />
            ) : null}
          </div>
        </div>

        {method ? (
          method.tables.map((table) => (
            <ParameterTable
              key={table.key}
              table={table}
              rows={form.tables[table.key] ?? []}
              editable={editable}
              dirty={dirty}
              boundary={version.boundaryTests}
              problemFor={problemFor}
              serverIssue={serverIssue}
              onChange={(rows) => setForm((f) => ({ ...f, tables: { ...f.tables, [table.key]: rows } }))}
            />
          ))
        ) : (
          <Alert tone="r" title="Unknown method">
            This version uses method "{version.methodCode}", which this release cannot display.
          </Alert>
        )}

        {method && method.validInputs.length ? (
          <div className="form-grid">
            {method.validInputs.map((input) => (
              <Field
                key={input.key}
                label={input.label}
                required={input.required}
                optional={!input.required}
                hint={input.kind === 'string_list' ? 'Separate values with commas.' : undefined}
                error={problemFor(`validInputs.${input.key}`) ?? serverIssue.get(`validInputs.${input.key}`)}
              >
                <TextInput
                  value={form.validInputs[input.key] ?? ''}
                  disabled={!editable}
                  inputMode={input.kind === 'string_list' ? 'text' : 'decimal'}
                  onChange={(e) => setForm((f) => ({ ...f, validInputs: { ...f.validInputs, [input.key]: e.target.value } }))}
                />
              </Field>
            ))}
          </div>
        ) : null}

        <WorkflowAlert version={version} dirty={dirty} />

        {version.validationIssues.length && editable ? (
          <Alert tone="r" icon={TriangleAlert} title={`${version.validationIssues.length} parameter problem${version.validationIssues.length === 1 ? '' : 's'} in the saved draft`}>
            <ul>
              {version.validationIssues.map((issue) => (
                <li key={issue.path}>{issue.message}</li>
              ))}
            </ul>
          </Alert>
        ) : null}

        <KeyValueList>
          <KeyValue label="Period" value={periodLabel(version.effectiveFrom, version.effectiveTo)} />
          {version.basedOnVersion ? <KeyValue label="Based on" value={`${TECHNOLOGY_SHORT[version.technology]} v${version.basedOnVersion.versionNo}`} /> : null}
          {version.closedByVersion ? <KeyValue label="Succeeded by" value={`${TECHNOLOGY_SHORT[version.technology]} v${version.closedByVersion.versionNo}`} /> : null}
          <KeyValue label="Author" value={version.createdBy?.name ?? '—'} />
          <KeyValue label="Parameters hash" value={<span className="num">{shortHash(version.parametersHash)}</span>} />
          {version.verifiedBy ? <KeyValue label="Verified" value={`${version.verifiedBy.name} • ${formatDateTime(version.verifiedAt)}`} /> : null}
          {version.retiredBy ? <KeyValue label="Retired" value={`${version.retiredBy.name} • ${formatDateTime(version.retiredAt)} • ${version.retiredReason ?? ''}`} /> : null}
          {version.revisionReason ? <KeyValue label="Revision reason" value={optionLabel(controls?.revisionReasons, version.revisionReason)} /> : null}
        </KeyValueList>

        {version.approvals.length ? (
          <div className="stack">
            {version.approvals.map((a) => (
              <Alert key={a.id} tone={a.decision === 'approved' ? 'g' : 'y'} icon={a.decision === 'approved' ? CircleCheck : Undo2} title={`${a.decision === 'approved' ? 'Approved' : 'Returned'} by ${a.reviewer.name} • round ${a.submissionNo}`}>
                {formatDateTime(a.decidedAt)}
                {a.comment ? ` • ${a.comment}` : ''}
              </Alert>
            ))}
          </div>
        ) : null}

        {version.status === 'in_review' && version.actions.approveBlockedReason && !version.actions.canApprove ? <p className="sub">{version.actions.approveBlockedReason}</p> : null}

        <div className="between">
          <div className="row">
            <Button type="button" onClick={() => setFixturesOpen(true)}>
              View test results
            </Button>
            {version.actions.canDelete ? (
              <Button type="button" variant="link" icon={Trash2} onClick={() => setDialog('delete')}>
                Delete draft
              </Button>
            ) : null}
          </div>
          <div className="action">
            {editable ? (
              <Button type="button" variant="primary" icon={Save} onClick={onSave} pending={save.isPending} disabled={!dirty}>
                Save draft
              </Button>
            ) : null}
            {version.actions.canSubmit && !dirty ? (
              <Button type="button" variant="primary" icon={Send} onClick={onSubmit} pending={submit.isPending}>
                Submit for review
              </Button>
            ) : null}
            {version.actions.canReturn ? (
              <Button type="button" variant="danger" icon={Undo2} onClick={() => setDialog('return')}>
                Return
              </Button>
            ) : null}
            {version.actions.canApprove ? (
              <Button type="button" variant="primary" icon={CircleCheck} onClick={() => setDialog('approve')}>
                Approve
              </Button>
            ) : null}
            {version.actions.canRetire ? (
              <Button type="button" variant="danger" icon={Archive} onClick={() => setDialog('retire')}>
                Retire
              </Button>
            ) : null}
            {version.status !== 'draft' && version.actions.canCreateVersion ? (
              <Button type="button" variant="primary" icon={Plus} onClick={onCreateVersion}>
                Create new version
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <FixturesModal open={fixturesOpen} onClose={() => setFixturesOpen(false)} version={version} sources={sources} unsavedChanges={dirty} />
      <ApproveModal open={dialog === 'approve'} onClose={() => setDialog(null)} version={version} />
      <ConfirmDialog
        open={dialog === 'return'}
        onClose={() => setDialog(null)}
        title={`Return ${label} to draft`}
        description="The author can change the draft and submit it again. Approvals in this round no longer count."
        requireReason
        reasonLabel="Comment for the author"
        reasonMaxLength={1000}
        confirmLabel="Return"
        confirmIcon={Undo2}
        tone="danger"
        pending={decide.isPending}
        onConfirm={(reason) =>
          decide.mutateAsync({ id: version.id, decision: 'return', comment: reason }).then(
            () => {
              toast.success(`${label} returned to draft`);
              setDialog(null);
            },
            (error) => showError(error),
          )
        }
      />
      <ConfirmDialog
        open={dialog === 'retire'}
        onClose={() => setDialog(null)}
        title={`Retire ${label}`}
        description="Installations in its period show “Estimate unavailable” until another version applies. Calculations already stored keep this version for audit."
        requireReason
        reasonLabel="Reason"
        reasonMaxLength={500}
        confirmLabel="Retire version"
        confirmIcon={Archive}
        tone="danger"
        pending={retire.isPending}
        onConfirm={(reason) =>
          retire.mutateAsync({ id: version.id, reason: reason ?? '' }).then(
            () => {
              toast.success(`${label} retired`);
              setDialog(null);
            },
            (error) => showError(error),
          )
        }
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onClose={() => setDialog(null)}
        title={`Delete ${label} draft`}
        description="The draft and its fixtures are deleted. This cannot be undone."
        confirmLabel="Delete draft"
        confirmIcon={Trash2}
        tone="danger"
        pending={remove.isPending}
        onConfirm={() =>
          remove.mutateAsync(version.id).then(
            () => {
              toast.success(`${label} draft deleted`);
              setDialog(null);
              navigate('/stc-rules');
            },
            (error) => showError(error),
          )
        }
      />
    </Panel>
  );
}

/** One of the four S07 workflow alerts. */
function WorkflowAlert({ version, dirty }: { version: StcRuleVersionDetail; dirty: boolean }) {
  if (version.status === 'draft') {
    if (dirty) {
      return (
        <Alert tone="y" icon={Clock3} title="Unsaved changes">
          Save the draft, then run the tests: fixtures run against the saved parameters.
        </Alert>
      );
    }
    if (version.lockReasons.length) {
      return (
        <Alert tone="y" icon={Clock3} title="Publication locked">
          <p>Confirm rule factors, rounding and all calculator fixtures.</p>
          <ul>
            {version.lockReasons.map((r) => (
              <li key={r.code}>{r.message}</li>
            ))}
          </ul>
        </Alert>
      );
    }
    return (
      <Alert tone="g" icon={CircleCheck} title="Ready for review">
        All calculator fixtures match. {version.requiredApprovals} reviewer{version.requiredApprovals === 1 ? '' : 's'} required.
      </Alert>
    );
  }
  if (version.status === 'in_review') {
    return (
      <Alert tone="b" icon={CircleDot} title="Awaiting review">
        {version.approvalsRecorded} of {version.requiredApprovals} approvals recorded.
        {version.lockReasons.length ? ` ${version.lockReasons.map((r) => r.message).join(' ')}` : ''}
      </Alert>
    );
  }
  return (
    <Alert tone="n" icon={Lock} title={`Version ${version.versionNo} is ${STATUS_WORDS[version.status]}`}>
      Published versions are read-only. Create a new version to change this rule.
    </Alert>
  );
}

interface ParameterTableProps {
  table: MethodTable;
  rows: TableRows;
  editable: boolean;
  dirty: boolean;
  boundary: StcRuleVersionDetail['boundaryTests'];
  problemFor: (path: string) => string | undefined;
  serverIssue: Map<string, string>;
  onChange: (rows: TableRows) => void;
}

type IndexedRow = Record<string, string> & { __index: string };

/** A parameter table rendered from the method schema; inline inputs in a draft. */
function ParameterTable({ table, rows, editable, dirty, boundary, problemFor, serverIssue, onChange }: ParameterTableProps) {
  const indexed: IndexedRow[] = rows.map((r, i) => ({ ...r, __index: String(i) }));
  const update = (index: number, key: string, value: string) => onChange(rows.map((r, i) => (i === index ? { ...r, [key]: value } : r)));
  const isBands = table.key === 'capacityBands';

  const columns: TableColumn<IndexedRow>[] = [];
  if (isBands && !editable) {
    columns.push({ id: 'band', header: 'Usable capacity band', cell: (row) => bandLabel(row, Number(row.__index)) });
    columns.push({ id: 'factorShare', header: 'Factor share', cell: (row) => shareLabel(row.factorShare), align: 'right' });
  } else {
    for (const c of table.columns) {
      columns.push({
        id: c.key,
        header: c.label,
        align: c.kind === 'decimal' || c.kind === 'share' || c.kind === 'integer' ? 'right' : 'left',
        cell: (row) => {
          const index = Number(row.__index);
          const path = `parameters.${table.key}.${index}.${c.key}`;
          if (!editable) return c.kind === 'share' ? shareLabel(row[c.key]) : row[c.key] || (c.optional ? 'Open-ended' : '—');
          const error = problemFor(path) ?? serverIssue.get(path);
          const aria = `${table.label} row ${index + 1} ${c.label}`;
          return (
            <span className="stack" style={{ gap: 4 }}>
              {c.kind === 'date' ? (
                <DateInput value={row[c.key] || null} onChange={(v) => update(index, c.key, v)} aria-label={aria} aria-invalid={Boolean(error)} />
              ) : (
                <TextInput
                  value={row[c.key] ?? ''}
                  onChange={(e) => update(index, c.key, e.target.value)}
                  aria-label={aria}
                  aria-invalid={Boolean(error)}
                  inputMode={c.kind === 'text' ? 'text' : c.kind === 'postcode' || c.kind === 'integer' ? 'numeric' : 'decimal'}
                  maxLength={c.kind === 'postcode' ? 4 : 40}
                />
              )}
              {error ? (
                <span className="field-error" role="alert">
                  {error}
                </span>
              ) : null}
            </span>
          );
        },
      });
    }
  }
  if (table.requiresFixturePerRow) {
    columns.push({
      id: 'boundary',
      header: 'Boundary test',
      cell: (row) => {
        const status = dirty ? 'not_run' : (boundary.find((b) => b.table === table.key && b.index === Number(row.__index))?.status ?? 'not_run');
        return <TestStatusPill status={status} />;
      },
    });
  }
  if (editable) {
    columns.push({
      id: 'remove',
      header: 'Remove',
      hideHeader: true,
      align: 'right',
      cell: (row) => (
        <IconButton icon={Trash2} label={`Remove ${table.label.toLowerCase()} row ${Number(row.__index) + 1}`} size="sm" onClick={() => onChange(rows.filter((_, i) => i !== Number(row.__index)))} />
      ),
    });
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="between">
        <h3 className="tight">{table.label}</h3>
        {editable ? (
          <Button type="button" variant="link" icon={Plus} onClick={() => onChange([...rows, emptyRow(table.columns, rows[rows.length - 1])])}>
            Add row
          </Button>
        ) : null}
      </div>
      <Table
        caption={table.label}
        size="small"
        columns={columns}
        rows={indexed}
        getRowId={(row) => row.__index}
        empty={<p className="mut">{editable ? 'No rows yet. Add the rows from the reference.' : 'No rows.'}</p>}
      />
    </div>
  );
}
