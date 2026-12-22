import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, currentLocation, makeMe, renderRoute, resetState, state } from '../test/harness';
import type { InvitationSummary } from '../types';
import { AcceptInvitationPage, invitedAs } from './AcceptInvitationPage';

vi.mock('@solara/api-client/react', async () => (await import('../test/harness')).apiClientReactMock);

function invitation(overrides: Partial<InvitationSummary> = {}): InvitationSummary {
  return {
    kind: 'company',
    firstName: 'Leo',
    lastName: 'Chen',
    companyName: 'Bayline Solar',
    roleNames: ['Installer'],
    invitedByName: 'Nina Patel',
    expiresAt: '2026-12-20T03:00:00Z',
    loginAccess: 'web_and_mobile',
    codeChannel: 'email',
    requiresMfa: false, webMfaEnabled: true,
    existingAccount: false,
    ...overrides,
  };
}

const renderInvitation = (token = 'inv_tok') =>
  renderRoute(<AcceptInvitationPage environment="production" />, { path: '/invitations/:token', initialEntry: `/invitations/${token}` });

const PASSWORD = 'sunny rooftop panels 42';

describe('AcceptInvitationPage', () => {
  beforeEach(() => {
    resetState();
  });

  it('builds the M32 subhead', () => {
    expect(invitedAs(['Installer'])).toBe('an installer');
    expect(invitedAs(['Designer', 'Electrician'])).toBe('a designer and electrician');
    expect(invitedAs(['Reviewer', 'Designer', 'Installer'])).toBe('a reviewer, designer and installer');
  });

  it('shows the invitation summary', async () => {
    state.authApi.getInvitation.mockResolvedValue(invitation());
    renderInvitation();
    expect(await screen.findByText('Bayline Solar has invited you as an installer.')).toBeInTheDocument();
    const panel = screen.getByRole('region', { name: 'Your account' });
    expect(within(panel).getByText('Leo Chen')).toBeInTheDocument();
    expect(within(panel).getByText('Mobile app and web')).toBeInTheDocument();
    expect(within(panel).getByText('Nina Patel')).toBeInTheDocument();
    expect(within(panel).getByText(/20 December 2026/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Code from your email/)).toBeInTheDocument();
    expect(screen.getByLabelText(/First name/)).toHaveValue('Leo');
    expect(state.authApi.getInvitation).toHaveBeenCalledWith('inv_tok');
  });

  it('validates the code and the password rules', async () => {
    state.authApi.getInvitation.mockResolvedValue(invitation());
    const { user } = renderInvitation();
    await screen.findByLabelText(/Code from your email/);
    await user.type(screen.getByLabelText(/^Set a password/), 'short');
    await user.type(screen.getByLabelText(/^Confirm password/), 'short');
    await user.click(screen.getByRole('button', { name: /Activate account/ }));
    expect((await screen.findAllByText('Enter the 6-digit code from your invitation.')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Use at least 12 characters.').length).toBeGreaterThan(0);
    expect(state.auth.acceptInvitation).not.toHaveBeenCalled();
  });

  it('activates an account without MFA and opens the workspace', async () => {
    state.authApi.getInvitation.mockResolvedValue(invitation());
    state.auth.acceptInvitation.mockResolvedValue({ kind: 'authenticated', me: makeMe() });
    const { user, router } = renderInvitation();
    await user.type(await screen.findByLabelText(/Code from your email/), '472 039');
    await user.type(screen.getByLabelText(/^Set a password/), PASSWORD);
    await user.type(screen.getByLabelText(/^Confirm password/), PASSWORD);
    await user.click(screen.getByRole('button', { name: /Activate account/ }));
    await waitFor(() =>
      expect(state.auth.acceptInvitation).toHaveBeenCalledWith({
        token: 'inv_tok',
        code: '472039',
        mode: 'activate',
        password: PASSWORD,
        firstName: 'Leo',
        lastName: 'Chen',
        surface: 'company',
      }),
    );
    await waitFor(() => expect(currentLocation(router)).toBe('/'));
  });

  it('shows the remaining attempts for a wrong invitation code', async () => {
    state.authApi.getInvitation.mockResolvedValue(invitation());
    state.auth.acceptInvitation.mockRejectedValue(apiError(422, 'INVALID_CODE', 'That code is incorrect.', { details: { attemptsLeft: 3 } }));
    const { user } = renderInvitation();
    await user.type(await screen.findByLabelText(/Code from your email/), '111111');
    await user.type(screen.getByLabelText(/^Set a password/), PASSWORD);
    await user.type(screen.getByLabelText(/^Confirm password/), PASSWORD);
    await user.click(screen.getByRole('button', { name: /Activate account/ }));
    expect((await screen.findAllByText('That code is incorrect. 3 attempts left.')).length).toBeGreaterThan(0);
  });

  describe('with MFA enrolment', () => {
    beforeEach(() => {
      state.authApi.getInvitation.mockResolvedValue(invitation({ kind: 'platform', companyName: null, roleNames: ['Platform administrator'], loginAccess: 'web', requiresMfa: true }));
      state.authApi.createInvitationMfa.mockResolvedValue({ enrolmentId: 'enr_1', secret: 'JBSWY3DPEHPK3PXP', otpauthUri: 'otpauth://totp/Solara:leo?secret=JBSWY3DPEHPK3PXP&issuer=Solara' });
    });

    async function completeDetails(user: ReturnType<typeof renderInvitation>['user']) {
      await user.type(await screen.findByLabelText(/Code from your email/), '472039');
      await user.type(screen.getByLabelText(/^Set a password/), PASSWORD);
      await user.type(screen.getByLabelText(/^Confirm password/), PASSWORD);
      await user.click(screen.getByRole('button', { name: /Continue/ }));
    }

    it('enrols an authenticator with a QR code and manual key, then activates', async () => {
      state.auth.acceptInvitation.mockResolvedValue({ kind: 'authenticated', me: makeMe({ surface: 'platform', company: null }) });
      const { user, router } = renderInvitation();
      expect(await screen.findByText("You’ve been invited to Solara Super Admin as a platform administrator.")).toBeInTheDocument();
      expect(screen.getByRole('navigation', { name: 'Activation steps' })).toBeInTheDocument();
      await completeDetails(user);
      expect(await screen.findByTestId('mfa-qr')).toHaveAttribute('src', expect.stringContaining('data:image/svg+xml'));
      expect(screen.getByTestId('mfa-secret')).toHaveTextContent('JBSW Y3DP EHPK 3PXP');
      expect(state.authApi.createInvitationMfa).toHaveBeenCalledWith('inv_tok');
      expect(state.auth.acceptInvitation).not.toHaveBeenCalled();
      await user.type(screen.getByLabelText(/Verification code/), '123456');
      await user.click(screen.getByRole('button', { name: /Activate account/ }));
      await waitFor(() =>
        expect(state.auth.acceptInvitation).toHaveBeenCalledWith(
          expect.objectContaining({ token: 'inv_tok', code: '472039', mode: 'activate', surface: 'platform', mfa: { enrolmentId: 'enr_1', code: '123456' } }),
        ),
      );
      await waitFor(() => expect(currentLocation(router)).toBe('/'));
    });

    it('asks for the code again when the authenticator code is wrong', async () => {
      state.auth.acceptInvitation.mockRejectedValueOnce(apiError(401, 'MFA_CODE_INVALID'));
      const { user } = renderInvitation();
      await completeDetails(user);
      await user.type(await screen.findByLabelText(/Verification code/), '000000');
      await user.click(screen.getByRole('button', { name: /Activate account/ }));
      expect((await screen.findAllByText("That code didn’t match. Try again.")).length).toBeGreaterThan(0);
      expect(screen.getByLabelText(/Verification code/)).toBeInTheDocument();
    });

    it('starts a new enrolment when the pending one expired', async () => {
      state.authApi.createInvitationMfa
        .mockResolvedValueOnce({ enrolmentId: 'enr_1', secret: 'JBSWY3DPEHPK3PXP', otpauthUri: 'otpauth://totp/Solara:leo?secret=JBSWY3DPEHPK3PXP' })
        .mockResolvedValueOnce({ enrolmentId: 'enr_2', secret: 'KRSXG5CTMVRXEZLU', otpauthUri: 'otpauth://totp/Solara:leo?secret=KRSXG5CTMVRXEZLU' });
      state.auth.acceptInvitation.mockRejectedValueOnce(apiError(410, 'MFA_ENROLMENT_EXPIRED')).mockResolvedValueOnce({ kind: 'authenticated', me: makeMe() });
      const { user } = renderInvitation();
      await completeDetails(user);
      await user.type(await screen.findByLabelText(/Verification code/), '123456');
      await user.click(screen.getByRole('button', { name: /Activate account/ }));
      expect(await screen.findByText(/Multi-factor setup timed out/)).toBeInTheDocument();
      expect(await screen.findByText('KRSX G5CT MVRX EZLU')).toBeInTheDocument();
      await user.type(screen.getByLabelText(/Verification code/), '654321');
      await user.click(screen.getByRole('button', { name: /Activate account/ }));
      await waitFor(() => expect(state.auth.acceptInvitation).toHaveBeenLastCalledWith(expect.objectContaining({ mfa: { enrolmentId: 'enr_2', code: '654321' } })));
    });

    it('returns to the details step when the invitation code is wrong', async () => {
      state.auth.acceptInvitation.mockRejectedValueOnce(apiError(422, 'INVALID_CODE', 'Wrong code.', { details: { attemptsLeft: 1 } }));
      const { user } = renderInvitation();
      await completeDetails(user);
      await user.type(await screen.findByLabelText(/Verification code/), '123456');
      await user.click(screen.getByRole('button', { name: /Activate account/ }));
      expect((await screen.findAllByText('That code is incorrect. 1 attempt left.')).length).toBeGreaterThan(0);
      expect(screen.getByLabelText(/Code from your email/)).toBeInTheDocument();
      // Values typed earlier are kept.
      expect(screen.getByLabelText(/^Set a password/)).toHaveValue(PASSWORD);
    });
  });

  it('accepts with the current password for an existing account', async () => {
    state.authApi.getInvitation.mockResolvedValue(invitation({ existingAccount: true }));
    state.auth.acceptInvitation.mockResolvedValue({ kind: 'authenticated', me: makeMe() });
    const { user } = renderInvitation();
    expect(await screen.findByRole('heading', { name: 'Accept your invitation' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Set a password/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/First name/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Code from your email/), '472039');
    await user.type(screen.getByLabelText(/Your Solara password/), 'my existing password');
    await user.click(screen.getByRole('button', { name: /Accept invitation/ }));
    await waitFor(() =>
      expect(state.auth.acceptInvitation).toHaveBeenCalledWith({ token: 'inv_tok', code: '472039', mode: 'accept', password: 'my existing password', surface: 'company' }),
    );
  });

  it('confirms an existing factor with the authenticator code', async () => {
    state.authApi.getInvitation.mockResolvedValue(invitation({ existingAccount: true }));
    state.auth.acceptInvitation.mockRejectedValueOnce(apiError(401, 'MFA_CODE_INVALID')).mockResolvedValueOnce({ kind: 'authenticated', me: makeMe() });
    const { user, router } = renderInvitation();
    await user.type(await screen.findByLabelText(/Code from your email/), '472039');
    await user.type(screen.getByLabelText(/Your Solara password/), 'my existing password');
    await user.type(screen.getByLabelText(/^Authenticator code/), '123 456');
    await user.click(screen.getByRole('button', { name: /Accept invitation/ }));
    expect((await screen.findAllByText("That code didn’t match. Try again.")).length).toBeGreaterThan(0);
    expect(state.auth.acceptInvitation).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'accept', mfa: { code: '123456' } }));
    await user.clear(screen.getByLabelText(/^Authenticator code/));
    await user.type(screen.getByLabelText(/^Authenticator code/), '654321');
    await user.click(screen.getByRole('button', { name: /Accept invitation/ }));
    await waitFor(() => expect(currentLocation(router)).toBe('/'));
  });

  it('reports a wrong current password for an existing account', async () => {
    state.authApi.getInvitation.mockResolvedValue(invitation({ existingAccount: true }));
    state.auth.acceptInvitation.mockRejectedValue(apiError(401, 'INVALID_CREDENTIALS'));
    const { user } = renderInvitation();
    await user.type(await screen.findByLabelText(/Code from your email/), '472039');
    await user.type(screen.getByLabelText(/Your Solara password/), 'wrong password');
    await user.click(screen.getByRole('button', { name: /Accept invitation/ }));
    expect((await screen.findAllByText('That password is incorrect.')).length).toBeGreaterThan(0);
  });

  it.each([
    [410, 'INVITATION_EXPIRED'],
    [410, 'INVITATION_REVOKED'],
    [423, 'INVITATION_LOCKED'],
  ])('shows "This invitation can\'t be used" for %i %s', async (status, code) => {
    state.authApi.getInvitation.mockRejectedValue(apiError(status, code));
    renderInvitation();
    expect(await screen.findByText("This invitation can’t be used")).toBeInTheDocument();
    expect(screen.getByText('Ask your administrator to send a new invitation.')).toBeInTheDocument();
  });

  it('names the company when the invitation expires during acceptance', async () => {
    state.authApi.getInvitation.mockResolvedValue(invitation());
    state.auth.acceptInvitation.mockRejectedValue(apiError(410, 'INVITATION_EXPIRED'));
    const { user } = renderInvitation();
    await user.type(await screen.findByLabelText(/Code from your email/), '472039');
    await user.type(screen.getByLabelText(/^Set a password/), PASSWORD);
    await user.type(screen.getByLabelText(/^Confirm password/), PASSWORD);
    await user.click(screen.getByRole('button', { name: /Activate account/ }));
    expect(await screen.findByText('Ask Bayline Solar to send a new invitation.')).toBeInTheDocument();
  });

  it('shows the already-active state', async () => {
    state.authApi.getInvitation.mockRejectedValue(apiError(409, 'ALREADY_ACTIVE'));
    renderInvitation();
    expect(await screen.findByText('Your account is already active')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Sign in/ })).toHaveAttribute('href', '/sign-in');
  });

  it('points app-only invitations to the mobile app', async () => {
    state.authApi.getInvitation.mockResolvedValue(invitation({ loginAccess: 'mobile' }));
    renderInvitation();
    expect(await screen.findByText('This invitation is for the mobile app')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Code from your email/)).not.toBeInTheDocument();
  });

  it('labels the code for SMS invitations', async () => {
    state.authApi.getInvitation.mockResolvedValue(invitation({ codeChannel: 'sms' }));
    renderInvitation();
    expect(await screen.findByLabelText(/Code from your text message/)).toBeInTheDocument();
  });
});

