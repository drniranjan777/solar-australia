import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, currentLocation, makeMe, renderRoute, resetState, state } from '../test/harness';
import { StepUpProvider } from '../step-up/StepUpProvider';
import type { AccountSession, SecurityOverview } from '../types';
import { AccountSecurityPage, sessionTitle } from './AccountSecurityPage';

vi.mock('@solara/api-client/react', async () => (await import('../test/harness')).apiClientReactMock);

const security: SecurityOverview = {
  user: { fullName: 'Nina Patel', initials: 'NP', email: 'nina@example.test', primaryRoleName: 'Company Admin' },
  mfa: { method: 'totp', required: true, enrolledAt: '2026-11-02T01:00:00Z' },
  recoveryEmailMasked: 'n•••@example.test',
  passwordChangedAt: null,
};

function session(overrides: Partial<AccountSession>): AccountSession {
  return {
    id: 's1',
    surface: 'company',
    client: 'web',
    deviceLabel: 'Desktop',
    approxLocation: 'Melbourne',
    current: false,
    status: 'active',
    createdAt: '2026-12-15T22:41:00Z',
    lastSeenAt: '2026-12-17T03:32:00Z',
    expiresAt: '2026-12-31T00:00:00Z',
    ...overrides,
  };
}

const sessions: AccountSession[] = [
  session({ id: 'cur', current: true }),
  session({ id: 'ios', client: 'ios', deviceLabel: null, approxLocation: null, status: 'revoked', lastSeenAt: '2026-12-14T22:41:00Z' }),
  session({ id: 'other', approxLocation: 'Sydney', deviceLabel: 'Mobile web' }),
];

function renderSecurity() {
  return renderRoute(
    <StepUpProvider>
      <AccountSecurityPage />
    </StepUpProvider>,
    { path: '/settings/security', initialEntry: '/settings/security' },
  );
}

