import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CircleCheck, CircleDot, LogOut, Mail, Minus, Monitor, Pencil, Send, Smartphone } from 'lucide-react';
import { useAuth } from '@solara/api-client/react';
import {
  Alert,
  Avatar,
  Button,
  ConfirmDialog,
  ErrorState,
  Field,
  FormErrorSummary,
  Icon,
  Item,
  Mark,
  Modal,
  Page,
  PageHeading,
  Panel,
  Pill,
  Select,
  SkeletonText,
  TextInput,
  formatDateTime,
  useFieldContext,
  useToast,
} from '@solara/ui';
import { authKeys, useAuthEndpoints } from '../api/authEndpoints';
import { fieldMessage, readError, referenceText, type AuthError } from '../api/errors';
import { MfaEnrolmentForm } from '../components/MfaEnrolmentForm';
import { RecoveryCodes } from '../components/RecoveryCodes';
import { isStepUpCancelled, useStepUp } from '../step-up/StepUpProvider';
import { emailSchema, MESSAGES } from '../lib/validation';
import type { AccountSession, MfaEnrolment, MfaMethod } from '../types';

const METHOD_LABEL: Record<MfaMethod, string> = { totp: 'Authenticator app', sms: 'SMS code' };
const SETUP_TITLE: Record<MfaMethod, string> = { totp: 'Set up authenticator app', sms: 'Set up SMS code' };
/** Last resort only, while `me` is loading: Me.timezone carries the company or platform time zone setting. */
const DEFAULT_TIME_ZONE = 'Australia/Melbourne';

/** C37 session title: "{approxLocation} • {Desktop|Mobile web}" for web, "iOS app" / "Android app" for the app. */
export function sessionTitle(session: AccountSession): string {
  if (session.client === 'ios') return 'iOS app';
  if (session.client === 'android') return 'Android app';
  const device = session.deviceLabel ?? 'Web browser';
  return session.approxLocation ? `${session.approxLocation} • ${device}` : device;
}

function isMobileSession(session: AccountSession): boolean {
  return session.client !== 'web' || /mobile/i.test(session.deviceLabel ?? '');
}

/** No props: inside the shells the environment is shown by the sidebar badge only (spec §0.3). */
export type AccountSecurityPageProps = Record<string, never>;

