import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { AlertTriangle, ArrowLeft, BadgeCheck, CircleCheck, Clock3, Flag, Image, ShieldCheck, UserX } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ButtonLink,
  Checkbox,
  EmptyState,
  ErrorState,
  KeyValue,
  KeyValueList,
  NotFoundState,
  Panel,
  Photo,
  Pill,
  SkeletonText,
  useToast,
} from '@solara/ui';
import { useApproveJob, useIssue, useIssueDecision, useReadiness, useSerialVerification } from './api';
import { Gates } from './Gates';
import { DUPLICATE_LABELS, plural } from './labels';

/** Readiness items that accepting this correction may close. */
const CORRECTION_GATES = new Set(['issue', 'serials_incomplete', 'evidence_pending']);

/**
 * C45 Verify and approve: the corrected serial against its source label and the register, then the final
 * approval of the current revision (step-up, independent review). Accepting the resubmission and approving
 * happen in one server transaction; any other open gate refuses the approval.
 */
export default function VerifyPage() {
  const { jobId = '', issueId = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const issue = useIssue(jobId, issueId);
  const serialId = params.get('serialId') ?? issue.data?.resubmission?.items.find((i) => i.serialId)?.serialId ?? null;
  const serial = useSerialVerification(jobId, serialId);
  const readiness = useReadiness(jobId);
  const approve = useApproveJob(jobId);
  const acceptOnly = useIssueDecision(jobId, issueId);
  const [confirmed, setConfirmed] = useState(false);
  const [blocked, setBlocked] = useState<Array<{ code: string; label: string; count: number }> | null>(null);

  if (issue.isError) {
    if (isApiError(issue.error) && issue.error.status === 404) return <NotFoundState backTo={`/jobs/${jobId}/audit`} backLabel="Back to audit" />;
    return <ErrorState error={issue.error} thing="the correction" onRetry={() => void issue.refetch()} retrying={issue.isFetching} />;
  }
  const d = issue.data;
  if (!d) return <SkeletonText lines={10} />;
  const s = serial.data;
  const r = readiness.data;
  const canApprove = d.allowedActions.includes('approve');
  const canAccept = d.allowedActions.includes('accept_resubmission');
  // Gates this correction cannot close (holds, signatures, certificates, estimate, ...) mean confirming the
  // match closes the correction only (C45). Items the correction may close (its issue, serial and task) are
  // left to the server: an approval it refuses (GATES_NOT_MET, rolled back) switches to the same path.
  const otherOpen = blocked
    ? blocked.reduce((n, i) => n + i.count, 0)
    : r
      ? r.openItems.filter((i) => !CORRECTION_GATES.has(i.code)).reduce((n, i) => n + i.count, 0)
      : 0;
  const approvalPath = canApprove && r !== undefined && otherOpen === 0 && !blocked;
  const ownWork = Boolean(s?.ownWork || d.resubmission?.ownWork);
  const mismatchHref = `/jobs/${jobId}/audit?returnIssueId=${issueId}&reason=invalid_serial`;

  const run = async () => {
    if (!r) return;
    setBlocked(null);
    try {
      const res = await approve.mutateAsync({ decision: 'approve', resolveIssueId: issueId, serialId: serialId ?? undefined, confirmation: serialId ? 'label_matches_register' : undefined, expectedVersion: r.rowVersion });
      toast.success(`${res.jobNumber} version v${res.approvedRevision} approved and locked.`);
      navigate(`/jobs/${jobId}/report`);
    } catch (e) {
      if (isStepUpCancelled(e)) return;
      if (isApiError(e, 'GATES_NOT_MET')) setBlocked((e.details?.openItems as typeof blocked) ?? []);
      else {
        toast.error(isApiError(e) ? e.message : 'The job could not be approved.');
        if (isApiError(e, 'STALE_VERSION')) void readiness.refetch();
      }
    }
  };

  const confirmOnly = async () => {
    try {
      await acceptOnly.mutateAsync({ action: 'accept_resubmission', expectedVersion: d.rowVersion });
      toast.success('Match confirmed. The correction is closed.');
      navigate(`/jobs/${jobId}/audit/${issueId}`);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'The decision could not be saved. Try again.');
      if (isApiError(e, 'STALE_VERSION')) void issue.refetch();
    }
  };

  const dup = s ? (DUPLICATE_LABELS[s.duplicateCheck] ?? DUPLICATE_LABELS.clear!) : null;
  const duplicateBlocked = Boolean(s && s.duplicateCheck !== 'clear');
  const serialBlocked = Boolean(serialId) && (!confirmed || !s || s.mismatch || duplicateBlocked);

  return (
    <div className="stack gap-4">
      <div className="row items-center gap-3">
        <ButtonLink to={`/jobs/${jobId}/audit/${issueId}/review`} variant="link" icon={ArrowLeft}>
          Review resubmission
        </ButtonLink>
        <h2 className="text-h3">Verify and approve</h2>
      </div>
      {ownWork ? (
        <Alert tone="y" icon={UserX} title="Independent review required">
          You submitted this work. Another reviewer must approve it.
        </Alert>
      ) : null}
      {blocked ? (
        <Alert tone="r" icon={AlertTriangle} title="Approval is blocked">
          <ul className="stack gap-1">
            {blocked.map((i) => (
              <li key={i.code}>{i.count > 1 ? `${i.label} (${i.count})` : i.label}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Source label">
          {!serialId ? (
            <EmptyState icon={BadgeCheck} title="No serial on this correction" description="Approve once the resubmitted photos are checked." compact />
          ) : serial.isError ? (
            <ErrorState error={serial.error} thing="the serial" onRetry={() => void serial.refetch()} retrying={serial.isFetching} />
          ) : !s ? (
            <SkeletonText lines={6} />
          ) : (
            <div className="stack gap-3">
              {s.mismatch ? (
                <Alert tone="r" icon={AlertTriangle} title="Serial mismatch">
                  {`The label reads ${s.decodedValue ?? '—'}; the register holds ${s.registerValue}.`}
                </Alert>
              ) : null}
              <div className="drop stack items-center gap-2 p-4 text-center">
                <span className="eyebrow">{[s.model, s.slotLabel.toLowerCase()].filter(Boolean).join(' / ')}</span>
                <Photo src={s.labelPreviewUrl} alt={`Source label of ${s.slotLabel}`} height={220} unavailableText={s.labelAssetId ?? s.frameAssetId ? 'Preview being prepared' : 'No label photo'} />
                <span className="big num">{s.decodedValue ?? s.registerValue}</span>
              </div>
              <KeyValueList>
                <KeyValue label="Item" value={s.model ? `${s.slotLabel} • ${s.model}` : s.slotLabel} />
                <KeyValue label="Register" value={<span className="num">{s.registerValue}</span>} />
                <KeyValue label="Decoded label" value={s.decodedValue ? <span className="num">{s.decodedValue}</span> : 'Entered manually'} />
                <KeyValue label="Method" value={s.captureMethodLabel} />
                {s.correctionReason ? <KeyValue label="Correction" value={`${s.correctionReason}${s.correctionNote ? ` • ${s.correctionNote}` : ''}`} /> : null}
                <KeyValue label="Captured" value={`${s.originalCaptureLocal} by ${s.capturedBy.name}`} />
                <KeyValue label="Received" value={s.receivedLocal} />
                {dup ? <KeyValue label="Duplicate check" value={<Pill tone={dup.tone} icon={dup.tone === 'g' ? CircleCheck : AlertTriangle}>{s.duplicateJobNumber ? `${dup.label} (${s.duplicateJobNumber})` : dup.label}</Pill>} /> : null}
              </KeyValueList>
              {s.labelAssetId ?? s.frameAssetId ? (
                <ButtonLink to={`/jobs/${jobId}/photos/${s.labelAssetId ?? s.frameAssetId}`} variant="link" icon={Image}>
                  Open label photo
                </ButtonLink>
              ) : null}
            </div>
          )}
        </Panel>
        <Panel title="Final approval" description={r ? `Version v${r.revision}` : undefined}>
          {readiness.isError ? (
            <ErrorState error={readiness.error} thing="approval checks" onRetry={() => void readiness.refetch()} retrying={readiness.isFetching} />
          ) : !r ? (
            <SkeletonText lines={6} />
          ) : (
            <div className="stack gap-4">
              <Gates r={r} />
              {approvalPath ? (
                <Alert tone="g" icon={CircleCheck} title="Reviewer confirmation" live="off">
                  Approving closes the correction and locks this version.
                </Alert>
              ) : canAccept ? (
                <Alert tone="y" icon={Clock3} title="Approval not yet available" live="off">
                  {canApprove ? `${plural(otherOpen, 'item')} ${otherOpen === 1 ? 'remains' : 'remain'} open. Confirming the match closes this correction only.` : 'Confirming the match closes this correction only. Approval needs a reviewer with approval permission.'}
                </Alert>
              ) : null}
              {serialId ? <Checkbox label="The label matches the serial register" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={!s || s.mismatch || duplicateBlocked} /> : null}
              <div className="row justify-end gap-2">
                <ButtonLink to={mismatchHref} icon={Flag}>
                  Report a mismatch
                </ButtonLink>
                {approvalPath ? (
                  <Button variant="primary" icon={ShieldCheck} onClick={() => void run()} pending={approve.isPending} disabled={ownWork || serialBlocked}>
                    {serialId ? 'Confirm match and approve' : 'Approve'}
                  </Button>
                ) : (
                  <Button variant="primary" icon={ShieldCheck} onClick={() => void confirmOnly()} pending={acceptOnly.isPending} disabled={!canAccept || ownWork || serialBlocked}>
                    Confirm match
                  </Button>
                )}
              </div>
              {!canApprove && !canAccept ? <p className="text-caption text-muted">You can’t approve this job: it needs another reviewer with approval permission.</p> : null}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
