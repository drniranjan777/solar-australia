import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Field } from './Field';
import { OtpInput, formatOtp, normaliseOtp } from './OtpInput';

function ControlledOtp({ onDigits, onComplete }: { onDigits?: (digits: string) => void; onComplete?: (digits: string) => void }) {
  const [code, setCode] = useState('');
  return (
    <Field label="Authenticator code" name="otp">
      <OtpInput
        value={code}
        onComplete={onComplete}
        onChange={(digits) => {
          setCode(digits);
          onDigits?.(digits);
        }}
      />
    </Field>
  );
}

describe('OTP helpers', () => {
  it('keeps digits only and limits the length', () => {
    expect(normaliseOtp('184 062')).toBe('184062');
    expect(normaliseOtp(' 1-8-4 0 6 2 9 ')).toBe('184062');
    expect(normaliseOtp('abc')).toBe('');
    expect(normaliseOtp('12345678', 8)).toBe('12345678');
  });

  it('groups digits in threes for display', () => {
    expect(formatOtp('184062')).toBe('184 062');
    expect(formatOtp('1840')).toBe('184 0');
    expect(formatOtp('184')).toBe('184');
    expect(formatOtp('')).toBe('');
  });
});

describe('OtpInput', () => {
  it('is a numeric one-time-code field', () => {
    render(<ControlledOtp />);
    const input = screen.getByRole('textbox', { name: 'Authenticator code' });
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
  });

  it('ignores spaces and letters while typing and shows "184 062"', async () => {
    const user = userEvent.setup();
    const onDigits = vi.fn();
    const onComplete = vi.fn();
    render(<ControlledOtp onDigits={onDigits} onComplete={onComplete} />);
    const input = screen.getByRole('textbox', { name: 'Authenticator code' });
    await user.type(input, '18 4a062');
    expect(onDigits).toHaveBeenLastCalledWith('184062');
    expect(input).toHaveValue('184 062');
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('184062');
  });

  it('accepts a pasted code with spaces', () => {
    const onDigits = vi.fn();
    render(<ControlledOtp onDigits={onDigits} />);
    const input = screen.getByRole('textbox', { name: 'Authenticator code' });
    fireEvent.paste(input, { clipboardData: { getData: () => ' 184 062 ' } });
    expect(onDigits).toHaveBeenLastCalledWith('184062');
    expect(input).toHaveValue('184 062');
  });

  it('stops at six digits', async () => {
    const user = userEvent.setup();
    const onDigits = vi.fn();
    render(<ControlledOtp onDigits={onDigits} />);
    const input = screen.getByRole('textbox', { name: 'Authenticator code' });
    await user.type(input, '1840629');
    expect(input).toHaveValue('184 062');
    expect(onDigits).toHaveBeenLastCalledWith('184062');
  });

  it('works uncontrolled and fires onComplete again after an edit', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<OtpInput aria-label="Code" onComplete={onComplete} />);
    const input = screen.getByRole('textbox', { name: 'Code' });
    await user.type(input, '123456');
    expect(onComplete).toHaveBeenLastCalledWith('123456');
    await user.type(input, '{Backspace}7');
    expect(input).toHaveValue('123 457');
    expect(onComplete).toHaveBeenLastCalledWith('123457');
    expect(onComplete).toHaveBeenCalledTimes(2);
  });
});
