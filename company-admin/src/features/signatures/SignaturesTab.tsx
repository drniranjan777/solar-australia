import { useState } from 'react';
import { useParams } from 'react-router';
import { Bell, CircleDot, FileText, Flag, Send, Signature, X } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Avatar,
  Button,
  ButtonLink,
  ConfirmDialog,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  Panel,
  Pill,
  Select,
  SkeletonText,
  StatusPill,
  Textarea,
  useToast,
} from '@solara/ui';
import { useCreateSignatureRequest, useDecideException, useJobSignatures, useRequestException, useRevokeLink, useStartHandover, type JobSignatures, type OrderException, type SignatureCard } from './api';
import { DeclarationModal } from './DeclarationModal';
import { expiryText, signedAtText } from './labels';

const errorMessage = (e: unknown, fallback: string) => (isApiError(e) ? e.message : fallback);

/**
 * C16 Signatures (`/jobs/:jobId/signatures`): one card per required declaration (installer, designer,
 * electrician, customer), the signing-order state, the documented exception and in-person handover.
 */
export default function SignaturesTab() {
  const { jobId = '' } = useParams();
  const query = useJobSignatures(jobId);
  const canRequest = useCan('signatures.request');
  const toast = useToast();
  const handover = useStartHandover(jobId);
  const [declarationId, setDeclarationId] = useState<string | null>(null);
  const [changeRequest, setChangeRequest] = useState<SignatureCard | null>(null);
  const [cancelCard, setCancelCard] = useState<SignatureCard | null>(null);
  const revoke = useRevokeLink(jobId);

  if (query.isPending) return <SkeletonText lines={10} />;
  if (query.isError) return <ErrorState error={query.error} thing="signatures" onRetry={() => void query.refetch()} />;
  const data = query.data;
  const customer = data.cards.find((c) => c.role === 'customer');

  const startHandover = async () => {
    // Open the window inside the click so pop-up blockers allow it, then point it at the session.
    const win = window.open('', '_blank');
    try {
      const h = await handover.mutateAsync();
      if (win) {
        win.opener = null;
        win.location.href = h.handoverUrl;
      } else {
        window.location.assign(h.handoverUrl);
      }
    } catch (e) {
      win?.close();
      toast.error(errorMessage(e, 'The in-person session couldn’t be started. Try again.'));
    }
  };

  return (
    <div className="stack">
      {!data.active && data.inactiveReason ? <Alert tone="n">{data.inactiveReason}</Alert> : null}
      {canRequest && data.active && customer ? (
        <div className="between flex-wrap gap-2">
          <p className="m-0 text-muted">Declarations use the wording published for this job type. Signed records can’t be edited.</p>
          <div className="stack items-end gap-1">
            <Button icon={Signature} onClick={() => void startHandover()} pending={handover.isPending} pendingLabel="Starting…" disabled={!customer.actions.canHandover}>
              In-person signing
            </Button>
            {!customer.actions.canHandover && customer.lockReason ? <small className="text-caption text-muted">{customer.lockReason}</small> : null}
          </div>
        </div>
      ) : null}

      <WordingAlerts data={data} />
      <StatusAlert data={data} />

      <div className="grid gap-4 md:grid-cols-2">
        {data.cards.map((card) => (
          <SignatureCardPanel
            key={card.requestId ?? card.role}
            card={card}
            data={data}
            jobId={jobId}
            canRequest={canRequest && data.active}
            onViewDeclaration={setDeclarationId}
            onViewChange={setChangeRequest}
            onCancelLink={setCancelCard}
          />
        ))}
      </div>

      <ExceptionPanel data={data} jobId={jobId} />

      <DeclarationModal jobId={jobId} declarationId={declarationId} timeZone={data.timezone} onClose={() => setDeclarationId(null)} />
      <ChangeRequestModal card={changeRequest} timeZone={data.timezone} onClose={() => setChangeRequest(null)} />
      <ConfirmDialog
        open={!!cancelCard}
        onClose={() => setCancelCard(null)}
        title="Cancel the secure link?"
        description="The customer’s current link stops working straight away. You can send a new link later."
        confirmLabel="Cancel link"
        cancelLabel="Keep link"
        tone="danger"
        onConfirm={async () => {
          if (!cancelCard?.requestId) return;
          await revoke.mutateAsync({ requestId: cancelCard.requestId });
          toast.success('Secure link cancelled.');
          setCancelCard(null);
        }}
      />
    </div>
  );
}

