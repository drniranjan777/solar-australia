import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { CheckCircle2, Save, Send, Trash2, Undo2, XCircle } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import { isStepUpCancelled, useStepUp } from '@solara/web-auth';
import {
  Alert,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Skeleton,
  StaleDataAlert,
  Table,
  TextInput,
  Textarea,
  errorStatus,
  formatDateTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useDeclaration, useDeclarationActions, type DeclarationDetail, type DeclarationReview } from './api';
import { StatePill, firstErrors } from './shared';

interface Draft {
  title: string;
  body: string;
  consentText: string;
  prerequisiteTaskCodes: string;
  changeNote: string;
}

function draftOf(d: DeclarationDetail): Draft {
  return { title: d.title, body: d.body, consentText: d.consentText, prerequisiteTaskCodes: d.prerequisiteTaskCodes.join(', '), changeNote: d.changeNote ?? '' };
}

function Detail({ item, onReload }: { item: DeclarationDetail; onReload: () => void }) {
  const toast = useToast();
  const stepUp = useStepUp();
  const navigate = useNavigate();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const { update, remove, submit, approve, returnForChanges, retire } = useDeclarationActions();
  const [draft, setDraft] = useState<Draft>(() => draftOf(item));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const [dialog, setDialog] = useState<'approve' | 'return' | 'retire' | 'delete' | null>(null);
  const a = item.actions;
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(item));

  useEffect(() => setDraft(draftOf(item)), [item]);

  const fail = (error: unknown) => {
    if (isStepUpCancelled(error)) return;
    if (isApiError(error, 'STALE_VERSION')) return setStale(true);
    if (isApiError(error) && Object.keys(error.fieldErrors).length) {
      setErrors(firstErrors(error.fieldErrors));
      return;
    }
    toast.error(isApiError(error) ? error.message : 'Something went wrong. Try again.');
  };

  const save = async () => {
    setErrors({});
    try {
      await update.mutateAsync({
        id: item.id,
        title: draft.title,
        body: draft.body,
        consentText: draft.consentText,
        prerequisiteTaskCodes: draft.prerequisiteTaskCodes
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
        changeNote: draft.changeNote,
        rowVersion: item.rowVersion,
      });
      toast.success('Draft saved');
    } catch (error) {
      fail(error);
    }
  };

  const send = async () => {
    setErrors({});
    try {
      await submit.mutateAsync({ id: item.id, rowVersion: item.rowVersion });
      toast.success('Sent for review');
    } catch (error) {
      fail(error);
    }
  };

  const reviewColumns: TableColumn<DeclarationReview>[] = [
    { id: 'when', header: 'Reviewed', cell: (r) => formatDateTime(r.decidedAt, timeZone) },
    { id: 'submission', header: 'Submission', cell: (r) => `#${r.submissionNo}` },
    { id: 'decision', header: 'Decision', cell: (r) => <StatePill status={r.decision === 'approved' ? 'approved' : 'returned'} /> },
    { id: 'reviewer', header: 'Reviewer', cell: (r) => r.reviewer.name },
    { id: 'comment', header: 'Comment', cell: (r) => r.comment ?? '—' },
  ];

  const set = (k: keyof Draft, v: string) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <>
      <PageHeading
        title={`${item.roleLabel} declaration v${item.versionNo}`}
        description={item.title}
        back={{ to: '/settings/declarations', label: 'Back to declaration wording' }}
        meta={<StatePill status={item.status} />}
        actions={
          <>
            {a.canDelete ? (
              <Button icon={Trash2} onClick={() => setDialog('delete')}>
                Delete draft
              </Button>
            ) : null}
            {a.canRetire ? (
              <Button variant="danger" icon={XCircle} onClick={() => setDialog('retire')}>
                Retire
              </Button>
            ) : null}
            {a.canReturn ? (
              <Button icon={Undo2} onClick={() => setDialog('return')}>
                Return for changes
              </Button>
            ) : null}
            {a.canEdit ? (
              <Button icon={Save} onClick={() => void save()} pending={update.isPending} disabled={!dirty}>
                Save draft
              </Button>
            ) : null}
            {a.canSubmit ? (
              <Button variant="primary" icon={Send} onClick={() => void send()} pending={submit.isPending} disabled={dirty}>
                Send for review
              </Button>
            ) : null}
            {a.canApprove ? (
              <Button variant="primary" icon={CheckCircle2} onClick={() => setDialog('approve')}>
                Approve and publish
              </Button>
            ) : null}
          </>
        }
      />
      {stale ? (
        <StaleDataAlert
          onReload={() => {
            setStale(false);
            onReload();
          }}
        />
      ) : null}
      {item.status === 'in_review' && !a.canApprove ? <Alert tone="b">Waiting for a second person with publish rights to approve it.</Alert> : null}
      {item.isSampleWording ? <Alert tone="y">This is sample wording. Enter the approved wording before it is used with customers.</Alert> : null}
      <div className="grid" style={{ gridTemplateColumns: '2fr 1fr' }}>
        <Panel title="Wording">
          {a.canEdit ? (
            <div className="stack">
              <Field label="Title" name="title" required error={errors.title}>
                <TextInput value={draft.title} maxLength={200} onChange={(ev) => set('title', ev.target.value)} />
              </Field>
              <Field label="Declaration" name="body" required error={errors.body}>
                <Textarea rows={12} value={draft.body} onChange={(ev) => set('body', ev.target.value)} />
              </Field>
              <Field label="Consent statement" name="consentText" required error={errors.consentText}>
                <Textarea rows={3} value={draft.consentText} onChange={(ev) => set('consentText', ev.target.value)} />
              </Field>
              <Field label="Tasks to complete first" name="prerequisiteTaskCodes" optional hint="Task codes, separated by commas." error={errors.prerequisiteTaskCodes}>
                <TextInput value={draft.prerequisiteTaskCodes} onChange={(ev) => set('prerequisiteTaskCodes', ev.target.value)} />
              </Field>
              <Field label="Change note" name="changeNote" required error={errors.changeNote} hint="Needed before sending for review.">
                <Textarea rows={2} maxLength={500} value={draft.changeNote} onChange={(ev) => set('changeNote', ev.target.value)} />
              </Field>
            </div>
          ) : (
            <div className="stack">
              <b>{item.title}</b>
              <div style={{ whiteSpace: 'pre-wrap' }}>{item.body}</div>
              <KeyValueList>
                <KeyValue label="Consent" value={item.consentText} />
                <KeyValue label="Tasks first" value={item.prerequisiteTaskCodes.join(', ') || 'None'} />
              </KeyValueList>
            </div>
          )}
        </Panel>
        <Panel title="Details">
          <KeyValueList>
            <KeyValue label="Code" value={item.code} />
            <KeyValue label="Consent version" value={String(item.consentVersion)} />
            <KeyValue label="Prepared by" value={item.createdBy?.name ?? 'System'} />
            <KeyValue label="Sent for review" value={item.submittedBy ? `${item.submittedBy.name} • ${formatDateTime(item.submittedAt, timeZone)}` : '—'} />
            <KeyValue label="Approved" value={item.approvedBy ? `${item.approvedBy.name} • ${formatDateTime(item.approvedAt, timeZone)}` : '—'} />
            {item.bodyHash ? <KeyValue label="Fingerprint" value={<code>{item.bodyHash.slice(0, 16)}…</code>} /> : null}
            {item.retiredReason ? <KeyValue label="Retired" value={item.retiredReason} /> : null}
          </KeyValueList>
        </Panel>
      </div>
      <Panel title="Reviews" flush>
        <Table caption="Reviews" columns={reviewColumns} rows={item.reviews} getRowId={(r) => r.id} empty={<EmptyState title="No reviews yet." compact />} />
      </Panel>
      <ConfirmDialog
        open={dialog === 'approve'}
        onClose={() => setDialog(null)}
        title={`Approve ${item.roleLabel.toLowerCase()} declaration v${item.versionNo}?`}
        description="It replaces the published wording for new signatures straight away. Signed declarations keep the wording they were signed with."
        confirmLabel="Approve and publish"
        confirmIcon={CheckCircle2}
        pending={approve.isPending}
        onConfirm={async () => {
          try {
            await stepUp(() => approve.mutateAsync({ id: item.id, rowVersion: item.rowVersion }));
            toast.success('Wording published');
          } catch (error) {
            fail(error);
            throw error;
          }
        }}
      />
      <ConfirmDialog
        open={dialog === 'return'}
        onClose={() => setDialog(null)}
        title="Return for changes?"
        description="The author can edit the wording and send it again."
        confirmLabel="Return"
        requireReason
        reasonLabel="What needs to change"
        reasonMinLength={3}
        pending={returnForChanges.isPending}
        onConfirm={async (comment) => {
          await returnForChanges.mutateAsync({ id: item.id, comment: comment!, rowVersion: item.rowVersion });
          toast.success('Returned to the author');
        }}
      />
      <ConfirmDialog
        open={dialog === 'retire'}
        onClose={() => setDialog(null)}
        title="Retire this wording?"
        confirmLabel="Retire"
        tone="danger"
        requireReason
        reasonMinLength={5}
        pending={retire.isPending}
        onConfirm={async (reason) => {
          await stepUp(() => retire.mutateAsync({ id: item.id, reason: reason!, rowVersion: item.rowVersion }));
          toast.success('Wording retired');
        }}
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onClose={() => setDialog(null)}
        title="Delete this draft?"
        description="The draft cannot be recovered."
        confirmLabel="Delete draft"
        tone="danger"
        pending={remove.isPending}
        onConfirm={async () => {
          await remove.mutateAsync({ id: item.id, rowVersion: item.rowVersion });
          toast.success('Draft deleted');
          navigate('/settings/declarations');
        }}
      />
    </>
  );
}

/** Declaration wording version (`/settings/declarations/:declarationId`): draft, review, second-person approval. */
export default function DeclarationDetailPage() {
  const { declarationId = '' } = useParams();
  const item = useDeclaration(declarationId);
  return (
    <Page>
      {item.isError ? (
        errorStatus(item.error) === 404 ? (
          <NotFoundState backTo="/settings/declarations" backLabel="Back to declaration wording" />
        ) : (
          <ErrorState error={item.error} thing="the declaration wording" onRetry={() => void item.refetch()} />
        )
      ) : !item.data ? (
        <Skeleton height={420} />
      ) : (
        <Detail item={item.data} onReload={() => void item.refetch()} />
      )}
    </Page>
  );
}
