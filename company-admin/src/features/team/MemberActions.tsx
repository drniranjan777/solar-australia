import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { FileText, KeyRound, Mail, MailX, Plus, RotateCcw, ShieldCheck, Trash2, UserCheck, UserX } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import { Alert, Button, ConfirmDialog, Item, Mark, Modal, SkeletonText, Tooltip, formatDate, useToast } from '@solara/ui';
import { newIdempotencyKey, useOpenAssignments, useTeamActions, type CredentialResponse, type CredentialType, type InviteOptionsResponse, type TeamMemberDetail } from './api';
import { CredentialFields, emptyCredential, toCredentialInput, validateCredential, type CredentialDraft, type CredentialErrors } from './CredentialFields';
import { CREDENTIAL_TYPE_LABELS, CredentialPill } from './labels';

const SELF_TOOLTIP = 'You can’t change your own access';

function useActionError() {
  const toast = useToast();
  return (error: unknown) => {
    if (isStepUpCancelled(error)) return;
    if (isApiError(error, 'LAST_COMPANY_ADMIN')) {
      toast.error('At least one active Company Admin is required.');
      return;
    }
    toast.error(isApiError(error) ? error.message : 'Something went wrong. Try again.');
  };
}

function SelfGuard({ self, children }: { self: boolean; children: React.ReactElement<React.ComponentProps<typeof Tooltip>["children"]["props"]> }) {
  return self ? <Tooltip content={SELF_TOOLTIP}>{children}</Tooltip> : children;
}

