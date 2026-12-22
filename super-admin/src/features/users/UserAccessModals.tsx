import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Info, Send, ShieldAlert } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ConfirmDialog,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  Modal,
  Select,
  SkeletonText,
  StatusPill,
  TextInput,
  Textarea,
  Tooltip,
  type TooltipProps,
  formatDate,
  formatDateTime,
  useToast,
} from '@solara/ui';
import { newIdempotencyKey, useUserActions, useUserDetail, type PlatformRoleResponse, type UserAccessDetail } from './api';

const SELF_TOOLTIP = 'You can’t change your own access';
const LAST_ADMIN_MESSAGE = 'At least one active platform administrator is required.';

/** Error text for a failed action; step-up cancellations are silent. */
function useActionError() {
  const toast = useToast();
  return (error: unknown, setAlert?: (message: string) => void) => {
    if (isStepUpCancelled(error)) return;
    if (isApiError(error, 'LAST_PLATFORM_ADMIN')) {
      setAlert?.(LAST_ADMIN_MESSAGE);
      return;
    }
    toast.error(isApiError(error) ? error.message : 'Something went wrong. Try again.');
  };
}

// ---------------------------------------------------------------------------------------------- invite

const inviteSchema = z.object({
  firstName: z.string().trim().min(1, 'Enter a first name.').max(60, 'Use 60 characters or fewer.'),
  lastName: z.string().trim().min(1, 'Enter a last name.').max(60, 'Use 60 characters or fewer.'),
  email: z.string().trim().min(1, 'Enter a work email.').max(254).email('Enter a valid email address.'),
  platformRoleId: z.string().min(1, 'Choose a platform role.'),
  title: z.string().trim().max(80, 'Use 80 characters or fewer.'),
  message: z.string().trim().max(300, 'Use 300 characters or fewer.'),
});
type InviteForm = z.infer<typeof inviteSchema>;
const EMPTY_INVITE: InviteForm = { firstName: '', lastName: '', email: '', platformRoleId: '', title: '', message: '' };

