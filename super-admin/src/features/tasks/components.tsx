/** Shared pieces of the task library screens (S11–S13, UI-08, UI-08-A). */
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Check, ChevronDown, ChevronUp, CircleCheck, CircleDot, Clock3, FileCheck2, Minus, Plus } from 'lucide-react';
import { isApiError, newIdempotencyKey } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import { isStepUpCancelled, useStepUp } from '@solara/web-auth';
import {
  Alert,
  Button,
  DateInput,
  Field,
  Item,
  KeyValue,
  KeyValueList,
  Mark,
  Modal,
  Pill,
  Select,
  StatusPill,
  SkeletonText,
  Table,
  Textarea,
  formatLongDate,
  useToast,
  type TableColumn,
} from '@solara/ui';
import {
  useChecklistTemplates,
  useCreateDraft,
  usePublishVersion,
  useVersionDiff,
  type DiffEntryView,
  type ReadinessReferenceView,
  type ReadinessRequirementView,
  type TemplateVersionDetail,
  type TemplateVersionStatus,
  type ValidationProblemView,
} from './api';

// ---------------------------------------------------------------- helpers

/** Today (YYYY-MM-DD) in the platform time zone. */
export function todayIn(timeZone: string | undefined): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function usePlatformToday(): string {
  const me = useMe();
  return todayIn(me.timezone ?? undefined);
}

export function errorMessage(error: unknown): string {
  if (isApiError(error)) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Try again.';
}

export function fieldError(error: unknown, field: string): string | undefined {
  return isApiError(error) ? error.fieldErrors?.[field]?.[0] : undefined;
}

// ---------------------------------------------------------------- status pills

/** Version status: icon + text (Draft y, In review b, Scheduled b, Published g, Superseded n, Archived n). */
export function VersionStatusPill({ status }: { status: TemplateVersionStatus }) {
  return <StatusPill domain="templateVersion" value={status} />;
}

// ---------------------------------------------------------------- validation and readiness

export function ProblemList({ problems, versionId }: { problems: ValidationProblemView[]; versionId: string }) {
  if (!problems.length) return null;
  return (
    <ul className="stack-sm" style={{ margin: 0, paddingLeft: 18 }}>
      {problems.map((p, i) => (
        <li key={`${p.code}-${p.definitionId ?? 'v'}-${i}`}>
          {p.definitionId ? <Link to={`/tasks/${versionId}/definitions/${p.definitionId}`}>{p.message}</Link> : p.message}
        </li>
      ))}
    </ul>
  );
}

const READINESS_STATUS: Record<string, { tone: 'g' | 'b' | 'y' | 'r' | 'n'; label: string }> = {
  approved: { tone: 'g', label: 'Approved' },
  pending_approval: { tone: 'y', label: 'Awaiting approval' },
  draft: { tone: 'n', label: 'Draft' },
  returned: { tone: 'r', label: 'Returned' },
  withdrawn: { tone: 'n', label: 'Withdrawn' },
  revoked: { tone: 'r', label: 'Revoked' },
};

/**
 * Release-readiness approvals linked to the checklist (BRD p8-29 battery evidence, p9-35 location
 * tolerances): references from the readiness register and what publication requires.
 */
export function ReadinessReferences({
  items,
  requirements = [],
  emptyText = 'No readiness approvals are linked to this checklist.',
}: {
  items: ReadinessReferenceView[];
  requirements?: ReadinessRequirementView[];
  emptyText?: string;
}) {
  return (
    <div className="stack-sm">
      {requirements.map((r) => (
        <Item
          key={r.requirement}
          leading={<Mark icon={r.satisfied ? CircleCheck : FileCheck2} tone={r.satisfied ? 'g' : 'y'} />}
          title={r.label}
          description={r.satisfied ? `Approved • ${r.reference}` : 'Required before publication'}
          trailing={
            <Pill tone={r.satisfied ? 'g' : 'y'} icon={r.satisfied ? CircleCheck : Clock3}>
              {r.satisfied ? 'Approved' : 'Needed'}
            </Pill>
          }
        />
      ))}
      {items.map((item) => {
        const spec = READINESS_STATUS[item.status] ?? { tone: 'n' as const, label: item.status };
        return (
          <Item
            key={item.id}
            leading={<Mark icon={FileCheck2} tone={spec.tone === 'g' ? 'g' : 'b'} />}
            title={`${item.reference} • ${item.title}`}
            description={[item.documentReference, item.approvedAt ? `Approved ${formatLongDate(item.approvedAt)}` : null].filter(Boolean).join(' • ') || undefined}
            trailing={<Pill tone={spec.tone}>{spec.label}</Pill>}
          />
        );
      })}
      {!items.length && !requirements.length ? <small className="muted">{emptyText}</small> : null}
    </div>
  );
}

// ---------------------------------------------------------------- diff

