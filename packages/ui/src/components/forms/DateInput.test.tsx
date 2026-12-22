import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DateInput, parseDateText, validateAuDate } from './DateInput';
import { Field } from './Field';

function ControlledDate({ initial = '', onValue }: { initial?: string; onValue?: (value: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <Field label="Installation date" name="installDate">
      <DateInput
        value={value}
        onChange={(next) => {
          setValue(next);
          onValue?.(next);
        }}
      />
    </Field>
  );
}

describe('parseDateText', () => {
  it('accepts day-first dates with common separators', () => {
    expect(parseDateText('17/12/2026')).toBe('2026-12-17');
    expect(parseDateText('17-12-2026')).toBe('2026-12-17');
    expect(parseDateText('17.12.2026')).toBe('2026-12-17');
    expect(parseDateText('17 12 2026')).toBe('2026-12-17');
    expect(parseDateText('17122026')).toBe('2026-12-17');
    expect(parseDateText('1/2/2026')).toBe('2026-02-01');
  });

  it('rejects incomplete, impossible and US-order dates', () => {
    expect(parseDateText('')).toBeNull();
    expect(parseDateText('17/12')).toBeNull();
    expect(parseDateText('31/02/2026')).toBeNull();
    expect(parseDateText('12/31/2026')).toBeNull();
    expect(parseDateText('2026-12-17')).toBeNull();
  });
});

describe('validateAuDate', () => {
  it('returns spec messages', () => {
    expect(validateAuDate('', { required: true })).toBe('Enter a date.');
    expect(validateAuDate('', { required: true, label: 'the installation date' })).toBe('Enter the installation date.');
    expect(validateAuDate('')).toBeNull();
    expect(validateAuDate('17/13/2026')).toBe('Enter a date as DD/MM/YYYY.');
    expect(validateAuDate('2026-12-17')).toBeNull();
    expect(validateAuDate('17/12/2026')).toBeNull();
    expect(validateAuDate('2026-12-01', { min: '2026-12-10' })).toBe('Enter a date on or after 10 Dec 2026.');
    expect(validateAuDate('2026-12-31', { max: '2026-12-17' })).toBe('Enter a date on or before 17 Dec 2026.');
  });
});

describe('DateInput', () => {
  it('shows an ISO value as DD/MM/YYYY', () => {
    render(<ControlledDate initial="2026-12-17" />);
    expect(screen.getByRole('textbox', { name: 'Installation date' })).toHaveValue('17/12/2026');
  });

  it('emits ISO once the typed date is complete and valid', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<ControlledDate onValue={onValue} />);
    const input = screen.getByRole('textbox', { name: 'Installation date' });
    await user.type(input, '17/12/2026');
    expect(onValue).toHaveBeenLastCalledWith('2026-12-17');
    expect(onValue).toHaveBeenCalledWith('17/1');
    expect(input).toHaveValue('17/12/2026');
  });

  it('normalises compact input on blur', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<ControlledDate onValue={onValue} />);
    const input = screen.getByRole('textbox', { name: 'Installation date' });
    await user.type(input, '5.1.2027');
    expect(onValue).toHaveBeenLastCalledWith('2027-01-05');
    await user.tab();
    expect(input).toHaveValue('05/01/2027');
  });

  it('emits the raw text for impossible dates and "" when cleared', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<ControlledDate initial="2026-12-17" onValue={onValue} />);
    const input = screen.getByRole('textbox', { name: 'Installation date' });
    await user.clear(input);
    expect(onValue).toHaveBeenLastCalledWith('');
    await user.type(input, '31/02/2026');
    expect(onValue).toHaveBeenLastCalledWith('31/02/2026');
    await user.tab();
    expect(input).toHaveValue('31/02/2026');
  });

  it('follows external value changes such as a form reset', () => {
    const { rerender } = render(<DateInput aria-label="Date" value="2026-12-17" onChange={() => undefined} />);
    expect(screen.getByRole('textbox', { name: 'Date' })).toHaveValue('17/12/2026');
    rerender(<DateInput aria-label="Date" value="2027-01-05" onChange={() => undefined} />);
    expect(screen.getByRole('textbox', { name: 'Date' })).toHaveValue('05/01/2027');
    rerender(<DateInput aria-label="Date" value="" onChange={() => undefined} />);
    expect(screen.getByRole('textbox', { name: 'Date' })).toHaveValue('');
  });

  it('picks a date from the calendar', async () => {
    const user = userEvent.setup();
    const onValue = vi.fn();
    render(<ControlledDate initial="2026-12-17" onValue={onValue} />);
    await user.click(screen.getByRole('button', { name: /Choose date/ }));
    const grid = screen.getByRole('grid');
    expect(grid).toBeInTheDocument();
    // The selected day has focus for keyboard use.
    expect(screen.getByRole('button', { name: 'Thursday, 17 December 2026' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'Friday, 18 December 2026' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onValue).toHaveBeenLastCalledWith('2026-12-18');
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Installation date' })).toHaveValue('18/12/2026');
  });

  it('does not allow picking dates outside min and max', async () => {
    const user = userEvent.setup();
    render(<DateInput aria-label="Date" value="2026-12-17" min="2026-12-10" max="2026-12-20" onChange={() => undefined} />);
    await user.click(screen.getByRole('button', { name: /Choose date/ }));
    expect(screen.getByRole('button', { name: 'Wednesday, 9 December 2026' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Monday, 21 December 2026' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Thursday, 10 December 2026' })).toBeEnabled();
  });
});
