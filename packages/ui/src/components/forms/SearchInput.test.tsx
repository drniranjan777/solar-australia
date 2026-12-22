import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { SearchInput } from './TextInput';

/** A list page in miniature: the URL `q` feeds defaultValue, the debounced search writes it back. */
function Page() {
  const [q, setQ] = useState('');
  return (
    <>
      <SearchInput placeholder="Search companies" defaultValue={q} onDebouncedChange={setQ} debounceMs={10} />
      <output data-testid="filter">{q || '(none)'}</output>
      <button type="button" onClick={() => setQ('')}>
        Clear filters
      </button>
      <button type="button" onClick={() => setQ('grove')}>
        Quick find grove
      </button>
    </>
  );
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 40)));

describe('SearchInput URL sync', () => {
  it('clears the box when the filter is cleared outside it, and searches the same text again afterwards', async () => {
    const user = userEvent.setup();
    render(<Page />);
    const box = screen.getByRole('searchbox', { name: 'Search companies' });
    await user.type(box, 'bayline');
    await settle();
    expect(screen.getByTestId('filter')).toHaveTextContent('bayline');

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await settle();
    expect(box).toHaveValue('');
    expect(screen.getByTestId('filter')).toHaveTextContent('(none)');

    await user.type(box, 'bayline');
    await settle();
    expect(screen.getByTestId('filter')).toHaveTextContent('bayline');
  });

  it('does not emit its initial value on mount (it would rewrite the URL and undo a navigation)', async () => {
    const calls: string[] = [];
    render(<SearchInput placeholder="Search" defaultValue="bay" onDebouncedChange={(q) => calls.push(q)} debounceMs={10} />);
    render(<SearchInput placeholder="Search empty" defaultValue="" onDebouncedChange={(q) => calls.push(q)} debounceMs={10} />);
    await settle();
    expect(calls).toEqual([]);
  });

  it('shows a value set from outside (quick-find link to the same page)', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Quick find grove' }));
    await settle();
    expect(screen.getByRole('searchbox', { name: 'Search companies' })).toHaveValue('grove');
    expect(screen.getByTestId('filter')).toHaveTextContent('grove');
  });
});
