import { zodResolver } from '@hookform/resolvers/zod';
import { ShieldCheck, Unlink } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { api } from '../app/api';
import { useWebsiteConfig } from '../app/config';
import { AuthHeading, AuthLayout } from '../components/AuthLayout';
import { BackToSignIn } from '../components/CheckEmail';
import { PasswordField } from '../components/fields';
import { PasswordChecks } from '../components/PasswordChecks';
import { SignInSteps, useSignInFlow } from '../components/SignInFlow';
import { Button, ButtonLink, HexIcon, Notice } from '../components/ui';
import { applyServerErrors, errorOf } from '../lib/errors';
import { passwordChecks } from '../lib/password';
import { useLinkToken } from '../lib/useLinkToken';
import { usePage } from '../lib/usePage';

const schemaFor = (min: number) =>
  z
    .object({ password: z.string(), confirm: z.string() })
    .refine((v) => passwordChecks(v.password, v.password, min).every((c) => c.ok), { path: ['password'], message: `Use ${min} or more characters with a number and a symbol.` })
    .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'The passwords don’t match.' });

type LinkState = { status: 'checking' } | { status: 'open'; email: string | null } | { status: 'closed'; message: string; retry: boolean };

export default function ResetPasswordPage() {
  usePage('Set a new password', { noindex: true });
  const token = useLinkToken();
  const navigate = useNavigate();
  const { config } = useWebsiteConfig();
  const min = config?.passwordMinLength ?? 12;
  const [link, setLink] = useState<LinkState>(token ? { status: 'checking' } : { status: 'closed', message: 'This link is incomplete. Ask for a new one.', retry: false });
  const [attempt, setAttempt] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const { step, accept } = useSignInFlow();
  const schema = useMemo(() => schemaFor(min), [min]);
  const { register, handleSubmit, setError, control, formState } = useForm({ resolver: zodResolver(schema), defaultValues: { password: '', confirm: '' } });
  const [password, confirm] = useWatch({ control, name: ['password', 'confirm'] });

  useEffect(() => {
    if (!token) return;
    let live = true;
    setLink({ status: 'checking' });
    api.checkResetLink(token).then(
      ({ email }) => live && setLink({ status: 'open', email }),
      (e) => {
        if (!live) return;
        const err = errorOf(e);
        setLink({ status: 'closed', message: err.message, retry: err.code !== 'RESET_INVALID' });
      },
    );
    return () => {
      live = false;
    };
  }, [token, attempt]);

  const submit = handleSubmit(async (v) => {
    if (link.status !== 'open') return;
    setFormError(null);
    try {
      await api.resetPassword(token, v.password);
    } catch (e) {
      const err = errorOf(e);
      if (err.code === 'RESET_INVALID') setLink({ status: 'closed', message: err.message, retry: false });
      else setFormError(applyServerErrors(e, setError, { newPassword: 'password' }));
      return;
    }
    // The password is saved. If signing in needs anything else, the sign-in page takes over.
    try {
      if (!link.email) throw new Error('No email address to sign in with.');
      accept(await api.login(link.email, v.password, true));
    } catch {
      void navigate('/sign-in', { replace: true, state: { ...(link.email ? { email: link.email } : {}), notice: 'Your new password is saved. Sign in with it.' } });
    }
  });

  if (step) {
    return (
      <AuthLayout>
        <SignInSteps step={step} accept={accept} restart={() => void navigate('/sign-in', { replace: true })} />
      </AuthLayout>
    );
  }

  if (link.status === 'closed') {
    return (
      <AuthLayout>
        <HexIcon icon={Unlink} />
        <AuthHeading title={link.retry ? 'We couldn’t check your link' : 'This link doesn’t work any more'}>{link.message}</AuthHeading>
        {link.retry ? (
          <Button size="lg" className="w-full" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        ) : (
          <ButtonLink to="/forgot-password" size="lg" className="w-full">
            Send a new link
          </ButtonLink>
        )}
        <BackToSignIn />
      </AuthLayout>
    );
  }

  const { errors, isSubmitting } = formState;
  return (
    <AuthLayout>
      <form noValidate onSubmit={submit} aria-busy={link.status === 'checking'}>
        <HexIcon icon={ShieldCheck} />
        <AuthHeading title="Set a new password">{link.status === 'checking' ? 'Checking your link…' : link.email ? `For ${link.email}` : null}</AuthHeading>
        {/* Tells password managers which account the new password belongs to. */}
        <input type="email" autoComplete="username" value={(link.status === 'open' && link.email) || ''} readOnly hidden />
        <div className="space-y-6">
          {formError && <Notice>{formError}</Notice>}
          <PasswordField label="New password" autoComplete="new-password" error={errors.password?.message} {...register('password')} />
          <PasswordField label="Confirm new password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
          <PasswordChecks checks={passwordChecks(password, confirm, min)} />
        </div>
        <Button type="submit" size="lg" busy={isSubmitting} disabled={link.status !== 'open'} className="mt-8 w-full">
          Save and sign in
        </Button>
        <p className="mt-4 text-center text-sm leading-[22px]">This signs you out on your other devices.</p>
      </form>
    </AuthLayout>
  );
}
