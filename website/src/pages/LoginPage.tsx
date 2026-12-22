import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useLocation, useSearchParams } from 'react-router';
import { z } from 'zod';
import { api } from '../app/api';
import { useWebsiteConfig } from '../app/config';
import { AuthHeading, AuthLayout } from '../components/AuthLayout';
import { CheckEmail, plural } from '../components/CheckEmail';
import { CheckField, PasswordField, TextField } from '../components/fields';
import { SignInError, SignInSteps, useSignInFlow } from '../components/SignInFlow';
import { Button, Eyebrow, Notice, textLink } from '../components/ui';
import { isEmail } from '../lib/au';
import { usePage } from '../lib/usePage';

const schema = z.object({
  email: z.string().trim().refine(isEmail, 'Enter your work email.'),
  password: z.string().min(1, 'Enter your password.'),
  remember: z.boolean(),
});

/** `?reason=` from the portal: why the session ended. */
const REASONS: Record<string, string> = {
  expired: 'Your session ended. Sign in again.',
  revoked: 'You were signed out on another device or by an administrator. Sign in again.',
  signed_out: 'You’ve signed out.',
  password_reset: 'Your new password is saved. Sign in with it.',
};

export default function LoginPage() {
  usePage('Sign in');
  const { config } = useWebsiteConfig();
  const { state } = useLocation() as { state: { email?: string; notice?: string } | null };
  const reason = REASONS[useSearchParams()[0].get('reason') ?? ''];
  const notice = state?.notice ?? reason;
  const { step, accept, restart } = useSignInFlow();
  const [error, setError] = useState<unknown>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null);
  const { register, handleSubmit, trigger, getValues, setValue, control, formState } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { email: state?.email ?? '', password: '', remember: true },
  });
  const email = useWatch({ control, name: 'email' });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      accept(await api.login(v.email, v.password, v.remember));
    } catch (e) {
      setValue('password', '');
      setError(e);
    }
  });

  const sendLink = async () => {
    setError(null);
    if (!(await trigger('email', { shouldFocus: true }))) return;
    const v = getValues();
    setLinkBusy(true);
    try {
      await api.requestSignInLink(v.email.trim(), v.remember);
      setLinkSentTo(v.email.trim());
    } catch (e) {
      setError(e);
    } finally {
      setLinkBusy(false);
    }
  };

  if (step) {
    return (
      <AuthLayout>
        <SignInSteps step={step} accept={accept} restart={restart} />
      </AuthLayout>
    );
  }
  if (linkSentTo) {
    return (
      <AuthLayout>
        <CheckEmail
          email={linkSentTo}
          intro="If this address has an account, a sign-in link is on its way."
          lifetime={config ? plural(config.signInLinkMinutes, 'minute') : undefined}
          onChange={() => setLinkSentTo(null)}
          onResend={() => api.requestSignInLink(linkSentTo, getValues('remember'))}
          showBack={false}
        />
      </AuthLayout>
    );
  }

  const { errors, isSubmitting } = formState;
  return (
    <AuthLayout>
      <form noValidate onSubmit={submit}>
        <Eyebrow>Sign in</Eyebrow>
        <AuthHeading title="Welcome back">Sign in to manage jobs, evidence and claims.</AuthHeading>
        <div className="space-y-5">
          {notice && !error && <Notice tone={state?.notice ? 'pass' : 'info'}>{notice}</Notice>}
          {error !== null && <SignInError error={error} />}
          <TextField label="Work email" type="email" autoComplete="username" valid={isEmail(email)} error={errors.email?.message} {...register('email')} />
          <PasswordField
            label="Password"
            autoComplete="current-password"
            error={errors.password?.message}
            aside={
              <Link to="/forgot-password" state={{ email }} className={`text-sm leading-[22px] ${textLink}`}>
                Forgot password?
              </Link>
            }
            {...register('password')}
          />
          <CheckField {...register('remember')}>Keep me signed in on this device</CheckField>
        </div>
        <Button type="submit" size="lg" busy={isSubmitting} className="mt-8 w-full">
          Sign in
        </Button>
        <div className="my-4 flex items-center gap-3.5 text-sm" aria-hidden>
          <span className="h-px flex-1 bg-line" />
          or
          <span className="h-px flex-1 bg-line" />
        </div>
        <Button variant="secondary" size="lg" busy={linkBusy} onClick={() => void sendLink()} className="w-full">
          Email me a sign-in link
        </Button>
        <div className="mt-8 space-y-2 text-center text-sm leading-[22px]">
          {config?.signupEnabled !== false && (
            <p>
              New to SolaraBridge?{' '}
              <Link to="/sign-up" className={textLink}>
                Create a company account
              </Link>
            </p>
          )}
          <p>Installers: use the link in your invitation to join.</p>
        </div>
      </form>
    </AuthLayout>
  );
}