/** C25 edit-mode header actions: resend or withdraw invitation, suspend / reactivate, reset authenticator, remove. */
export function MemberActions({ member }: { member: TeamMemberDetail }) {
  const navigate = useNavigate();
  const toast = useToast();
  const onError = useActionError();
  const canInvite = useCan('team.invite');
  const { suspend, reactivate, remove, resetMfa, resend, withdraw } = useTeamActions();
  const [dialog, setDialog] = useState<'suspend' | 'reactivate' | 'remove' | 'mfa' | 'withdraw' | null>(null);
  const self = member.isSelf;
  const name = member.fullName;
  const blockedProps = (blocked: boolean) => (blocked ? { 'aria-disabled': true as const, onClick: (e: React.MouseEvent) => e.preventDefault() } : {});

  const run = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action();
      toast.success(success);
      setDialog(null);
      return true;
    } catch (error) {
      onError(error);
      return false;
    }
  };

  return (
    <>
      {member.status === 'invited' && member.invitation && canInvite ? (
        <>
          <Button
            icon={Mail}
            pending={resend.isPending}
            disabled={member.invitation.resendsLeftToday === 0}
            onClick={() => void run(() => resend.mutateAsync({ invitationId: member.invitation!.id }), `Invitation resent to ${name}`)}
          >
            Resend invitation
          </Button>
          {member.invitation.status === 'pending' ? (
            <Button icon={MailX} onClick={() => setDialog('withdraw')}>
              Withdraw invitation
            </Button>
          ) : null}
        </>
      ) : null}
      {member.canResetMfa ? (
        <Button icon={KeyRound} onClick={() => setDialog('mfa')}>
          Reset authenticator
        </Button>
      ) : null}
      {member.status === 'suspended' ? (
        <SelfGuard self={self}>
          <Button icon={UserCheck} {...blockedProps(self || member.suspensionSource === 'platform')} onClick={self ? undefined : () => setDialog('reactivate')}>
            Reactivate
          </Button>
        </SelfGuard>
      ) : member.status === 'active' ? (
        <SelfGuard self={self}>
          <Button variant="danger" icon={UserX} {...blockedProps(self)} onClick={self ? undefined : () => setDialog('suspend')}>
            Suspend access
          </Button>
        </SelfGuard>
      ) : null}
      <SelfGuard self={self}>
        <Button variant="danger" icon={Trash2} {...blockedProps(self)} onClick={self ? undefined : () => setDialog('remove')}>
          Remove user
        </Button>
      </SelfGuard>

      <ConfirmDialog
        open={dialog === 'suspend'}
        onClose={() => setDialog(null)}
        title={`Suspend ${name}?`}
        description="They are signed out of the web portal and the field app at once. Their open assignments stay on the jobs for reassignment."
        tone="danger"
        confirmLabel="Suspend access"
        confirmIcon={UserX}
        requireReason
        reasonLabel="Reason"
        reasonMinLength={3}
        pending={suspend.isPending}
        closeOnConfirm={false}
        onConfirm={(reason) =>
          run(async () => {
            const res = await suspend.mutateAsync({ memberId: member.id, reason: reason ?? '' });
            if (res.openAssignments > 0) toast.info(`${res.openAssignments} open assignment${res.openAssignments === 1 ? '' : 's'} need reassigning.`);
          }, `${name} suspended`)
        }
      />
      <ConfirmDialog
        open={dialog === 'reactivate'}
        onClose={() => setDialog(null)}
        title={`Reactivate ${name}?`}
        description="They can sign in again with their existing roles and login access."
        confirmLabel="Reactivate"
        confirmIcon={UserCheck}
        pending={reactivate.isPending}
        closeOnConfirm={false}
        onConfirm={() => run(() => reactivate.mutateAsync({ memberId: member.id }), `${name} reactivated`)}
      />
      <ConfirmDialog
        open={dialog === 'mfa'}
        onClose={() => setDialog(null)}
        title={`Reset ${name}’s authenticator?`}
        description="Their two-step verification is removed and they are signed out. If sign-in codes are in use, they set up a new authenticator at their next sign-in."
        confirmLabel="Reset authenticator"
        confirmIcon={KeyRound}
        tone="danger"
        requireReason
        reasonLabel="Reason"
        reasonMinLength={3}
        pending={resetMfa.isPending}
        closeOnConfirm={false}
        onConfirm={(reason) => run(() => resetMfa.mutateAsync({ memberId: member.id, reason: reason ?? '' }), `${name}’s authenticator was reset`)}
      />
      <ConfirmDialog
        open={dialog === 'withdraw'}
        onClose={() => setDialog(null)}
        title={`Withdraw ${name}’s invitation?`}
        description="The link and code stop working. You can resend the invitation later."
        confirmLabel="Withdraw invitation"
        confirmIcon={MailX}
        pending={withdraw.isPending}
        closeOnConfirm={false}
        onConfirm={() => run(() => withdraw.mutateAsync({ invitationId: member.invitation!.id }), 'Invitation withdrawn')}
      />
      {dialog === 'remove' ? (
        <RemoveMemberModal
          member={member}
          pending={remove.isPending}
          onClose={() => setDialog(null)}
          onConfirm={async (reason) => {
            if (await run(() => remove.mutateAsync({ memberId: member.id, reason }), `${name} removed from the team`)) void navigate('/team');
          }}
        />
      ) : null}
    </>
  );
}

