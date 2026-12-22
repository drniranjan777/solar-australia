import { Check, Circle } from 'lucide-react';
import type { PasswordCheck } from '../lib/password';

export function PasswordChecks({ checks, className = 'grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2' }: { checks: PasswordCheck[]; className?: string }) {
  return (
    <ul className={className} aria-label="Password checks">
      {checks.map((c) => (
        <li key={c.label} className="flex items-center gap-2 text-sm leading-[22px] text-body">
          {c.ok ? <Check size={16} strokeWidth={2} className="shrink-0 text-pass" aria-hidden /> : <Circle size={16} strokeWidth={1.5} className="shrink-0 text-[#9aa8bf]" aria-hidden />}
          {c.label}
          <span className="sr-only">{c.ok ? ', done' : ', not yet'}</span>
        </li>
      ))}
    </ul>
  );
}
