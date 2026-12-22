import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ArrowLeft, Clock4, KeyRound } from 'lucide-react';
import { Alert, Button, FormErrorSummary, Icon, buttonClassName } from '@solara/ui';
import { AuthPage } from '../components/AuthPage';
import { LinkState } from '../components/LinkState';
import { PasswordFields } from '../components/PasswordFields';
import { useAuthEndpoints } from '../api/authEndpoints';
import { fieldMessage, readError, referenceText, type AuthError } from '../api/errors';
import { MESSAGES, newPasswordSchema } from '../lib/validation';

const schema = z
  .object({ password: newPasswordSchema(), confirmPassword: z.string() })
  .refine((values) => values.password === values.confirmPassword, { path: ['confirmPassword'], message: MESSAGES.passwordMismatch });
type FormValues = z.infer<typeof schema>;

/** Error codes meaning the reset link itself can't be used. */
const DEAD_LINK_CODES = new Set(['RESET_INVALID', 'RESET_TOKEN_INVALID', 'RESET_TOKEN_EXPIRED', 'TOKEN_INVALID', 'TOKEN_EXPIRED', 'INVALID_TOKEN', 'LINK_EXPIRED', 'NOT_FOUND', 'GONE']);

export interface ResetPasswordPageProps {
  environment?: string | null;
}

/** `/reset-password?token=`: sets a new password from an emailed link; every session of the user is revoked. */
export function ResetPasswordPage({ environment }: ResetPasswordPageProps) {
  const endpoints = useAuthEndpoints();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [deadLink, setDeadLink] = useState(!token);
  const [failure, setFailure] = useState<AuthError | null>(null);
  const { register, handleSubmit, setError, control, formState } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { password: '', confirmPassword: '' },
  });
  const passwordValue = useWatch({ control, name: 'password' });

  const submit = handleSubmit(async ({ password }) => {
    setFailure(null);
    try {
      await endpoints.resetPassword(token, password);
      navigate('/sign-in?reason=password_reset', { replace: true });
    } catch (error) {
      const info = readError(error);
      const passwordError = fieldMessage(info, 'newPassword', 'password');
      if (info.code === 'PASSWORD_POLICY' || passwordError) {
        setError('password', { type: 'server', message: passwordError ?? info.message }, { shouldFocus: true });
      } else if (info.status === 410 || DEAD_LINK_CODES.has(info.code) || (info.status === 400 && fieldMessage(info, 'token'))) {
        setDeadLink(true);
      } else {
        setFailure(info);
      }
    }
  });

  if (deadLink) {
    return (
      <AuthPage eyebrow="Secure workspace" title="Reset your password" environment={environment}>
        <LinkState icon={Clock4} title="This reset link can’t be used" action={<Link to="/recover-access" className={buttonClassName('primary')}>Send a new link</Link>}>
          Reset links work once and expire after 30 minutes. Request a new link to continue.
        </LinkState>
      </AuthPage>
    );
  }

  return (
    <AuthPage eyebrow="Secure workspace" title="Reset your password" description="Choose a new password. You’ll be signed out on every device." environment={environment}>
      {failure ? (
        <Alert tone="r" title="We couldn’t update your password">
          {failure.message}
          {referenceText(failure) ? <small className="reference">{referenceText(failure)}</small> : null}
        </Alert>
      ) : null}
      <form className="stack" noValidate onSubmit={submit} aria-label="Reset password">
        <FormErrorSummary errors={formState.errors} submitCount={formState.submitCount} />
        <PasswordFields register={register} errors={formState.errors} passwordValue={passwordValue} passwordLabel="New password" confirmLabel="Confirm new password" disabled={formState.isSubmitting} />
        <Button type="submit" variant="primary" icon={KeyRound} block pending={formState.isSubmitting} pendingLabel="Saving…">
          Save new password
        </Button>
      </form>
      <Link to="/sign-in" className={buttonClassName('link')}>
        <Icon icon={ArrowLeft} />
        Back to sign in
      </Link>
    </AuthPage>
  );
}
