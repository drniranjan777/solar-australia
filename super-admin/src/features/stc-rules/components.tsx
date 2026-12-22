/** Shared pieces of S07: status pills, error helpers and the small dialogs. */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Check, FlaskConical, Pencil, Plus } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  Checkbox,
  EmptyState,
  Field,
  Item,
  Modal,
  Pill,
  Select,
  TextInput,
  Textarea,
  statusPill,
  useToast,
} from '@solara/ui';
import {
  useRuleActions,
  type BoundaryStatus,
  type FixtureStatus,
  type RevisionReason,
  type RuleVersionStatus,
  type StcReferenceSourceItem,
  type StcRuleControls,
  type StcRuleVersionDetail,
  type StcRuleVersionSummary,
  type Technology,
} from './api';
import { TECHNOLOGIES, TECHNOLOGY_LABELS, TECHNOLOGY_SHORT, statusPillValue } from './model';

// ---------------------------------------------------------------- errors

export function errorMessage(error: unknown): string {
  if (isApiError(error)) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Try again.';
}

export function fieldError(error: unknown, field: string): string | undefined {
  return isApiError(error) ? error.fieldErrors?.[field]?.[0] : undefined;
}

/** Lock reasons the API attached to a 422 PUBLICATION_LOCKED. */
export function lockReasonsOf(error: unknown): string[] {
  if (!isApiError(error)) return [];
  const reasons = error.details?.reasons;
  return Array.isArray(reasons) ? reasons.map((r) => String((r as { message?: unknown }).message ?? '')).filter(Boolean) : [];
}

/** Toasts an error unless the user cancelled the step-up prompt. */
export function useErrorToast() {
  const toast = useToast();
  return (error: unknown) => {
    if (isStepUpCancelled(error)) return;
    const reasons = lockReasonsOf(error);
    toast.error(reasons.length ? `${errorMessage(error)} ${reasons.join(' ')}` : errorMessage(error));
  };
}

// ---------------------------------------------------------------- pills

/** Rule version status: icon + text (Draft y, In review b, Scheduled b, Active g, Superseded / Retired n). */
export function RuleStatusPill({ status }: { status: RuleVersionStatus }) {
  const { value, label } = statusPillValue(status);
  const spec = statusPill('stcRule', value);
  return (
    <Pill tone={spec.tone} icon={spec.icon}>
      {label ?? spec.label}
    </Pill>
  );
}

/** Boundary test / fixture result (Matched g, Review y, Mismatch r, Not run n; Error shows as a red "Error"). */
export function TestStatusPill({ status }: { status: BoundaryStatus | FixtureStatus }) {
  const spec = statusPill('fixtureTest', status === 'error' ? 'mismatch' : status);
  return (
    <Pill tone={spec.tone} icon={spec.icon}>
      {status === 'error' ? 'Error' : spec.label}
    </Pill>
  );
}

/** Visible label on every illustrative version: never a verified regulatory value. */
export function IllustrativePill() {
  return (
    <Pill tone="y" icon={FlaskConical} title="Illustrative values for development and staging. Never used for real estimates in production.">
      Illustrative
    </Pill>
  );
}

// ---------------------------------------------------------------- new version

export interface NewVersionModalProps {
  open: boolean;
  onClose: () => void;
  versions: readonly StcRuleVersionSummary[];
  controls: StcRuleControls | undefined;
  initialTechnology?: Technology;
  initialBasedOnId?: string | null;
}

