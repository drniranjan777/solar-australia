import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Field } from './Field';
import { MONEY_ERROR_MESSAGES, MoneyInput, validateMoneyText } from './MoneyInput';

function ControlledMoney({ initial = null, onCents, onValidate, allowNegative }: { initial?: number | null; onCents?: (cents: number | null) => void; onValidate?: (message: string | null) => void; allowNegative?: boolean }) {
  const [cents, setCents] = useState<number | null>(initial);
  return (
    <Field label="Invoice amount" name="amount">
      <MoneyInput
        value={cents}
        allowNegative={allowNegative}
        onValidate={onValidate}
        onChange={(next) => {
          setCents(next);
          onCents?.(next);
        }}
      />
    </Field>
  );
}

describe('MoneyInput', () => {
  it('shows cents as dollars with an A$ affix', () => {
    render(<ControlledMoney initial={129600} />);
    expect(screen.getByRole('textbox', { name: 'Invoice amount' })).toHaveValue('1,296.00');
    expect(screen.getByText('A$')).toHaveAttribute('aria-hidden', 'true');
  });

  it('emits integer cents and formats on blur', async () => {
    const user = userEvent.setup();
    const onCents = vi.fn();
    render(<ControlledMoney onCents={onCents} />);
    const input = screen.getByRole('textbox', { name: 'Invoice amount' });
    await user.type(input, '1,296.5');
    expect(onCents).toHaveBeenLastCalledWith(129650);
    await user.tab();
    expect(input).toHaveValue('1,296.50');
  });

  it('rejects fractional cents with NaN and a message instead of rounding', async () => {
    const user = userEvent.setup();
    const onCents = vi.fn();
    const onValidate = vi.fn();
    render(<ControlledMoney onCents={onCents} onValidate={onValidate} />);
    const input = screen.getByRole('textbox', { name: 'Invoice amount' });
    await user.type(input, '12.345');
    expect(onCents).toHaveBeenLastCalledWith(Number.NaN);
    expect(onValidate).toHaveBeenLastCalledWith(MONEY_ERROR_MESSAGES.fractional);
    await user.tab();
    // Invalid text is kept so the person can correct it.
    expect(input).toHaveValue('12.345');
  });

  it('emits null when cleared', async () => {
    const user = userEvent.setup();
    const onCents = vi.fn();
    render(<ControlledMoney initial={500} onCents={onCents} />);
    await user.clear(screen.getByRole('textbox', { name: 'Invoice amount' }));
    expect(onCents).toHaveBeenLastCalledWith(null);
  });

  it('rejects negative amounts unless allowed', async () => {
    const user = userEvent.setup();
    const onCents = vi.fn();
    const { unmount } = render(<ControlledMoney onCents={onCents} />);
    await user.type(screen.getByRole('textbox', { name: 'Invoice amount' }), '-5');
    expect(onCents).toHaveBeenLastCalledWith(Number.NaN);
    unmount();
    const onAllowed = vi.fn();
    render(<ControlledMoney onCents={onAllowed} allowNegative />);
    await user.type(screen.getByRole('textbox', { name: 'Invoice amount' }), '-5');
    expect(onAllowed).toHaveBeenLastCalledWith(-500);
  });

  it('updates when the value changes from outside', () => {
    const { rerender } = render(<MoneyInput aria-label="Amount" value={100} onChange={() => undefined} />);
    expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveValue('1.00');
    rerender(<MoneyInput aria-label="Amount" value={250075} onChange={() => undefined} />);
    expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveValue('2,500.75');
    rerender(<MoneyInput aria-label="Amount" value={null} onChange={() => undefined} />);
    expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveValue('');
  });
});

describe('validateMoneyText', () => {
  it('maps parse failures and limits to messages', () => {
    expect(validateMoneyText('', { required: true })).toBe(MONEY_ERROR_MESSAGES.empty);
    expect(validateMoneyText('')).toBeNull();
    expect(validateMoneyText('abc')).toBe(MONEY_ERROR_MESSAGES.format);
    expect(validateMoneyText('1.234')).toBe(MONEY_ERROR_MESSAGES.fractional);
    expect(validateMoneyText('-1')).toBe(MONEY_ERROR_MESSAGES.negative);
    expect(validateMoneyText('5', { min: 1000 })).toBe('Enter at least A$10.00.');
    expect(validateMoneyText('50', { max: 1000 })).toBe('Enter A$10.00 or less.');
    expect(validateMoneyText('10')).toBeNull();
  });
});