function WordingAlerts({ data }: { data: JobSignatures }) {
  const missing = data.wording.filter((w) => !w.configured);
  if (!missing.length) return null;
  return (
    <Alert tone="r" title="Declaration wording not configured">
      No published wording exists for the {missing.map((w) => w.roleLabel.toLocaleLowerCase('en-AU')).join(', ')} declaration. Signing is blocked for{' '}
      {missing.length === 1 ? 'this role' : 'these roles'} until Solara publishes the approved wording.
    </Alert>
  );
}

function StatusAlert({ data }: { data: JobSignatures }) {
  if (data.supersededVersion && data.declarationVersion) {
    return (
      <Alert tone="r" title="Job details changed">
        Declaration v{data.supersededVersion} is no longer current. Request new signatures for v{data.declarationVersion}.
      </Alert>
    );
  }
  if (data.allSigned) {
    return (
      <Alert tone="g" title="All declarations signed">
        Declaration v{data.declarationVersion} is signed by every required party.
      </Alert>
    );
  }
  if (data.professionalComplete) {
    return (
      <Alert tone="g" title="Professional signatures received">
        The customer can now sign in person or use the secure link. A new link cancels the old one.
      </Alert>
    );
  }
  if (!data.active) return null;
  return (
    <Alert tone="y" title="Professional signatures outstanding">
      Collect the {data.waitingFor.map((r) => r.toLocaleLowerCase('en-AU')).join(', ').replace(/, ([^,]*)$/, ' and $1')} declarations before the customer signs.
      {data.exception?.status === 'approved' ? ' A documented exception lets the customer sign first.' : ''}
    </Alert>
  );
}

interface CardProps {
  card: SignatureCard;
  data: JobSignatures;
  jobId: string;
  canRequest: boolean;
  onViewDeclaration: (id: string) => void;
  onViewChange: (card: SignatureCard) => void;
  onCancelLink: (card: SignatureCard) => void;
}

function SignatureCardPanel({ card, data, jobId, canRequest, onViewDeclaration, onViewChange, onCancelLink }: CardProps) {
  const toast = useToast();
  const request = useCreateSignatureRequest(jobId);
  const tz = data.timezone;
  const isCustomer = card.role === 'customer';
  const exceptionApproved = isCustomer && data.exception?.status === 'approved' && !data.professionalComplete;
  const showExpiry = isCustomer && card.displayStatus !== 'signed' && card.linkExpiresAt;
  const expiry = expiryText(card.linkExpiresAt, tz);

  const requestProfessional = async (remind: boolean) => {
    try {
      await request.mutateAsync({ input: { role: card.role, requestId: card.requestId ?? undefined, channel: 'in_app' } });
      toast.success(remind ? `Reminder sent to ${card.signerName ?? card.roleLabel}.` : `Signature requested from ${card.signerName ?? card.roleLabel}.`);
    } catch (e) {
      toast.error(errorMessage(e, 'The request couldn’t be sent. Try again.'));
    }
  };

  return (
    <Panel
      title={card.roleLabel}
      actions={
        <div className="row gap-2">
          {exceptionApproved ? (
            <Pill tone="b" icon={CircleDot}>
              Exception approved
            </Pill>
          ) : null}
          <StatusPill domain="signature" value={card.displayStatus} params={{ role: card.roleLabel }} />
        </div>
      }
    >
      <div className="stack gap-3">
        <div className="row gap-3">
          <Avatar name={card.signerName ?? card.roleLabel} />
          <div className="stack gap-0">
            <b>{card.signerName ?? 'No one assigned'}</b>
            <small className="text-caption text-muted">
              {card.declarationVersion ? `Declaration v${card.declarationVersion} • ${data.jobNumber}` : data.jobNumber}
              {card.signerIsRepresentative ? ' • Representative' : ''}
            </small>
          </div>
        </div>
        <KeyValueList>
          <KeyValue label="Channel" value={card.signature?.channelLabel ?? card.channelLabel ?? '—'} />
          {showExpiry ? (
            <KeyValue label="Link expires" value={<span className={expiry.soon || card.displayStatus === 'expired' ? 'red' : undefined}>{expiry.text}</span>} />
          ) : (
            <KeyValue label="Signed" value={signedAtText(card.signedAt, tz)} />
          )}
          {card.signature?.witnessName ? <KeyValue label="Witness" value={card.signature.witnessName} /> : null}
          {isCustomer && (card.sentToEmailMasked || card.sentToMobileMasked) && card.displayStatus === 'awaiting' ? (
            <KeyValue label="Sent to" value={[card.sentToEmailMasked, card.sentToMobileMasked].filter(Boolean).join(' • ')} />
          ) : null}
        </KeyValueList>
        {card.reason ? <small className="text-caption text-muted">{card.reason}</small> : null}
        {card.displayStatus === 'declined' && card.declineReasonLabel ? <small>Reason: {card.declineReasonLabel}</small> : null}

        <div className="row flex-wrap gap-2">
          {card.declarationId && card.displayStatus === 'signed' ? (
            <Button variant="link" icon={FileText} onClick={() => onViewDeclaration(card.declarationId!)}>
              View declaration
            </Button>
          ) : null}
          {canRequest && !isCustomer && card.actions.canRequest && card.displayStatus !== 'awaiting' ? (
            <Button variant="primary" icon={Send} pending={request.isPending} pendingLabel="Requesting…" onClick={() => void requestProfessional(false)}>
              Request signature
            </Button>
          ) : null}
          {canRequest && !isCustomer && card.actions.canRemind ? (
            <Button variant="link" icon={Bell} pending={request.isPending} pendingLabel="Sending…" onClick={() => void requestProfessional(true)}>
              Send reminder
            </Button>
          ) : null}
          {isCustomer && card.displayStatus === 'declined' ? (
            <Button variant="link" icon={Flag} onClick={() => onViewChange(card)}>
              View change request
            </Button>
          ) : null}
          {canRequest && isCustomer && card.displayStatus !== 'signed' && card.requestId ? (
            card.actions.canSendLink ? (
              <ButtonLink variant="primary" icon={Send} to={`/jobs/${jobId}/signatures/customer/send`}>
                {card.sentAt ? 'Resend secure link' : 'Send secure link'}
              </ButtonLink>
            ) : card.locked ? (
              <Button variant="primary" icon={Send} disabled>
                Send secure link
              </Button>
            ) : null
          ) : null}
          {canRequest && isCustomer && card.actions.canCancelLink ? (
            <Button variant="link" icon={X} onClick={() => onCancelLink(card)}>
              Cancel link
            </Button>
          ) : null}
        </div>
        {isCustomer && card.locked && card.lockReason ? <small className="text-caption text-muted">{card.lockReason}</small> : null}
      </div>
    </Panel>
  );
}

