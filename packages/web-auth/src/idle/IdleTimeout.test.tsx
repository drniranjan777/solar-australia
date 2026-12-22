import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeMe, resetState, state } from '../test/harness';
import { IdleTimeout } from './IdleTimeout';

vi.mock('@solara/api-client/react', async () => (await import('../test/harness')).apiClientReactMock);

function renderIdle(minutes = 2) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <IdleTimeout minutes={minutes} /> },
      { path: '/sign-in', element: <p>Sign-in page</p> },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('IdleTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    resetState();
    state.auth.status = 'authenticated';
    state.auth.me = makeMe();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('warns 60 seconds before the timeout, then signs out with reason=expired', async () => {
    const router = renderIdle(2);
    await advance(59_000);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await advance(2_000);
    const dialog = screen.getByRole('alertdialog', { name: 'Are you still there?' });
    expect(dialog).toHaveTextContent(/we’ll sign you out in (59|60) seconds/);
    await advance(60_000);
    expect(state.auth.signOut).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname + router.state.location.search).toBe('/sign-in?reason=expired');
  });

  it('"Stay signed in" resets the timer and touches the session', async () => {
    renderIdle(2);
    await advance(61_000);
    fireEvent.click(screen.getByRole('button', { name: /Stay signed in/ }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(state.auth.reloadMe).toHaveBeenCalledTimes(1);
    await advance(59_000);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(state.auth.signOut).not.toHaveBeenCalled();
  });

  it('activity before the warning keeps the session alive', async () => {
    renderIdle(2);
    await advance(50_000);
    fireEvent.keyDown(window, { key: 'a' });
    await advance(50_000);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await advance(15_000);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('activity in another tab hides the warning', async () => {
    renderIdle(2);
    await advance(61_000);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    window.localStorage.setItem('solara.lastActivity', String(Date.now()));
    await advance(1_000);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('"Sign out" ends the session straight away', async () => {
    const router = renderIdle(2);
    await advance(61_000);
    fireEvent.click(screen.getByRole('button', { name: /^Sign out$/ }));
    await advance(0);
    expect(state.auth.signOut).toHaveBeenCalledTimes(1);
    expect(router.state.location.search).toBe('?reason=signed_out');
  });

  it('does nothing when signed out', async () => {
    state.auth.status = 'anonymous';
    renderIdle(1);
    await advance(120_000);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(state.auth.signOut).not.toHaveBeenCalled();
  });
});
