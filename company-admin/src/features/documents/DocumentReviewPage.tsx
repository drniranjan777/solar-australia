import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, Clock3, CloudUpload, FileText, Upload } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  Checkbox,
  DateInput,
  DropZone,
  ErrorState,
  Field,
  formatDate,
  formatDateTime,
  formatFileSize,
  formatTime,
  KeyValue,
  KeyValueList,
  NotFoundState,
  Panel,
  Progress,
  Select,
  SkeletonText,
  StatusPill,
  Textarea,
  TextInput,
  useToast,
} from '@solara/ui';
import {
  useJobDocument,
  useJobDocuments,
  useOpenDocumentFile,
  useReviewDocument,
  type DocumentGroup,
  type JobDocumentDetailResponse,
  type ReviewOutcome,
} from './api';
import { describeTypes, GROUP_LABELS, recordTitle, REVIEW_OUTCOME_LABELS } from './labels';
import { useUnsavedChangesGuard } from './unsavedChanges';
import { useDocumentUpload } from './useUpload';

const GROUP_OPTIONS = (Object.keys(GROUP_LABELS) as DocumentGroup[]).map((g) => ({ value: g, label: GROUP_LABELS[g] }));
const OUTCOME_OPTIONS = (Object.keys(REVIEW_OUTCOME_LABELS) as ReviewOutcome[]).map((o) => ({ value: o, label: REVIEW_OUTCOME_LABELS[o] }));
const EXTERNAL = '__external__';
const REFERENCE = /^[A-Za-z0-9][A-Za-z0-9 /-]{1,58}[A-Za-z0-9]$/;

type Errors = Record<string, string | undefined>;

function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Shared client checks of C34 (the server repeats them). */
function validateMetadata(group: DocumentGroup, reference: string, issueDate: string, today: string): Errors {
  const errors: Errors = {};
  const ref = reference.trim();
  if (group === 'coes' && !ref) errors.certificateReference = 'Enter the certificate reference.';
  else if (ref && !REFERENCE.test(ref)) errors.certificateReference = 'Use 3–60 letters, digits, spaces, hyphens or slashes.';
  if (group === 'coes' && !issueDate) errors.issueDate = 'Enter the issue date.';
  else if (issueDate && !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) errors.issueDate = 'Enter a date as DD/MM/YYYY.';
  else if (issueDate && issueDate > today) errors.issueDate = 'The issue date can’t be in the future.';
  return errors;
}

function apiFieldErrors(e: unknown): Errors {
  if (!isApiError(e)) return {};
  return Object.fromEntries(Object.entries(e.fieldErrors).map(([k, v]) => [k.replace(/^submittedBy\..*/, 'submittedBy'), v.join(' ')]));
}

/**
 * C34 Safety certificate / document review (company-admin-2; BRD p10): record and review an externally
 * issued document. Upload mode at `/jobs/:jobId/documents/new?group=coes` (optionally `&replaces=`).
 */
export default function DocumentReviewPage() {
  const { jobId = '', documentId } = useParams();
  return documentId ? <ReviewMode jobId={jobId} documentId={documentId} /> : <UploadMode jobId={jobId} />;
}

// ------------------------------------------------------------------ upload mode