export function InviteAdministratorModal({ open, onClose, roles }: { open: boolean; onClose: () => void; roles: PlatformRoleResponse[] }) {
  const { invite } = useUserActions();
  const toast = useToast();
  const handleError = useActionError();
  const idempotencyKey = useRef(newIdempotencyKey());
  const form = useForm<InviteForm>({ resolver: zodResolver(inviteSchema), defaultValues: EMPTY_INVITE });
  const { register, handleSubmit, formState, reset, setError } = form;

  useEffect(() => {
    if (open) {
      reset(EMPTY_INVITE);
      idempotencyKey.current = newIdempotencyKey();
    }
  }, [open, reset]);

  const submit = handleSubmit(async (values) => {
    try {
      await invite.mutateAsync({
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email,
        platformRoleId: values.platformRoleId,
        title: values.title || undefined,
        message: values.message || undefined,
        idempotencyKey: idempotencyKey.current,
      });
      toast.success(`Invitation sent to ${values.email}`);
      onClose();
    } catch (error) {
      if (isApiError(error, 'EMAIL_IN_USE')) {
        setError('email', { message: 'This person already has platform access.' });
        return;
      }
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        for (const [field, messages] of Object.entries(error.fieldErrors)) {
          if (field in EMPTY_INVITE) setError(field as keyof InviteForm, { message: messages[0] });
        }
        return;
      }
      handleError(error);
    }
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Invite administrator"
      busy={invite.isPending}
      formProps={{ onSubmit: (e) => void submit(e), noValidate: true }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" icon={Send} pending={invite.isPending}>
            Send invitation
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="grid">
          <Field label="First name" name="firstName" required error={formState.errors.firstName?.message}>
            <TextInput autoComplete="off" {...register('firstName')} />
          </Field>
          <Field label="Last name" name="lastName" required error={formState.errors.lastName?.message}>
            <TextInput autoComplete="off" {...register('lastName')} />
          </Field>
        </div>
        <Field label="Work email" name="email" required error={formState.errors.email?.message}>
          <TextInput type="email" autoComplete="off" {...register('email')} />
        </Field>
        <Field label="Platform role" name="platformRoleId" required error={formState.errors.platformRoleId?.message}>
          <Select placeholder="Choose a role" options={roles.map((r) => ({ value: r.id, label: r.name }))} {...register('platformRoleId')} />
        </Field>
        <Field label="Title" name="title" optional hint="Shown under the name, for example “Finance approver”." error={formState.errors.title?.message}>
          <TextInput {...register('title')} />
        </Field>
        <Field label="Message" name="message" optional error={formState.errors.message?.message}>
          <Textarea rows={3} maxLength={300} showCount {...register('message')} />
        </Field>
        <Alert tone="b" icon={Info} title="One-time invitation">
          The new administrator sets a password and enrols in multi-factor authentication.
        </Alert>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------- confirmations

type Pending = { kind: 'mfa' | 'sessions' | 'suspend' | 'reactivate'; membershipId?: string } | null;

function ConfirmAction({
  pending,
  onClose,
  detail,
  run,
  busy,
}: {
  pending: Pending;
  onClose: () => void;
  detail: UserAccessDetail;
  run: (reason: string) => Promise<void>;
  busy: boolean;
}) {
  const copy = useMemo(() => {
    const name = detail.fullName;
    switch (pending?.kind) {
      case 'mfa':
        return { title: `Reset MFA for ${name}?`, description: 'Their authenticator stops working and they are signed out. They enrol again at their next sign-in.', label: 'Reset MFA', danger: true };
      case 'sessions':
        return { title: `Revoke sessions for ${name}?`, description: 'They are signed out on every device straight away.', label: 'Revoke sessions', danger: true };
      case 'suspend':
        return pending.membershipId
          ? { title: `Suspend ${name}?`, description: 'Use this only for a compromised account. The company’s other administrators are notified.', label: 'Suspend user', danger: true }
          : { title: `Suspend ${name}’s access?`, description: 'They are signed out and cannot sign in to Super Admin until reactivated.', label: 'Suspend access', danger: true };
      case 'reactivate':
        return { title: `Reactivate ${name}?`, description: 'They can sign in again with their existing password and authenticator.', label: 'Reactivate', danger: false };
      default:
        return { title: '', description: '', label: '', danger: false };
    }
  }, [pending, detail.fullName]);
  return (
    <ConfirmDialog
      open={!!pending}
      onClose={onClose}
      onConfirm={(reason) => run(reason ?? '')}
      title={copy.title}
      description={copy.description}
      confirmLabel={copy.label}
      tone={copy.danger ? 'danger' : 'default'}
      requireReason
      reasonLabel="Reason"
      reasonMinLength={3}
      reasonMaxLength={500}
      pending={busy}
      closeOnConfirm={false}
    />
  );
}

function useAccessActions(detail: UserAccessDetail | undefined, setAlert: (message: string | null) => void) {
  const actions = useUserActions();
  const toast = useToast();
  const handleError = useActionError();
  const [pending, setPending] = useState<Pending>(null);

  const run = async (reason: string) => {
    if (!detail || !pending) return;
    try {
      if (pending.kind === 'mfa') {
        await actions.resetMfa.mutateAsync({ userId: detail.userId, reason });
        toast.success(`MFA reset for ${detail.fullName}`);
      } else if (pending.kind === 'sessions') {
        const res = await actions.revokeSessions.mutateAsync({ userId: detail.userId, reason });
        toast.success(`${res.revoked} session${res.revoked === 1 ? '' : 's'} revoked`);
      } else {
        await actions.setAccess.mutateAsync({ userId: detail.userId, action: pending.kind, reason, membershipId: pending.membershipId });
        toast.success(pending.kind === 'suspend' ? `${detail.fullName} suspended` : `${detail.fullName} reactivated`);
      }
      setPending(null);
    } catch (error) {
      handleError(error, (m) => {
        setAlert(m);
        setPending(null);
      });
    }
  };
  const busy = actions.resetMfa.isPending || actions.revokeSessions.isPending || actions.setAccess.isPending;
  return { pending, setPending, run, busy, actions, handleError, toast };
}

function SelfGuard({ self, children }: { self: boolean; children: TooltipProps['children'] }) {
  return self ? <Tooltip content={SELF_TOOLTIP}>{children}</Tooltip> : children;
}

// ---------------------------------------------------------------------------------------------- manage access (platform user)

const roleSchema = z.object({
  platformRoleId: z.string().min(1, 'Choose a platform role.'),
  title: z.string().trim().max(80, 'Use 80 characters or fewer.'),
  reason: z.string().trim().min(3, 'Enter a reason of at least 3 characters.').max(500),
});
type RoleForm = z.infer<typeof roleSchema>;

export function ManageAccessModal({ userId, roles, onClose, timeZone }: { userId: string; roles: PlatformRoleResponse[]; onClose: () => void; timeZone: string }) {
  const detail = useUserDetail(userId);
  const [alert, setAlert] = useState<string | null>(null);
  const { pending, setPending, run, busy, actions, handleError, toast } = useAccessActions(detail.data, setAlert);
  const platform = detail.data?.platform ?? null;
  const self = !!detail.data?.isSelf;
  const form = useForm<RoleForm>({ resolver: zodResolver(roleSchema), defaultValues: { platformRoleId: '', title: '', reason: '' } });

  useEffect(() => {
    if (platform) form.reset({ platformRoleId: platform.roleId, title: platform.title ?? '', reason: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform?.roleId, platform?.title, platform?.rowVersion]);

  const saveRole = form.handleSubmit(async (values) => {
    if (!platform) return;
    setAlert(null);
    try {
      await actions.changeRole.mutateAsync({ userId, platformRoleId: values.platformRoleId, title: values.title, reason: values.reason, rowVersion: platform.rowVersion });
      toast.success('Role saved');
    } catch (error) {
      if (isApiError(error, 'STALE_VERSION')) {
        setAlert('Someone else changed this person’s access. Review the latest details and try again.');
        void detail.refetch();
        return;
      }
      if (isApiError(error, 'VALIDATION_FAILED') && error.fieldErrors.platformRoleId) {
        form.setError('platformRoleId', { message: error.fieldErrors.platformRoleId[0] });
        return;
      }
      handleError(error, setAlert);
    }
  });

  const resend = async () => {
    try {
      await actions.resend.mutateAsync({ userId });
      toast.success(`Invitation resent to ${detail.data?.email ?? detail.data?.fullName}`);
    } catch (error) {
      handleError(error);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Manage access"
      description={detail.data ? detail.data.fullName : undefined}
      busy={busy || actions.changeRole.isPending}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {detail.isPending ? (
        <SkeletonText lines={6} />
      ) : detail.isError ? (
        <ErrorState error={detail.error} thing="this person" onRetry={() => void detail.refetch()} />
      ) : detail.data && platform ? (
        <div className="stack">
          {alert ? <Alert tone="r">{alert}</Alert> : null}
          {self ? <p className="mut">{SELF_TOOLTIP}. Ask another administrator.</p> : null}
          <KeyValueList>
            <KeyValue label="Email" value={detail.data.email ?? '—'} />
            <KeyValue label="Status" value={<StatusPill domain="user" value={platform.status} />} />
            <KeyValue
              label="MFA"
              value={detail.data.mfa.enrolled ? `Enrolled${detail.data.mfa.enrolledAt ? ` since ${formatDate(detail.data.mfa.enrolledAt, { timeZone, year: true })}` : ''}` : <StatusPill domain="mfa" value="not_enrolled" />}
            />
            <KeyValue label="Last sign-in" value={detail.data.lastSignInAt ? formatDateTime(detail.data.lastSignInAt, timeZone, { zone: true }) : '—'} />
            <KeyValue label="Active sessions" value={String(detail.data.activeSessions)} />
            <KeyValue
              label="Invited by / on"
              value={platform.invitedAt ? `${platform.invitedBy?.name ?? 'Solara'} • ${formatDate(platform.invitedAt, { timeZone, year: true })}` : '—'}
            />
            {platform.invitation ? (
              <KeyValue label="Invitation" value={`${platform.invitation.status === 'pending' ? 'Pending' : platform.invitation.status} • expires ${formatDateTime(platform.invitation.expiresAt, timeZone, { zone: true })}`} />
            ) : null}
            {platform.status === 'suspended' && platform.suspendedReason ? <KeyValue label="Suspension reason" value={platform.suspendedReason} /> : null}
          </KeyValueList>

          <form className="stack" onSubmit={(e) => void saveRole(e)} noValidate aria-label="Platform role">
            <div className="grid">
              <Field label="Role" name="platformRoleId" required error={form.formState.errors.platformRoleId?.message}>
                <Select disabled={self} options={roles.map((r) => ({ value: r.id, label: r.name }))} {...form.register('platformRoleId')} />
              </Field>
              <Field label="Title" name="title" optional error={form.formState.errors.title?.message}>
                <TextInput disabled={self} {...form.register('title')} />
              </Field>
            </div>
            <Field label="Reason for the change" name="reason" required error={form.formState.errors.reason?.message}>
              <Textarea disabled={self} rows={2} maxLength={500} {...form.register('reason')} />
            </Field>
            <div className="action">
              <SelfGuard self={self}>
                <Button type="submit" variant="primary" disabled={self} pending={actions.changeRole.isPending}>
                  Save role
                </Button>
              </SelfGuard>
            </div>
          </form>

          <div className="flex flex-wrap gap-2.5">
            {platform.status === 'invited' ? (
              <Button onClick={() => void resend()} pending={actions.resend.isPending}>
                Resend invitation
              </Button>
            ) : null}
            <SelfGuard self={self}>
              <Button disabled={self || !detail.data.mfa.enrolled} onClick={() => setPending({ kind: 'mfa' })}>
                Reset MFA
              </Button>
            </SelfGuard>
            <SelfGuard self={self}>
              <Button disabled={self || detail.data.activeSessions === 0} onClick={() => setPending({ kind: 'sessions' })}>
                Revoke sessions
              </Button>
            </SelfGuard>
            {platform.status === 'suspended' ? (
              <Button variant="primary" onClick={() => setPending({ kind: 'reactivate' })}>
                Reactivate
              </Button>
            ) : (
              <SelfGuard self={self}>
                <Button variant="danger" disabled={self || platform.status !== 'active'} onClick={() => setPending({ kind: 'suspend' })}>
                  Suspend access
                </Button>
              </SelfGuard>
            )}
          </div>
          <ConfirmAction pending={pending} onClose={() => setPending(null)} detail={detail.data} run={run} busy={busy} />
        </div>
      ) : (
        <Alert tone="n">This person has no platform access.</Alert>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------- company administrator

export function CompanyAdminModal({ userId, membershipId, onClose, timeZone }: { userId: string; membershipId: string; onClose: () => void; timeZone: string }) {
  const detail = useUserDetail(userId);
  const [alert, setAlert] = useState<string | null>(null);
  const { pending, setPending, run, busy, actions, handleError, toast } = useAccessActions(detail.data, setAlert);
  const adminship = detail.data?.companyAdminships.find((a) => a.membershipId === membershipId) ?? null;
  const self = !!detail.data?.isSelf;

  const resend = async () => {
    try {
      await actions.resend.mutateAsync({ userId, membershipId });
      toast.success(`Invitation resent to ${detail.data?.email ?? detail.data?.fullName}`);
    } catch (error) {
      handleError(error);
    }
  };

  return (
    <Modal open onClose={onClose} size="lg" title="Company administrator" description={detail.data?.fullName} busy={busy} footer={<Button onClick={onClose}>Close</Button>}>
      {detail.isPending ? (
        <SkeletonText lines={6} />
      ) : detail.isError ? (
        <ErrorState error={detail.error} thing="this administrator" onRetry={() => void detail.refetch()} />
      ) : detail.data && adminship ? (
        <div className="stack">
          {alert ? <Alert tone="r">{alert}</Alert> : null}
          <KeyValueList>
            <KeyValue label="Company" value={<Link to={`/companies/${adminship.companyId}`}>{`${adminship.companyName} (${adminship.companyCode})`}</Link>} />
            <KeyValue label="Email" value={detail.data.email ?? '—'} />
            <KeyValue label="Role" value={adminship.roleNames} />
            <KeyValue label="Primary administrator" value={adminship.isPrimaryAdmin ? 'Yes' : 'No'} />
            <KeyValue label="MFA" value={<StatusPill domain="mfa" value={detail.data.mfa.enrolled ? 'enrolled' : 'not_enrolled'} />} />
            <KeyValue label="Last sign-in" value={detail.data.lastSignInAt ? formatDateTime(detail.data.lastSignInAt, timeZone, { zone: true }) : '—'} />
            <KeyValue label="Status" value={<StatusPill domain="user" value={adminship.status} />} />
            {adminship.status === 'suspended' ? (
              <KeyValue label="Suspended by" value={`${adminship.suspensionSource === 'platform' ? 'Solara' : 'The company'}${adminship.suspendedReason ? ` • ${adminship.suspendedReason}` : ''}`} />
            ) : null}
          </KeyValueList>
          <Alert tone="y" icon={ShieldAlert}>
            Use this only for a compromised account. The company’s other administrators are notified.
          </Alert>
          <div className="flex flex-wrap gap-2.5">
            {adminship.status === 'invited' ? (
              <Button onClick={() => void resend()} pending={actions.resend.isPending}>
                Resend invitation
              </Button>
            ) : null}
            <SelfGuard self={self}>
              <Button variant="danger" disabled={self || detail.data.activeSessions === 0} onClick={() => setPending({ kind: 'sessions' })}>
                Revoke sessions
              </Button>
            </SelfGuard>
            {adminship.status === 'suspended' ? (
              adminship.suspensionSource === 'platform' ? (
                <Button variant="primary" onClick={() => setPending({ kind: 'reactivate', membershipId })}>
                  Reactivate
                </Button>
              ) : null
            ) : (
              <SelfGuard self={self}>
                <Button variant="danger" disabled={self || adminship.status !== 'active'} onClick={() => setPending({ kind: 'suspend', membershipId })}>
                  Suspend user
                </Button>
              </SelfGuard>
            )}
          </div>
          <ConfirmAction pending={pending} onClose={() => setPending(null)} detail={detail.data} run={run} busy={busy} />
        </div>
      ) : (
        <Alert tone="n">This person is no longer an administrator of this company.</Alert>
      )}
    </Modal>
  );
}
