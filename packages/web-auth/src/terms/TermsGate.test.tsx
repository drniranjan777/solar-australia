import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, makeMe, renderRoute, resetState, state } from '../test/harness';
import type { TermsStatus } from '../types';
import { StepUpProvider } from '../step-up/StepUpProvider';
import { meTerms, TermsGate } from './TermsGate';

vi.mock('@solara/api-client/react', async () => (await import('../test/harness')).apiClientReactMock);

const SHA = 'a'.repeat(64);

function status(overrides: Partial<TermsStatus> = {}): TermsStatus {
  return {
    required: true,
    enforced: true,
    documents: [
      {
        id: 'd1',
        kind: 'terms_of_use',
        kindLabel: 'Terms of use',
        audience: 'all',
        title: 'Solara terms of use',
        versionNo: 2,
        body: 'You must keep evidence accurate.\n<script>alert(1)</script>',
        bodySha256: SHA,
        effectiveFrom: '2026-12-01T00:00:00Z',
        publishedAt: '2026-12-01T00:00:00Z',
        accepted: false,
        acceptedAt: null,
      },
    ],
    ...overrides,
  };
}

function signedInWithTerms(required: boolean) {
  state.auth.status = 'authenticated';
  state.auth.me = makeMe({ terms: { required, pending: required ? [{ id: 'd1', kind: 'terms_of_use', title: 'Solara terms of use', versionNo: 2 }] : [] } } as never);
}

describe('TermsGate (BRD p2-52)', () => {
  beforeEach(() => {
    resetState();
  });

  it('reads Me.terms defensively', () => {
    expect(meTerms(null)).toBeNull();
    expect(meTerms(makeMe())).toBeNull();
    expect(meTerms({ terms: { required: true, pending: [] } })).toEqual({ required: true, pending: [] });
  });

  it('shows the portal when nothing has to be accepted', () => {
    signedInWithTerms(false);
    renderRoute(
      <TermsGate>
        <p>Dashboard</p>
      </TermsGate>,
    );
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(state.request).not.toHaveBeenCalled();
  });

  it('replaces the portal with the terms step, requires the tick, then accepts and reloads Me', async () => {
    signedInWithTerms(true);
    state.request.mockImplementation(async (path: string) => (path === '/auth/terms' ? status() : status({ required: false })));
    const { user } = renderRoute(
      <StepUpProvider>
        <p>Dashboard</p>
      </StepUpProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Review the updated terms' })).toBeInTheDocument();
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
    // Plain text, never HTML.
    const text = await screen.findByRole('region', { name: 'Solara terms of use, full text' });
    expect(text).toHaveTextContent('<script>alert(1)</script>');
    expect(text).toHaveAttribute('tabindex', '0');

    await user.click(screen.getByRole('button', { name: /Accept and continue/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tick the box to accept the terms.');
    expect(state.request).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('checkbox', { name: 'I have read and accept the Terms of use (version 2)' }));
    await user.click(screen.getByRole('button', { name: /Accept and continue/ }));
    await waitFor(() => expect(state.request).toHaveBeenCalledWith('/auth/terms/accept', { method: 'POST', body: { documents: [{ documentId: 'd1', bodySha256: SHA }] } }));
    await waitFor(() => expect(state.auth.reloadMe).toHaveBeenCalled());
  });

  it('reloads the current version when the terms changed while reading', async () => {
    signedInWithTerms(true);
    state.request.mockImplementation(async (path: string) => {
      if (path === '/auth/terms') return status();
      throw apiError(409, 'TERMS_CHANGED', 'These terms have been updated.');
    });
    const { user } = renderRoute(
      <TermsGate>
        <p>Dashboard</p>
      </TermsGate>,
    );
    await user.click(await screen.findByRole('checkbox', { name: /I have read and accept/ }));
    await user.click(screen.getByRole('button', { name: /Accept and continue/ }));
    expect(await screen.findByText('The terms were updated while you were reading. Read the current version and accept it.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /I have read and accept/ })).not.toBeChecked();
    expect(state.auth.reloadMe).not.toHaveBeenCalled();
  });

  it('keeps Sign out available', async () => {
    signedInWithTerms(true);
    state.request.mockResolvedValue(status());
    const { user } = renderRoute(
      <TermsGate>
        <p>Dashboard</p>
      </TermsGate>,
    );
    await user.click(await screen.findByRole('button', { name: /Sign out/ }));
    expect(state.auth.signOut).toHaveBeenCalled();
  });
});