function UploadMode({ jobId }: { jobId: string }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const me = useMe();
  const list = useJobDocuments(jobId, 'all');
  const initial = params.get('group');
  const replaces = params.get('replaces');
  const [group, setGroup] = useState<DocumentGroup>(initial === 'stc_form' || initial === 'other' ? initial : 'coes');
  const [reference, setReference] = useState('');
  const [issueDate, setIssueDate] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const limits = list.data?.upload ?? { allowed: false, reason: null, maxBytes: 0, allowedMimeTypes: [] };
  const upload = useDocumentUpload(jobId, limits);
  const tz = list.data?.job.siteTimezone ?? me.timezone;
  const guard = useUnsavedChangesGuard(Boolean(file || reference || issueDate) && !upload.pending);

  if (list.isError) return <ErrorState error={list.error} thing="documents" onRetry={() => void list.refetch()} retrying={list.isFetching} />;
  if (list.isPending) return <SkeletonText lines={8} />;

  const save = async () => {
    const next = validateMetadata(group, reference, issueDate, todayIn(tz));
    if (!file) next.file = 'Choose the issued document to upload.';
    setErrors(next);
    if (Object.values(next).some(Boolean) || !file) return;
    const result = await upload.start({ file, group, certificateReference: reference.trim() || null, issueDate: issueDate || null, replacesDocumentId: replaces });
    if (result) {
      guard.release();
      toast.success('Document uploaded. The file safety check is running.');
      navigate(`/jobs/${jobId}/documents/${result.document.id}`);
    }
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.55fr_1fr]">
      <Panel title={recordTitle(group)}>
        {!limits.allowed ? (
          <Alert tone="n" className="mb-4">
            {limits.reason}
          </Alert>
        ) : null}
        <form
          className="stack gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="File" error={errors.file} required>
            <DropZone
              accept={limits.allowedMimeTypes}
              maxSize={limits.maxBytes || undefined}
              disabled={!limits.allowed || upload.pending}
              onFiles={(files) => {
                setFile(files[0] ?? null);
                setErrors((e) => ({ ...e, file: undefined }));
                upload.setError(null);
              }}
              onReject={(r) => setErrors((e) => ({ ...e, file: r[0]?.reason === 'size' ? `Files must be ${formatFileSize(limits.maxBytes)} or smaller.` : `Upload a ${describeTypes(limits.allowedMimeTypes)} file.` }))}
              title={file ? file.name : 'Drop the issued certificate here'}
              description={file ? formatFileSize(file.size) : describeTypes(limits.allowedMimeTypes) || 'PDF or image'}
              icon={CloudUpload}
              label="Choose the document to upload"
            />
          </Field>
          <MetadataFields group={group} onGroup={setGroup} reference={reference} onReference={setReference} issueDate={issueDate} onIssueDate={setIssueDate} errors={errors} disabled={!limits.allowed} installationDate={list.data.job.installationDate} />
          {upload.progress ? <Progress label="Upload progress" value={upload.progress.sent} max={Math.max(upload.progress.total, 1)} valueText={`${formatFileSize(upload.progress.sent)} of ${formatFileSize(upload.progress.total)}`} /> : null}
          {upload.error ? <Alert tone="r">{upload.error}</Alert> : null}
          <div className="between flex-wrap gap-2">
            <ButtonLink to={`/jobs/${jobId}/documents`} icon={ArrowLeft}>
              Back
            </ButtonLink>
            <Button type="submit" variant="primary" icon={Upload} disabled={!limits.allowed} pending={upload.pending} pendingLabel="Uploading…">
              {upload.error ? 'Try again' : 'Save document'}
            </Button>
          </div>
        </form>
      </Panel>
      <ExternalOnlyAlert />
      {guard.dialog}
    </div>
  );
}

// ------------------------------------------------------------------ review mode

function ReviewMode({ jobId, documentId }: { jobId: string; documentId: string }) {
  const detail = useJobDocument(jobId, documentId);
  if (detail.isError) {
    if (isApiError(detail.error, 'NOT_FOUND')) return <NotFoundState backTo={`/jobs/${jobId}/documents`} backLabel="Back to documents" />;
    return <ErrorState error={detail.error} thing="document" onRetry={() => void detail.refetch()} retrying={detail.isFetching} />;
  }
  if (detail.isPending) return <SkeletonText lines={10} />;
  return <ReviewForm key={`${detail.data.document.id}:${detail.data.document.rowVersion}`} jobId={jobId} data={detail.data} />;
}

