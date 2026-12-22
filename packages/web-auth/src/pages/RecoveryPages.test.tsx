import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, currentLocation, renderRoute, resetState, state } from '../test/harness';
import { RecoverAccessPage } from './RecoverAccessPage';
import { ResetPasswordPage } from './ResetPasswordPage';
import { VerifyRecoveryEmailPage } from './VerifyRecoveryEmailPage';

vi.mock('@solara/api-client/react', async () => (await import('../test/harness')).apiClientReactMock);

describe('RecoverAccessPage (S01-R)', () => {
  beforeEach(() => {
    resetState();
  });

  it('requests a recovery link and always shows the same confirmation', async () => {
    const { user } = renderRoute(<RecoverAccessPage environment="production" />, { path: '/recover-access', initialEntry: '/recover-access' });
    await user.type(screen.getByLabelText(/Work email/), '  Nina@Example.test ');
    await user.click(screen.getByRole('button', { name: /Send recovery link/ }));
    expect(await screen.findByTestId('recover-sent')).toHaveTextContent("If an account exists for this email, we’ve sent recovery instructions.");
    expect(state.authApi.forgotPassword).toHaveBeenCalledWith({ login: 'Nina@Example.test', delivery: 'link' });
    expect(screen.getByText(/Can’t get into your email\?/)).toBeInTheDocument();
  });

  it('validates the email', async () => {
    const { user } = renderRoute(<RecoverAccessPage environment="production" />, { path: '/recover-access', initialEntry: '/recover-access' });
    await user.click(screen.getByRole('button', { name: /Send recovery link/ }));
    expect((await screen.findAllByText('Enter your work email.')).length).toBeGreaterThan(0);
    expect(state.authApi.forgotPassword).not.toHaveBeenCalled();
  });
});

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    resetState();
  });

  const renderReset = (entry = '/reset-password?token=rt_1') =>
    renderRoute(<ResetPasswordPage environment="production" />, { path: '/reset-password', initialEntry: entry });

  it('sets the new password and returns to sign-in with a confirmation', async () => {
    const { user, router } = renderReset();
    await user.type(screen.getByLabelText(/^New password/), 'a much longer passphrase');
    await user.type(screen.getByLabelText(/^Confirm new password/), 'a much longer passphrase');
    await user.click(screen.getByRole('button', { name: /Save new password/ }));
    await waitFor(() => expect(currentLocation(router)).toBe('/sign-in?reason=password_reset'));
    expect(state.authApi.resetPassword).toHaveBeenCalledWith({ token: 'rt_1', newPassword: 'a much longer passphrase' });
  });

  it('shows live policy hints and validates length and confirmation', async () => {
    const { user } = renderReset();
    await user.type(screen.getByLabelText(/^New password/), 'short');
    expect(screen.getByText('At least 12 characters').closest('[data-met]')).toHaveAttribute('data-met', 'false');
    await user.type(screen.getByLabelText(/^Confirm new password/), 'different');
    await user.click(screen.getByRole('button', { name: /Save new password/ }));
    expect((await screen.findAllByText('Use at least 12 characters.')).length).toBeGreaterThan(0);
    await user.clear(screen.getByLabelText(/^New password/));
    await user.type(screen.getByLabelText(/^New password/), 'a much longer passphrase');
    expect(screen.getByText('At least 12 characters').closest('[data-met]')).toHaveAttribute('data-met', 'true');
    await user.click(screen.getByRole('button', { name: /Save new password/ }));
    expect((await screen.findAllByText("Passwords don’t match.")).length).toBeGreaterThan(0);
    expect(state.authApi.resetPassword).not.toHaveBeenCalled();
  });

  it('shows the server password policy message on the field', async () => {
    state.authApi.resetPassword.mockRejectedValue(
      apiError(400, 'PASSWORD_POLICY', 'Choose a stronger password.', { fieldErrors: { newPassword: ['This password has appeared in a data breach. Choose another.'] } }),
    );
    const { user } = renderReset();
    await user.type(screen.getByLabelText(/^New password/), 'password12345');
    await user.type(screen.getByLabelText(/^Confirm new password/), 'password12345');
    await user.click(screen.getByRole('button', { name: /Save new password/ }));
    expect((await screen.findAllByText('This password has appeared in a data breach. Choose another.')).length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/^New password/)).toHaveAttribute('aria-invalid', 'true');
  });

  it('explains an expired link', async () => {
    state.authApi.resetPassword.mockRejectedValue(apiError(410, 'GONE'));
    const { user } = renderReset();
    await user.type(screen.getByLabelText(/^New password/), 'a much longer passphrase');
    await user.type(screen.getByLabelText(/^Confirm new password/), 'a much longer passphrase');
    await user.click(screen.getByRole('button', { name: /Save new password/ }));
    expect(await screen.findByText("This reset link can’t be used")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Send a new link' })).toHaveAttribute('href', '/recover-access');
  });

  it('treats a missing token as an unusable link', () => {
    renderReset('/reset-password');
    expect(screen.getByText("This reset link can’t be used")).toBeInTheDocument();
  });
});

describe('VerifyRecoveryEmailPage', () => {
  beforeEach(() => {
    resetState();
  });

  it('confirms the recovery address', async () => {
    renderRoute(<VerifyRecoveryEmailPage environment="production" />, { path: '/verify-email', initialEntry: '/verify-email?token=ve_1' });
    expect(await screen.findByText('Recovery address confirmed')).toBeInTheDocument();
    expect(state.authApi.verifyRecoveryEmail).toHaveBeenCalledWith({ token: 've_1' });
  });

  it('explains a used or expired link', async () => {
    state.authApi.verifyRecoveryEmail.mockRejectedValue(apiError(410, 'GONE'));
    renderRoute(<VerifyRecoveryEmailPage environment="production" />, { path: '/verify-email', initialEntry: '/verify-email?token=old' });
    expect(await screen.findByText("This link can’t be used")).toBeInTheDocument();
  });
});
