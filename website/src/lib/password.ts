export interface PasswordCheck {
  label: string;
  ok: boolean;
}

/** The four checks the design shows. The API also refuses passwords known from data breaches. */
export function passwordChecks(password: string, confirm: string, minLength: number): PasswordCheck[] {
  return [
    { label: `${minLength} or more characters`, ok: [...password].length >= minLength },
    { label: 'A number', ok: /\d/.test(password) },
    { label: 'A symbol', ok: /[^\p{L}\p{N}\s]/u.test(password) },
    { label: 'Passwords match', ok: password.length > 0 && password === confirm },
  ];
}