/** "Remove {name}": lists open assignments (they must be reassigned from each job first) and asks for a reason. */
function RemoveMemberModal({ member, pending, onClose, onConfirm }: { member: TeamMemberDetail; pending: boolean; onClose: () => void; onConfirm: (reason: string) => void }) {
  const work = useOpenAssignments(member.id, true);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const blocked = (work.data?.items.length ?? 0) > 0;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Remove ${member.fullName}`}
      busy={pending}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger-solid"
            icon={Trash2}
            pending={pending}
            disabled={blocked || work.isPending}
            onClick={() => {
              if (reason.trim().length < 3) {
                setError('Enter a reason of at least 3 characters.');
                return;
              }
              onConfirm(reason.trim());
            }}
          >
            Remove user
          </Button>
        </>
      }
    >
      <div className="stack">
        <p>They lose access at once. Their evidence, signatures and credential history stay on record.</p>
        {work.isPending ? (
          <SkeletonText lines={3} />
        ) : blocked ? (
          <>
            <Alert tone="y" title="Open assignments">
              Reassign these from each job’s team tab first, then remove {member.firstName}.
            </Alert>
            <div className="stack">
              {work.data!.items.map((a) => (
                <Item
                  key={a.assignmentId}
                  to={`/jobs/${a.jobId}`}
                  leading={<Mark icon={FileText} tone="y" />}
                  title={a.jobNumber}
                  description={`${a.kind === 'job_team' ? 'Crew' : a.kind === 'task' ? 'Task' : 'Planned assignment'}: ${a.label}`}
                />
              ))}
            </div>
          </>
        ) : null}
        <label className="stack" htmlFor="remove-reason">
          <b>Reason</b>
          <textarea
            id="remove-reason"
            className="textarea"
            rows={3}
            maxLength={500}
            value={reason}
            aria-invalid={!!error || undefined}
            onChange={(e) => {
              setReason(e.target.value);
              setError(undefined);
            }}
          />
          {error ? (
            <small className="text-[var(--r)]" role="alert">
              {error}
            </small>
          ) : null}
        </label>
      </div>
    </Modal>
  );
}

/** C25 edit mode: the member's credentials with verify, revoke, renew and document links (T04). */
export function MemberCredentials({ member, options, timeZone, editable }: { member: TeamMemberDetail; options: InviteOptionsResponse | null; timeZone: string; editable: boolean }) {
  const toast = useToast();
  const onError = useActionError();
  const canVerify = useCan('team.verify_credentials');
  const { addCredential, updateCredential, documentLink } = useTeamActions();
  const [adding, setAdding] = useState<CredentialType | null>(null);
  const [revoking, setRevoking] = useState<CredentialResponse | null>(null);
  const missing = member.requiredCredentialTypes.filter((t) => !member.credentials.some((c) => c.type === t && c.status !== 'rejected'));
  const today = options?.today ?? new Date().toISOString().slice(0, 10);

  const openDocument = async (credential: CredentialResponse) => {
    try {
      const link = await documentLink(member.id, credential.id);
      window.open(link.url, '_blank', 'noopener');
    } catch (error) {
      onError(error);
    }
  };

  const verify = async (credential: CredentialResponse) => {
    try {
      await updateCredential.mutateAsync({ memberId: member.id, credentialId: credential.id, rowVersion: credential.rowVersion, status: 'verified' });
      toast.success(`${CREDENTIAL_TYPE_LABELS[credential.type]} verified`);
    } catch (error) {
      onError(error);
    }
  };

  if (!member.credentials.length && !member.requiredCredentialTypes.length && !editable) return null;

  return (
    <section className="stack mt-6" aria-labelledby="credentials-heading">
      <h2 id="credentials-heading" className="text-base font-semibold">
        Credentials
      </h2>
      {member.credentials.length === 0 && member.requiredCredentialTypes.length === 0 ? <p className="muted">No credential is required for these roles.</p> : null}
      {member.credentials.map((c) => (
        <Item
          key={c.id}
          leading={<Mark icon={ShieldCheck} tone={c.displayStatus === 'verified' ? 'g' : c.displayStatus === 'expiring' || c.displayStatus === 'pending' ? 'y' : 'r'} />}
          title={`${CREDENTIAL_TYPE_LABELS[c.type]} • ${c.number}`}
          description={[
            c.expiresOn ? `Expires ${formatDate(c.expiresOn)}` : null,
            c.verifiedBy && c.verifiedAt ? `Verified by ${c.verifiedBy.name} • ${formatDate(c.verifiedAt, { timeZone })}` : null,
            c.rejectedReason ? `Rejected: ${c.rejectedReason}` : null,
          ]
            .filter(Boolean)
            .join(' • ')}
          trailing={
            <span className="flex flex-wrap items-center justify-end gap-2">
              <CredentialPill status={c.displayStatus} />
              {c.document?.scanStatus === 'clean' ? (
                <Button variant="link" icon={FileText} onClick={() => void openDocument(c)} aria-label={`View ${CREDENTIAL_TYPE_LABELS[c.type]} document`}>
                  Document
                </Button>
              ) : null}
              {editable && canVerify && c.status === 'pending' && !member.isSelf && c.document?.scanStatus === 'clean' ? (
                <Button variant="link" icon={ShieldCheck} onClick={() => void verify(c)}>
                  Verify
                </Button>
              ) : null}
              {editable ? (
                <Button variant="link" icon={RotateCcw} onClick={() => setAdding(c.type)}>
                  Renew
                </Button>
              ) : null}
              {editable && c.status !== 'revoked' ? (
                <Button variant="link" onClick={() => setRevoking(c)}>
                  Revoke
                </Button>
              ) : null}
            </span>
          }
        />
      ))}
      {member.credentials.some((c) => c.displayStatus === 'expired' && c.required) ? (
        <Alert tone="r" title="Credential expired">
          {member.firstName} can’t be assigned regulated tasks until a current credential is verified.
        </Alert>
      ) : null}
      {editable
        ? missing.map((t) => (
            <Button key={t} icon={Plus} onClick={() => setAdding(t)}>
              Add {CREDENTIAL_TYPE_LABELS[t].toLowerCase()}
            </Button>
          ))
        : null}
      {adding ? (
        <AddCredentialModal
          memberId={member.id}
          type={adding}
          canVerify={canVerify && !member.isSelf}
          today={today}
          pending={addCredential.isPending}
          onClose={() => setAdding(null)}
          onSave={async (draft, idempotencyKey) => {
            try {
              await addCredential.mutateAsync({ memberId: member.id, idempotencyKey, ...toCredentialInput(draft) });
              toast.success(`${CREDENTIAL_TYPE_LABELS[draft.type]} saved`);
              setAdding(null);
            } catch (error) {
              onError(error);
            }
          }}
        />
      ) : null}
      <ConfirmDialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title={`Revoke ${revoking ? CREDENTIAL_TYPE_LABELS[revoking.type].toLowerCase() : 'credential'}?`}
        description="It no longer counts for assignments or signatures. The record stays in the credential history."
        tone="danger"
        confirmLabel="Revoke"
        requireReason
        reasonLabel="Reason"
        reasonMinLength={3}
        pending={updateCredential.isPending}
        closeOnConfirm={false}
        onConfirm={async (reason) => {
          if (!revoking) return;
          try {
            await updateCredential.mutateAsync({ memberId: member.id, credentialId: revoking.id, rowVersion: revoking.rowVersion, status: 'revoked', reason: reason ?? '' });
            toast.success('Credential revoked');
            setRevoking(null);
          } catch (error) {
            onError(error);
          }
        }}
      />
    </section>
  );
}

function AddCredentialModal({
  type,
  canVerify,
  today,
  pending,
  onClose,
  onSave,
}: {
  memberId: string;
  type: CredentialType;
  canVerify: boolean;
  today: string;
  pending: boolean;
  onClose: () => void;
  onSave: (draft: CredentialDraft, idempotencyKey: string) => void;
}) {
  const [draft, setDraft] = useState<CredentialDraft>(emptyCredential(type));
  const [errors, setErrors] = useState<CredentialErrors>({});
  const key = useRef(newIdempotencyKey());
  return (
    <Modal
      open
      onClose={onClose}
      title={`Add ${CREDENTIAL_TYPE_LABELS[type].toLowerCase()}`}
      busy={pending}
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            pending={pending}
            onClick={() => {
              const found = validateCredential(draft, today);
              setErrors(found);
              if (!Object.keys(found).length) onSave(draft, key.current);
            }}
          >
            Save credential
          </Button>
        </>
      }
    >
      <CredentialFields idPrefix="add-credential" draft={draft} onChange={setDraft} errors={errors} canVerify={canVerify} />
      <p className="muted mt-3">
        A new number replaces the current {CREDENTIAL_TYPE_LABELS[type].toLowerCase()}; the old one stays in the history. <Link to="/team">Back to team</Link>
      </p>
    </Modal>
  );
}
