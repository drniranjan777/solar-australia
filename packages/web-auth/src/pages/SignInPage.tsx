import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { AlertCircle, AlertTriangle, Building2, CircleCheck, Info, ShieldCheck } from 'lucide-react';
import { useAuth } from '@solara/api-client/react';
import type { SignInOutcome } from '@solara/api-client';
import { Alert, Button, Field, FormErrorSummary, OtpInput, PasswordInput, TextInput, buttonClassName, type Tone, type IconComponent } from '@solara/ui';
import { AuthPage } from '../components/AuthPage';
import { SelectCompanyDialog } from '../components/SelectCompanyDialog';
import { fieldMessage, readError, referenceText, type AuthError } from '../api/errors';
import { browser, DEFAULT_HOME, safeNext } from '../lib/navigation';
import { emailSchema, MESSAGES, otpSchema } from '../lib/validation';
import { APP_SURFACE, SURFACE_LABEL, type ClientApp, type CompanyChoiceView, type Surface } from '../types';

const schema = z.object({
  email: emailSchema,
  password: z.string().min(1, MESSAGES.password).max(128, 'Use 128 characters or fewer.'),
});

const codeSchema = z.object({ otp: otpSchema(MESSAGES.otp) });

type FormInput = z.input<typeof schema>;
type FormOutput = z.output<typeof schema>;

export interface Banner {
  tone: Tone;
  title: string;
  text?: string;
  icon?: IconComponent;
  reference?: string | null;
}

/** `?reason=` banners (RequireAuth, IdleTimeout, password reset). */
export const REASON_BANNERS: Record<string, Banner> = {
  expired: { tone: 'b', icon: Info, title: 'Your session ended. Sign in again.' },
  revoked: { tone: 'b', icon: Info, title: 'You were signed out', text: 'Your session was ended on another device or by an administrator. Sign in again.' },
  signed_out: { tone: 'g', icon: CircleCheck, title: "You’ve signed out." },
  password_reset: { tone: 'g', icon: CircleCheck, title: 'Password updated', text: 'Sign in with your new password.' },
};

/** Maps sign-in errors (docs/contracts/auth.md codes) to the S01 alerts. */
export function signInErrorBanner(error: AuthError, surface: Surface): Banner {
  const workspace = SURFACE_LABEL[surface];
  if (error.status === 429) return { tone: 'r', icon: AlertCircle, title: 'Too many attempts', text: 'Wait a minute and try again.' };
  switch (error.code) {
    case 'INVALID_CREDENTIALS':
      return { tone: 'r', icon: AlertCircle, title: 'Sign-in failed', text: 'The email or password is incorrect.' };
    case 'ACCOUNT_LOCKED':
      return { tone: 'r', icon: AlertCircle, title: 'Account temporarily locked', text: 'Too many attempts. Try again in 15 minutes or recover access.' };
    case 'WORKSPACE_DENIED':
      return { tone: 'y', icon: AlertTriangle, title: 'No access to this workspace', text: `Your account can’t open ${workspace}.` };
    case 'NO_WEB_ACCESS':
      return { tone: 'y', icon: AlertTriangle, title: 'No access to this workspace', text: 'Your account is set up for the Solara mobile app only.' };
    case 'USER_SUSPENDED':
    case 'ACCOUNT_DEACTIVATED':
      return { tone: 'r', icon: AlertCircle, title: 'Access suspended', text: 'Contact your administrator.' };
    case 'COMPANY_ARCHIVED':
      return { tone: 'r', icon: AlertCircle, title: 'Access suspended', text: "Your company’s access is suspended. Contact Solara support." };
    case 'MFA_ENROLMENT_REQUIRED':
    case 'INVITATION_PENDING':
      return {
        tone: 'b',
        icon: Info,
        title: 'Finish setting up your account',
        text: 'Use the link in your invitation email to finish setting up your account.',
      };
    case 'SELECTION_EXPIRED':
    case 'CHALLENGE_EXPIRED':
      return { tone: 'y', icon: AlertTriangle, title: 'Your sign-in timed out', text: 'Sign in again.' };
    default:
      return { tone: 'r', icon: AlertCircle, title: "We couldn’t sign you in", text: error.message, reference: referenceText(error) };
  }
}