describe('AccountSecurityPage (C37)', () => {
  beforeEach(() => {
    resetState();
    state.auth.status = 'authenticated';
    state.auth.me = makeMe();
    state.authApi.getSecurity.mockResolvedValue(security);
    state.authApi.listSessions.mockResolvedValue(sessions);
  });

  it('titles sessions as in the design', () => {
    expect(sessionTitle(sessions[0]!)).toBe('Melbourne • Desktop');
    expect(sessionTitle(sessions[1]!)).toBe('iOS app');
    expect(sessionTitle(session({ client: 'android' }))).toBe('Android app');
  });

  it('shows the account, MFA method, masked recovery address and sessions', async () => {
    renderSecurity();
    expect(screen.getByRole('heading', { name: 'Account security' })).toBeInTheDocument();
    expect(screen.getByText('Review sign-in methods, active sessions and recovery options.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Nina Patel' })).toBeInTheDocument();
    expect(screen.getByText('Company Admin')).toBeInTheDocument();
    expect(screen.getByText('nina@example.test')).toBeInTheDocument();
    expect(screen.getByLabelText('Multi-factor verification')).toHaveValue('totp');
    expect(screen.getByRole('option', { name: 'Authenticator app' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'SMS code' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Recovery address')).toHaveTextContent('n•••@example.test');

    const list = await screen.findByRole('list', { name: 'Sessions' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Melbourne • Desktop');
    expect(rows[0]).toHaveTextContent('17 Dec • 14:32');
    expect(rows[0]).toHaveTextContent('Current');
    expect(within(rows[0]!).queryByRole('button', { name: /Revoke/ })).not.toBeInTheDocument();
    expect(rows[1]).toHaveTextContent('iOS app');
    expect(rows[1]).toHaveTextContent('Revoked');
    expect(rows[2]).toHaveTextContent('Sydney • Mobile web');
    expect(rows[2]).toHaveTextContent('Active');
  });

  it('confirms before revoking a session', async () => {
    const { user } = renderSecurity();
    await user.click(await screen.findByRole('button', { name: 'Revoke Sydney • Mobile web' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Sign out Sydney • Mobile web?');
    expect(dialog).toHaveTextContent('This signs the device out. Unsynced field evidence stays encrypted on the device until you sign in again.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(state.authApi.revokeSession).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Revoke Sydney • Mobile web' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /Revoke/ }));
    await waitFor(() => expect(state.authApi.revokeSession).toHaveBeenCalledWith('other'));
    expect(await screen.findByText('Sydney • Mobile web signed out.')).toBeInTheDocument();
    await waitFor(() => expect(state.authApi.listSessions).toHaveBeenCalledTimes(2));
  });

  it('keeps the dialog open with the error when revoking fails', async () => {
    state.authApi.revokeSession.mockRejectedValue(apiError(404, 'NOT_FOUND', "We couldn’t find that session."));
    const { user } = renderSecurity();
    await user.click(await screen.findByRole('button', { name: 'Revoke Sydney • Mobile web' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: /Revoke/ }));
    expect(await within(dialog).findByText("We couldn’t find that session.")).toBeInTheDocument();
  });

  it('signs out other sessions', async () => {
    state.authApi.revokeOtherSessions.mockResolvedValue({ revoked: 1 });
    const { user } = renderSecurity();
    await user.click(await screen.findByRole('button', { name: /Sign out other sessions/ }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /Sign out others/ }));
    expect(await screen.findByText('Signed out 1 other session.')).toBeInTheDocument();
  });

  it('sends a recovery link to the recovery address', async () => {
    const { user } = renderSecurity();
    await user.click(await screen.findByRole('button', { name: /Send recovery link/ }));
    expect(await screen.findByText('Recovery link sent to n•••@example.test')).toBeInTheDocument();
    expect(state.authApi.sendRecoveryLink).toHaveBeenCalled();
  });

  it('signs out and returns to sign-in', async () => {
    const { user, router } = renderSecurity();
    await user.click(await screen.findByRole('button', { name: /^Sign out$/ }));
    await waitFor(() => expect(currentLocation(router)).toBe('/sign-in?reason=signed_out'));
    expect(state.auth.signOut).toHaveBeenCalled();
  });

  it('changes the recovery address after a step-up and retries the request', async () => {
    state.authApi.updateRecoveryEmail.mockRejectedValueOnce(apiError(403, 'STEP_UP_REQUIRED')).mockResolvedValueOnce(undefined);
    const { user } = renderSecurity();
    await user.click(await screen.findByLabelText('Recovery address'));
    const dialog = await screen.findByRole('dialog', { name: 'Recovery address' });
    await user.type(within(dialog).getByLabelText(/Recovery email/), 'nina.backup@example.test');
    await user.click(within(dialog).getByRole('button', { name: /Send verification link/ }));

    const stepUp = await screen.findByRole('dialog', { name: "Confirm it’s you" });
    await user.type(within(stepUp).getByLabelText(/Authenticator code/), '654321');
    await user.click(within(stepUp).getByRole('button', { name: /Confirm/ }));

    await waitFor(() => expect(state.authApi.stepUp).toHaveBeenCalledWith({ otp: '654321' }));
    await waitFor(() => expect(state.authApi.updateRecoveryEmail).toHaveBeenCalledTimes(2));
    expect(state.authApi.updateRecoveryEmail).toHaveBeenLastCalledWith({ email: 'nina.backup@example.test' });
    expect(await screen.findByText(/We’ve sent a verification link to nina.backup@example.test/)).toBeInTheDocument();
  });

  it('switches the MFA method after verifying the new factor', async () => {
    state.authApi.getSecurity.mockResolvedValue({ ...security, mfa: { ...security.mfa, smsAvailable: true } });
    state.authApi.createMfaEnrolment.mockResolvedValue({ enrolmentId: 'enr_sms', method: 'sms', maskedMobile: '04•• ••• 678' });
    state.authApi.verifyMfaEnrolment
      .mockRejectedValueOnce(apiError(401, 'MFA_CODE_INVALID'))
      .mockResolvedValueOnce({ recoveryCodes: ['abcd-efgh', 'ijkl-mnop'] });
    const { user } = renderSecurity();
    await screen.findByRole('heading', { name: 'Nina Patel' });
    await user.selectOptions(screen.getByLabelText('Multi-factor verification'), 'sms');
    const dialog = await screen.findByRole('dialog', { name: 'Set up SMS code' });
    expect(await within(dialog).findByText('04•• ••• 678')).toBeInTheDocument();
    expect(state.authApi.createMfaEnrolment).toHaveBeenCalledWith({ method: 'sms' });
    await user.type(within(dialog).getByLabelText(/Code from your text message/), '111111');
    await user.click(within(dialog).getByRole('button', { name: /Verify and switch/ }));
    expect((await within(dialog).findAllByText("That code didn’t match. Try again.")).length).toBeGreaterThan(0);
    await user.clear(within(dialog).getByLabelText(/Code from your text message/));
    await user.type(within(dialog).getByLabelText(/Code from your text message/), '222222');
    await user.click(within(dialog).getByRole('button', { name: /Verify and switch/ }));
    expect(await within(dialog).findByText('abcd-efgh')).toBeInTheDocument();
    expect(state.authApi.verifyMfaEnrolment).toHaveBeenLastCalledWith('enr_sms', { code: '222222' });
  });

  it('shows a retryable error when sessions fail to load', async () => {
    state.authApi.listSessions.mockRejectedValueOnce(apiError(500, 'SERVER_ERROR', 'Something went wrong.', { requestId: 'req-7' }));
    const { user } = renderSecurity();
    expect(await screen.findByText("We couldn’t load your sessions.")).toBeInTheDocument();
    expect(screen.getByText('Reference req-7')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Melbourne • Desktop')).toBeInTheDocument();
  });
});