const CHANGE_PILLS: Record<DiffEntryView['change'], { tone: 'g' | 'b' | 'r'; label: string; icon: typeof Plus }> = {
  added: { tone: 'g', label: 'Added', icon: Plus },
  changed: { tone: 'b', label: 'Changed', icon: CircleDot },
  removed: { tone: 'r', label: 'Removed', icon: Minus },
};

export function DiffTable({ entries, loading, caption }: { entries: DiffEntryView[]; loading?: boolean; caption: string }) {
  const columns: TableColumn<DiffEntryView>[] = [
    { id: 'code', header: 'Task code', cell: (e) => <b>{e.taskCode}</b> },
    {
      id: 'change',
      header: 'Change',
      cell: (e) => (
        <Pill tone={CHANGE_PILLS[e.change].tone} icon={CHANGE_PILLS[e.change].icon}>
          {CHANGE_PILLS[e.change].label}
        </Pill>
      ),
    },
    { id: 'field', header: 'Field', cell: (e) => e.fieldLabel ?? '—' },
    { id: 'previous', header: 'Previous', cell: (e) => e.previous ?? '—' },
    { id: 'next', header: 'New', cell: (e) => e.next ?? '—' },
  ];
  return (
    <Table
      caption={caption}
      columns={columns}
      rows={entries}
      getRowId={(e, i) => `${e.taskCode}-${e.field ?? e.change}-${i}`}
      loading={loading}
      empty={<small className="muted">No differences.</small>}
      size="small"
    />
  );
}

// ---------------------------------------------------------------- publish

/**
 * "Publish {template} version {n}" (S13) / "Approve and publish" (UI-08-A): effective date, change note
 * and a summary of the changes. Step-up guarded; the Idempotency-Key is kept for the step-up retry.
 */