export interface SignInPageProps {
  app: ClientApp;
  /** Where to go after sign-in when there is no `?next=`. */
  homePath?: string;
  environment?: string | null;
}

/** S01 Admin sign in: shared by both portals; Enter opens this app's own workspace. */
export function SignInPage({ app, homePath = DEFAULT_HOME, environment }: SignInPageProps) {
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const ownSurface = APP_SURFACE[app];
  const next = safeNext(params.get('next'), homePath);
  const reason = params.get('reason');

  const [submitting, setSubmitting] = useState<Surface | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [selection, setSelection] = useState<{ token: string; companies: CompanyChoiceView[]; surface: Surface } | null>(null);
  /** Only while the server uses a second factor (WEB_MFA_ENABLED): the password was right, a code is still needed. */
  const [challenge, setChallenge] = useState<{ token: string; surface: Surface } | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);

  const { register, handleSubmit, setError, setValue, formState } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  const reasonBanner = useMemo(() => (reason ? (REASON_BANNERS[reason] ?? null) : null), [reason]);
  // Fields are disabled while a request runs, so focus moves to Password only after the pending state clears.
  const [focusPasswordRequest, setFocusPasswordRequest] = useState(0);
  useEffect(() => {
    if (focusPasswordRequest > 0 && submitting === null) passwordRef.current?.focus();
  }, [focusPasswordRequest, submitting]);

  if (auth.status === 'authenticated' && auth.me && auth.me.surface === ownSurface) {
    return <Navigate to={next} replace />;
  }

  const finish = async (outcome: SignInOutcome, surface: Surface): Promise<void> => {
    switch (outcome.kind) {
      case 'authenticated':
        setSelection(null);
        navigate(next, { replace: true });
        return;
      case 'handoff':
        browser.assign(outcome.redirectUrl);
        return;
      case 'select_company':
        setSelectionError(null);
        setSelection({ token: outcome.selectionToken, companies: outcome.companies as CompanyChoiceView[], surface });
        return;
      case 'mfa_required':
        setChallenge({ token: outcome.challengeToken, surface });
        return;
    }
  };

  const fail = (error: unknown, surface: Surface) => {
    const info = readError(error);
    if (info.code === 'VALIDATION_FAILED' || info.status === 400) {
      const emailError = fieldMessage(info, 'email', 'login');
      const passwordError = fieldMessage(info, 'password');
      if (emailError) setError('email', { type: 'server', message: emailError });
      if (passwordError) setError('password', { type: 'server', message: passwordError });
      if (emailError || passwordError) return;
    }
    setBanner(signInErrorBanner(info, surface));
    if (info.code === 'INVALID_CREDENTIALS' || info.code === 'ACCOUNT_LOCKED') {
      // Keep the email; clear the password (S01 states).
      setValue('password', '');
      setFocusPasswordRequest((n) => n + 1);
    }
  };

  const submitFor = (surface: Surface) =>
    handleSubmit(async (values) => {
      setSubmitting(surface);
      setBanner(null);
      try {
        const outcome = await auth.signIn({ email: values.email, password: values.password, surface });
        await finish(outcome, surface);
      } catch (error) {
        fail(error, surface);
      } finally {
        setSubmitting(null);
      }
    });

  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    // Enter in a field opens this app's own workspace (S01).
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      if (!submitting) void submitFor(ownSurface)();
    }
  };

  const chooseCompany = async (companyId: string) => {
    if (!selection) return;
    try {
      const outcome = await auth.selectCompany(selection.token, companyId);
      await finish(outcome, selection.surface);
    } catch (error) {
      const info = readError(error);
      if (info.code === 'SELECTION_EXPIRED') {
        setSelection(null);
        setBanner(signInErrorBanner(info, selection.surface));
        setValue('password', '');
        return;
      }
      setSelectionError(info.message);
      throw error;
    }
  };

  /** Returns a message for the code field when the code was wrong. */
  const verifyCode = async (code: string): Promise<string | null> => {
    if (!challenge) return null;
    try {
      const outcome = await auth.verifyMfa({ challengeToken: challenge.token, code });
      setChallenge(null);
      await finish(outcome, challenge.surface);
      return null;
    } catch (error) {
      const info = readError(error);
      if (info.code === 'MFA_CODE_INVALID') return MESSAGES.codeMismatch;
      setChallenge(null);
      fail(error, challenge.surface);
      return null;
    }
  };

  const busy = submitting !== null;
  const passwordField = register('password');
  const shown = banner ?? reasonBanner;

  const workspaceButton = (surface: Surface) => {
    const isCompany = surface === 'company';
    return (
      <Button
        key={surface}
        variant={isCompany ? 'primary' : 'secondary'}
        icon={isCompany ? Building2 : ShieldCheck}
        block
        pending={submitting === surface}
        pendingLabel="Signing in…"
        disabled={busy && submitting !== surface}
        onClick={() => void submitFor(surface)()}
      >
        {isCompany ? 'Open Company Admin' : 'Open Super Admin'}
      </Button>
    );
  };

  if (challenge) {
    return (
      <AuthPage eyebrow="Secure workspace" title="Enter your code" description="Enter the 6-digit code from your authenticator app." environment={environment}>
        <CodeForm onVerify={verifyCode} onBack={() => setChallenge(null)} />
      </AuthPage>
    );
  }

  return (
    <AuthPage eyebrow="Secure workspace" title="Welcome back" description="Choose an administrator workspace to continue." environment={environment}>
      {shown ? (
        <Alert tone={shown.tone} icon={shown.icon} title={shown.title} live={shown.tone === 'r' ? 'assertive' : 'polite'} data-testid="sign-in-banner">
          {shown.text}
          {shown.reference ? <small className="reference">{shown.reference}</small> : null}
        </Alert>
      ) : null}
      <form className="stack" noValidate onKeyDown={onKeyDown} onSubmit={(event) => { event.preventDefault(); if (!busy) void submitFor(ownSurface)(); }} aria-label="Sign in">
        <FormErrorSummary errors={formState.errors} submitCount={formState.submitCount} />
        <div className="grid" style={{ ['--cols' as string]: 1 }}>
          <Field label="Work email" name="email" error={formState.errors.email?.message} required>
            <TextInput {...register('email')} type="email" autoComplete="username" inputMode="email" maxLength={254} disabled={busy} autoFocus />
          </Field>
          <Field label="Password" name="password" error={formState.errors.password?.message} required>
            <PasswordInput
              {...passwordField}
              ref={(element) => {
                passwordField.ref(element);
                passwordRef.current = element;
              }}
              autoComplete="current-password"
              maxLength={128}
              disabled={busy}
            />
          </Field>
        </div>
        {workspaceButton('company')}
        {workspaceButton('platform')}
        <Link to="/recover-access" className={buttonClassName('link')}>
          Recover access
        </Link>
      </form>
      <SelectCompanyDialog
        open={selection !== null}
        companies={selection?.companies ?? []}
        error={selectionError}
        onSelect={chooseCompany}
        onCancel={() => {
          setSelection(null);
          setSelectionError(null);
        }}
      />
    </AuthPage>
  );
}

/** Second sign-in step, shown only when the server asks for an authenticator code. */
function CodeForm({ onVerify, onBack }: { onVerify: (code: string) => Promise<string | null>; onBack: () => void }) {
  const { control, handleSubmit, setError, formState } = useForm<{ otp: string }, unknown, { otp: string }>({
    resolver: zodResolver(codeSchema),
    defaultValues: { otp: '' },
  });
  const submit = handleSubmit(async ({ otp }) => {
    const message = await onVerify(otp);
    if (message) setError('otp', { type: 'server', message }, { shouldFocus: true });
  });
  return (
    <form className="stack" noValidate onSubmit={submit} aria-label="Enter your code">
      <Field label="Authenticator code" name="otp" error={formState.errors.otp?.message} required>
        <Controller
          control={control}
          name="otp"
          render={({ field }) => <OtpInput ref={field.ref} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} disabled={formState.isSubmitting} autoFocus />}
        />
      </Field>
      <Button type="submit" variant="primary" icon={ShieldCheck} block pending={formState.isSubmitting} pendingLabel="Signing in…">
        Sign in
      </Button>
      <Button variant="link" onClick={onBack} disabled={formState.isSubmitting}>
        Back to sign in
      </Button>
    </form>
  );
}
