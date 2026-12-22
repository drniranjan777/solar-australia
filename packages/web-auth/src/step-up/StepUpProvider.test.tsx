import { useState } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from '@solara/ui';
import { apiError, makeMe, renderRoute, resetState, state } from '../test/harness';
import { isStepUpCancelled, StepUpProvider, useStepUp } from './StepUpProvider';

vi.mock('@solara/api-client/react', async () => (await import('../test/harness')).apiClientReactMock);

function Harness({ action }: { action: () => Promise<string> }) {
  const stepUp = useStepUp();
  const [result, setResult] = useState('idle');
  return (
    <>
      <Button
        onClick={() =>
          stepUp(action)
            .then((value) => setResult(`done:${value}`))
            .catch((error: unknown) => setResult(isStepUpCancelled(error) ? 'cancelled' : `failed:${(error as { code?: string }).code}`))
        }
      >
        Publish
      </Button>
      <output data-testid="result">{result}</output>
    </>
  );
}

function renderHarness(action: () => Promise<string>) {
  return renderRoute(
    <StepUpProvider>
      <Harness action={action} />
    </StepUpProvider>,
  );
}

describe('StepUpProvider / useStepUp', () => {
  beforeEach(() => {
    resetState();
    state.auth.me = makeMe();
  });

  it('runs the action directly when no step-up is needed', async () => {
    const action = vi.fn(async () => 'ok');
    const { user } = renderHarness(action);
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('done:ok'));
    expect(action).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks for the code on STEP_UP_REQUIRED, confirms it and retries once', async () => {
    const action = vi.fn<() => Promise<string>>().mockRejectedValueOnce(apiError(403, 'STEP_UP_REQUIRED')).mockResolvedValueOnce('published');
    state.authApi.stepUp.mockRejectedValueOnce(apiError(401, 'MFA_CODE_INVALID'));
    const { user } = renderHarness(action);
    await user.click(screen.getByRole('button', { name: 'Publish' }));

    const dialog = await screen.findByRole('dialog', { name: "Confirm it’s you" });
    expect(dialog).toHaveTextContent('Enter the 6-digit code from your authenticator app to continue.');
    await user.click(within(dialog).getByRole('button', { name: /Confirm/ }));
    expect(await within(dialog).findByText('Enter the 6-digit code from your authenticator app.')).toBeInTheDocument();
    expect(state.authApi.stepUp).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText(/Authenticator code/), '111 111');
    await user.click(within(dialog).getByRole('button', { name: /Confirm/ }));
    expect(await within(dialog).findByText("That code didn’t match. Try again.")).toBeInTheDocument();

    await user.clear(within(dialog).getByLabelText(/Authenticator code/));
    await user.type(within(dialog).getByLabelText(/Authenticator code/), '222222');
    await user.click(within(dialog).getByRole('button', { name: /Confirm/ }));

    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('done:published'));
    expect(state.authApi.stepUp).toHaveBeenLastCalledWith({ otp: '222222' });
    expect(action).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks for the password while the portals use no authenticator codes', async () => {
    const me = makeMe();
    state.auth.me = { ...me, session: { ...me.session, webMfaEnabled: false } };
    const action = vi.fn<() => Promise<string>>().mockRejectedValueOnce(apiError(403, 'STEP_UP_REQUIRED')).mockResolvedValueOnce('published');
    state.authApi.stepUp.mockRejectedValueOnce(apiError(401, 'INVALID_CREDENTIALS'));
    const { user } = renderHarness(action);
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    const dialog = await screen.findByRole('dialog', { name: "Confirm it’s you" });
    expect(within(dialog).queryByLabelText(/Authenticator code/)).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/^Password/), 'wrong');
    await user.click(within(dialog).getByRole('button', { name: /^Confirm/ }));
    expect(await within(dialog).findByText('That password is incorrect.')).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText(/^Password/));
    await user.type(within(dialog).getByLabelText(/^Password/), 'correct horse battery');
    await user.click(within(dialog).getByRole('button', { name: /^Confirm/ }));
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('done:published'));
    expect(state.authApi.stepUp).toHaveBeenLastCalledWith({ password: 'correct horse battery' });
  });

  it('rejects with StepUpCancelledError when the person cancels', async () => {
    const action = vi.fn(async (): Promise<string> => {
      throw apiError(403, 'STEP_UP_REQUIRED');
    });
    const { user } = renderHarness(action);
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    const dialog = await screen.findByRole('dialog', { name: "Confirm it’s you" });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('cancelled'));
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('passes other errors straight through', async () => {
    const action = vi.fn(async (): Promise<string> => {
      throw apiError(409, 'STALE_VERSION');
    });
    const { user } = renderHarness(action);
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(screen.getByTestId('result')).toHaveTextContent('failed:STALE_VERSION'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