/** Modal "New rule version": Technology, Based on (a version or Blank), Revision reason → POST versions. */
export function NewVersionModal({ open, onClose, versions, controls, initialTechnology, initialBasedOnId }: NewVersionModalProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const { create } = useRuleActions();
  const [technology, setTechnology] = useState<Technology>(initialTechnology ?? 'pv');
  const [basedOn, setBasedOn] = useState<string>(initialBasedOnId ?? '');
  const [reason, setReason] = useState<RevisionReason | ''>('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTechnology(initialTechnology ?? 'pv');
    setBasedOn(initialBasedOnId ?? '');
    setReason('');
    setNote('');
    setTouched(false);
    create.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTechnology, initialBasedOnId]);

  const candidates = versions.filter((v) => v.technology === technology);
  const reasonError = touched && !reason ? 'Choose the revision reason.' : fieldError(create.error, 'revisionReason');
  const noteError = touched && reason === 'other' && !note.trim() ? 'Describe the revision when the reason is "Other".' : fieldError(create.error, 'revisionNote');

  const submit = () => {
    setTouched(true);
    if (!reason || (reason === 'other' && !note.trim())) return;
    create.mutate(
      { technology, revisionReason: reason, ...(basedOn ? { basedOnVersionId: basedOn } : {}), ...(note.trim() ? { revisionNote: note.trim() } : {}) },
      {
        onSuccess: (detail) => {
          toast.success(`${TECHNOLOGY_SHORT[detail.technology]} v${detail.versionNo} draft created`);
          onClose();
          navigate(`/stc-rules/${detail.id}`);
        },
      },
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={create.isPending}
      title="New rule version"
      description="Drafts copy the parameters, reference and fixtures of the version they are based on. Fixture results start as Not run."
      formProps={{
        onSubmit: (e) => {
          e.preventDefault();
          submit();
        },
        noValidate: true,
      }}
      footer={
        <>
          <Button type="button" onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" icon={Plus} pending={create.isPending}>
            Create draft
          </Button>
        </>
      }
    >
      {create.error && !fieldError(create.error, 'revisionReason') && !fieldError(create.error, 'revisionNote') ? <Alert tone="r">{errorMessage(create.error)}</Alert> : null}
      <Field label="Technology" required>
        <Select
          value={technology}
          onChange={(e) => {
            setTechnology(e.target.value as Technology);
            setBasedOn('');
          }}
          options={TECHNOLOGIES.map((t) => ({ value: t, label: TECHNOLOGY_LABELS[t] }))}
        />
      </Field>
      <Field label="Based on" hint="Blank starts with empty parameter tables.">
        <Select
          value={basedOn}
          onChange={(e) => setBasedOn(e.target.value)}
          options={[
            { value: '', label: 'Blank' },
            ...candidates.map((v) => ({ value: v.id, label: `${TECHNOLOGY_SHORT[v.technology]} v${v.versionNo} • ${v.status.replace('_', ' ')}${v.isIllustrative ? ' • illustrative' : ''}` })),
          ]}
        />
      </Field>
      <Field label="Revision reason" required error={reasonError}>
        <Select value={reason} onChange={(e) => setReason(e.target.value as RevisionReason)} placeholder="Choose a reason" options={controls?.revisionReasons ?? []} />
      </Field>
      {reason === 'other' ? (
        <Field label="Revision note" required error={noteError}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} />
        </Field>
      ) : null}
    </Modal>
  );
}

// ---------------------------------------------------------------- approve

/** Approve with an optional comment; the request asks for a step-up. */
export function ApproveModal({ open, onClose, version }: { open: boolean; onClose: () => void; version: StcRuleVersionDetail }) {
  const toast = useToast();
  const showError = useErrorToast();
  const { decide } = useRuleActions();
  const [comment, setComment] = useState('');
  useEffect(() => {
    if (open) setComment('');
  }, [open]);
  const last = version.approvalsRecorded + 1 >= version.requiredApprovals;
  const approve = () =>
    decide.mutate(
      { id: version.id, decision: 'approve', comment: comment.trim() || undefined },
      {
        onSuccess: (detail) => {
          toast.success(
            detail.status === 'published'
              ? `${TECHNOLOGY_SHORT[detail.technology]} v${detail.versionNo} is active`
              : detail.status === 'scheduled'
                ? `${TECHNOLOGY_SHORT[detail.technology]} v${detail.versionNo} is scheduled`
                : `Approval recorded (${detail.approvalsRecorded} of ${detail.requiredApprovals})`,
          );
          onClose();
        },
        onError: showError,
      },
    );
  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={decide.isPending}
      title={`Approve ${TECHNOLOGY_SHORT[version.technology]} v${version.versionNo}`}
      description={
        last
          ? 'This is the final approval: the version is published (or scheduled for its effective date) and serves estimates for every company.'
          : `Your approval is ${version.approvalsRecorded + 1} of ${version.requiredApprovals}.`
      }
      footer={
        <>
          <Button type="button" onClick={onClose} disabled={decide.isPending}>
            Cancel
          </Button>
          <Button type="button" variant="primary" icon={Check} pending={decide.isPending} onClick={approve}>
            Approve
          </Button>
        </>
      }
    >
      <Field label="Comment" optional>
        <Textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={3} />
      </Field>
    </Modal>
  );
}

