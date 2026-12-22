import { Check, ChevronDown } from 'lucide-react';
import { useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

interface FieldShell {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  /** Text or link on the right of the label. */
  aside?: ReactNode;
}

const box = (error?: string) =>
  `w-full rounded-[10px] border bg-white text-base text-navy placeholder:text-body transition-colors focus:border-navy focus:outline-2 focus:outline-offset-0 focus:outline-navy ${error ? 'border-fail' : 'border-line hover:border-[#9aa8bf]'}`;

function Shell({ id, label, hint, error, aside, optional, children }: FieldShell & { id: string; optional: boolean; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm leading-[22px] font-medium text-navy">
          {label}
          {optional && <span className="font-normal text-body"> (optional)</span>}
        </label>
        {aside}
      </div>
      {children}
      {error ? (
        <p id={`${id}-note`} className="mt-1.5 text-[13px] leading-5 text-fail">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-note`} className="mt-1.5 text-[13px] leading-5 text-body">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

const describe = (id: string, error?: string, hint?: ReactNode) => ({ 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? `${id}-note` : undefined });

type InputProps = InputHTMLAttributes<HTMLInputElement> & FieldShell & { valid?: boolean; optional?: boolean };

export function TextField({ label, hint, error, aside, valid = false, optional = false, className = '', ...rest }: InputProps) {
  const id = useId();
  return (
    <Shell id={id} label={label} hint={hint} error={error} aside={aside} optional={optional}>
      <div className="relative">
        <input id={id} className={`${box(error)} h-[52px] px-4 ${valid ? 'pr-11' : ''} read-only:bg-panel ${className}`} {...describe(id, error, hint)} {...rest} />
        {valid && !error && <Check size={18} strokeWidth={1.8} className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-pass" aria-hidden />}
      </div>
    </Shell>
  );
}

export function PasswordField({ label, hint, error, aside, className = '', ...rest }: Omit<InputProps, 'type' | 'valid' | 'optional'>) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <Shell id={id} label={label} hint={hint} error={error} aside={aside} optional={false}>
      <div className="relative">
        <input id={id} type={shown ? 'text' : 'password'} spellCheck={false} autoCapitalize="none" className={`${box(error)} h-[52px] pr-[72px] pl-4 ${className}`} {...describe(id, error, hint)} {...rest} />
        <button type="button" aria-pressed={shown} aria-label={`Show ${label.toLowerCase()}`} onClick={() => setShown((s) => !s)} className="absolute inset-y-1 right-1 rounded-lg px-4 text-sm font-medium text-navy hover:underline">
          {shown ? 'Hide' : 'Show'}
        </button>
      </div>
    </Shell>
  );
}

export function SelectField({ label, hint, error, options, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & FieldShell & { options: ReadonlyArray<readonly [value: string, label: string]> }) {
  const id = useId();
  return (
    <Shell id={id} label={label} hint={hint} error={error} optional={false}>
      <div className="relative">
        <select id={id} className={`${box(error)} h-[52px] appearance-none pr-11 pl-4`} {...describe(id, error, hint)} {...rest}>
          <option value="" disabled>
            Choose one
          </option>
          {options.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
        <ChevronDown size={18} strokeWidth={1.8} className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-navy" aria-hidden />
      </div>
    </Shell>
  );
}

export function TextAreaField({ label, hint, error, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & FieldShell) {
  const id = useId();
  return (
    <Shell id={id} label={label} hint={hint} error={error} optional={false}>
      <textarea id={id} rows={6} className={`${box(error)} px-4 py-3 leading-[26px]`} {...describe(id, error, hint)} {...rest} />
    </Shell>
  );
}

/** 22px navy checkbox with its label. */
export function CheckField({ children, error, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { error?: string | undefined; children: ReactNode }) {
  const id = useId();
  return (
    <div>
      <div className="flex items-start gap-3">
        <span className="relative mt-px h-[22px] w-[22px] shrink-0">
          <input id={id} type="checkbox" className={`peer h-[22px] w-[22px] cursor-pointer appearance-none rounded-md border bg-white checked:border-navy checked:bg-navy ${error ? 'border-fail' : 'border-[#9aa8bf]'}`} {...describe(id, error)} {...rest} />
          <Check size={15} strokeWidth={2} className="pointer-events-none absolute inset-0 m-auto hidden text-white peer-checked:block" aria-hidden />
        </span>
        <label htmlFor={id} className="cursor-pointer text-sm leading-6 text-navy">
          {children}
        </label>
      </div>
      {error && (
        <p id={`${id}-note`} className="mt-1 ml-[34px] text-[13px] leading-5 text-fail">
          {error}
        </p>
      )}
    </div>
  );
}
