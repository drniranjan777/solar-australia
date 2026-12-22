import { LogIn } from 'lucide-react';
import { useState } from 'react';
import { api } from '../app/api';
import { AuthHeading, AuthLayout } from '../components/AuthLayout';
import { SignInError, SignInSteps, useSignInFlow } from '../components/SignInFlow';
import { Button, ButtonLink, HexIcon } from '../components/ui';
import { useLinkToken } from '../lib/useLinkToken';
import { usePage } from '../lib/usePage';

/**
 * Opened from the sign-in email. The link is used on a click, not on page load, so mail scanners that open
 * links don't spend it.
 */
export default function LoginLinkPage() {
  usePage('Sign in', { noindex: true });
  const token = useLinkToken();
  const { step, accept } = useSignInFlow();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const signIn = async () => {
    setBusy(true);
    setError(null);
    try {
      accept(await api.exchangeSignInLink(token));
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      {step ? (
        <SignInSteps step={step} accept={accept} restart={() => window.location.assign('/sign-in')} />
      ) : (
        <>
          <HexIcon icon={LogIn} />
          <AuthHeading title="Sign in to SolaraBridge">{token ? 'Continue to open your company account on this device.' : 'This link is incomplete. Ask for a new one on the sign-in page.'}</AuthHeading>
          <div className="space-y-4">
            {error !== null && <SignInError error={error} />}
            {token && error === null && (
              <Button size="lg" busy={busy} onClick={() => void signIn()} className="w-full">
                Sign in
              </Button>
            )}
            {(!token || error !== null) && (
              <ButtonLink to="/sign-in" size="lg" className="w-full">
                Go to sign in
              </ButtonLink>
            )}
          </div>
        </>
      )}
    </AuthLayout>
  );
}
