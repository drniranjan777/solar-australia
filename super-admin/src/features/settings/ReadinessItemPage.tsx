import { useState } from 'react';
import { useParams } from 'react-router';
import { CheckCircle2, Pencil, RotateCcw, Send, XCircle } from 'lucide-react';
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
  Modal,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Select,
  Skeleton,
  Table,
  TextInput,
  Textarea,
  errorStatus,
  formatDateTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useReadinessActions, useReadinessItem, useReadinessOptions, type ReadinessDecisionView, type ReadinessItemDetail, type ReadinessOptions } from './api';
import { ReadinessForm } from './ReadinessForm';
import { StatePill, firstErrors } from './shared';

function DecisionModal({ item, options, onClose }: { item: ReadinessItemDetail; options: ReadinessOptions; onClose: () => void }) {
  const toast = useToast();
  const stepUp = useStepUp();
  const { decide } = useReadinessActions();
  const [decision, setDecision] = useState('approved');
  const [approverName, setApproverName] = useState('');
  const [approverRole, setApproverRole] = useState(item.requiredApproverRole);
  const [evidenceReference, setEvidence] = useState('');
  const [comment, setComment] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const submit = async () => {
    setErrors({});
    setFormError(null);
    const local: Record<string, string> = {};
    if (approverName.trim().length < 2) local.approverName = 'Enter the approver’s name.';
    if (decision !== 'review_again' && evidenceReference.trim().length < 3) local.evidenceReference = 'Enter where the agreement is recorded (minutes, email or document version).';
    if (decision !== 'approved' && comment.trim().length < 3) local.comment = 'Add a comment that explains the changes or what to review.';
    if (Object.keys(local).length) return setErrors(local);
    try {
      await stepUp(() =>
        decide.mutateAsync({
          id: item.id,
          decision,
          approverName: approverName.trim(),
          approverRole,
          evidenceReference: evidenceReference.trim() || undefined,
          comment: comment.trim() || undefined,
          rowVersion: item.rowVersion,
        }),
      );
      toast.success(`Decision recorded on ${item.reference}`);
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
      busy={decide.isPending}
      title={`Record decision on ${item.reference}`}
      description="Record the decision of the person who agreed it. You cannot decide items you submitted."
      footer={
        <>
          <Button onClick={onClose} disabled={decide.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={CheckCircle2} onClick={() => void submit()} pending={decide.isPending} pendingLabel="Recording…">
            Record decision
          </Button>
        </>
      }
    >
      <div className="stack">
        {formError ? <Alert tone="r">{formError}</Alert> : null}
        <Field label="Decision" name="decision" required>
          <Select options={options.decisions} value={decision} onChange={(ev) => setDecision(ev.target.value)} />
        </Field>
        <div className="grid" style={{ ['--cols' as string]: 2 }}>
          <Field label="Approver name" name="approverName" required error={errors.approverName}>
            <TextInput value={approverName} maxLength={120} onChange={(ev) => setApproverName(ev.target.value)} />
          </Field>
          <Field label="Approver role" name="approverRole" required error={errors.approverRole}>
            <Select options={options.approverRoles} value={approverRole} onChange={(ev) => setApproverRole(ev.target.value)} />
          </Field>
        </div>
        <Field label="Evidence" name="evidenceReference" required={decision !== 'review_again'} error={errors.evidenceReference} hint="Minutes, email or document version.">
          <TextInput value={evidenceReference} maxLength={500} onChange={(ev) => setEvidence(ev.target.value)} />
        </Field>
        <Field label="Comment" name="comment" required={decision !== 'approved'} error={errors.comment}>
          <Textarea rows={3} maxLength={2000} value={comment} onChange={(ev) => setComment(ev.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function Detail({ item, options }: { item: ReadinessItemDetail; options: ReadinessOptions | undefined }) {
  const toast = useToast();
  const stepUp = useStepUp();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const { submit, withdraw, revoke } = useReadinessActions();
  const [editing, setEditing] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const a = item.actions;

  const send = async () => {
    try {
      await submit.mutateAsync({ id: item.id, rowVersion: item.rowVersion });
      toast.success(`${item.reference} sent for approval`);
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  const columns: TableColumn<ReadinessDecisionView>[] = [
    { id: 'when', header: 'Decided', cell: (d) => formatDateTime(d.decidedAt, timeZone) },
    { id: 'decision', header: 'Decision', cell: (d) => <StatePill status={d.decision === 'review_again' ? 'returned' : 'approved'} label={d.decisionLabel} /> },
    { id: 'approver', header: 'Approver', cell: (d) => `${d.approverName} (${d.approverRoleLabel})` },
    { id: 'recorded', header: 'Recorded by', cell: (d) => d.decidedBy.name },
    { id: 'evidence', header: 'Evidence', cell: (d) => d.evidenceReference ?? '—' },
    { id: 'comment', header: 'Comment', cell: (d) => d.comment ?? '—' },
  ];

  return (
    <>
      <PageHeading
        title={`${item.reference} ${item.title}`}
        description={item.kindLabel}
        back={{ to: '/settings/readiness', label: 'Back to release readiness' }}
        meta={<StatePill status={item.status} label={item.statusLabel} />}
        actions={
          <>
            {a.canEdit && options ? (
              <Button icon={Pencil} onClick={() => setEditing(true)}>
                Edit
              </Button>
            ) : null}
            {a.canWithdraw ? (
              <Button icon={RotateCcw} onClick={() => setWithdrawing(true)}>
                Withdraw
              </Button>
            ) : null}
            {a.canRevoke ? (
              <Button variant="danger" icon={XCircle} onClick={() => setRevoking(true)}>
                Revoke approval
              </Button>
            ) : null}
            {a.canSubmit ? (
              <Button variant="primary" icon={Send} onClick={() => void send()} pending={submit.isPending}>
                Send for approval
              </Button>
            ) : null}
            {a.canDecide && options ? (
              <Button variant="primary" icon={CheckCircle2} onClick={() => setDeciding(true)}>
                Record decision
              </Button>
            ) : null}
          </>
        }
      />
      {item.status === 'pending_approval' && !a.canDecide ? <Alert tone="b">Waiting for another approver to record the decision.</Alert> : null}
      {item.revokedReason ? <Alert tone="r" title="Approval revoked">{item.revokedReason}</Alert> : null}
      <div className="grid" style={{ ['--cols' as string]: 2 }}>
        <Panel title="Item">
          <KeyValueList>
            <KeyValue label="Decision" value={item.kindLabel} />
            <KeyValue label="Unlocks" value={item.gateLabel ?? '—'} />
            <KeyValue label="Approver role" value={item.requiredApproverRoleLabel} />
            <KeyValue label="Subject" value={item.subjectLabel ?? '—'} />
            <KeyValue label="Document" value={item.documentReference ?? '—'} />
            <KeyValue label="Submission" value={item.submissionNo ? `#${item.submissionNo}` : 'Not submitted'} />
          </KeyValueList>
          {item.description ? <p>{item.description}</p> : null}
        </Panel>
        <Panel title="History">
          <KeyValueList>
            <KeyValue label="Created by" value={item.createdBy.name} />
            <KeyValue label="Sent by" value={item.requestedBy ? `${item.requestedBy.name} • ${formatDateTime(item.requestedAt, timeZone)}` : '—'} />
            <KeyValue label="Approved" value={item.approvedAt ? formatDateTime(item.approvedAt, timeZone, { zone: true }) : '—'} />
            {item.withdrawnBy ? <KeyValue label="Withdrawn by" value={`${item.withdrawnBy.name} • ${formatDateTime(item.withdrawnAt, timeZone)}`} /> : null}
            {item.revokedBy ? <KeyValue label="Revoked by" value={`${item.revokedBy.name} • ${formatDateTime(item.revokedAt, timeZone)}`} /> : null}
          </KeyValueList>
        </Panel>
      </div>
      <Panel title="Decisions" flush>
        <Table caption="Decisions" columns={columns} rows={item.decisions} getRowId={(d) => d.id} empty={<EmptyState title="No decision recorded yet." compact />} />
      </Panel>
      {editing && options ? <ReadinessForm options={options} item={item} onClose={() => setEditing(false)} /> : null}
      {deciding && options ? <DecisionModal item={item} options={options} onClose={() => setDeciding(false)} /> : null}
      <ConfirmDialog
        open={withdrawing}
        onClose={() => setWithdrawing(false)}
        title={`Withdraw ${item.reference}?`}
        description="The item goes back to draft and leaves the approval queue."
        confirmLabel="Withdraw"
        requireReason
        reasonLabel="Reason"
        pending={withdraw.isPending}
        onConfirm={async (reason) => {
          await withdraw.mutateAsync({ id: item.id, rowVersion: item.rowVersion, reason });
          toast.success(`${item.reference} withdrawn`);
        }}
      />
      <ConfirmDialog
        open={revoking}
        onClose={() => setRevoking(false)}
        title={`Revoke ${item.reference}?`}
        description="Features gated by this approval are refused again until a new item is approved."
        confirmLabel="Revoke approval"
        tone="danger"
        requireReason
        reasonMinLength={5}
        pending={revoke.isPending}
        onConfirm={async (reason) => {
          await stepUp(() => revoke.mutateAsync({ id: item.id, rowVersion: item.rowVersion, reason: reason! }));
          toast.success(`${item.reference} revoked`);
        }}
      />
    </>
  );
}

/** Release readiness item (`/settings/readiness/:itemId`). */
export default function ReadinessItemPage() {
  const { itemId = '' } = useParams();
  const item = useReadinessItem(itemId);
  const options = useReadinessOptions();
  return (
    <Page>
      {item.isError ? (
        errorStatus(item.error) === 404 ? (
          <NotFoundState backTo="/settings/readiness" backLabel="Back to release readiness" />
        ) : (
          <ErrorState error={item.error} thing="the readiness item" onRetry={() => void item.refetch()} />
        )
      ) : !item.data ? (
        <Skeleton height={360} />
      ) : (
        <Detail item={item.data} options={options.data} />
      )}
    </Page>
  );
}