function ReviewForm({ jobId, data }: { jobId: string; data: JobDocumentDetailResponse }) {
  const navigate = useNavigate();
  const toast = useToast();
  const me = useMe();
  const doc = data.document;
  const tz = data.job.siteTimezone ?? me.timezone;
  const review = useReviewDocument(jobId, doc.id);
  const openFile = useOpenDocumentFile(jobId);
  const initialSubmitter = data.submittedBy.externalName ? EXTERNAL : (data.submittedBy.userId ?? doc.uploadedBy.userId ?? '');
  const [group, setGroup] = useState<DocumentGroup>(doc.group);
  const [reference, setReference] = useState(doc.certificateReference ?? '');
  const [issueDate, setIssueDate] = useState(doc.issueDate ?? '');
  const [submitter, setSubmitter] = useState(initialSubmitter);
  const [externalName, setExternalName] = useState(data.submittedBy.externalName ?? '');
  const [isDefault, setIsDefault] = useState(doc.isDefault ? 'yes' : 'no');
  const [outcome, setOutcome] = useState<ReviewOutcome>(doc.reviewStatus);
  const [reason, setReason] = useState(doc.returnReason ?? '');
  const [notify, setNotify] = useState(true);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const readOnly = !data.actions.canReview;

  const dirty =
    group !== doc.group ||
    reference !== (doc.certificateReference ?? '') ||
    issueDate !== (doc.issueDate ?? '') ||
    submitter !== initialSubmitter ||
    externalName !== (data.submittedBy.externalName ?? '') ||
    isDefault !== (doc.isDefault ? 'yes' : 'no') ||
    outcome !== doc.reviewStatus ||
    reason !== (doc.returnReason ?? '');
  const guard = useUnsavedChangesGuard(dirty && !readOnly && !review.isPending);

  const submitterOptions = useMemo(
    () => [
      ...data.submitters.map((s) => ({ value: s.userId, label: s.roleLabel ? `${s.name} (${s.roleLabel})` : s.name })),
      { value: EXTERNAL, label: 'External issuer' },
    ],
    [data.submitters],
  );
  const previous = data.versions.filter((v) => !v.current);

  const save = async () => {
    const next = validateMetadata(group, reference, issueDate, todayIn(tz));
    if (submitter === EXTERNAL && !externalName.trim()) next.submittedBy = 'Enter the external issuer’s name.';
    if (outcome === 'returned' && (reason.trim().length < 10 || reason.trim().length > 500)) next.returnReason = 'Explain why the document is returned (10–500 characters).';
    setErrors(next);
    setProblem(null);
    if (Object.values(next).some(Boolean)) return;
    try {
      await review.mutateAsync({
        expectedVersion: doc.rowVersion,
        group,
        certificateReference: reference.trim() || null,
        issueDate: issueDate || null,
        submittedBy: submitter === EXTERNAL ? { externalName: externalName.trim() } : submitter ? { userId: submitter } : undefined,
        isDefault: isDefault === 'yes',
        reviewOutcome: outcome,
        returnReason: outcome === 'returned' ? reason.trim() : null,
        notify: outcome === 'returned' ? notify : undefined,
      });
      guard.release();
      toast.success('Review saved');
      navigate(`/jobs/${jobId}/documents?highlight=${doc.id}`);
    } catch (e) {
      if (isApiError(e) && (e.code === 'STALE_VERSION' || e.status === 409)) {
        setProblem('Someone else saved this document while you were reviewing it. Reload to see their changes.');
        return;
      }
      const fieldErrors = apiFieldErrors(e);
      setErrors(fieldErrors);
      setProblem(Object.keys(fieldErrors).length ? 'Fix the highlighted fields.' : isApiError(e) ? e.message : 'The review couldn’t be saved. Check your connection and try again.');
    }
  };

  const fileLine = [doc.contentType === 'application/pdf' ? 'PDF' : doc.contentType.split('/')[1]?.toUpperCase(), formatFileSize(doc.sizeBytes), scanLine(doc.scanStatus)].filter(Boolean).join(' • ');

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.55fr_1fr]">
      <Panel title={recordTitle(group)} actions={<StatusPill domain="document" value={doc.displayState} />}>
        <form
          className="stack gap-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <button
            type="button"
            className="stack items-center gap-1 rounded border border-dashed border-border p-6 text-center"
            onClick={() => (data.actions.canOpenFile ? openFile.mutate(doc.id, { onError: (e) => toast.error(isApiError(e) ? e.message : 'The file couldn’t be opened.') }) : undefined)}
            aria-disabled={!data.actions.canOpenFile}
            aria-describedby="document-file-line"
          >
            <FileText aria-hidden className="size-6" />
            <b>{doc.fileName}</b>
            <span id="document-file-line" className="text-caption text-muted">
              {data.actions.canOpenFile ? fileLine : (data.actions.fileBlockedReason ?? fileLine)}
            </span>
            {data.actions.canOpenFile ? <span className="text-caption link">Open file</span> : null}
          </button>
          {data.lockedReason ? <Alert tone="n">{data.lockedReason}</Alert> : null}
          {readOnly && !data.lockedReason && data.actions.reviewBlockedReason ? <Alert tone="y">{data.actions.reviewBlockedReason}</Alert> : null}
          {doc.reviewStatus === 'returned' && doc.returnReason ? (
            <Alert tone="r" title="Returned">
              {doc.returnReason}
            </Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <MetadataFields
              group={group}
              onGroup={setGroup}
              reference={reference}
              onReference={setReference}
              issueDate={issueDate}
              onIssueDate={setIssueDate}
              errors={errors}
              disabled={readOnly}
              installationDate={data.job.installationDate}
              inline
            />
            <Field label="Submitted by" name="submittedBy" error={errors.submittedBy}>
              <Select value={submitter} onChange={(e) => setSubmitter(e.target.value)} options={submitterOptions} placeholder="Choose who submitted it" disabled={readOnly} />
            </Field>
            {submitter === EXTERNAL ? (
              <Field label="External issuer name" name="externalName" required>
                <TextInput value={externalName} onChange={(e) => setExternalName(e.target.value)} maxLength={120} disabled={readOnly} />
              </Field>
            ) : null}
            <Field label="Default version" name="isDefault" hint={isDefault === 'yes' && !doc.isDefault ? 'The previous default of this group becomes superseded.' : undefined}>
              <Select
                value={isDefault}
                onChange={(e) => setIsDefault(e.target.value)}
                options={[
                  { value: 'yes', label: 'Yes' },
                  { value: 'no', label: 'No' },
                ]}
                disabled={readOnly}
              />
            </Field>
            <Field label="Review outcome" name="reviewOutcome" required>
              <Select value={outcome} onChange={(e) => setOutcome(e.target.value as ReviewOutcome)} options={OUTCOME_OPTIONS} disabled={readOnly} />
            </Field>
          </div>
          {outcome === 'returned' ? (
            <div className="stack gap-3">
              <Field label="Reason for return" name="returnReason" error={errors.returnReason} required>
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} showCount disabled={readOnly} />
              </Field>
              <Checkbox label="Notify the uploader" checked={notify} onChange={(e) => setNotify(e.target.checked)} disabled={readOnly} />
            </div>
          ) : null}
          {problem ? <Alert tone="r">{problem}</Alert> : null}
          <div className="between flex-wrap gap-2">
            <ButtonLink to={`/jobs/${jobId}/documents`} icon={ArrowLeft}>
              Back
            </ButtonLink>
            <span className="row gap-2">
              {data.actions.canUploadNewVersion ? (
                <ButtonLink to={`/jobs/${jobId}/documents/new?group=${doc.group}${doc.group === 'other' ? `&replaces=${doc.id}` : ''}`} icon={Upload}>
                  Upload new version
                </ButtonLink>
              ) : null}
              {!readOnly ? (
                <Button type="submit" variant="primary" icon={ArrowRight} pending={review.isPending} pendingLabel="Saving…">
                  Save review
                </Button>
              ) : null}
            </span>
          </div>
        </form>
      </Panel>
      <div className="stack gap-4">
        <Panel title="Version history">
          <KeyValueList>
            <KeyValue label="Current" value={doc.versionLabel} />
            <KeyValue label="Previous" value={previous.length ? previous.map((v) => `${v.versionLabel} • ${stateWord(v.displayState)}`).join(', ') : 'None'} />
            <KeyValue label="Uploaded" value={`${formatDate(doc.uploadedAt, { timeZone: tz })} • ${formatTime(doc.uploadedAt, tz)}`} />
            <KeyValue label="Uploaded by" value={doc.uploadedBy.name ?? '—'} />
            <KeyValue label="Reviewer" value={data.reviewedBy?.name ?? 'Not reviewed yet'} />
            {data.reviewedAt ? <KeyValue label="Reviewed" value={formatDateTime(data.reviewedAt, tz)} /> : null}
          </KeyValueList>
          {previous.length ? (
            <ul className="stack mt-2 gap-1">
              {previous.map((v) => (
                <li key={v.id} className="row gap-2">
                  <ButtonLink variant="link" to={`/jobs/${jobId}/documents/${v.id}`}>
                    {v.versionLabel} • {v.fileName}
                  </ButtonLink>
                  <StatusPill domain="document" value={v.displayState} />
                </li>
              ))}
            </ul>
          ) : null}
        </Panel>
        <ExternalOnlyAlert />
      </div>
      {guard.dialog}
    </div>
  );
}

