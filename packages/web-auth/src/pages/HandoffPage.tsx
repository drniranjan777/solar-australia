import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Clock4, LoaderCircle } from 'lucide-react';
import { useAuth } from '@solara/api-client/react';
import { Alert, Button, Icon } from '@solara/ui';
import { AuthPage } from '../components/AuthPage';
import { LinkState } from '../components/LinkState';
import { once } from '../api/authEndpoints';
import { readError, referenceText, type AuthError } from '../api/errors';
import { DEFAULT_HOME, safeNext } from '../lib/navigation';

export interface HandoffPageProps {
  homePath?: string;
  environment?: string | null;
}

type State = { kind: 'working' } | { kind: 'dead' } | { kind: 'failed'; error: AuthError };

/**
 * `/auth/handoff?code=`: the other portal signed the user in to this one. Exchanges the single-use code (60 s) for
 * this portal's session cookie, then opens the workspace.
 */
export function HandoffPage({ homePath = DEFAULT_HOME, environment }: HandoffPageProps) {
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const code = params.get('code') ?? '';
  const next = safeNext(params.get('next'), homePath);
  const [state, setState] = useState<State>(code ? { kind: 'working' } : { kind: 'dead' });
  const [attempt, setAttempt] = useState(0);
  const exchange = auth.exchangeHandoff;

  useEffect(() => {
    if (!code) return;
    let active = true;
    setState({ kind: 'working' });
    once(`handoff:${code}:${attempt}`, () => exchange(code))
      .then(() => {
        if (active) navigate(next, { replace: true });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const info = readError(error);
        setState(info.status === 0 || info.status >= 500 ? { kind: 'failed', error: info } : { kind: 'dead' });
      });
    return () => {
      active = false;
    };
  }, [code, attempt, exchange, navigate, next]);

  return (
    <AuthPage eyebrow="Secure workspace" title="Opening your workspace" environment={environment}>
      {state.kind === 'working' ? (
        <p role="status" className="row" aria-busy="true" style={{ margin: 0 }}>
          <Icon icon={LoaderCircle} className="spin" />
          Signing you in…
        </p>
      ) : null}
      {state.kind === 'dead' ? (
        <LinkState icon={Clock4} title="This sign-in link has expired">
          Sign-in links between workspaces work once and expire after a minute. Sign in again to continue.
        </LinkState>
      ) : null}
      {state.kind === 'failed' ? (
        <Alert tone="r" title="We couldn’t open your workspace" actions={<Button onClick={() => setAttempt((value) => value + 1)}>Try again</Button>}>
          {state.error.message}
          {referenceText(state.error) ? <small className="reference">{referenceText(state.error)}</small> : null}
        </Alert>
      ) : null}
    </AuthPage>
  );
}
