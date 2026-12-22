import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ClipboardCheck, Save, Trash2, Upload, XCircle } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import { isStepUpCancelled, useStepUp } from '@solara/web-auth';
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
  Modal,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Select,
  Skeleton,
  StaleDataAlert,
  TextInput,
  Textarea,
  errorStatus,
  formatDate,
  formatDateTime,
  useToast,
} from '@solara/ui';
import { useReadinessOptions, useTerms, useTermsActions, type TermsDetail } from './api';
import { ReadinessForm } from './ReadinessForm';
import { StatePill, firstErrors } from './shared';

/** sha256 hex of the text, the fingerprint the readiness item must name (same as the server's termsFingerprint). */
async function fingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function PublishModal({ terms, onClose }: { terms: TermsDetail; onClose: () => void }) {
  const toast = useToast();
  const stepUp = useStepUp();
  const { publish } = useTermsActions();
  const matching = terms.approvals.filter((a) => a.status === 'approved' && a.matchesText);
  const [changeNote, setChangeNote] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [readinessItemId, setItem] = useState(matching[0]?.id ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const submit = async () => {
    setErrors({});
    setFormError(null);
    if (changeNote.trim().length < 3) return setErrors({ changeNote: 'Describe what changed.' });
    try {
      await stepUp(() => publish.mutateAsync({ id: terms.id, changeNote: changeNote.trim(), effectiveFrom: effectiveFrom || undefined, readinessItemId: readinessItemId || undefined, rowVersion: terms.rowVersion }));
      toast.success(`${terms.title} v${terms.versionNo} published`);
      onClose();
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      if (isApiError(error) && Object.keys(error.fieldErrors).length) return setErrors(firstErrors(error.fieldErrors));
      setFormError(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={publish.isPending}
      title={`Publish ${terms.title} v${terms.versionNo}?`}
      description="The text is fixed with its fingerprint and replaces the published version."
      footer={
        <>
          <Button onClick={onClose} disabled={publish.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={Upload} onClick={() => void submit()} pending={publish.isPending} pendingLabel="Publishing…">
            Publish
          </Button>
        </>
      }
    >
      <div className="stack">
        {formError ? <Alert tone="r">{formError}</Alert> : null}
        <Field label="Change note" name="changeNote" required error={errors.changeNote}>
          <Textarea rows={2} maxLength={500} value={changeNote} onChange={(ev) => setChangeNote(ev.target.value)} />
        </Field>
        <Field label="Effective from" name="effectiveFrom" optional hint="Blank means straight away." error={errors.effectiveFrom}>
          <DateInput value={effectiveFrom} onChange={setEffectiveFrom} />
        </Field>
        {terms.publicationGateEnforced ? (
          <Field label="Approval" name="readinessItemId" required error={errors.readinessItemId} hint="An approved readiness item covering exactly this text.">
            <Select
              placeholder={matching.length ? undefined : 'No approval covers this text'}
              options={matching.map((a) => ({ value: a.id, label: a.reference }))}
              value={readinessItemId}
              onChange={(ev) => setItem(ev.target.value)}
            />
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}

function Detail({ terms, onReload }: { terms: TermsDetail; onReload: () => void }) {
  const toast = useToast();
  const stepUp = useStepUp();
  const navigate = useNavigate();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const { update, remove, retire } = useTermsActions();
  const options = useReadinessOptions(terms.actions.canEdit);
  const [title, setTitle] = useState(terms.title);
  const [body, setBody] = useState(terms.body);
  const [reaccept, setReaccept] = useState(terms.requiresReacceptance);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const [requesting, setRequesting] = useState<{ subjectKey: string } | null>(null);
  const dirty = title !== terms.title || body !== terms.body || reaccept !== terms.requiresReacceptance;
  const a = terms.actions;
  const approvedForText = terms.approvals.some((x) => x.status === 'approved' && x.matchesText);
  const pendingForText = terms.approvals.some((x) => x.status === 'pending_approval' && x.matchesText);

  useEffect(() => {
    setTitle(terms.title);
    setBody(terms.body);
    setReaccept(terms.requiresReacceptance);
  }, [terms]);

  const save = async () => {
    setErrors({});
    try {
      await update.mutateAsync({ id: terms.id, title, body, requiresReacceptance: reaccept, rowVersion: terms.rowVersion });
      toast.success('Draft saved');
    } catch (error) {
      if (isApiError(error, 'STALE_VERSION')) return setStale(true);
      if (isApiError(error) && Object.keys(error.fieldErrors).length) return setErrors(firstErrors(error.fieldErrors));
      toast.error(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <>
      <PageHeading
        title={`${terms.title} v${terms.versionNo}`}
        description={`${terms.kindLabel} • ${terms.audienceLabel}`}
        back={{ to: '/settings/terms', label: 'Back to terms of use' }}
        meta={<StatePill status={terms.status} />}
        actions={
          <>
            {a.canDelete ? (
              <Button icon={Trash2} onClick={() => setDeleting(true)}>
                Delete draft
              </Button>
            ) : null}
            {a.canRetire ? (
              <Button variant="danger" icon={XCircle} onClick={() => setRetiring(true)}>
                Retire
              </Button>
            ) : null}
            {a.canEdit ? (
              <Button icon={Save} onClick={() => void save()} pending={update.isPending} disabled={!dirty}>
                Save draft
              </Button>
            ) : null}
            {a.canPublish ? (
              <Button variant="primary" icon={Upload} onClick={() => setPublishing(true)} disabled={dirty}>
                Publish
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
      {a.canEdit && terms.publicationGateEnforced && !approvedForText ? (
        <Alert
          tone="y"
          title={pendingForText ? 'Approval requested' : 'Needs approval before publishing'}
          actions={
            !pendingForText && options.data ? (
              <Button icon={ClipboardCheck} disabled={dirty} onClick={() => void fingerprint(terms.body).then((subjectKey) => setRequesting({ subjectKey }))}>
                Request approval
              </Button>
            ) : null
          }
        >
          {pendingForText ? 'A readiness item for this text is waiting for a second person.' : 'Save the final text, then ask a second person to approve it in the release readiness register. Changing the text afterwards needs a new approval.'}
        </Alert>
      ) : null}
      <div className="grid" style={{ gridTemplateColumns: '2fr 1fr' }}>
        <Panel title="Text">
          {a.canEdit ? (
            <div className="stack">
              <Field label="Title" name="title" required error={errors.title}>
                <TextInput value={title} maxLength={200} onChange={(ev) => setTitle(ev.target.value)} />
              </Field>
              <Field label="Text" name="body" required error={errors.body}>
                <Textarea rows={16} value={body} onChange={(ev) => setBody(ev.target.value)} />
              </Field>
              <Checkbox label="People must accept this version again" checked={reaccept} onChange={(ev) => setReaccept(ev.target.checked)} />
            </div>
          ) : (
            <div style={{ whiteSpace: 'pre-wrap' }}>{terms.body}</div>
          )}
        </Panel>
        <Panel title="Details">
          <KeyValueList>
            <KeyValue label="Created by" value={terms.createdBy.name} />
            <KeyValue label="Effective" value={terms.effectiveFrom ? formatDate(terms.effectiveFrom, { timeZone }) : '—'} />
            <KeyValue label="Published" value={terms.publishedAt ? `${terms.publishedBy?.name ?? ''} • ${formatDateTime(terms.publishedAt, timeZone)}` : '—'} />
            <KeyValue label="Acceptances" value={String(terms.acceptanceCount)} />
            <KeyValue label="Fingerprint" value={terms.bodySha256 ? <code>{terms.bodySha256.slice(0, 16)}…</code> : 'Fixed on publication'} />
            {terms.changeNote ? <KeyValue label="Change note" value={terms.changeNote} /> : null}
            {terms.retiredReason ? <KeyValue label="Retired" value={`${terms.retiredReason} (${terms.retiredBy?.name ?? ''})`} /> : null}
            <KeyValue label="Approvals" value={terms.approvals.length ? terms.approvals.map((x) => `${x.reference}${x.matchesText ? '' : ' (other text)'}`).join(', ') : 'None'} />
          </KeyValueList>
        </Panel>
      </div>
      {publishing ? <PublishModal terms={terms} onClose={() => setPublishing(false)} /> : null}
      {requesting && options.data ? (
        <ReadinessForm
          options={options.data}
          initial={{
            kind: 'terms_of_use',
            title: `${terms.title} v${terms.versionNo}`,
            gate: 'terms_publication',
            subjectType: 'terms_document',
            subjectId: terms.id,
            subjectKey: requesting.subjectKey,
            subjectLabel: `${terms.kindLabel} v${terms.versionNo}`,
            requiredApproverRole: 'business_owner',
          }}
          onClose={() => setRequesting(null)}
        />
      ) : null}
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Delete this draft?"
        description="The draft cannot be recovered."
        confirmLabel="Delete draft"
        tone="danger"
        pending={remove.isPending}
        onConfirm={async () => {
          await remove.mutateAsync({ id: terms.id, rowVersion: terms.rowVersion });
          toast.success('Draft deleted');
          navigate('/settings/terms');
        }}
      />
      <ConfirmDialog
        open={retiring}
        onClose={() => setRetiring(false)}
        title={`Retire ${terms.title} v${terms.versionNo}?`}
        description="People are no longer asked to accept it. Past acceptances stay on record."
        confirmLabel="Retire"
        tone="danger"
        requireReason
        reasonMinLength={5}
        pending={retire.isPending}
        onConfirm={async (reason) => {
          await stepUp(() => retire.mutateAsync({ id: terms.id, reason: reason!, rowVersion: terms.rowVersion }));
          toast.success('Version retired');
        }}
      />
    </>
  );
}

/** Terms version (`/settings/terms/:termsId`): edit draft, request approval, publish, retire. */
export default function TermsDetailPage() {
  const { termsId = '' } = useParams();
  const terms = useTerms(termsId);
  return (
    <Page>
      {terms.isError ? (
        errorStatus(terms.error) === 404 ? (
          <NotFoundState backTo="/settings/terms" backLabel="Back to terms of use" />
        ) : (
          <ErrorState error={terms.error} thing="the terms version" onRetry={() => void terms.refetch()} />
        )
      ) : !terms.data ? (
        <Skeleton height={420} />
      ) : (
        <Detail terms={terms.data} onReload={() => void terms.refetch()} />
      )}
    </Page>
  );
}
