import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, CircleCheck, Clock4, LogIn, ShieldCheck, Smartphone } from 'lucide-react';
import { useAuth } from '@solara/api-client/react';
import type { SignInOutcome } from '@solara/api-client';
import {
  Alert,
  Button,
  Field,
  FormErrorSummary,
  Icon,
  KeyValue,
  KeyValueList,
  OtpInput,
  Panel,
  PasswordInput,
  SkeletonText,
  Stepper,
  TextInput,
  buttonClassName,
  formatLongDate,
  formatTime,
} from '@solara/ui';
import { AuthPage } from '../components/AuthPage';
import { LinkState } from '../components/LinkState';
import { MfaEnrolmentForm } from '../components/MfaEnrolmentForm';
import { PasswordFields } from '../components/PasswordFields';
import { SelectCompanyDialog } from '../components/SelectCompanyDialog';
import { TermsDocuments } from '../components/TermsDocuments';
import { authKeys, once, useAuthEndpoints } from '../api/authEndpoints';
import { fieldMessage, readError, referenceText, type AuthError } from '../api/errors';
import { browser, DEFAULT_HOME } from '../lib/navigation';
import { MESSAGES, newPasswordSchema, otpSchema } from '../lib/validation';
import type { CompanyChoiceView, InvitationSummary, LoginAccess, MfaEnrolment, Surface } from '../types';

const LOGIN_LABEL: Record<LoginAccess, string> = {
  web: 'Web portal',
  mobile: 'Mobile app',
  web_and_mobile: 'Mobile app and web',
};

/** Codes that end the flow with "This invitation can't be used". */
const UNUSABLE = new Set(['INVITATION_EXPIRED', 'INVITATION_REVOKED', 'INVITATION_USED', 'INVITATION_LOCKED', 'INVITATION_NOT_FOUND', 'NOT_FOUND']);

/** "installer" → "an installer"; roles lower case joined with "and" (M32 subhead). */
export function invitedAs(roleNames: readonly string[]): string {
  const roles = roleNames.map((role) => role.toLowerCase());
  if (roles.length === 0) return 'a team member';
  const joined = roles.length === 1 ? roles[0]! : `${roles.slice(0, -1).join(', ')} and ${roles[roles.length - 1]}`;
  return `${/^[aeiou]/.test(joined) ? 'an' : 'a'} ${joined}`;
}

function subhead(invitation: InvitationSummary): string {
  if (invitation.kind === 'platform') return `You’ve been invited to Solara Super Admin as ${invitedAs(invitation.roleNames)}.`;
  return `${invitation.companyName ?? 'Your company'} has invited you as ${invitedAs(invitation.roleNames)}.`;
}

interface DetailsInput {
  code: string;
  firstName: string;
  lastName: string;
  password: string;
  confirmPassword: string;
  /** Existing accounts with a factor confirm it with the current authenticator code. */
  authCode: string;
}

function detailsSchema(existingAccount: boolean) {
  const base = z.object({
    code: otpSchema(MESSAGES.invitationCode),
    firstName: z.string().trim().max(80, 'Use 80 characters or fewer.'),
    lastName: z.string().trim().max(80, 'Use 80 characters or fewer.'),
    password: z.string(),
    confirmPassword: z.string(),
    authCode: z.string(),
  });
  if (existingAccount) {
    return base.superRefine((values, ctx) => {
      if (!values.password) ctx.addIssue({ code: 'custom', path: ['password'], message: 'Enter your Solara password.' });
      if (values.authCode && !/^\d{6}$/.test(values.authCode.replace(/\s/g, ''))) ctx.addIssue({ code: 'custom', path: ['authCode'], message: MESSAGES.otp });
    });
  }
  return base.superRefine((values, ctx) => {
    if (!values.firstName) ctx.addIssue({ code: 'custom', path: ['firstName'], message: 'Enter your first name.' });
    if (!values.lastName) ctx.addIssue({ code: 'custom', path: ['lastName'], message: 'Enter your last name.' });
    const password = newPasswordSchema().safeParse(values.password);
    if (!password.success) ctx.addIssue({ code: 'custom', path: ['password'], message: password.error.issues[0]?.message ?? MESSAGES.passwordLength });
    else if (values.password !== values.confirmPassword) ctx.addIssue({ code: 'custom', path: ['confirmPassword'], message: MESSAGES.passwordMismatch });
  });
}

export interface AcceptInvitationPageProps {
  homePath?: string;
  environment?: string | null;
}

