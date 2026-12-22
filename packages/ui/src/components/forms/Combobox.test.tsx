import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Combobox, type ComboboxOption } from './Combobox';
import { Field } from './Field';

const OPTIONS: ComboboxOption[] = [
  { value: 'vic', label: 'Victoria' },
  { value: 'nsw', label: 'New South Wales' },
  { value: 'tas', label: 'Tasmania', disabled: true },
  { value: 'qld', label: 'Queensland' },
];

function StaticCombobox({ onChangeSpy }: { onChangeSpy?: (value: string | null) => void }) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <Field label="State" name="state">
      <Combobox
        value={value}
        options={OPTIONS}
        onChange={(next) => {
          setValue(next);
          onChangeSpy?.(next);
        }}
      />
    </Field>
  );
}

describe('Combobox', () => {
  it('exposes combobox semantics linked to a listbox', async () => {
    const user = userEvent.setup();
    render(<StaticCombobox />);
    const input = screen.getByRole('combobox', { name: 'State' });
    expect(input).toHaveAttribute('aria-expanded', 'false');
    await user.click(input);
    expect(input).toHaveAttribute('aria-expanded', 'true');
    const listbox = screen.getByRole('listbox');
    expect(input).toHaveAttribute('aria-controls', listbox.id);
    expect(screen.getAllByRole('option')).toHaveLength(4);
  });

  it('filters as you type and selects with the keyboard, skipping disabled options', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();
    render(<StaticCombobox onChangeSpy={onChangeSpy} />);
    const input = screen.getByRole('combobox', { name: 'State' });
    await user.type(input, 'a');
    // Every option contains "a"; Tasmania is disabled and is skipped by the arrow keys.
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Victoria', 'New South Wales', 'Tasmania', 'Queensland']);
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    const active = screen.getByRole('option', { name: 'Queensland' });
    expect(input).toHaveAttribute('aria-activedescendant', active.id);
    await user.keyboard('{Enter}');
    expect(onChangeSpy).toHaveBeenLastCalledWith('qld');
    expect(input).toHaveValue('Queensland');
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes on Escape and restores the selected label on a second Escape', async () => {
    const user = userEvent.setup();
    render(<StaticCombobox />);
    const input = screen.getByRole('combobox', { name: 'State' });
    await user.click(input);
    await user.click(screen.getByRole('option', { name: 'Victoria' }));
    expect(input).toHaveValue('Victoria');
    await user.clear(input);
    await user.type(input, 'New');
    await user.keyboard('{Escape}');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).toHaveValue('New');
    await user.keyboard('{Escape}');
    expect(input).toHaveValue('Victoria');
  });

  it('clears the selection with the clear button', async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();
    render(<StaticCombobox onChangeSpy={onChangeSpy} />);
    const input = screen.getByRole('combobox', { name: 'State' });
    await user.click(input);
    await user.click(screen.getByRole('option', { name: 'Victoria' }));
    await user.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(onChangeSpy).toHaveBeenLastCalledWith(null);
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
  });

  it('searches asynchronously after the minimum characters and aborts stale requests', async () => {
    const user = userEvent.setup();
    const signals: AbortSignal[] = [];
    const loadOptions = vi.fn(async (query: string, signal: AbortSignal) => {
      signals.push(signal);
      return OPTIONS.filter((option) => option.label.toLowerCase().includes(query.toLowerCase()));
    });
    function AsyncCombobox() {
      const [value, setValue] = useState<string | null>(null);
      const [selected, setSelected] = useState<ComboboxOption | null>(null);
      return (
        <Field label="Search state" name="asyncState">
          <Combobox
            value={value}
            selectedOption={selected}
            loadOptions={loadOptions}
            debounceMs={10}
            onChange={(next, option) => {
              setValue(next);
              setSelected(option);
            }}
          />
        </Field>
      );
    }
    render(<AsyncCombobox />);
    const input = screen.getByRole('combobox', { name: 'Search state' });
    await user.type(input, 'q');
    expect(screen.getByRole('status')).toHaveTextContent('Type at least 2 characters to search');
    expect(loadOptions).not.toHaveBeenCalled();
    await user.type(input, 'ue');
    await waitFor(() => expect(screen.getByRole('option', { name: 'Queensland' })).toBeInTheDocument());
    expect(loadOptions).toHaveBeenLastCalledWith('que', expect.any(AbortSignal));
    expect(signals.slice(0, -1).every((signal) => signal.aborted)).toBe(true);
    await user.click(screen.getByRole('option', { name: 'Queensland' }));
    expect(input).toHaveValue('Queensland');
  });

  it('offers a retry when the search fails', async () => {
    const user = userEvent.setup();
    const loadOptions = vi.fn().mockRejectedValueOnce(new Error('Network')).mockResolvedValue([{ value: 'vic', label: 'Victoria' }]);
    render(<Combobox aria-label="Region" value={null} onChange={() => undefined} loadOptions={loadOptions} debounceMs={0} />);
    await user.type(screen.getByRole('combobox', { name: 'Region' }), 'vi');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('We couldn’t load results.'));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('option', { name: 'Victoria' })).toBeInTheDocument());
  });
});