export function PublishDialog({
  open,
  onClose,
  version,
  previousPublishedNo,
  onPublished,
}: {
  open: boolean;
  onClose: () => void;
  version: TemplateVersionDetail;
  previousPublishedNo: number | null;
  onPublished: (published: TemplateVersionDetail) => void;
}) {
  const today = usePlatformToday();
  const stepUp = useStepUp();
  const toast = useToast();
  const publish = usePublishVersion();
  const diff = useVersionDiff(version.id, version.compareVersionId, open);
  const [effectiveFrom, setEffectiveFrom] = useState(version.effectiveFrom && version.effectiveFrom >= today ? version.effectiveFrom : today);
  const [changeNote, setChangeNote] = useState(version.changeNote ?? '');
  const [showChanges, setShowChanges] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [key] = useState(() => newIdempotencyKey());
  const [touched, setTouched] = useState(false);

  const noteError = touched && !changeNote.trim() ? 'Enter a change note.' : fieldError(error, 'changeNote');
  const dateError = touched && (!effectiveFrom || effectiveFrom < today) ? 'Choose today or a later date.' : fieldError(error, 'effectiveFrom');

  const submit = async () => {
    setTouched(true);
    if (!changeNote.trim() || !effectiveFrom || effectiveFrom < today) return;
    setError(null);
    try {
      const result = await stepUp(() => publish.mutateAsync({ versionId: version.id, effectiveFrom, changeNote: changeNote.trim(), idempotencyKey: key }));
      toast.success(`${version.templateName} v${version.versionNo} published for all companies from ${formatLongDate(effectiveFrom)}.`);
      onPublished(result);
    } catch (e) {
      if (isStepUpCancelled(e)) return;
      setError(e);
    }
  };

  const summary = diff.data?.summary;
  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={publish.isPending}
      title={`Publish ${version.templateName} version ${version.versionNo}`}
      footer={
        <>
          <Button onClick={onClose} disabled={publish.isPending}>
            Back
          </Button>
          <Button variant="primary" icon={Check} pending={publish.isPending} onClick={submit}>
            Publish version {version.versionNo}
          </Button>
        </>
      }
    >
      <div className="stack">
        <KeyValueList>
          <KeyValue label="Scope" value="All companies" />
          <KeyValue label="Open jobs" value={previousPublishedNo ? `Unchanged — existing jobs keep v${previousPublishedNo}` : 'Unchanged'} />
        </KeyValueList>
        <Field label="Effective from" name="effectiveFrom" required error={dateError} hint="The version takes effect at 00:00 platform time on this date.">
          <DateInput value={effectiveFrom} min={today} onChange={setEffectiveFrom} />
        </Field>
        <Field label="Change note" name="changeNote" required error={noteError}>
          <Textarea value={changeNote} maxLength={500} showCount rows={3} onChange={(e) => setChangeNote(e.target.value)} />
        </Field>
        <div>
          {diff.isLoading ? (
            <SkeletonText lines={1} />
          ) : summary ? (
            <Button variant="link" icon={showChanges ? ChevronUp : ChevronDown} onClick={() => setShowChanges((s) => !s)} aria-expanded={showChanges}>
              {`Changes since v${diff.data?.againstVersionNo ?? '—'}: ${summary.added} added, ${summary.changed} changed, ${summary.removed} removed`}
            </Button>
          ) : null}
          {showChanges && diff.data ? <DiffTable caption="Changes in this version" entries={diff.data.entries} /> : null}
        </div>
        {error && !fieldError(error, 'changeNote') && !fieldError(error, 'effectiveFrom') ? (
          <Alert tone="r" title="Version not published">
            {errorMessage(error)}
          </Alert>
        ) : null}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- new draft

/** "New draft version" (UI-08) / "Start a new draft" (S11): template, start-from version and change note. */
export function NewDraftDialog({
  open,
  onClose,
  onCreated,
  title = 'New draft version',
  templateIds,
  requireNote = true,
  intro,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (draft: TemplateVersionDetail) => void;
  title?: string;
  /** Limit the template choice (e.g. templates that include a task). */
  templateIds?: string[];
  requireNote?: boolean;
  intro?: ReactNode;
}) {
  const navigate = useNavigate();
  const templates = useChecklistTemplates();
  const create = useCreateDraft();
  const toast = useToast();
  const choices = useMemo(
    () => (templates.data?.items ?? []).filter((t) => t.status === 'active' && t.jobTypeEnabled && (!templateIds || templateIds.includes(t.id))),
    [templates.data, templateIds],
  );
  const [templateId, setTemplateId] = useState('');
  const [fromVersionId, setFromVersionId] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [touched, setTouched] = useState(false);
  const selected = choices.find((t) => t.id === (templateId || choices[0]?.id));
  const versions = selected?.versions.filter((v) => v.status !== 'draft' && v.status !== 'in_review') ?? [];
  const from = fromVersionId && versions.some((v) => v.id === fromVersionId) ? fromVersionId : (selected?.currentPublishedVersionId ?? versions[0]?.id ?? '');
  const conflict = isApiError(create.error) && create.error.code === 'DRAFT_EXISTS' ? create.error : null;

  const submit = async () => {
    setTouched(true);
    if (!selected || (requireNote && !changeNote.trim())) return;
    try {
      const draft = await create.mutateAsync({ templateId: selected.id, fromVersionId: from || undefined, changeNote: changeNote.trim() || undefined });
      toast.success(`${draft.templateName} draft v${draft.versionNo} started.`);
      onCreated(draft);
    } catch {
      // shown below
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={create.isPending}
      title={title}
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={Plus} pending={create.isPending} onClick={submit} disabled={!selected}>
            Create draft
          </Button>
        </>
      }
    >
      <div className="stack">
        {intro}
        {templates.isLoading ? <SkeletonText lines={3} /> : null}
        {!templates.isLoading && !choices.length ? <Alert tone="y">No checklist template is available for an enabled job type.</Alert> : null}
        {choices.length ? (
          <>
            <Field label="Template" name="templateId" required>
              <Select
                value={selected?.id ?? ''}
                onChange={(e) => {
                  setTemplateId(e.target.value);
                  setFromVersionId('');
                }}
                options={choices.map((t) => ({ value: t.id, label: `${t.name} • ${t.jobTypeLabel}` }))}
              />
            </Field>
            <Field label="Start from" name="fromVersionId" hint="Based on the latest published version unless you choose another.">
              <Select
                value={from}
                onChange={(e) => setFromVersionId(e.target.value)}
                options={versions.map((v) => ({ value: v.id, label: `v${v.versionNo} • ${v.statusLabel}${v.isCurrent ? ' (current)' : ''}` }))}
                placeholder={versions.length ? undefined : 'Empty checklist'}
              />
            </Field>
            <Field label="Change note" name="changeNote" required={requireNote} optional={!requireNote} error={touched && requireNote && !changeNote.trim() ? 'Enter a change note.' : fieldError(create.error, 'changeNote')}>
              <Textarea value={changeNote} maxLength={500} showCount rows={3} onChange={(e) => setChangeNote(e.target.value)} />
            </Field>
          </>
        ) : null}
        {conflict ? (
          <Alert
            tone="y"
            title={conflict.message}
            actions={
              <Button
                variant="link"
                onClick={() => {
                  const versionId = (conflict.details as { versionId?: string } | undefined)?.versionId;
                  if (versionId && selected) navigate(`/checklist-templates/${selected.id}?version=${versionId}`);
                }}
              >
                Open draft
              </Button>
            }
          />
        ) : create.error && !fieldError(create.error, 'changeNote') ? (
          <Alert tone="r" title="Draft not created">
            {errorMessage(create.error)}
          </Alert>
        ) : null}
      </div>
    </Modal>
  );
}
