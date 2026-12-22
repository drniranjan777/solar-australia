import { StrictMode } from 'react';
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, currentLocation, renderRoute, resetState, state } from '../test/harness';
import { HandoffPage } from './HandoffPage';

vi.mock('@solara/api-client/react', async () => (await import('../test/harness')).apiClientReactMock);

describe('HandoffPage', () => {
  beforeEach(() => {
    resetState();
  });

  it('exchanges the code once (even under StrictMode) and opens the workspace', async () => {
    const { router } = renderRoute(
      <StrictMode>
        <HandoffPage environment="production" />
      </StrictMode>,
      { path: '/auth/handoff', initialEntry: '/auth/handoff?code=hc_123' },
    );
    expect(screen.getByText('Signing you in…')).toBeInTheDocument();
    await waitFor(() => expect(currentLocation(router)).toBe('/'));
    expect(state.auth.exchangeHandoff).toHaveBeenCalledTimes(1);
    expect(state.auth.exchangeHandoff).toHaveBeenCalledWith('hc_123');
  });

  it('honours a safe next path', async () => {
    const { router } = renderRoute(<HandoffPage environment="production" />, {
      path: '/auth/handoff',
      initialEntry: '/auth/handoff?code=hc_123&next=%2Fcompanies',
    });
    await waitFor(() => expect(currentLocation(router)).toBe('/companies'));
  });

  it('shows the expired state when the code was already used', async () => {
    state.auth.exchangeHandoff.mockRejectedValue(apiError(401, 'HANDOFF_INVALID'));
    renderRoute(<HandoffPage environment="production" />, { path: '/auth/handoff', initialEntry: '/auth/handoff?code=used' });
    expect(await screen.findByText('This sign-in link has expired')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to sign in/ })).toHaveAttribute('href', '/sign-in');
  });

  it('shows the expired state without a code', () => {
    renderRoute(<HandoffPage environment="production" />, { path: '/auth/handoff', initialEntry: '/auth/handoff' });
    expect(screen.getByText('This sign-in link has expired')).toBeInTheDocument();
    expect(state.auth.exchangeHandoff).not.toHaveBeenCalled();
  });

  it('offers a retry for network failures', async () => {
    state.auth.exchangeHandoff.mockRejectedValueOnce(apiError(0, 'NETWORK_ERROR', "We couldn’t reach Solara. Check your connection and try again."));
    const { user, router } = renderRoute(<HandoffPage environment="production" />, { path: '/auth/handoff', initialEntry: '/auth/handoff?code=hc_9' });
    expect(await screen.findByText("We couldn’t open your workspace")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(currentLocation(router)).toBe('/'));
    expect(state.auth.exchangeHandoff).toHaveBeenCalledTimes(2);
  });
});
