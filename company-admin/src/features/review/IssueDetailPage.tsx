import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { AlertTriangle, ArrowLeft, ArrowRight, ChevronRight, CircleCheck, CircleDot, ClipboardCheck, History, MailWarning, MapPin, MessageSquare, Minus, RotateCw, ShieldAlert, ShieldCheck, Smartphone, XCircle } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  ConfirmDialog,
  ErrorState,
  KeyValue,
  KeyValueList,
  Mark,
  NotFoundState,
  Panel,
  Pill,
  SkeletonText,
  StatusPill,
  Timeline,
  useToast,
} from '@solara/ui';
import { type IssueDetail, useIssue, useIssueDecision, useRetryNotification, type IssueDecisionInput } from './api';
import { FieldPreviewModal } from './FieldPreviewModal';
import { CHANNEL_LABELS, RESOLUTION_LABELS, plural } from './labels';

const TONE_ICON = { g: CircleCheck, y: CircleDot, r: AlertTriangle, b: CircleDot, n: CircleDot } as const;
type DialogAction = Extract<IssueDecisionInput['action'], 'cancel' | 'accept_records' | 'mark_eligibility_unresolved' | 'resolve_site_review' | 'resolve_field_request'>;

const DIALOGS: Record<DialogAction, { title: string; confirm: string; reasonLabel: string; danger: boolean; done: string }> = {
  cancel: { title: 'Cancel this request?', confirm: 'Cancel request', reasonLabel: 'Why is it cancelled?', danger: true, done: 'Request cancelled. The records are back in review.' },
  accept_records: { title: 'Accept the records?', confirm: 'Accept records', reasonLabel: 'Assessment note', danger: false, done: 'Records accepted. The hold is released.' },
  mark_eligibility_unresolved: {
    title: 'Mark eligibility unresolved?',
    confirm: 'Mark unresolved',
    reasonLabel: 'Assessment note',
    danger: true,
    done: 'Eligibility marked unresolved. Approval stays blocked.',
  },
  resolve_site_review: {
    title: 'Resolve the site review?',
    confirm: 'Resolve',
    reasonLabel: 'How was the site location checked?',
    danger: false,
    done: 'Site review resolved. The installer has been told.',
  },
  resolve_field_request: {
    title: 'Resolve the field request?',
    confirm: 'Resolve',
    reasonLabel: 'What was checked or changed?',
    danger: false,
    done: 'Field request resolved. The crew member has been told.',
  },
};

const FIELD_REQUEST_KINDS = new Set(['declaration_issue', 'design_mismatch']);

/** Status-driven alert of C40 (company-admin-2 "Alert by status"); null when another alert covers it. */
function statusAlert(d: IssueDetail, jobId: string, issueId: string) {
  const slot = d.slots.find((s) => s.requested)?.label ?? d.targetLabel;
  const assignee = d.assignee?.name ?? 'The assignee';
  if (d.status === 'cancelled' || d.displayStatus === 'cancelled') {
    return (
      <Alert tone="n" icon={Minus} title="Issue cancelled">
        {d.resolutionNote ?? 'No further action is needed.'}
      </Alert>
    );
  }
  if (d.kind === 'hold' && d.status !== 'resolved') {
    return (
      <Alert tone="r" title="Held for compliance review">
        Approval is blocked until the issue is resolved.
      </Alert>
    );
  }
  if (d.status === 'resolved' || d.displayStatus === 'closed') {
    const attempt = d.attempts.at(-1);
    return (
      <Alert tone="g" title={d.kind === 'correction' ? 'Correction closed' : 'Issue closed'} live="polite">
        {d.resolvedBy && attempt && d.resolution === 'accepted_resubmission'
          ? `${d.resolvedBy.name} accepted attempt ${String(attempt.attemptNo).padStart(2, '0')}${d.resolvedAtLocal ? ` at ${d.resolvedAtLocal}` : ''}.`
          : `${RESOLUTION_LABELS[d.resolution ?? ''] ?? 'Resolved'}${d.resolvedBy ? ` by ${d.resolvedBy.name}` : ''}${d.resolvedAtLocal ? ` • ${d.resolvedAtLocal}` : ''}.`}
      </Alert>
    );
  }
  if (d.resubmission || d.displayStatus === 'resubmitted') {
    return (
      <Alert
        tone="b"
        icon={CircleDot}
        title={`${assignee} resubmitted ${slot}`}
        actions={
          <ButtonLink to={`/jobs/${jobId}/audit/${issueId}/review`} variant="primary" iconAfter={ArrowRight}>
            Review submission
          </ButtonLink>
        }
      >
        Review the new attempt before approving.
      </Alert>
    );
  }
  if (d.kind === 'correction' && d.status !== 'draft' && !d.failedDeliveries.length) {
    return (
      <Alert tone="g" title={`${assignee} has been notified`} live="polite">
        {`${slot}${d.dueAtLocal ? ` is due by ${d.dueAtLocal}` : ' is waiting for the assignee'}.${d.preservedCount ? ` The ${plural(d.preservedCount, 'original record')} ${d.preservedCount === 1 ? 'is' : 'are'} preserved.` : ''}`}
      </Alert>
    );
  }
  return null;
}