type Terminal = { kind: 'unusable'; companyName: string | null } | { kind: 'already_active' } | { kind: 'mobile_only' };

/**
 * `/invitations/:token`: web counterpart of M32. Summary, invitation code, names, password (or the current
 * password for an existing account), then multi-factor enrolment when the invitation requires it.
 */
export function AcceptInvitationPage({ homePath = DEFAULT_HOME, environment }: AcceptInvitationPageProps) {
  const { token = '' } = useParams();
  const endpoints = useAuthEndpoints();
  const auth = useAuth();
  const navigate = useNavigate();

  const invitationQuery = useQuery({
    queryKey: authKeys.invitation(token),
    queryFn: () => endpoints.getInvitation(token),
    enabled: Boolean(token),
    retry: false,
    staleTime: Infinity,
  });
  const invitation = invitationQuery.data;

  const [step, setStep] = useState<'details' | 'mfa'>('details');
  const [terminal, setTerminal] = useState<Terminal | null>(null);
  const [failure, setFailure] = useState<AuthError | null>(null);
  const [details, setDetails] = useState<DetailsInput | null>(null);
  const [enrolment, setEnrolment] = useState<MfaEnrolment | null>(null);
  const [enrolmentError, setEnrolmentError] = useState<AuthError | null>(null);
  const [enrolmentAttempt, setEnrolmentAttempt] = useState(0);
  const [accepting, setAccepting] = useState(false);
  const [selection, setSelection] = useState<{ token: string; companies: CompanyChoiceView[] } | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [termsTicked, setTermsTicked] = useState<Set<string>>(new Set());
  const [termsError, setTermsError] = useState<string | null>(null);

  const existingAccount = invitation?.existingAccount ?? false;
  const requiresMfa = invitation?.requiresMfa ?? false;
  // BRD p2-52: the current terms are accepted together with the invitation.
  const termsDocs = invitation?.terms?.documents ?? [];
  const termsRequired = invitation?.terms?.required ?? false;
  const toggleTerms = (id: string, checked: boolean) => {
    setTermsTicked((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
    setTermsError(null);
  };
  const schema = useMemo(() => detailsSchema(existingAccount), [existingAccount]);
  const form = useForm<DetailsInput>({
    resolver: zodResolver(schema) as never,
    defaultValues: { code: '', firstName: '', lastName: '', password: '', confirmPassword: '', authCode: '' },
  });
  const { register, control, handleSubmit, setError, reset, formState } = form;
  const passwordValue = useWatch({ control, name: 'password' });

  // Prefill names from the invitation once it loads.
  useEffect(() => {
    if (invitation) reset({ code: '', firstName: invitation.firstName ?? '', lastName: invitation.lastName ?? '', password: '', confirmPassword: '', authCode: '' });
  }, [invitation, reset]);

  // Map load errors to the terminal states.
  const loadError = invitationQuery.error ? readError(invitationQuery.error) : null;
  const loadTerminal: Terminal | null = !token
    ? { kind: 'unusable', companyName: null }
    : loadError
      ? loadError.code === 'ALREADY_ACTIVE'
        ? { kind: 'already_active' }
        : UNUSABLE.has(loadError.code) || [404, 410, 423].includes(loadError.status)
          ? { kind: 'unusable', companyName: null }
          : null
      : invitation && invitation.loginAccess === 'mobile'
        ? { kind: 'mobile_only' }
        : null;
  const shownTerminal = terminal ?? loadTerminal;

  // Create the pending MFA enrolment when the MFA step opens.
  useEffect(() => {
    if (step !== 'mfa' || !token) return;
    let active = true;
    setEnrolmentError(null);
    once(`invitation-mfa:${token}:${enrolmentAttempt}`, () => endpoints.startInvitationMfa(token))
      .then((result) => active && setEnrolment({ ...result, method: result.method ?? 'totp' }))
      .catch((error: unknown) => {
        if (!active) return;
        const info = readError(error);
        if (!handleTerminal(info)) setEnrolmentError(info);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, token, enrolmentAttempt, endpoints]);

  const surface: Surface = invitation?.kind === 'platform' ? 'platform' : 'company';

  function handleTerminal(info: AuthError): boolean {
    if (info.code === 'ALREADY_ACTIVE') {
      setTerminal({ kind: 'already_active' });
      return true;
    }
    if (UNUSABLE.has(info.code) || (!info.code.startsWith('MFA_') && (info.status === 410 || info.status === 423))) {
      setTerminal({ kind: 'unusable', companyName: invitation?.companyName ?? null });
      return true;
    }
    if (info.code === 'NO_WEB_ACCESS') {
      setTerminal({ kind: 'mobile_only' });
      return true;
    }
    return false;
  }

  const finish = async (outcome: SignInOutcome) => {
    switch (outcome.kind) {
      case 'authenticated':
        navigate(homePath, { replace: true });
        return;
      case 'handoff':
        browser.assign(outcome.redirectUrl);
        return;
      case 'select_company':
        setSelection({ token: outcome.selectionToken, companies: outcome.companies as CompanyChoiceView[] });
        return;
      case 'mfa_required':
        // Accepting with an enrolled factor signs in directly; a challenge here means signing in normally.
        navigate('/sign-in', { replace: true });
        return;
    }
  };

  /** Returns a message for the MFA code field when the code was wrong. */
  const accept = async (values: DetailsInput, mfa?: { enrolmentId: string; code: string }): Promise<string | null> => {
    setAccepting(true);
    setFailure(null);
    try {
      const outcome = await auth.acceptInvitation({
        token,
        code: values.code.replace(/\D/g, ''),
        mode: existingAccount ? 'accept' : 'activate',
        password: values.password,
        ...(existingAccount ? {} : { firstName: values.firstName.trim(), lastName: values.lastName.trim() }),
        ...(termsDocs.length
          ? { acceptTerms: termsDocs.filter((d) => termsTicked.has(d.id)).map((d) => ({ documentId: d.id, bodySha256: d.bodySha256 })) }
          : {}),
        ...(mfa
          ? { mfa }
          : existingAccount && values.authCode
            ? // Confirms the existing account's authenticator: mfa without an enrolmentId.
              { mfa: { code: values.authCode.replace(/\D/g, '') } }
            : {}),
        surface,
      });
      await finish(outcome);
      return null;
    } catch (error) {
      const info = readError(error);
      if (mfa) {
        if (info.code === 'MFA_CODE_INVALID') return MESSAGES.codeMismatch;
        if (info.code === 'MFA_ENROLMENT_LOCKED') return 'Too many incorrect codes. Try again in 15 minutes.';
        if (info.code === 'MFA_ENROLMENT_EXPIRED') {
          // The pending enrolment lapsed (15 min): start a new one and scan again.
          setEnrolment(null);
          setEnrolmentAttempt((value) => value + 1);
          setFailure({ ...info, message: 'Multi-factor setup timed out. Scan the new QR code and enter the code it shows.' });
          return null;
        }
      }
      if (handleTerminal(info)) return null;
      // Everything else belongs to the details step: go back and show it there.
      setStep('details');
      if (info.code === 'TERMS_ACCEPTANCE_REQUIRED' || info.code === 'TERMS_CHANGED') {
        // The published terms changed since the page loaded: show the current version to accept.
        setTermsTicked(new Set());
        await invitationQuery.refetch();
        setTermsError(info.code === 'TERMS_CHANGED' ? 'The terms were updated. Read the current version and accept it.' : 'Tick the box to accept the terms of use.');
        return null;
      }
      if (info.code === 'INVALID_CODE' || info.code === 'INVALID_DETAILS') {
        const attemptsLeft = typeof info.details?.attemptsLeft === 'number' ? info.details.attemptsLeft : null;
        const message =
          attemptsLeft !== null ? `That code is incorrect. ${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} left.` : 'Check your details and code.';
        setTimeout(() => setError('code', { type: 'server', message }, { shouldFocus: true }));
      } else if (info.code === 'PASSWORD_POLICY' || fieldMessage(info, 'password', 'newPassword')) {
        const message = fieldMessage(info, 'password', 'newPassword') ?? info.message;
        setTimeout(() => setError('password', { type: 'server', message }, { shouldFocus: true }));
      } else if (existingAccount && (info.code === 'MFA_CODE_INVALID' || fieldMessage(info, 'mfa.code'))) {
        const message = info.code === 'MFA_CODE_INVALID' ? MESSAGES.codeMismatch : (fieldMessage(info, 'mfa.code') ?? MESSAGES.otp);
        setTimeout(() => setError('authCode', { type: 'server', message }, { shouldFocus: true }));
      } else if (info.code === 'INVALID_CREDENTIALS') {
        setTimeout(() => setError('password', { type: 'server', message: 'That password is incorrect.' }, { shouldFocus: true }));
      } else {
        const firstNameError = fieldMessage(info, 'firstName');
        const lastNameError = fieldMessage(info, 'lastName');
        if (firstNameError || lastNameError) {
          setTimeout(() => {
            if (firstNameError) setError('firstName', { type: 'server', message: firstNameError });
            if (lastNameError) setError('lastName', { type: 'server', message: lastNameError });
          });
        } else {
          setFailure(info);
        }
      }
      return null;
    } finally {
      setAccepting(false);
    }
  };

  const submitDetails = handleSubmit(async (values) => {
    if (termsRequired && termsDocs.some((d) => !termsTicked.has(d.id))) {
      setTermsError(termsDocs.length > 1 ? 'Tick each box to accept every document.' : 'Tick the box to accept the terms of use.');
      return;
    }
    setDetails(values);
    if (requiresMfa) {
      setFailure(null);
      setStep('mfa');
      return;
    }
    await accept(values);
  });

  const actionLabel = existingAccount ? 'Accept invitation' : 'Activate account';
  const backToSignIn = (
    <Link to="/sign-in" className={buttonClassName('link')}>
      <Icon icon={ArrowLeft} />
      Back to sign in
    </Link>
  );

  const title = existingAccount ? 'Accept your invitation' : 'Verify your invitation';

  if (shownTerminal) {
    return (
      <AuthPage eyebrow="Invitation" title={title} environment={environment}>
        {shownTerminal.kind === 'unusable' ? (
          <LinkState icon={Clock4} title="This invitation can’t be used">
            {shownTerminal.companyName ? `Ask ${shownTerminal.companyName} to send a new invitation.` : 'Ask your administrator to send a new invitation.'}
          </LinkState>
        ) : null}
        {shownTerminal.kind === 'already_active' ? (
          <>
            <Alert tone="g" icon={CircleCheck} title="Your account is already active" live="polite">
              Sign in with your password.
            </Alert>
            <Link to="/sign-in" className={buttonClassName('primary')}>
              <Icon icon={LogIn} />
              Sign in
            </Link>
          </>
        ) : null}
        {shownTerminal.kind === 'mobile_only' ? (
          <>
            <Alert tone="b" icon={Smartphone} title="This invitation is for the mobile app">
              Install the Solara app on your phone and open the invitation link there to activate your account.
            </Alert>
            {backToSignIn}
          </>
        ) : null}
      </AuthPage>
    );
  }

  if (invitationQuery.isPending || !invitation) {
    return (
      <AuthPage eyebrow="Invitation" title="Verify your invitation" environment={environment}>
        {loadError ? (
          <Alert tone="r" title="We couldn’t load your invitation" actions={<Button onClick={() => invitationQuery.refetch()}>Try again</Button>}>
            {loadError.message}
            {referenceText(loadError) ? <small className="reference">{referenceText(loadError)}</small> : null}
          </Alert>
        ) : (
          <div aria-busy="true">
            <span className="visually-hidden" role="status">
              Loading your invitation…
            </span>
            <SkeletonText lines={5} />
          </div>
        )}
      </AuthPage>
    );
  }

  const expires = `${formatLongDate(invitation.expiresAt)} at ${formatTime(invitation.expiresAt)}`;
  const codeLabel = invitation.codeChannel === 'sms' ? 'Code from your text message' : 'Code from your email';

  return (
    <AuthPage eyebrow="Invitation" title={title} description={subhead(invitation)} environment={environment}>
      {requiresMfa ? (
        <Stepper
          label="Activation steps"
          current={step}
          steps={[
            { id: 'details', label: 'Your details', onSelect: step === 'mfa' && !accepting ? () => setStep('details') : undefined },
            { id: 'mfa', label: 'Multi-factor verification' },
          ]}
        />
      ) : null}
      <Panel title="Your account">
        <KeyValueList>
          <KeyValue label="Name" value={`${invitation.firstName} ${invitation.lastName}`.trim()} />
          <KeyValue label={invitation.kind === 'platform' ? 'Workspace' : 'Company'} value={invitation.kind === 'platform' ? 'Solara Super Admin' : (invitation.companyName ?? '—')} />
          <KeyValue label={invitation.roleNames.length > 1 ? 'Roles' : 'Role'} value={invitation.roleNames.join(', ') || '—'} />
          <KeyValue label="Login" value={LOGIN_LABEL[invitation.loginAccess]} />
          {invitation.invitedByName ? <KeyValue label="Invited by" value={invitation.invitedByName} /> : null}
          <KeyValue label="Expires" value={expires} />
        </KeyValueList>
      </Panel>
      {failure ? (
        <Alert tone="r" title="We couldn’t activate your account">
          {failure.status === 429 ? 'Too many attempts. Wait a while and try again.' : failure.message}
          {referenceText(failure) ? <small className="reference">{referenceText(failure)}</small> : null}
        </Alert>
      ) : null}
      {step === 'details' ? (
        <form className="stack" noValidate onSubmit={submitDetails} aria-label="Your details">
          <FormErrorSummary errors={formState.errors} submitCount={formState.submitCount} />
          <Field label={codeLabel} name="code" error={formState.errors.code?.message} required>
            <Controller
              control={control}
              name="code"
              render={({ field }) => <OtpInput ref={field.ref} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} disabled={accepting} autoFocus />}
            />
          </Field>
          {existingAccount ? (
            <>
              <Alert tone="b" title="You already have a Solara account">
                Enter your current password to add this {invitation.kind === 'platform' ? 'workspace' : 'company'} to your account.
              </Alert>
              <Field label="Your Solara password" name="password" error={formState.errors.password?.message} required>
                <PasswordInput {...register('password')} autoComplete="current-password" maxLength={128} disabled={accepting} />
              </Field>
              {requiresMfa || !invitation.webMfaEnabled ? null : (
                <Field
                  label="Authenticator code"
                  name="authCode"
                  optional
                  hint="If you already use an authenticator app with Solara, enter its current code."
                  error={formState.errors.authCode?.message}
                >
                  <Controller
                    control={control}
                    name="authCode"
                    render={({ field }) => <OtpInput ref={field.ref} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} disabled={accepting} />}
                  />
                </Field>
              )}
            </>
          ) : (
            <>
              <div className="grid" style={{ ['--cols' as string]: 2 }}>
                <Field label="First name" name="firstName" error={formState.errors.firstName?.message} required>
                  <TextInput {...register('firstName')} autoComplete="given-name" maxLength={80} disabled={accepting} />
                </Field>
                <Field label="Last name" name="lastName" error={formState.errors.lastName?.message} required>
                  <TextInput {...register('lastName')} autoComplete="family-name" maxLength={80} disabled={accepting} />
                </Field>
              </div>
              <PasswordFields register={register} errors={formState.errors} passwordValue={passwordValue} disabled={accepting} />
            </>
          )}
          {termsDocs.length ? (
            <Panel title="Terms of use" description="Read and accept the current terms to activate your account.">
              <TermsDocuments documents={termsDocs} accepted={termsTicked} onToggle={toggleTerms} error={termsError} disabled={accepting} headingLevel={3} />
            </Panel>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            block
            icon={requiresMfa ? undefined : ShieldCheck}
            iconAfter={requiresMfa ? ArrowRight : undefined}
            pending={accepting}
            pendingLabel="Activating…"
          >
            {requiresMfa ? 'Continue' : actionLabel}
          </Button>
          {backToSignIn}
        </form>
      ) : (
        <Panel title="Set up multi-factor verification" description="Solara web portals need a second factor every time you sign in.">
          <MfaEnrolmentForm
            key={enrolment?.enrolmentId ?? 'pending'}
            idPrefix="invitationMfa"
            enrolment={enrolment}
            loading={!enrolment && !enrolmentError}
            loadError={
              enrolmentError ? (
                <Alert tone="r" title="We couldn’t start multi-factor setup" actions={<Button onClick={() => setEnrolmentAttempt((value) => value + 1)}>Try again</Button>}>
                  {enrolmentError.message}
                  {referenceText(enrolmentError) ? <small className="reference">{referenceText(enrolmentError)}</small> : null}
                </Alert>
              ) : undefined
            }
            submitLabel={actionLabel}
            pending={accepting}
            onSubmit={(code) => (details && enrolment ? accept(details, { enrolmentId: enrolment.enrolmentId, code }) : null)}
            secondaryAction={
              <Button icon={ArrowLeft} onClick={() => setStep('details')} disabled={accepting}>
                Back
              </Button>
            }
          />
        </Panel>
      )}
      <SelectCompanyDialog
        open={selection !== null}
        companies={selection?.companies ?? []}
        error={selectionError}
        onSelect={async (companyId) => {
          if (!selection) return;
          try {
            await finish(await auth.selectCompany(selection.token, companyId));
          } catch (error) {
            setSelectionError(readError(error).message);
            throw error;
          }
        }}
        onCancel={() => navigate('/sign-in', { replace: true })}
      />
    </AuthPage>
  );
}
