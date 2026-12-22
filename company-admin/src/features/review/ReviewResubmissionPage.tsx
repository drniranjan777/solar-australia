import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { AlertTriangle, ArrowLeft, Barcode, CircleCheck, Image, RotateCcw, ScanLine, UserX } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import {
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  Field,
  FormErrorSummary,
  KeyValue,
  KeyValueList,
  Modal,
  NotFoundState,
  Panel,
  Pill,
  Select,
  SkeletonText,
  StatusPill,
  Table,
  Textarea,
  TextInput,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useIssue, useIssueDecision, useIssueForm, type IssueDetail, type ResubmissionItem } from './api';
import { DUPLICATE_LABELS, fromZonedInput, toZonedInput } from './labels';

function metres(m: number | null): string {
  return m === null ? '—' : `${Math.round(m)} m`;
}

/** C44 "Return task" / "Report mismatch": a new round to the assignee with fresh instructions. */
function ReturnModal({ issue, action, onClose }: { issue: IssueDetail; action: 'return' | 'report_mismatch' | null; onClose: () => void }) {
  const form = useIssueForm(issue.jobId, issue.task?.taskId, issue.issueId);
  const decide = useIssueDecision(issue.jobId, issue.issueId);
  const toast = useToast();
  const navigate = useNavigate();
  const data = form.data;
  const [text, setText] = useState('');
  const [reasonCode, setReasonCode] = useState(issue.reasonCode);
  const [assignee, setAssignee] = useState(issue.assignee?.userId ?? '');
  const [due, setDue] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [count, setCount] = useState(0);
  const dueValue = due ?? (data ? toZonedInput(data.defaults.dueAt, data.timezone) : '');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: Record<string, string[]> = {};
    if (text.trim().length < 10) found.instructions = ['Write instructions of 10 to 1,000 characters.'];
    if (!assignee) found.assigneeUserId = ['Choose who fixes this.'];
    const dueAt = data ? fromZonedInput(dueValue, data.timezone) : null;
    if (!dueAt || new Date(dueAt).getTime() <= Date.now()) found.dueAt = ['Choose a due time in the future.'];
    setErrors(found);
    setCount((n) => n + 1);
    if (Object.keys(found).length || !action) return;
    try {
      await decide.mutateAsync({ action, reasonCode, instructions: text.trim(), assigneeUserId: assignee, dueAt: dueAt!, notifyChannels: data?.defaults.notifyChannels, expectedVersion: issue.rowVersion });
      toast.success(`${issue.issueNumber} returned for another round.`);
      navigate(`/jobs/${issue.jobId}/audit/${issue.issueId}`);
    } catch (err) {
      if (isApiError(err) && Object.keys(err.fieldErrors).length) setErrors(err.fieldErrors);
      else toast.error(isApiError(err) ? err.message : 'The task could not be returned.');
    }
  };

  return (
    <Modal
      open={action !== null}
      onClose={onClose}
      title={action === 'report_mismatch' ? 'Report mismatch' : 'Return task'}
      description="The assignee gets a new request; accepted items are kept."
      busy={decide.isPending}
      formProps={{ onSubmit: submit, noValidate: true }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" icon={RotateCcw} pending={decide.isPending}>
            Return task
          </Button>
        </>
      }
    >
      {!data ? (
        <SkeletonText lines={5} />
      ) : (
        <div className="stack gap-4">
          <FormErrorSummary errors={errors} submitCount={count} labels={{ instructions: 'Instructions', assigneeUserId: 'Assign to', dueAt: 'Due' }} />
          <Field label="Reason" name="reasonCode" required>
            <Select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} options={data.reasons.map((r) => ({ value: r.code, label: r.label }))} />
          </Field>
          <Field label="Instructions" name="instructions" required error={errors.instructions?.[0]}>
            <Textarea rows={4} maxLength={1000} showCount value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Field label="Assign to" name="assigneeUserId" required error={errors.assigneeUserId?.[0]}>
            <Select value={assignee} placeholder="Choose a team member" onChange={(e) => setAssignee(e.target.value)} options={data.assignees.map((a) => ({ value: a.userId, label: a.name }))} />
          </Field>
          <Field label={`Due (${data.timezoneAbbreviation})`} name="dueAt" required error={errors.dueAt?.[0]}>
            <TextInput type="datetime-local" value={dueValue} onChange={(e) => setDue(e.target.value)} />
          </Field>
        </div>
      )}
    </Modal>
  );
}

