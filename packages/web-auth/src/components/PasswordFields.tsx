import { useId } from 'react';
import { get, type FieldErrors, type FieldValues, type Path, type UseFormRegister } from 'react-hook-form';
import { Circle, CircleCheck } from 'lucide-react';
import { Field, Icon, PasswordInput } from '@solara/ui';
import { passwordChecks } from '../lib/validation';

export interface PasswordFieldsProps<T extends FieldValues> {
  register: UseFormRegister<T>;
  errors: FieldErrors<T>;
  /** Field names in the form (default "password" and "confirmPassword"). */
  passwordName?: Path<T>;
  confirmName?: Path<T>;
  /** Current new-password value, for the live policy hints. */
  passwordValue: string;
  /** Email local part when known, to hint "Doesn't include your email name". */
  emailLocalPart?: string | null;
  passwordLabel?: string;
  confirmLabel?: string;
  disabled?: boolean;
}

/**
 * New password + confirmation with the policy hints of docs/contracts/auth.md (12–128 characters, not the email
 * name, breach-checked on save). Works inside any react-hook-form form.
 */
export function PasswordFields<T extends FieldValues>({
  register,
  errors,
  passwordName = 'password' as Path<T>,
  confirmName = 'confirmPassword' as Path<T>,
  passwordValue,
  emailLocalPart,
  passwordLabel = 'Set a password',
  confirmLabel = 'Confirm password',
  disabled,
}: PasswordFieldsProps<T>) {
  const hintsId = `password-policy-${useId().replace(/[^A-Za-z0-9]/g, '')}`;
  const checks = passwordChecks(passwordValue ?? '', emailLocalPart);
  const passwordError = (get(errors, passwordName) as { message?: string } | undefined)?.message;
  const confirmError = (get(errors, confirmName) as { message?: string } | undefined)?.message;
  return (
    <>
      <Field label={passwordLabel} name={passwordName} error={passwordError} required>
        <PasswordInput {...register(passwordName)} autoComplete="new-password" maxLength={128} disabled={disabled} aria-describedby={hintsId} />
      </Field>
      <div id={hintsId} className="password-policy" style={{ display: 'grid', gap: 6, fontSize: 12, marginTop: -6 }}>
        {checks.map((check) => (
          <span key={check.id} className="row" style={{ gap: 6, color: check.met ? 'var(--color-tone-g)' : 'var(--color-muted)' }} data-met={check.met}>
            <Icon icon={check.met ? CircleCheck : Circle} />
            <span className="visually-hidden">{check.met ? 'Met: ' : 'Not met yet: '}</span>
            {check.label}
          </span>
        ))}
        <span className="row" style={{ gap: 6, color: 'var(--color-muted)' }}>
          <Icon icon={Circle} />
          We check new passwords against known data breaches when you save.
        </span>
      </div>
      <Field label={confirmLabel} name={confirmName} error={confirmError} required>
        <PasswordInput {...register(confirmName)} autoComplete="new-password" maxLength={128} disabled={disabled} toggleLabel="Show confirmation" />
      </Field>
    </>
  );
}
