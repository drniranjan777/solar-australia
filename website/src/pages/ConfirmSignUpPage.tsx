import { zodResolver } from '@hookform/resolvers/zod';
import { MailCheck, Unlink } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { api } from '../app/api';
import { AuthHeading, AuthLayout } from '../components/AuthLayout';
import { BackToSignIn } from '../components/CheckEmail';
import { PasswordField } from '../components/fields';
import { SignInSteps, useSignInFlow } from '../components/SignInFlow';
import { Button, ButtonLink, HexIcon, Notice } from '../components/ui';
import { applyServerErrors, errorOf } from '../lib/errors';
import { useLinkToken } from '../lib/useLinkToken';
import { usePage } from '../lib/usePage';

const schema = z.object({ password: z.string().min(1, 'Enter your password.') });

/** Opened from the sign-up email. The password proves that the person confirming is the one who signed up. */
export default function ConfirmSignUpPage() {
  usePage('Turn on your account', { noindex: true });
  const token = useLinkToken();
  const navigate = useNavigate();
  const [closed, setClosed] = useState<string | null>(token ? null : 'This link is incomplete. Open it from the email again.');
  const [formError, setFormError] = useState<string | null>(null);
  const { step, accept } = useSignInFlow();
  const { register, handleSubmit, setError, formState } = useForm({ resolver: zodResolver(schema), defaultValues: { password: '' } });

  const submit = handleSubmit(async ({ password }) => {
    setFormError(null);
    let email: string;
    try {
      ({ email } = await api.confirmSignUp(token, password));
    } catch (e) {
      const err = errorOf(e);
      if (err.code === 'SIGNUP_LINK_INVALID') setClosed(err.message);
      else setFormError(applyServerErrors(e, setError, { password: 'password' }));
      return;
    }
    try {
      accept(await api.login(email, password, true));
    } catch {
      void navigate('/sign-in', { replace: true, state: { email, notice: 'Your account is ready. Sign in to get started.' } });
    }
  });

  if (step) {
    return (
      <AuthLayout>
        <SignInSteps step={step} accept={accept} restart={() => void navigate('/sign-in', { replace: true })} />
      </AuthLayout>
    );
  }
  if (closed) {
    return (
      <AuthLayout>
        <HexIcon icon={Unlink} />
        <AuthHeading title="This link doesn’t work any more">{closed}</AuthHeading>
        <ButtonLink to="/sign-up" size="lg" className="w-full">
          Create an account
        </ButtonLink>
        <BackToSignIn />
      </AuthLayout>
    );
  }
  return (
    <AuthLayout>
      <form noValidate onSubmit={submit}>
        <HexIcon icon={MailCheck} />
        <AuthHeading title="Turn on your account">Enter the password you chose when you signed up.</AuthHeading>
        <div className="space-y-8">
          {formError && <Notice>{formError}</Notice>}
          <PasswordField label="Password" autoComplete="current-password" error={formState.errors.password?.message} {...register('password')} />
          <Button type="submit" size="lg" busy={formState.isSubmitting} className="w-full">
            Turn on account
          </Button>
        </div>
      </form>
    </AuthLayout>
  );
}
