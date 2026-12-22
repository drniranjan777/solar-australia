import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CircleCheck, Clock4, LoaderCircle } from 'lucide-react';
import { Alert, Button, Icon, buttonClassName } from '@solara/ui';
import { AuthPage } from '../components/AuthPage';
import { LinkState } from '../components/LinkState';
import { once, useAuthEndpoints } from '../api/authEndpoints';
import { readError, referenceText, type AuthError } from '../api/errors';

export interface VerifyRecoveryEmailPageProps {
  environment?: string | null;
}

type State = { kind: 'verifying' } | { kind: 'verified' } | { kind: 'dead' } | { kind: 'failed'; error: AuthError };

/** `/verify-email?token=`: confirms a new recovery address (C37 "Recovery address"). Public. */
export function VerifyRecoveryEmailPage({ environment }: VerifyRecoveryEmailPageProps) {
  const endpoints = useAuthEndpoints();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<State>(token ? { kind: 'verifying' } : { kind: 'dead' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setState({ kind: 'verifying' });
    once(`verify-email:${token}:${attempt}`, () => endpoints.verifyRecoveryEmail(token))
      .then(() => active && setState({ kind: 'verified' }))
      .catch((error: unknown) => {
        if (!active) return;
        const info = readError(error);
        if (info.status === 0 || info.status >= 500) setState({ kind: 'failed', error: info });
        else setState({ kind: 'dead' });
      });
    return () => {
      active = false;
    };
  }, [token, attempt, endpoints]);

  return (
    <AuthPage eyebrow="Account security" title="Confirm recovery address" environment={environment}>
      {state.kind === 'verifying' ? (
        <p role="status" className="row" aria-busy="true">
          <Icon icon={LoaderCircle} className="spin" />
          Confirming your recovery address…
        </p>
      ) : null}
      {state.kind === 'verified' ? (
        <LinkState icon={CircleCheck} tone="g" title="Recovery address confirmed">
          We’ll send account recovery links to this address from now on.
        </LinkState>
      ) : null}
      {state.kind === 'dead' ? (
        <LinkState icon={Clock4} title="This link can’t be used">
          Verification links work once and expire. Change the recovery address again from Account security to get a new link.
        </LinkState>
      ) : null}
      {state.kind === 'failed' ? (
        <Alert
          tone="r"
          title="We couldn’t confirm your recovery address"
          actions={
            <Button onClick={() => setAttempt((value) => value + 1)}>Try again</Button>
          }
        >
          {state.error.message}
          {referenceText(state.error) ? <small className="reference">{referenceText(state.error)}</small> : null}
        </Alert>
      ) : null}
      {state.kind === 'failed' ? (
        <Link to="/sign-in" className={buttonClassName('link')}>
          Back to sign in
        </Link>
      ) : null}
    </AuthPage>
  );
}