/** C40 issue detail: the request, its delivery, attempts and the decisions available now. */
export default function IssueDetailPage() {
  const { jobId = '', issueId = '' } = useParams();
  const issue = useIssue(jobId, issueId);
  const decide = useIssueDecision(jobId, issueId);
  const retry = useRetryNotification(jobId, issueId);
  const toast = useToast();
  const canReadActivity = useCan('activity.read');
  const canSeeQueue = useCan(['evidence.review', 'evidence.return', 'jobs.approve'], { mode: 'any' });
  const [dialog, setDialog] = useState<DialogAction | null>(null);
  const [preview, setPreview] = useState(false);

  if (issue.isError) {
    if (isApiError(issue.error) && issue.error.status === 404) return <NotFoundState backTo={`/jobs/${jobId}/audit`} backLabel="Back to audit" />;
    return <ErrorState error={issue.error} thing="this issue" onRetry={() => void issue.refetch()} retrying={issue.isFetching} />;
  }
  const d = issue.data;
  if (!d) return <SkeletonText lines={10} />;
  const allowed = new Set(d.allowedActions);

  const runDialog = async (reason?: string) => {
    if (!dialog) return;
    try {
      await decide.mutateAsync({ action: dialog, reason, expectedVersion: d.rowVersion });
      toast.success(DIALOGS[dialog].done);
      setDialog(null);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'The decision could not be saved. Try again.');
      if (isApiError(e, 'STALE_VERSION')) void issue.refetch();
    }
  };

  const runRetry = async () => {
    try {
      const r = await retry.mutateAsync();
      toast.success(`${plural(r.retried, 'notification')} queued again.`);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'The notification could not be retried.');
    }
  };

  return (
    <div className="stack gap-4">
      <div className="row flex-wrap items-center justify-between gap-2">
        <div className="row items-center gap-3">
          <ButtonLink to={`/jobs/${jobId}/audit`} variant="link" icon={ArrowLeft}>
            Audit
          </ButtonLink>
          <h2 className="text-h3 num">{d.issueNumber}</h2>
          <StatusPill domain="issue" value={d.displayStatus} />
          {d.overdue ? (
            <Pill tone="r" icon={AlertTriangle}>
              Overdue
            </Pill>
          ) : null}
        </div>
        <div className="row flex-wrap gap-2">
          {d.kind === 'correction' && d.status !== 'draft' ? (
            <Button icon={Smartphone} onClick={() => setPreview(true)}>
              View mobile request
            </Button>
          ) : null}
          {allowed.has('cancel') ? (
            <Button variant="danger" icon={XCircle} onClick={() => setDialog('cancel')}>
              Cancel request
            </Button>
          ) : null}
          {allowed.has('accept_resubmission') || allowed.has('return') ? (
            <ButtonLink to={`/jobs/${jobId}/audit/${issueId}/review`} variant="primary" iconAfter={ArrowRight}>
              Review resubmission
            </ButtonLink>
          ) : null}
          {allowed.has('mark_eligibility_unresolved') ? (
            <Button variant="danger" icon={ShieldAlert} onClick={() => setDialog('mark_eligibility_unresolved')}>
              Eligibility unresolved
            </Button>
          ) : null}
          {allowed.has('resolve_site_review') ? (
            <Button variant="primary" icon={MapPin} onClick={() => setDialog('resolve_site_review')}>
              Resolve site review
            </Button>
          ) : null}
          {allowed.has('resolve_field_request') ? (
            <Button variant="primary" icon={MessageSquare} onClick={() => setDialog('resolve_field_request')}>
              Resolve request
            </Button>
          ) : null}
          {allowed.has('accept_records') ? (
            <Button variant="primary" icon={ShieldCheck} onClick={() => setDialog('accept_records')}>
              Accept records
            </Button>
          ) : null}
        </div>
      </div>

      {d.failedDeliveries.length && allowed.has('retry_notification') ? (
        <Alert
          tone="r"
          icon={MailWarning}
          title="Notification not delivered"
          actions={
            <Button icon={RotateCw} onClick={() => void runRetry()} pending={retry.isPending}>
              Retry notification
            </Button>
          }
        >
          {d.failedDeliveries.map((f) => `${CHANNEL_LABELS[f.channel]} failed ${f.failedAtLocal}`).join(' • ')}
        </Alert>
      ) : null}
      {statusAlert(d, jobId, issueId)}
      {FIELD_REQUEST_KINDS.has(d.kind) && allowed.has('resolve_field_request') ? (
        <Alert tone="b" icon={MessageSquare} title={d.kind === 'design_mismatch' ? 'The designer reported a design mismatch' : 'A signer reported a problem with the declaration'}>
          Correct the job details if needed, then resolve the request. The signer is told the outcome and can sign once the details are right.
        </Alert>
      ) : null}
      {d.kind === 'site_review' && allowed.has('resolve_site_review') ? (
        <Alert tone="b" icon={MapPin} title="The installer asked the office to check the site location">
          If the pin is wrong, move it on the job’s site first. Resolving records whether the pin was moved or confirmed, and later arrivals are checked against the current pin.
        </Alert>
      ) : null}
      {d.escalatedTo ? (
        <Alert tone="r" icon={ShieldAlert} title="Escalated to compliance">
          Held under <Link to={`/jobs/${jobId}/audit/${d.escalatedTo.issueId}`}>{d.escalatedTo.issueNumber}</Link>.
        </Alert>
      ) : null}
      {d.escalatedFrom ? (
        <Alert tone="b" title="Escalated from a correction">
          Raised from <Link to={`/jobs/${jobId}/audit/${d.escalatedFrom.issueId}`}>{d.escalatedFrom.issueNumber}</Link>.
        </Alert>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel title={`Issue ${d.issueNumber}`} description={d.kind === 'hold' ? 'Compliance hold' : d.kind === 'site_review' ? 'Site review request' : FIELD_REQUEST_KINDS.has(d.kind) ? 'Field request' : 'Correction request'}>
          <KeyValueList>
            <KeyValue label="Item" value={d.targetLabel} />
            <KeyValue label="Status" value={d.statusLabel} />
            {d.task ? <KeyValue label="Task" value={`${d.task.stageLabel} • ${d.task.label} (${d.task.acceptedQuantity} / ${d.task.requiredQuantity} accepted)`} /> : null}
            <KeyValue label="Reason" value={d.reasonLabel} />
            <KeyValue label={d.kind === 'hold' ? 'What happened' : 'Instructions'} value={d.instructions ?? d.reasonText ?? '—'} />
            <KeyValue label="Raised" value={`${d.raisedAtLocal}${d.raisedBy ? ` by ${d.raisedBy.name}` : ''}`} />
            {d.kind === 'correction' ? <KeyValue label="Assigned to" value={d.assignee ? `${d.assignee.name}${d.assignee.roleLabel ? ` • ${d.assignee.roleLabel}` : ''}` : 'Unassigned'} /> : null}
            {d.dueAtLocal ? <KeyValue label="Due" value={<span className={d.overdue ? 'red' : undefined}>{`${d.dueAtLocal}${d.overdue ? ' • Overdue' : ''}`}</span>} /> : null}
            {d.kind === 'correction' ? <KeyValue label="Notified by" value={d.notifyChannels.map((c) => CHANNEL_LABELS[c]).join(', ')} /> : null}
            <KeyValue label="Round" value={String(d.round)} />
            {d.preservedCount ? <KeyValue label="Kept" value={`${plural(d.preservedCount, 'accepted record')} untouched`} /> : null}
            {d.resolution ? <KeyValue label="Outcome" value={`${RESOLUTION_LABELS[d.resolution] ?? d.resolution}${d.resolvedBy ? ` by ${d.resolvedBy.name}` : ''}${d.resolvedAtLocal ? ` • ${d.resolvedAtLocal}` : ''}`} /> : null}
            {d.resolutionNote ? <KeyValue label="Note" value={d.resolutionNote} /> : null}
          </KeyValueList>
          {d.slots.length ? (
            <ul className="row mt-4 flex-wrap gap-2" aria-label="Items of the task">
              {d.slots.map((s) => (
                <li key={s.slotId}>
                  <Pill tone={s.requested ? 'r' : s.state === 'accepted' ? 'g' : 'n'} icon={s.requested ? AlertTriangle : s.state === 'accepted' ? CircleCheck : CircleDot}>
                    {`${s.label}${s.requested ? ' • requested' : ''}`}
                  </Pill>
                </li>
              ))}
            </ul>
          ) : null}
        </Panel>
        <div className="stack gap-4">
        <Panel title="Next actions" flush>
          <ul aria-label="Next actions">
            {d.kind === 'correction' && d.status !== 'draft' ? (
              <li>
                <button type="button" className="item w-full text-left" onClick={() => setPreview(true)}>
                  <span className="row">
                    <Mark icon={Smartphone} tone="g" />
                    <span>
                      <b>{`${d.assignee?.roleLabel ?? 'Installer'} notification`}</b>
                      <small>Preview the correction flow</small>
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" />
                </button>
              </li>
            ) : null}
            {canReadActivity ? (
              <li>
                <Link className="item" to={`/jobs/${jobId}/activity?issueId=${issueId}`}>
                  <span className="row">
                    <Mark icon={History} tone="b" />
                    <span>
                      <b>Audit history</b>
                      <small>See the decision trail</small>
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" />
                </Link>
              </li>
            ) : null}
            {canSeeQueue ? (
              <li>
                <Link className="item" to="/review-queue">
                  <span className="row">
                    <Mark icon={ClipboardCheck} tone="y" />
                    <span>
                      <b>Review queue</b>
                      <small>Check other jobs</small>
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" />
                </Link>
              </li>
            ) : null}
          </ul>
        </Panel>
        <Panel title="Attempts">
          {d.attempts.length ? (
            <Timeline
              label="Attempts of the task"
              items={d.attempts.map((a) => ({
                id: a.attemptId,
                icon: TONE_ICON[a.tone],
                tone: a.tone,
                title: `Attempt ${String(a.attemptNo).padStart(2, '0')} • ${a.outcomeLabel}`,
                description: `${a.actorLabel} • ${a.resultCount}`,
                time: a.atLocal ?? undefined,
                dateTime: a.at ?? undefined,
              }))}
            />
          ) : (
            <p className="text-muted">No attempts submitted yet.</p>
          )}
        </Panel>
        </div>
      </div>

      <ConfirmDialog
        open={dialog !== null}
        onClose={() => setDialog(null)}
        onConfirm={runDialog}
        title={dialog ? DIALOGS[dialog].title : ''}
        confirmLabel={dialog ? DIALOGS[dialog].confirm : ''}
        tone={dialog && DIALOGS[dialog].danger ? 'danger' : 'default'}
        requireReason
        reasonLabel={dialog ? DIALOGS[dialog].reasonLabel : ''}
        reasonMinLength={10}
        reasonMaxLength={500}
        pending={decide.isPending}
        closeOnConfirm={false}
      />
      <FieldPreviewModal jobId={jobId} issueId={preview ? issueId : null} onClose={() => setPreview(false)} />
    </div>
  );
}
