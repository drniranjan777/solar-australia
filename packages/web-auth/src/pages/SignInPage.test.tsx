import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, currentLocation, makeMe, renderRoute, resetState, state } from '../test/harness';
import { browser } from '../lib/navigation';
import { SignInPage } from './SignInPage';

vi.mock('@solara/api-client/react', async () => (await import('../test/harness')).apiClientReactMock);

function renderSignIn(app: 'company-admin' | 'super-admin' = 'company-admin', initialEntry = '/sign-in', environment = 'production') {
  return renderRoute(<SignInPage app={app} environment={environment} />, { path: '/sign-in', initialEntry });
}

async function fillForm(user: ReturnType<typeof renderSignIn>['user'], values = { email: 'nina@example.test', password: 'correct horse battery' }) {
  if (values.email) await user.type(screen.getByLabelText(/Work email/), values.email);
  if (values.password) await user.type(screen.getByLabelText(/^Password/), values.password);
}

describe('SignInPage (S01)', () => {
  beforeEach(() => {
    resetState();
  });

  it('renders the S01 copy and both workspace buttons', () => {
    renderSignIn();
    expect(screen.getByText('Secure workspace')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByText('Choose an administrator workspace to continue.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open Company Admin/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open Super Admin/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Recover access' })).toHaveAttribute('href', '/recover-access');
    expect(screen.queryByTestId('environment-alert')).not.toBeInTheDocument();
  });

  it('shows the non-production environment alert', () => {
    renderSignIn('company-admin', '/sign-in', 'staging');
    const alert = screen.getByTestId('environment-alert');
    expect(alert).toHaveTextContent('Staging environment');
    expect(alert).toHaveTextContent('Use test accounts only.');
  });

  it('validates every field before calling the API', async () => {
    const { user } = renderSignIn();
    await user.click(screen.getByRole('button', { name: /Open Company Admin/ }));
    expect(await screen.findByText('Fix 2 fields before continuing')).toBeInTheDocument();
    expect(screen.getAllByText('Enter your work email.').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Enter your password.').length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/Work email/)).toHaveAttribute('aria-invalid', 'true');
    expect(state.auth.signIn).not.toHaveBeenCalled();
  });

  it('rejects an invalid email', async () => {
    const { user } = renderSignIn();
    await fillForm(user, { email: 'nina@', password: 'secret' });
    await user.click(screen.getByRole('button', { name: /Open Company Admin/ }));
    expect((await screen.findAllByText('Enter a valid email address.')).length).toBeGreaterThan(0);
    expect(state.auth.signIn).not.toHaveBeenCalled();
  });

  it('Enter submits the company workspace in company-admin', async () => {
    state.auth.signIn.mockResolvedValue({ kind: 'authenticated', me: makeMe() });
    const { user, router } = renderSignIn('company-admin', '/sign-in?next=%2Fjobs');
    await fillForm(user);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(state.auth.signIn).toHaveBeenCalledWith({ email: 'nina@example.test', password: 'correct horse battery', surface: 'company' }));
    await waitFor(() => expect(currentLocation(router)).toBe('/jobs'));
  });

  it('Enter submits the platform workspace in super-admin', async () => {
    state.auth.signIn.mockResolvedValue({ kind: 'authenticated', me: makeMe({ surface: 'platform', company: null }) });
    const { user, router } = renderSignIn('super-admin');
    await fillForm(user);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(state.auth.signIn).toHaveBeenCalledWith(expect.objectContaining({ surface: 'platform' })));
    await waitFor(() => expect(currentLocation(router)).toBe('/'));
  });

  it('the Super Admin button opens the platform workspace and hands off to the other portal', async () => {
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined);
    state.auth.signIn.mockResolvedValue({ kind: 'handoff', redirectUrl: 'http://localhost:5174/auth/handoff?code=abc' });
    const { user } = renderSignIn('company-admin');
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: /Open Super Admin/ }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('http://localhost:5174/auth/handoff?code=abc'));
    expect(state.auth.signIn).toHaveBeenCalledWith(expect.objectContaining({ surface: 'platform' }));
  });

  it('asks for email and password only', () => {
    renderSignIn();
    expect(screen.queryByLabelText(/Authenticator code/)).not.toBeInTheDocument();
  });

  it('asks for a code on a second step when the server uses one', async () => {
    state.auth.signIn.mockResolvedValue({ kind: 'mfa_required', challengeToken: 'ct_1' });
    state.auth.verifyMfa.mockRejectedValueOnce(apiError(401, 'MFA_CODE_INVALID')).mockResolvedValueOnce({ kind: 'authenticated', me: makeMe() });
    const { user, router } = renderSignIn();
    await fillForm(user);
    await user.keyboard('{Enter}');
    await user.type(await screen.findByLabelText(/Authenticator code/), '111111');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findAllByText('That code didn’t match. Try again.')).length).toBeGreaterThan(0);
    await user.clear(screen.getByLabelText(/Authenticator code/));
    await user.type(screen.getByLabelText(/Authenticator code/), '184062');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(state.auth.verifyMfa).toHaveBeenLastCalledWith({ challengeToken: 'ct_1', code: '184062' }));
    await waitFor(() => expect(currentLocation(router)).toBe('/'));
  });

  it('ignores an external next parameter', async () => {
    state.auth.signIn.mockResolvedValue({ kind: 'authenticated', me: makeMe() });
    const { user, router } = renderSignIn('company-admin', '/sign-in?next=%2F%2Fevil.example');
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: /Open Company Admin/ }));
    await waitFor(() => expect(currentLocation(router)).toBe('/'));
  });

  it('shows "Signing in…" on the clicked button and disables the other one', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    state.auth.signIn.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user } = renderSignIn();
    await fillForm(user);
    await user.click(screen.getByRole('button', { name: /Open Company Admin/ }));
    expect(await screen.findByRole('button', { name: /Signing in…/ })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: /Open Super Admin/ })).toBeDisabled();
    resolve({ kind: 'authenticated', me: makeMe() });
  });

  const errorCases: Array<[string, number, string, string, 'company-admin' | 'super-admin']> = [
    ['INVALID_CREDENTIALS', 401, 'Sign-in failed', 'The email or password is incorrect.', 'company-admin'],
    ['ACCOUNT_LOCKED', 423, 'Account temporarily locked', 'Too many attempts. Try again in 15 minutes or recover access.', 'company-admin'],
    ['WORKSPACE_DENIED', 403, 'No access to this workspace', "Your account can’t open Company Admin.", 'company-admin'],
    ['WORKSPACE_DENIED', 403, 'No access to this workspace', "Your account can’t open Super Admin.", 'super-admin'],
    ['USER_SUSPENDED', 403, 'Access suspended', 'Contact your administrator.', 'company-admin'],
    ['ACCOUNT_DEACTIVATED', 403, 'Access suspended', 'Contact your administrator.', 'company-admin'],
    ['COMPANY_ARCHIVED', 403, 'Access suspended', "Your company’s access is suspended. Contact Solara support.", 'company-admin'],
    ['MFA_ENROLMENT_REQUIRED', 409, 'Finish setting up your account', 'Use the link in your invitation email to finish setting up your account.', 'company-admin'],
    ['INVITATION_PENDING', 403, 'Finish setting up your account', 'Use the link in your invitation email', 'company-admin'],
    ['NO_WEB_ACCESS', 403, 'No access to this workspace', 'mobile app only', 'company-admin'],
    ['RATE_LIMITED', 429, 'Too many attempts', 'Wait a minute and try again.', 'company-admin'],
    ['SERVICE_UNAVAILABLE', 503, "We couldn’t sign you in", 'Solara is unavailable.', 'company-admin'],
  ];

  it.each(errorCases)('maps %s (%i) to the S01 alert', async (code, status, title, text, app) => {
    state.auth.signIn.mockRejectedValue(apiError(status, code, 'Solara is unavailable.', { requestId: 'req-42' }));
    const { user } = renderSignIn(app);
    await fillForm(user);
    await user.keyboard('{Enter}');
    const banner = await screen.findByTestId('sign-in-banner');
    expect(banner).toHaveTextContent(title);
    expect(banner).toHaveTextContent(text);
    if (status === 503) expect(banner).toHaveTextContent('Reference req-42');
  });

  it('keeps the email but clears the password after a failed sign-in', async () => {
    state.auth.signIn.mockRejectedValue(apiError(401, 'INVALID_CREDENTIALS'));
    const { user } = renderSignIn();
    await fillForm(user);
    await user.keyboard('{Enter}');
    await screen.findByText('Sign-in failed');
    expect(screen.getByLabelText(/Work email/)).toHaveValue('nina@example.test');
    expect(screen.getByLabelText(/^Password/)).toHaveValue('');
    expect(screen.getByLabelText(/^Password/)).toHaveFocus();
  });

  it('moves focus to Password after a slow failed sign-in, once the fields are enabled again', async () => {
    state.auth.signIn.mockImplementation(
      () => new Promise((_, reject) => setTimeout(() => reject(apiError(401, 'INVALID_CREDENTIALS')), 50)),
    );
    const { user } = renderSignIn();
    await fillForm(user);
    await user.keyboard('{Enter}');
    await screen.findByText('Sign-in failed');
    await waitFor(() => expect(screen.getByLabelText(/^Password/)).toHaveFocus());
    expect(screen.getByLabelText(/^Password/)).toBeEnabled();
  });

  it('shows server field errors next to the fields', async () => {
    state.auth.signIn.mockRejectedValue(apiError(400, 'VALIDATION_FAILED', 'Check the details.', { fieldErrors: { login: ['Enter a valid email address.'] } }));
    const { user } = renderSignIn();
    await fillForm(user);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByLabelText(/Work email/)).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getAllByText('Enter a valid email address.').length).toBeGreaterThan(0);
  });

  it('shows the session-ended banner for ?reason=expired', () => {
    renderSignIn('company-admin', '/sign-in?reason=expired');
    expect(screen.getByTestId('sign-in-banner')).toHaveTextContent('Your session ended. Sign in again.');
  });

  it('redirects when already signed in to this workspace', async () => {
    state.auth.status = 'authenticated';
    state.auth.me = makeMe();
    const { router } = renderSignIn('company-admin', '/sign-in?next=%2Fteam');
    await waitFor(() => expect(currentLocation(router)).toBe('/team'));
  });

  describe('select company', () => {
    const companies = [
      { companyId: 'c1', code: 'AU-042', tradingName: 'Bayline Solar', status: 'active', roleNames: ['Company Admin'] },
      { companyId: 'c2', code: 'AU-077', tradingName: 'Coastline Energy', status: 'suspended', roleNames: ['Reviewer'] },
    ];

    it('asks which company to open and signs in to the chosen one', async () => {
      state.auth.signIn.mockResolvedValue({ kind: 'select_company', selectionToken: 'st_1', companies });
      state.auth.selectCompany.mockResolvedValue({ kind: 'authenticated', me: makeMe() });
      const { user, router } = renderSignIn();
      await fillForm(user);
      await user.keyboard('{Enter}');
      const dialog = await screen.findByRole('dialog', { name: 'Choose a company' });
      expect(within(dialog).getByText('Company Admin • AU-042')).toBeInTheDocument();
      expect(within(dialog).getByText('Suspended')).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: /Coastline Energy/ }));
      await waitFor(() => expect(state.auth.selectCompany).toHaveBeenCalledWith('st_1', 'c2'));
      await waitFor(() => expect(currentLocation(router)).toBe('/'));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('closes the dialog and asks to sign in again when the selection expired', async () => {
      state.auth.signIn.mockResolvedValue({ kind: 'select_company', selectionToken: 'st_1', companies });
      state.auth.selectCompany.mockRejectedValue(apiError(401, 'SELECTION_EXPIRED'));
      const { user } = renderSignIn();
      await fillForm(user);
      await user.keyboard('{Enter}');
      const dialog = await screen.findByRole('dialog', { name: 'Choose a company' });
      await user.click(within(dialog).getByRole('button', { name: /Bayline Solar/ }));
      expect(await screen.findByText('Your sign-in timed out')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('keeps the dialog open with the error for other failures', async () => {
      state.auth.signIn.mockResolvedValue({ kind: 'select_company', selectionToken: 'st_1', companies });
      state.auth.selectCompany.mockRejectedValue(apiError(403, 'COMPANY_ARCHIVED', "This company’s access has ended."));
      const { user } = renderSignIn();
      await fillForm(user);
      await user.keyboard('{Enter}');
      const dialog = await screen.findByRole('dialog', { name: 'Choose a company' });
      await user.click(within(dialog).getByRole('button', { name: /Bayline Solar/ }));
      expect(await within(dialog).findByText("This company’s access has ended.")).toBeInTheDocument();
    });
  });
});