describe('AcceptInvitationPage terms of use (BRD p2-52)', () => {
  const SHA = 'b'.repeat(64);
  const withTerms = () =>
    invitation({
      terms: {
        required: true,
        documents: [
          {
            id: 't1',
            kind: 'terms_of_use',
            kindLabel: 'Terms of use',
            audience: 'all',
            title: 'Solara terms of use',
            versionNo: 1,
            body: 'Pilot terms.',
            bodySha256: SHA,
            effectiveFrom: '2026-12-01T00:00:00Z',
            publishedAt: '2026-12-01T00:00:00Z',
            accepted: false,
            acceptedAt: null,
          },
        ],
      },
    });

  beforeEach(() => {
    resetState();
  });

  it('requires ticking the terms before activating and sends the accepted version', async () => {
    state.authApi.getInvitation.mockResolvedValue(withTerms());
    state.auth.acceptInvitation.mockResolvedValue({ kind: 'authenticated', me: makeMe() });
    const { user } = renderInvitation();
    await user.type(await screen.findByLabelText(/Code from your email/), '472039');
    await user.type(screen.getByLabelText(/^Set a password/), PASSWORD);
    await user.type(screen.getByLabelText(/^Confirm password/), PASSWORD);
    expect(screen.getByRole('region', { name: 'Solara terms of use, full text' })).toHaveTextContent('Pilot terms.');
    await user.click(screen.getByRole('button', { name: /Activate account/ }));
    expect(await screen.findByText('Tick the box to accept the terms of use.')).toBeInTheDocument();
    expect(state.auth.acceptInvitation).not.toHaveBeenCalled();

    await user.click(screen.getByRole('checkbox', { name: 'I have read and accept the Terms of use (version 1)' }));
    await user.click(screen.getByRole('button', { name: /Activate account/ }));
    await waitFor(() => expect(state.auth.acceptInvitation).toHaveBeenCalledWith(expect.objectContaining({ acceptTerms: [{ documentId: 't1', bodySha256: SHA }] })));
  });

  it('reloads the invitation when the server says the terms changed', async () => {
    state.authApi.getInvitation.mockResolvedValue(withTerms());
    state.auth.acceptInvitation.mockRejectedValue(apiError(409, 'TERMS_CHANGED', 'These terms have been updated.'));
    const { user } = renderInvitation();
    await user.type(await screen.findByLabelText(/Code from your email/), '472039');
    await user.type(screen.getByLabelText(/^Set a password/), PASSWORD);
    await user.type(screen.getByLabelText(/^Confirm password/), PASSWORD);
    await user.click(screen.getByRole('checkbox', { name: /I have read and accept/ }));
    await user.click(screen.getByRole('button', { name: /Activate account/ }));
    expect(await screen.findByText('The terms were updated. Read the current version and accept it.')).toBeInTheDocument();
    expect(state.authApi.getInvitation).toHaveBeenCalledTimes(2);
  });
});