// ---------------------------------------------------------------- reference sources

interface SourceFormState {
  name: string;
  url: string;
  notes: string;
  active: boolean;
}

/** Managed list of reference sources: add, rename, link, deactivate. */
export function ReferenceSourcesModal({
  open,
  onClose,
  sources,
  canManage,
}: {
  open: boolean;
  onClose: () => void;
  sources: readonly StcReferenceSourceItem[];
  canManage: boolean;
}) {
  const toast = useToast();
  const { createSource, updateSource } = useRuleActions();
  const [editing, setEditing] = useState<StcReferenceSourceItem | 'new' | null>(null);
  const [form, setForm] = useState<SourceFormState>({ name: '', url: '', notes: '', active: true });
  const mutation = editing === 'new' ? createSource : updateSource;

  useEffect(() => {
    if (!open) setEditing(null);
  }, [open]);

  const startEdit = (source: StcReferenceSourceItem | 'new') => {
    createSource.reset();
    updateSource.reset();
    setEditing(source);
    setForm(source === 'new' ? { name: '', url: '', notes: '', active: true } : { name: source.name, url: source.url ?? '', notes: source.notes ?? '', active: source.active });
  };

  const save = () => {
    const body = { name: form.name.trim(), url: form.url.trim() || null, notes: form.notes.trim() || null };
    if (editing === 'new') {
      createSource.mutate(body, {
        onSuccess: () => {
          toast.success('Reference source added');
          setEditing(null);
        },
      });
    } else if (editing) {
      updateSource.mutate(
        { id: editing.id, body: { ...body, active: form.active, rowVersion: editing.rowVersion } },
        {
          onSuccess: () => {
            toast.success('Reference source saved');
            setEditing(null);
          },
        },
      );
    }
  };

  const error = mutation.error;
  const general = error && !fieldError(error, 'name') && !fieldError(error, 'url') ? errorMessage(error) : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Reference sources"
      description="Rule versions and fixtures cite one of these sources. Inactive sources stay on the versions that used them."
      footer={
        editing ? (
          <>
            <Button type="button" onClick={() => setEditing(null)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button type="button" variant="primary" pending={mutation.isPending} onClick={save} disabled={!form.name.trim()}>
              {editing === 'new' ? 'Add source' : 'Save source'}
            </Button>
          </>
        ) : (
          <>
            {canManage ? (
              <Button type="button" variant="link" icon={Plus} onClick={() => startEdit('new')}>
                Add source
              </Button>
            ) : null}
            <Button type="button" onClick={onClose}>
              Close
            </Button>
          </>
        )
      }
    >
      {editing ? (
        <div className="stack">
          {general ? <Alert tone="r">{general}</Alert> : null}
          <Field label="Name" required error={fieldError(error, 'name')}>
            <TextInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={160} />
          </Field>
          <Field label="Web address" optional error={fieldError(error, 'url')}>
            <TextInput type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://" maxLength={500} />
          </Field>
          <Field label="Notes" optional>
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={1000} rows={3} />
          </Field>
          {editing !== 'new' ? <Checkbox label="Active (offered for new versions)" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> : null}
        </div>
      ) : sources.length === 0 ? (
        <EmptyState compact title="No reference sources yet" description="Add the source your rule values and fixtures are captured from." />
      ) : (
        <div className="stack">
          {sources.map((s) => (
            <Item
              key={s.id}
              title={s.name}
              description={[s.url, `${s.versionCount} version${s.versionCount === 1 ? '' : 's'}`, s.notes].filter(Boolean).join(' • ')}
              trailing={
                <span className="row">
                  {s.active ? (
                    <Pill tone="g">Active</Pill>
                  ) : (
                    <Pill tone="n">Inactive</Pill>
                  )}
                  {canManage ? (
                    <Button type="button" variant="link" icon={Pencil} onClick={() => startEdit(s)} aria-label={`Edit ${s.name}`}>
                      Edit
                    </Button>
                  ) : null}
                </span>
              }
            />
          ))}
        </div>
      )}
    </Modal>
  );
}
