import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Building2, ChevronRight, KeyRound } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { api, type AuthResult } from '../app/api';
import { useWebsiteConfig } from '../app/config';
import { errorOf } from '../lib/errors';
import { goTo } from '../lib/navigate';
import { AuthHeading } from './AuthLayout';
import { TextField } from './fields';
import { Button, HexIcon, Notice, textLink } from './ui';

type Step = { kind: 'company'; token: string; companies: NonNullable<AuthResult['companies']> } | { kind: 'code'; token: string } | { kind: 'leaving' };

/**
 * What happens after the API accepts a sign-in: choose a company, enter a code, or leave for the Company
 * Admin portal. `step` is null until then, while the calling page shows its own form.
 */
export function useSignInFlow() {
  const [step, setStep] = useState<Step | null>(null);
  // The page someone asked for before signing in. The handoff page accepts only paths inside the portal.
  const next = useSearchParams()[0].get('next');
  const accept = useCallback((result: AuthResult) => {
    if (result.status === 'handoff' && result.redirectUrl) {
      setStep({ kind: 'leaving' });
      goTo(next ? `${result.redirectUrl}&next=${encodeURIComponent(next)}` : result.redirectUrl);
      return;
    }
    if (result.status === 'select_company' && result.selectionToken) {
      setStep({ kind: 'company', token: result.selectionToken, companies: result.companies ?? [] });
      return;
    }
    if (result.status === 'mfa_required' && result.challengeToken) {
      setStep({ kind: 'code', token: result.challengeToken });
      return;
    }
    throw new Error('Unexpected sign-in answer.');
  }, [next]);
  return { step, accept, restart: useCallback(() => setStep(null), []) };
}

export function SignInSteps({ step, accept, restart }: { step: Step; accept: (r: AuthResult) => void; restart: () => void }) {
  if (step.kind === 'leaving') return <Leaving />;
  if (step.kind === 'company') return <ChooseCompany step={step} accept={accept} restart={restart} />;
  return <EnterCode token={step.token} accept={accept} restart={restart} />;
}

export function Leaving({ title = 'Signing you in' }: { title?: string }) {
  return (
    <div role="status">
      <AuthHeading title={title}>Opening your company account.</AuthHeading>
    </div>
  );
}

const Restart = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} className={`mx-auto mt-6 flex min-h-11 items-center gap-2 text-sm ${textLink}`}>
    <ArrowLeft size={18} strokeWidth={1.8} aria-hidden />
    Back to sign in
  </button>
);

function ChooseCompany({ step, accept, restart }: { step: Extract<Step, { kind: 'company' }>; accept: (r: AuthResult) => void; restart: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const choose = async (id: string) => {
    if (busy) return;
    setBusy(id);
    setError(null);
    try {
      accept(await api.selectCompany(step.token, id));
    } catch (e) {
      setError(errorOf(e).message);
      setBusy(null);
    }
  };
  return (
    <>
      <HexIcon icon={Building2} />
      <AuthHeading title="Choose a company">Your account belongs to more than one.</AuthHeading>
      {error && (
        <div className="mb-4">
          <Notice>{error}</Notice>
        </div>
      )}
      <ul className="space-y-3">
        {step.companies.map((c) => (
          <li key={c.companyId}>
            <button type="button" onClick={() => void choose(c.companyId)} aria-disabled={busy !== null} className="flex min-h-[54px] w-full items-center justify-between gap-3 rounded-[10px] border border-line px-4 text-left font-medium text-navy hover:border-navy">
              {c.tradingName}
              <ChevronRight size={18} strokeWidth={1.8} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <Restart onClick={restart} />
    </>
  );
}

const codeSchema = z.object({ code: z.string().trim().min(6, 'Enter the 6-digit code.').max(16) });

function EnterCode({ token, accept, restart }: { token: string; accept: (r: AuthResult) => void; restart: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm({ resolver: zodResolver(codeSchema), defaultValues: { code: '' } });
  const submit = handleSubmit(async ({ code }) => {
    setError(null);
    try {
      accept(await api.verifyCode(token, code));
    } catch (e) {
      setError(errorOf(e).message);
    }
  });
  return (
    <form noValidate onSubmit={submit}>
      <HexIcon icon={KeyRound} />
      <AuthHeading title="Enter your code">Open your authenticator app and enter the 6-digit code.</AuthHeading>
      <div className="space-y-6">
        {error && <Notice>{error}</Notice>}
        <TextField label="Code" inputMode="numeric" autoComplete="one-time-code" hint="You can also use a recovery code." error={formState.errors.code?.message} {...register('code')} />
        <Button type="submit" size="lg" busy={formState.isSubmitting} className="w-full">
          Continue
        </Button>
      </div>
      <Restart onClick={restart} />
    </form>
  );
}

/** Sign-in problems, with a way on for accounts that must first set up two-step verification. */
export function SignInError({ error }: { error: unknown }) {
  const { config } = useWebsiteConfig();
  const e = errorOf(error);
  return (
    <Notice>
      {e.message}{' '}
      {e.code === 'MFA_ENROLMENT_REQUIRED' && config && (
        <a href={config.companyAppUrl} className="font-medium underline underline-offset-4">
          Set it up in your company account
        </a>
      )}
    </Notice>
  );
}