function ChangeRequestModal({ card, timeZone, onClose }: { card: SignatureCard | null; timeZone: string; onClose: () => void }) {
  return (
    <ConfirmDialog
      open={!!card}
      onClose={onClose}
      onConfirm={onClose}
      title="Change requested"
      description={card ? `${card.signerName ?? 'The customer'} declined to sign and asked for a correction. No signature was recorded.` : undefined}
      confirmLabel="Close"
      cancelLabel="Back"
    >
      {card ? (
        <KeyValueList>
          <KeyValue label="Reason" value={card.declineReasonLabel ?? '—'} />
          <KeyValue label="Comment" value={card.declineReason ?? 'No comment'} />
          <KeyValue label="Requested" value={card.declinedAt ? signedAtText(card.declinedAt, timeZone) : '—'} />
        </KeyValueList>
      ) : null}
      <p className="text-caption text-muted">Correct the job details, then send a new secure link. Changing equipment or site details issues a new declaration version.</p>
    </ConfirmDialog>
  );
}

function ExceptionPanel({ data, jobId }: { data: JobSignatures; jobId: string }) {
  const toast = useToast();
  const requestException = useRequestException(jobId);
  const decide = useDecideException(jobId);
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ reasonCode?: string; note?: string }>({});
  const [decision, setDecision] = useState<'approve' | 'reject' | 'revoke' | null>(null);
  const ex = data.exception;

  if (!ex && (!data.canRequestException || data.professionalComplete || !data.active)) return null;

  const submit = async () => {
    const next: typeof errors = {};
    if (!reasonCode) next.reasonCode = 'Choose a reason.';
    if (note.trim().length < 10) next.note = 'Explain why the customer must sign first (at least 10 characters).';
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      await requestException.mutateAsync({ reasonCode, note: note.trim() });
      toast.success('Exception requested. An admin must approve it.');
      setNote('');
      setReasonCode('');
    } catch (e) {
      if (isApiError(e) && e.fieldErrors.note) setErrors({ note: e.fieldErrors.note[0] });
      else toast.error(errorMessage(e, 'The exception couldn’t be requested. Try again.'));
    }
  };

  const run = async (kind: 'approve' | 'reject' | 'withdraw' | 'revoke', decisionNote?: string) => {
    if (!ex) return;
    try {
      await decide.mutateAsync({ id: ex.id, decision: kind, note: decisionNote });
      toast.success({ approve: 'Exception approved.', reject: 'Exception rejected.', withdraw: 'Exception withdrawn.', revoke: 'Exception revoked.' }[kind]);
    } catch (e) {
      if (isStepUpCancelled(e)) return;
      toast.error(errorMessage(e, 'The decision couldn’t be saved. Try again.'));
      throw e;
    }
  };

  return (
    <Panel title="Signing order exception" description="The customer normally signs after every professional. A documented exception needs a second person to approve it.">
      {ex && (ex.status === 'pending' || ex.status === 'approved') ? (
        <div className="stack gap-3">
          <div className="row gap-2">
            <ExceptionPill exception={ex} />
            <b>{ex.reasonLabel}</b>
          </div>
          <p className="m-0">{ex.note}</p>
          <KeyValueList>
            <KeyValue label="Requested by" value={`${ex.requestedByName} • ${signedAtText(ex.requestedAt, data.timezone)}`} />
            {ex.decidedByName ? <KeyValue label="Decided by" value={`${ex.decidedByName} • ${signedAtText(ex.decidedAt, data.timezone)}`} /> : null}
            {ex.decisionNote ? <KeyValue label="Decision note" value={ex.decisionNote} /> : null}
          </KeyValueList>
          <div className="row flex-wrap gap-2">
            {ex.canDecide ? (
              <>
                <Button variant="primary" onClick={() => setDecision('approve')}>
                  Approve exception
                </Button>
                <Button onClick={() => setDecision('reject')}>Reject</Button>
              </>
            ) : null}
            {ex.canWithdraw ? (
              <Button variant="link" pending={decide.isPending} onClick={() => void run('withdraw').catch(() => undefined)}>
                Withdraw request
              </Button>
            ) : null}
            {ex.canRevoke ? (
              <Button variant="link" onClick={() => setDecision('revoke')}>
                Revoke exception
              </Button>
            ) : null}
          </div>
          {ex.status === 'pending' && !ex.canDecide ? <small className="text-caption text-muted">Another admin with approval permission must decide. You can’t approve your own request.</small> : null}
        </div>
      ) : (
        <div className="stack gap-3">
          {ex ? (
            <small className="text-caption text-muted">
              The last request was {ex.status} {ex.decidedByName ? `by ${ex.decidedByName}` : ''}.
            </small>
          ) : null}
          {data.canRequestException ? (
            data.exceptionReasons.length ? (
              <>
                <Field label="Reason" name="reasonCode" required error={errors.reasonCode}>
                  <Select placeholder="Choose a reason" value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} options={data.exceptionReasons.map((r) => ({ value: r.code, label: r.label }))} />
                </Field>
                <Field label="Why must the customer sign first?" name="note" required error={errors.note}>
                  <Textarea rows={3} maxLength={1000} showCount value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <div>
                  <Button onClick={() => void submit()} pending={requestException.isPending} pendingLabel="Requesting…">
                    Request exception
                  </Button>
                </div>
              </>
            ) : (
              <Alert tone="n">Exception reasons aren’t configured for your platform, so the customer must sign after the professionals.</Alert>
            )
          ) : null}
        </div>
      )}
      <ConfirmDialog
        open={decision !== null}
        onClose={() => setDecision(null)}
        title={decision === 'approve' ? 'Approve the exception?' : decision === 'reject' ? 'Reject the exception?' : 'Revoke the exception?'}
        description={
          decision === 'approve'
            ? 'The customer can sign before the remaining professionals. This is recorded in the audit trail.'
            : decision === 'revoke'
              ? 'Live customer links stay valid only once every professional has signed.'
              : 'The customer will sign after every professional.'
        }
        confirmLabel={decision === 'approve' ? 'Approve' : decision === 'reject' ? 'Reject' : 'Revoke'}
        tone={decision === 'approve' ? 'default' : 'danger'}
        requireReason={decision !== 'approve'}
        reasonLabel="Note"
        onConfirm={async (reason) => {
          if (!decision) return;
          await run(decision, reason);
          setDecision(null);
        }}
      />
    </Panel>
  );
}

function ExceptionPill({ exception }: { exception: OrderException }) {
  if (exception.status === 'approved')
    return (
      <Pill tone="b" icon={CircleDot}>
        Exception approved
      </Pill>
    );
  return <Pill tone="y">Awaiting approval</Pill>;
}