/** C37 Account security: the signed-in member's MFA method, recovery address, recovery link and sessions. */
export function AccountSecurityPage() {
  const endpoints = useAuthEndpoints();
  const auth = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const timeZone = auth.me?.timezone ?? auth.me?.company?.timezone ?? DEFAULT_TIME_ZONE;

  const security = useQuery({ queryKey: authKeys.security, queryFn: endpoints.getSecurity });
  const sessions = useQuery({ queryKey: authKeys.sessions, queryFn: endpoints.listSessions });

  const [methodChange, setMethodChange] = useState<MfaMethod | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<AccountSession | null>(null);
  const [revokeOthersOpen, setRevokeOthersOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const recoveryLink = useMutation({
    mutationFn: endpoints.sendRecoveryLink,
    onSuccess: () => {
      const target = security.data?.recoveryEmailMasked ?? security.data?.user.email ?? 'your recovery address';
      toast.success(`Recovery link sent to ${target}`);
    },
    onError: (error) => toast.error(readError(error).message, { title: "We couldn’t send the recovery link" }),
  });

  const revoke = async (session: AccountSession) => {
    try {
      await endpoints.revokeSession(session.id);
    } catch (error) {
      throw new Error(readError(error).message);
    }
    toast.success(`${sessionTitle(session)} signed out.`);
    await queryClient.invalidateQueries({ queryKey: authKeys.sessions });
  };

  const revokeOthers = async () => {
    let revoked = 0;
    try {
      revoked = (await endpoints.revokeOtherSessions()).revoked;
    } catch (error) {
      throw new Error(readError(error).message);
    }
    toast.success(revoked === 1 ? 'Signed out 1 other session.' : `Signed out ${revoked} other sessions.`);
    await queryClient.invalidateQueries({ queryKey: authKeys.sessions });
  };

  const signOut = async () => {
    setSigningOut(true);
    try {
      await auth.signOut();
    } finally {
      setSigningOut(false);
      navigate('/sign-in?reason=signed_out', { replace: true });
    }
  };

  const data = security.data;
  const sessionList = sessions.data ?? [];
  const otherActive = sessionList.filter((session) => !session.current && session.status === 'active');
  /** The portals use no second factor while the server has it switched off (WEB_MFA_ENABLED). */
  const usesMfa = auth.me?.session.webMfaEnabled === true;
  const currentMethod = data?.mfa.method ?? null;
  const methodOptions = (['totp', 'sms'] as const)
    .filter((method) => method === 'totp' || data?.mfa.smsAvailable === true || currentMethod === 'sms')
    .map((method) => ({ value: method, label: METHOD_LABEL[method] }));

  const onMethodChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const value = event.target.value as MfaMethod | '';
    if (value && value !== currentMethod) setMethodChange(value);
  };

  return (
    <Page>
      <PageHeading title="Account security" description="Review sign-in methods, active sessions and recovery options." />
      <div className="grid" style={{ ['--cols' as string]: 2 }}>
        <Panel title={data?.user.fullName ?? 'Your account'} aria-busy={security.isPending || undefined}>
          {security.isPending ? (
            <SkeletonText lines={6} />
          ) : security.isError ? (
            <ErrorState error={readError(security.error)} thing="your security settings" onRetry={() => security.refetch()} retrying={security.isFetching} />
          ) : data ? (
            <div className="stack">
              <div className="row">
                <Avatar name={data.user.fullName} />
                <div>
                  <b>{data.user.primaryRoleName ?? 'Member'}</b>
                  <small style={{ display: 'block' }}>{data.user.email}</small>
                </div>
              </div>
              {usesMfa && !currentMethod ? (
                <Alert tone="y" title="Set up multi-factor verification">
                  Your account needs a second factor to sign in to the web portals. Choose a method below.
                </Alert>
              ) : null}
              <div className="grid" style={{ ['--cols' as string]: 1 }}>
                {usesMfa ? (
                  <Field label="Multi-factor verification" name="mfaMethod" hint={data.mfa.enrolledAt ? `Set up ${formatDateTime(data.mfa.enrolledAt, timeZone, { year: true })}` : undefined}>
                    <Select
                      value={currentMethod ?? ''}
                      placeholder={currentMethod ? undefined : 'Choose a method'}
                      options={methodOptions}
                      onChange={onMethodChange}
                    />
                  </Field>
                ) : null}
                <Field label="Recovery address" name="recoveryEmail">
                  <RecoveryAddressButton value={data.recoveryEmailMasked} onClick={() => setRecoveryOpen(true)} />
                </Field>
              </div>
              <Button variant="primary" icon={Mail} pending={recoveryLink.isPending} pendingLabel="Sending…" onClick={() => recoveryLink.mutate()}>
                Send recovery link
              </Button>
              <Button icon={LogOut} pending={signingOut} pendingLabel="Signing out…" onClick={signOut}>
                Sign out
              </Button>
            </div>
          ) : null}
        </Panel>
        <Panel
          title="Sessions"
          aria-busy={sessions.isPending || undefined}
          actions={
            otherActive.length > 0 ? (
              <Button variant="link" icon={LogOut} onClick={() => setRevokeOthersOpen(true)}>
                Sign out other sessions
              </Button>
            ) : undefined
          }
        >
          {sessions.isPending ? (
            <SkeletonText lines={4} />
          ) : sessions.isError ? (
            <ErrorState error={readError(sessions.error)} thing="your sessions" onRetry={() => sessions.refetch()} retrying={sessions.isFetching} />
          ) : (
            <div role="list" aria-label="Sessions">
              {sessionList.map((session) => (
                <div role="listitem" key={session.id}>
                  <SessionRow session={session} timeZone={timeZone} onRevoke={() => setRevokeTarget(session)} />
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {methodChange && data ? (
        <MfaChangeDialog
          method={methodChange}
          onClose={() => setMethodChange(null)}
          onChanged={async () => {
            await queryClient.invalidateQueries({ queryKey: authKeys.security });
          }}
        />
      ) : null}

      <RecoveryAddressDialog open={recoveryOpen} onClose={() => setRecoveryOpen(false)} />

      <ConfirmDialog
        open={revokeTarget !== null}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => (revokeTarget ? revoke(revokeTarget) : undefined)}
        title={revokeTarget ? `Sign out ${sessionTitle(revokeTarget)}?` : 'Sign out this session?'}
        description="This signs the device out. Unsynced field evidence stays encrypted on the device until you sign in again."
        confirmLabel="Revoke"
        confirmIcon={LogOut}
        tone="danger"
      />
      <ConfirmDialog
        open={revokeOthersOpen}
        onClose={() => setRevokeOthersOpen(false)}
        onConfirm={revokeOthers}
        title="Sign out other sessions?"
        description="This signs out every device except this one. Unsynced field evidence stays encrypted on each device until you sign in again."
        confirmLabel="Sign out others"
        confirmIcon={LogOut}
        tone="danger"
      />
    </Page>
  );
}

function SessionRow({ session, timeZone, onRevoke }: { session: AccountSession; timeZone: string; onRevoke: () => void }) {
  const mobile = isMobileSession(session);
  const tone = session.current ? 'g' : session.status === 'active' ? 'b' : 'n';
  const pill = session.current ? (
    <Pill tone="g" icon={CircleCheck}>
      Current
    </Pill>
  ) : session.status === 'active' ? (
    <Pill tone="b" icon={CircleDot}>
      Active
    </Pill>
  ) : (
    <Pill tone="n" icon={Minus}>
      {session.status === 'revoked' ? 'Revoked' : 'Expired'}
    </Pill>
  );
  return (
    <Item
      leading={<Mark icon={mobile ? Smartphone : Monitor} tone={tone} />}
      title={sessionTitle(session)}
      description={formatDateTime(session.lastSeenAt ?? session.createdAt, timeZone)}
      trailing={
        <span className="row" style={{ gap: 8 }}>
          {pill}
          {!session.current && session.status === 'active' ? (
            <Button variant="link" className="danger" onClick={onRevoke} aria-label={`Revoke ${sessionTitle(session)}`}>
              Revoke
            </Button>
          ) : null}
        </span>
      }
    />
  );
}

/** The C37 "Recovery address" cell: shows the masked address and opens the edit dialog. */
function RecoveryAddressButton({ value, onClick }: { value: string | null; onClick: () => void }) {
  const field = useFieldContext();
  return (
    <button
      type="button"
      id={field?.id}
      aria-describedby={field?.describedBy}
      className="cell"
      style={{ width: '100%', justifyContent: 'space-between', cursor: 'pointer', textAlign: 'left' }}
      aria-haspopup="dialog"
      onClick={onClick}
    >
      <span>{value ?? 'Not set: we use your account email'}</span>
      <span className="visually-hidden">, change recovery address</span>
      <Icon icon={Pencil} />
    </button>
  );
}

const recoverySchema = z.object({ email: emailSchema });

function RecoveryAddressDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const endpoints = useAuthEndpoints();
  const stepUp = useStepUp();
  const toast = useToast();
  const [failure, setFailure] = useState<AuthError | null>(null);
  const { register, handleSubmit, setError, reset, formState } = useForm<{ email: string }>({
    resolver: zodResolver(recoverySchema),
    defaultValues: { email: '' },
  });

  const close = () => {
    reset();
    setFailure(null);
    onClose();
  };

  const submit = handleSubmit(async ({ email }) => {
    setFailure(null);
    try {
      await stepUp(() => endpoints.setRecoveryEmail(email));
      toast.success(`We’ve sent a verification link to ${email}. The new address applies once you confirm it.`);
      close();
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      const info = readError(error);
      const emailError = fieldMessage(info, 'email');
      if (emailError) setError('email', { type: 'server', message: emailError }, { shouldFocus: true });
      else setFailure(info);
    }
  });

  return (
    <Modal
      open={open}
      onClose={close}
      title="Recovery address"
      description="We’ll email a verification link. The new address replaces the old one only after you confirm it."
      size="sm"
      busy={formState.isSubmitting}
      formProps={{ onSubmit: submit }}
      footer={
        <>
          <Button onClick={close} disabled={formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" icon={Send} pending={formState.isSubmitting} pendingLabel="Sending…">
            Send verification link
          </Button>
        </>
      }
    >
      <div className="stack">
        <FormErrorSummary errors={formState.errors} submitCount={formState.submitCount} />
        {failure ? (
          <Alert tone="r" title="We couldn’t change your recovery address">
            {failure.message}
            {referenceText(failure) ? <small className="reference">{referenceText(failure)}</small> : null}
          </Alert>
        ) : null}
        <Field label="Recovery email" name="email" error={formState.errors.email?.message} required>
          <TextInput {...register('email')} type="email" autoComplete="email" maxLength={254} autoFocus />
        </Field>
      </div>
    </Modal>
  );
}

type ChangeState =
  | { kind: 'starting' }
  | { kind: 'verify'; enrolment: MfaEnrolment }
  | { kind: 'done'; recoveryCodes: string[] }
  | { kind: 'failed'; error: AuthError };

/** "Set up {method}": creates a pending enrolment (step-up when changing a factor), verifies it, shows recovery codes. */
function MfaChangeDialog({ method, onClose, onChanged }: { method: MfaMethod; onClose: () => void; onChanged: () => Promise<void> }) {
  const endpoints = useAuthEndpoints();
  const stepUp = useStepUp();
  const toast = useToast();
  const [state, setState] = useState<ChangeState>({ kind: 'starting' });
  const [verifying, setVerifying] = useState(false);
  const started = useRef(false);
  const [locked, setLocked] = useState(false);

  const start = async () => {
    setState({ kind: 'starting' });
    try {
      const enrolment = await stepUp(() => endpoints.startMfaEnrolment(method));
      setState({ kind: 'verify', enrolment: { ...enrolment, method: enrolment.method ?? method } });
    } catch (error) {
      if (isStepUpCancelled(error)) {
        onClose();
        return;
      }
      setState({ kind: 'failed', error: readError(error) });
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verify = async (code: string): Promise<string | null> => {
    if (state.kind !== 'verify') return null;
    setVerifying(true);
    try {
      const result = await endpoints.verifyMfaEnrolment(state.enrolment.enrolmentId, code);
      setState({ kind: 'done', recoveryCodes: result.recoveryCodes ?? [] });
      toast.success(`${METHOD_LABEL[method]} is now your multi-factor method.`);
      await onChanged();
      return null;
    } catch (error) {
      const info = readError(error);
      if (info.code === 'MFA_CODE_INVALID' || info.code === 'INVALID_CODE') return MESSAGES.codeMismatch;
      if (info.status === 423 || info.code === 'ENROLMENT_LOCKED' || info.code === 'ACCOUNT_LOCKED') {
        setLocked(true);
        return 'Too many attempts. Try again in 15 minutes.';
      }
      setState({ kind: 'failed', error: info });
      return null;
    } finally {
      setVerifying(false);
    }
  };


  return (
    <Modal open onClose={onClose} title={SETUP_TITLE[method]} busy={verifying} size="md">
      {state.kind === 'done' ? (
        <div className="stack">
          {state.recoveryCodes.length > 0 ? <RecoveryCodes codes={state.recoveryCodes} /> : null}
          <div className="between">
            <span />
            <Button variant="primary" icon={CircleCheck} onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      ) : state.kind === 'failed' ? (
        <Alert tone="r" title="We couldn’t set up this method" actions={<Button onClick={start}>Try again</Button>}>
          {state.error.message}
          {referenceText(state.error) ? <small className="reference">{referenceText(state.error)}</small> : null}
        </Alert>
      ) : (
        <MfaEnrolmentForm
          key={state.kind === 'verify' ? state.enrolment.enrolmentId : 'pending'}
          idPrefix="changeMfa"
          enrolment={state.kind === 'verify' ? state.enrolment : null}
          loading={state.kind === 'starting'}
          onSubmit={verify}
          submitLabel="Verify and switch"
          pending={verifying || locked}
          secondaryAction={
            <Button onClick={onClose} disabled={verifying}>
              Cancel
            </Button>
          }
        />
      )}
    </Modal>
  );
}
