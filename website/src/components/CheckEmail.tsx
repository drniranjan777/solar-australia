import { ArrowLeft, Clock, Mail, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { errorOf } from '../lib/errors';
import { AuthHeading } from './AuthLayout';
import { Button, HexIcon, Notice, textLink } from './ui';

interface Props {
  email: string;
  intro: string;
  /** "30 minutes"; leave out while the setting is unknown. */
  lifetime?: string | undefined;
  onChange: () => void;
  onResend: () => Promise<void>;
  showBack?: boolean;
}

/** "Check your email" after any request that sends a link. */
export function CheckEmail({ email, intro, lifetime, onChange, onResend, showBack = true }: Props) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const resend = async () => {
    setState('busy');
    setError(null);
    try {
      await onResend();
      setState('sent');
    } catch (e) {
      setError(errorOf(e).message);
      setState('idle');
    }
  };
  return (
    <>
      <HexIcon icon={Mail} />
      <AuthHeading title="Check your email">{intro}</AuthHeading>
      <div className="flex items-center justify-between gap-4 rounded-xl bg-panel px-[18px] py-3.5">
        <div className="min-w-0">
          <p className="text-[13px] leading-[22px]">Sent to</p>
          <p className="font-display text-[15px] leading-6 font-semibold break-all text-navy">{email}</p>
        </div>
        <button type="button" onClick={onChange} className={`min-h-11 px-2 text-sm ${textLink}`}>
          Change
        </button>
      </div>
      <ul className="mt-8 space-y-3 text-sm leading-[22px]">
        {lifetime && (
          <li className="flex items-center gap-2">
            <Clock size={16} strokeWidth={1.8} className="shrink-0 text-navy" aria-hidden />
            The link works for {lifetime}
          </li>
        )}
        <li className="flex items-center gap-2">
          <Search size={16} strokeWidth={1.8} className="shrink-0 text-navy" aria-hidden />
          Check your spam or junk folder too
        </li>
      </ul>
      <div className="mt-8 space-y-4">
        {error && <Notice>{error}</Notice>}
        {state === 'sent' && <Notice tone="pass">We’ve sent the link again. Use the newest email.</Notice>}
        <Button variant="secondary" size="lg" className="w-full" busy={state === 'busy'} onClick={() => void resend()}>
          Send the link again
        </Button>
      </div>
      {showBack && <BackToSignIn />}
    </>
  );
}

export function BackToSignIn() {
  return (
    <Link to="/sign-in" className={`mx-auto mt-6 flex min-h-11 w-fit items-center gap-2 text-sm ${textLink}`}>
      <ArrowLeft size={18} strokeWidth={1.8} aria-hidden />
      Back to sign in
    </Link>
  );
}

export const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
