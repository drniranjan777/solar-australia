import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link } from 'react-router';
import { ArrowLeft, Mail } from 'lucide-react';
import { Alert, Button, Field, FormErrorSummary, Icon, TextInput, buttonClassName } from '@solara/ui';
import { AuthPage } from '../components/AuthPage';
import { useAuthEndpoints } from '../api/authEndpoints';
import { fieldMessage, readError, referenceText, type AuthError } from '../api/errors';
import { emailSchema } from '../lib/validation';

const schema = z.object({ email: emailSchema });
type FormValues = z.infer<typeof schema>;

export interface RecoverAccessPageProps {
  environment?: string | null;
}

/** S01-R Recover access: public page; always answers with the same message (no account enumeration). */
export function RecoverAccessPage({ environment }: RecoverAccessPageProps) {
  const endpoints = useAuthEndpoints();
  const [sent, setSent] = useState(false);
  const [failure, setFailure] = useState<AuthError | null>(null);
  const { register, handleSubmit, setError, formState } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '' },
  });

  const submit = handleSubmit(async ({ email }) => {
    setFailure(null);
    try {
      await endpoints.forgotPassword(email);
      setSent(true);
    } catch (error) {
      const info = readError(error);
      const emailError = fieldMessage(info, 'login', 'email');
      if (emailError) setError('email', { type: 'server', message: emailError }, { shouldFocus: true });
      else setFailure(info);
    }
  });

  return (
    <AuthPage eyebrow="Secure workspace" title="Recover access" description="Enter your work email and we’ll send you a link to reset your password." environment={environment}>
      {sent ? (
        <Alert tone="g" title="Check your email" live="polite" data-testid="recover-sent">
          If an account exists for this email, we’ve sent recovery instructions.
        </Alert>
      ) : null}
      {failure ? (
        <Alert tone="r" title={failure.status === 429 ? 'Too many attempts' : "We couldn’t send the link"}>
          {failure.status === 429 ? 'Wait a minute and try again.' : failure.message}
          {referenceText(failure) ? <small className="reference">{referenceText(failure)}</small> : null}
        </Alert>
      ) : null}
      <form className="stack" noValidate onSubmit={submit} aria-label="Recover access">
        <FormErrorSummary errors={formState.errors} submitCount={formState.submitCount} />
        <Field label="Work email" name="email" error={formState.errors.email?.message} required>
          <TextInput {...register('email')} type="email" autoComplete="username" inputMode="email" maxLength={254} disabled={formState.isSubmitting} autoFocus />
        </Field>
        <Button type="submit" variant="primary" icon={Mail} block pending={formState.isSubmitting} pendingLabel="Sending…">
          {sent ? 'Send again' : 'Send recovery link'}
        </Button>
      </form>
      <p className="mut" style={{ margin: 0 }}>
        Lost your authenticator? Ask your company administrator to reset multi-factor authentication. Platform administrators contact another
        platform administrator.
      </p>
      <Link to="/sign-in" className={buttonClassName('link')}>
        <Icon icon={ArrowLeft} />
        Back to sign in
      </Link>
    </AuthPage>
  );
}