function stateWord(state: string): string {
  return state === 'reviewed' ? 'reviewed' : state === 'superseded' ? 'superseded' : state;
}

function scanLine(scanStatus: string): string {
  if (scanStatus === 'clean') return 'file safety check passed';
  if (scanStatus === 'pending') return 'file safety check running';
  return 'file safety check failed';
}

function ExternalOnlyAlert() {
  return (
    <Alert tone="y" icon={Clock3} title="External document only">
      Confirm the document against the installation details. Solara cannot issue or alter a safety certificate.
    </Alert>
  );
}

interface MetadataProps {
  group: DocumentGroup;
  onGroup: (g: DocumentGroup) => void;
  reference: string;
  onReference: (v: string) => void;
  issueDate: string;
  onIssueDate: (v: string) => void;
  errors: Errors;
  disabled?: boolean;
  installationDate: string | null;
  inline?: boolean;
}

function MetadataFields({ group, onGroup, reference, onReference, issueDate, onIssueDate, errors, disabled, installationDate, inline }: MetadataProps) {
  const early = Boolean(issueDate && installationDate && /^\d{4}-\d{2}-\d{2}$/.test(issueDate) && issueDate < installationDate);
  const fields = (
    <>
      <Field label="Document group" name="group" required>
        <Select value={group} onChange={(e) => onGroup(e.target.value as DocumentGroup)} options={GROUP_OPTIONS} disabled={disabled} />
      </Field>
      <Field label="Certificate reference" name="certificateReference" error={errors.certificateReference} required={group === 'coes'} optional={group !== 'coes'}>
        <TextInput value={reference} onChange={(e) => onReference(e.target.value)} maxLength={60} disabled={disabled} autoComplete="off" />
      </Field>
      <Field label="Issue date" name="issueDate" error={errors.issueDate} required={group === 'coes'} optional={group !== 'coes'} hint={early ? 'Issue date is before the installation date.' : undefined}>
        <DateInput value={issueDate} onChange={onIssueDate} disabled={disabled} />
      </Field>
    </>
  );
  return inline ? fields : <div className="grid gap-4 sm:grid-cols-2">{fields}</div>;
}