/** C44 Review resubmission: the new attempt's items next to the request, with accept / return decisions. */
export default function ReviewResubmissionPage() {
  const { jobId = '', issueId = '' } = useParams();
  const issue = useIssue(jobId, issueId);
  const decide = useIssueDecision(jobId, issueId);
  const toast = useToast();
  const navigate = useNavigate();
  const [returning, setReturning] = useState<'return' | 'report_mismatch' | null>(null);

  if (issue.isError) {
    if (isApiError(issue.error) && issue.error.status === 404) return <NotFoundState backTo={`/jobs/${jobId}/audit`} backLabel="Back to audit" />;
    return <ErrorState error={issue.error} thing="the resubmission" onRetry={() => void issue.refetch()} retrying={issue.isFetching} />;
  }
  const d = issue.data;
  if (!d) return <SkeletonText lines={10} />;
  const r = d.resubmission;
  const allowed = new Set(d.allowedActions);
  const serialItem = r?.items.find((i) => i.serialId);

  const accept = async () => {
    try {
      await decide.mutateAsync({ action: 'accept_resubmission', expectedVersion: d.rowVersion });
      toast.success(`${d.issueNumber} closed. The resubmission is accepted.`);
      navigate(`/jobs/${jobId}/audit/${issueId}`);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'The resubmission could not be accepted.');
    }
  };

  const columns: TableColumn<ResubmissionItem>[] = [
    { id: 'item', header: 'Item', cell: (i) => i.slotLabel },
    {
      id: 'record',
      header: 'Record',
      cell: (i) =>
        i.serialValue ? (
          <span className="num">{i.serialValue}</span>
        ) : i.assetId ? (
          <ButtonLink to={`/jobs/${jobId}/photos/${i.assetId}`} variant="link" icon={Image}>
            {i.assetReference ?? 'Open photo'}
          </ButtonLink>
        ) : (
          '—'
        ),
    },
    { id: 'captured', header: 'Captured', cell: (i) => i.capturedAtLocal ?? '—' },
    { id: 'distance', header: 'Distance', align: 'right', cell: (i) => metres(i.distanceM) },
    {
      id: 'duplicate',
      header: 'Duplicate check',
      cell: (i) => {
        const l = DUPLICATE_LABELS[i.duplicateCheck] ?? DUPLICATE_LABELS.clear!;
        return (
          <Pill tone={l.tone} icon={l.tone === 'g' ? CircleCheck : AlertTriangle}>
            {i.duplicateJobNumber ? `${l.label} (${i.duplicateJobNumber})` : l.label}
          </Pill>
        );
      },
    },
    {
      id: 'status',
      header: 'Status',
      cell: (i) => (
        <span className="row gap-1">
          {i.serialStatus ? <StatusPill domain="serial" value={i.serialStatus} /> : <StatusPill domain="evidenceReview" value={i.assetStatus ?? 'pending'} />}
          {i.carriedForward ? (
            <Pill tone="n" icon={RotateCcw}>
              Carried forward
            </Pill>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <div className="stack gap-4">
      <div className="row flex-wrap items-center justify-between gap-2">
        <div className="row items-center gap-3">
          <ButtonLink to={`/jobs/${jobId}/audit/${issueId}`} variant="link" icon={ArrowLeft}>
            {d.issueNumber}
          </ButtonLink>
          <h2 className="text-h3">Review resubmission</h2>
          <StatusPill domain="issue" value={d.displayStatus} />
        </div>
        {r ? (
          <div className="row flex-wrap gap-2">
            {allowed.has('report_mismatch') ? (
              <Button icon={AlertTriangle} onClick={() => setReturning('report_mismatch')}>
                Report mismatch
              </Button>
            ) : null}
            {allowed.has('return') ? (
              <Button icon={RotateCcw} onClick={() => setReturning('return')}>
                Return task
              </Button>
            ) : null}
            {serialItem && allowed.has('approve') ? (
              <ButtonLink to={`/jobs/${jobId}/audit/${issueId}/verify?serialId=${serialItem.serialId}`} icon={ScanLine}>
                Verify source label
              </ButtonLink>
            ) : null}
            {allowed.has('accept_resubmission') ? (
              <Button variant="primary" icon={CircleCheck} onClick={() => void accept()} pending={decide.isPending}>
                Accept resubmission
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {!r ? (
        <Panel>
          <EmptyState icon={Barcode} title="Nothing resubmitted yet" description="The assignee has not sent a new attempt for this request." compact />
        </Panel>
      ) : (
        <>
          {r.ownWork ? (
            <Alert tone="y" icon={UserX} title="Independent review required">
              You submitted this work. Another reviewer must accept or approve it.
            </Alert>
          ) : null}
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Request">
              <KeyValueList>
                <KeyValue label="Item" value={d.targetLabel} />
                <KeyValue label="Reason" value={d.reasonLabel} />
                <KeyValue label="Instructions" value={d.instructions ?? '—'} />
                <KeyValue label="Round" value={String(d.round)} />
              </KeyValueList>
            </Panel>
            <Panel title={`Attempt ${String(r.attemptNo).padStart(2, '0')}`}>
              <KeyValueList>
                <KeyValue label="Submitted" value={`${r.submittedAtLocal ?? '—'} by ${r.submittedBy.name}`} />
                <KeyValue label="Received" value={`${r.receivedCount} / ${r.requiredCount}`} />
                <KeyValue label="Note" value={r.note ?? r.reasonText ?? '—'} />
              </KeyValueList>
            </Panel>
          </div>
          <Panel title="Resubmitted items" flush>
            <Table caption="Items in the resubmitted attempt" columns={columns} rows={r.items} getRowId={(i) => `${i.slotId}:${i.assetId ?? i.serialId ?? ''}`} />
          </Panel>
        </>
      )}
      <ReturnModal issue={d} action={returning} onClose={() => setReturning(null)} />
    </div>
  );
}
