import { zodResolver } from '@hookform/resolvers/zod';
import { LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useLocation } from 'react-router';
import { z } from 'zod';
import { api } from '../app/api';
import { useWebsiteConfig } from '../app/config';
import { AuthHeading, AuthLayout } from '../components/AuthLayout';
import { BackToSignIn, CheckEmail, plural } from '../components/CheckEmail';
import { TextField } from '../components/fields';
import { Button, HexIcon, Notice, SiteLink } from '../components/ui';
import { isEmail } from '../lib/au';
import { errorOf } from '../lib/errors';
import { usePage } from '../lib/usePage';

const schema = z.object({ email: z.string().trim().refine(isEmail, 'Enter your work email.') });

export default function ForgotPasswordPage() {
  usePage('Reset your password');
  const { config } = useWebsiteConfig();
  const { state } = useLocation() as { state: { email?: string } | null };
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, control, formState } = useForm({ resolver: zodResolver(schema), defaultValues: { email: state?.email ?? '' } });
  const email = useWatch({ control, name: 'email' });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.forgotPassword(v.email);
      setSentTo(v.email);
    } catch (e) {
      setError(errorOf(e).message);
    }
  });

  return (
    <AuthLayout>
      {sentTo ? (
        <CheckEmail
          email={sentTo}
          intro="If this address has an account, a link is on its way."
          lifetime={config ? plural(config.passwordResetLinkMinutes, 'minute') : undefined}
          onChange={() => setSentTo(null)}
          onResend={() => api.forgotPassword(sentTo)}
        />
      ) : (
        <form noValidate onSubmit={submit}>
          <HexIcon icon={LockKeyhole} />
          <AuthHeading title="Forgot your password?">Enter your work email and we’ll send a reset link.</AuthHeading>
          <div className="space-y-8">
            {error && <Notice>{error}</Notice>}
            <TextField label="Work email" type="email" autoComplete="username" valid={isEmail(email)} error={formState.errors.email?.message} {...register('email')} />
            <Button type="submit" size="lg" busy={formState.isSubmitting} className="w-full">
              Send reset link
            </Button>
          </div>
          <BackToSignIn />
          <div className="mt-8 rounded-xl bg-panel px-[18px] py-4 text-sm leading-[22px]">
            <p className="font-medium text-navy">Can’t get into your email?</p>
            <p className="mt-1">
              Ask your account owner to update it, or{' '}
              <SiteLink to="/contact" className="underline underline-offset-4 hover:text-navy">
                contact support
              </SiteLink>
              .
            </p>
          </div>
        </form>
      )}
    </AuthLayout>
  );
}
