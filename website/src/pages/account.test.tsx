import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderAccount, renderSite } from '../test/server';

const goTo = vi.hoisted(() => vi.fn());
vi.mock('../lib/navigate', () => ({ goTo }));

const HANDOFF = { body: { status: 'handoff', redirectUrl: 'https://app.example.test/auth/handoff?code=abc' } };
const PASSWORD = 'rooftop-quokka-7';

beforeEach(() => goTo.mockClear());

describe('sign in', () => {
  it('hands over to Company Admin', async () => {
    const user = userEvent.setup();
    const { sent } = renderAccount('/sign-in', { 'POST /auth/login': HANDOFF });
    await user.type(await screen.findByLabelText('Work email'), 'priya@example.test');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByLabelText('Keep me signed in on this device'));
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(goTo).toHaveBeenCalledWith(HANDOFF.body.redirectUrl));
    expect(sent('/auth/login')).toEqual([{ login: 'priya@example.test', password: PASSWORD, surface: 'company', clientApp: 'website', rememberMe: false }]);
  });

  it('shows a refusal and clears the password', async () => {
    const user = userEvent.setup();
    renderAccount('/sign-in', { 'POST /auth/login': { status: 401, body: { code: 'INVALID_CREDENTIALS', message: 'Those details don’t match our records.' } } });
    await user.type(await screen.findByLabelText('Work email'), 'priya@example.test');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('don’t match our records');
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(goTo).not.toHaveBeenCalled();
  });

  it('asks which company, then for a code', async () => {
    const user = userEvent.setup();
    const { sent } = renderAccount('/sign-in', {
      'POST /auth/login': { body: { status: 'select_company', selectionToken: 's1', companies: [{ companyId: 'c1', code: 'A', tradingName: 'Bayline Solar', status: 'active', roleNames: [] }] } },
      'POST /auth/select-company': { body: { status: 'mfa_required', challengeToken: 'm1', method: 'totp' } },
      'POST /auth/mfa/verify': HANDOFF,
    });
    await user.type(await screen.findByLabelText('Work email'), 'priya@example.test');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await user.click(await screen.findByRole('button', { name: 'Bayline Solar' }));
    await user.type(await screen.findByLabelText('Code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(goTo).toHaveBeenCalled());
    expect(sent('/auth/select-company')).toEqual([{ selectionToken: 's1', companyId: 'c1' }]);
    expect(sent('/auth/mfa/verify')).toEqual([{ challengeToken: 'm1', code: '123456' }]);
  });

  it('emails a sign-in link without needing the password', async () => {
    const user = userEvent.setup();
    const { sent } = renderAccount('/sign-in', { 'POST /auth/sign-in-link': { status: 202 } });
    await user.click(await screen.findByRole('button', { name: 'Email me a sign-in link' }));
    expect(await screen.findByText('Enter your work email.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Work email'), 'priya@example.test');
    await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    expect(await screen.findByText('The link works for 15 minutes')).toBeInTheDocument();
    expect(sent('/auth/sign-in-link')).toEqual([{ email: 'priya@example.test', rememberMe: true }]);
  });

  it('spends an emailed link only on a click', async () => {
    const user = userEvent.setup();
    const { sent } = renderAccount('/login/link?token=sl_1', { 'POST /auth/sign-in-link/exchange': HANDOFF });
    const button = await screen.findByRole('button', { name: 'Sign in' });
    expect(sent('/auth/sign-in-link/exchange')).toEqual([]);
    expect(window.location.search).toBe('');
    await user.click(button);
    await waitFor(() => expect(goTo).toHaveBeenCalled());
    expect(sent('/auth/sign-in-link/exchange')).toEqual([{ token: 'sl_1' }]);
  });
});

describe('company accounts on the Company Admin host', () => {
  it('returns to the page asked for before signing in', async () => {
    const user = userEvent.setup();
    renderAccount('/sign-in?next=%2Fjobs%3Fpage%3D2&reason=expired', { 'POST /auth/login': HANDOFF });
    expect(await screen.findByText('Your session ended. Sign in again.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Work email'), 'priya@example.test');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(goTo).toHaveBeenCalledWith(`${HANDOFF.body.redirectUrl}&next=%2Fjobs%3Fpage%3D2`));
  });

  it('sends the logo on the sign-up page to the website', async () => {
    renderAccount('/sign-up');
    await waitFor(() => expect(screen.getByRole('link', { name: 'SolaraBridge home' })).toHaveAttribute('href', 'https://www.example.test/'));
  });

  it('links to sign-up here and to the website for its pages', async () => {
    renderAccount('/login');
    expect(await screen.findByRole('link', { name: 'Create a company account' })).toHaveAttribute('href', '/sign-up');
    await waitFor(() => expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', 'https://www.example.test/privacy'));
    expect(screen.getByRole('link', { name: 'SolaraBridge home' })).toHaveAttribute('href', 'https://www.example.test/');
  });

  it.each(['/login', '/sign-up', '/reset-password?token=pr_1', '/login/link?token=sl_1', '/sign-up/confirm?token=su_1'])('the website forwards %s', async (path) => {
    renderSite(path);
    await waitFor(() => expect(goTo).toHaveBeenCalledWith(`https://app.example.test${path}`));
  });

  it('the website’s Sign in opens Company Admin', async () => {
    renderSite('/help');
    await waitFor(() => expect(screen.getAllByRole('link', { name: 'Sign in' }).map((a) => a.getAttribute('href'))).toEqual(['https://app.example.test', 'https://app.example.test']));
  });
});

describe('password reset', () => {
  it('sends the link and can send it again', async () => {
    const user = userEvent.setup();
    const { sent } = renderAccount('/forgot-password', { 'POST /auth/password/forgot': { status: 202 } });
    await user.type(await screen.findByLabelText('Work email'), 'priya@example.test');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(screen.getByText('The link works for 30 minutes')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send the link again' }));
    expect(await screen.findByText(/sent the link again/)).toBeInTheDocument();
    expect(sent('/auth/password/forgot')).toEqual(Array(2).fill({ login: 'priya@example.test', delivery: 'link', clientApp: 'website' }));
  });

  it('saves the new password and signs in', async () => {
    const user = userEvent.setup();
    const { sent } = renderAccount('/reset-password?token=pr_1', {
      'POST /auth/password/reset/check': { body: { email: 'priya@example.test' } },
      'POST /auth/password/reset': { status: 204 },
      'POST /auth/login': HANDOFF,
    });
    expect(await screen.findByText('For priya@example.test')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save and sign in' });
    await user.type(screen.getByLabelText('New password'), 'short');
    await user.type(screen.getByLabelText('Confirm new password'), 'other');
    await user.click(save);
    expect(await screen.findByText('The passwords don’t match.')).toBeInTheDocument();
    expect(sent('/auth/password/reset')).toEqual([]);
    for (const label of ['New password', 'Confirm new password']) {
      await user.clear(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), PASSWORD);
    }
    await user.click(save);
    await waitFor(() => expect(goTo).toHaveBeenCalled());
    expect(sent('/auth/password/reset')).toEqual([{ token: 'pr_1', newPassword: PASSWORD }]);
  });

  it('offers a new link when the old one is spent', async () => {
    renderAccount('/reset-password?token=old', { 'POST /auth/password/reset/check': { status: 400, body: { code: 'RESET_INVALID', message: 'This reset link or code is not valid or has expired. Request a new one.' } } });
    expect(await screen.findByRole('link', { name: 'Send a new link' })).toHaveAttribute('href', '/forgot-password');
  });
});

describe('company sign-up', () => {
  const lookup = { body: { abn: '51824753556', status: 'active', legalName: 'Wattle Ridge Solar Pty Ltd', businessNames: ['Wattle Ridge Solar'], gstRegistered: true, state: 'NSW', postcode: '2750' } };

  async function fill(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Business address'), '18 Sample St, Penrith NSW 2750');
    await user.selectOptions(screen.getByLabelText('Business type'), 'retailer');
    await user.selectOptions(screen.getByLabelText('Jobs per month'), '20_50');
    await user.click(screen.getByLabelText('Solar PV'));
    await user.type(screen.getByLabelText('First name'), 'Priya');
    await user.type(screen.getByLabelText('Last name'), 'Nair');
    await user.type(screen.getByLabelText('Work email'), 'priya@example.test');
    await user.type(screen.getByLabelText('Mobile'), '0491 570 006');
    await user.selectOptions(screen.getByLabelText('Your role'), 'compliance_manager');
    await user.type(screen.getByLabelText('Create password'), PASSWORD);
    await user.type(screen.getByLabelText('Confirm password'), PASSWORD);
    await user.click(screen.getByLabelText(/authorised to create this account/));
    await user.click(screen.getByLabelText(/I agree to the/));
  }

  it('fills the names from the ABN, sends the form and keeps it for "Change"', { timeout: 20_000 }, async () => {
    const user = userEvent.setup({ delay: null });
    const { sent } = renderAccount('/sign-up', { 'GET /website/abn/51824753556': lookup, 'POST /website/signups': { status: 202, body: { email: 'priya@example.test', linkHours: 24 } } });
    await user.type(await screen.findByLabelText('ABN'), '51824753556');
    await user.click(screen.getByRole('button', { name: 'Find company' }));
    expect(await screen.findByText('Active ABN, registered for GST')).toBeInTheDocument();
    expect(screen.getByLabelText('Legal name')).toHaveValue('Wattle Ridge Solar Pty Ltd');
    expect(screen.getByLabelText('Legal name')).toHaveAttribute('readonly');
    await fill(user);
    expect(screen.getByLabelText('I’m authorised to create this account for Wattle Ridge Solar Pty Ltd.')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Create company account' }));
    expect(await screen.findByText('The link works for 24 hours')).toBeInTheDocument();
    expect(sent('/website/signups')).toEqual([
      {
        abn: '51824753556', legalName: 'Wattle Ridge Solar Pty Ltd', tradingName: 'Wattle Ridge Solar', businessAddress: '18 Sample St, Penrith NSW 2750', businessType: 'retailer', jobsPerMonth: '20_50',
        installs: ['solar_pv'], firstName: 'Priya', lastName: 'Nair', email: 'priya@example.test', mobile: '0491 570 006', role: 'compliance_manager', password: PASSWORD, authorised: true, acceptTerms: true,
      },
    ]);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByLabelText('First name')).toHaveValue('Priya');
  });

  it('clears the ABN error once the number is right', async () => {
    const user = userEvent.setup();
    renderAccount('/sign-up', {}, { abnLookup: false });
    await user.click(await screen.findByRole('button', { name: 'Create company account' }));
    expect(await screen.findByText('Check the ABN. It has 11 digits.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Find company' })).toBeNull();
    await user.type(screen.getByLabelText('ABN'), '51824753556');
    await waitFor(() => expect(screen.queryByText('Check the ABN. It has 11 digits.')).toBeNull());
  });

  it('lets people type the names when the register is down', async () => {
    const user = userEvent.setup();
    renderAccount('/sign-up', { 'GET /website/abn/51824753556': { body: { ...lookup.body, status: 'unavailable', legalName: null, businessNames: [], gstRegistered: null } } });
    await user.type(await screen.findByLabelText('ABN'), '51824753556');
    await user.click(screen.getByRole('button', { name: 'Find company' }));
    expect(await screen.findByText(/can’t reach the ABN register/)).toBeInTheDocument();
    expect(screen.getByLabelText('Legal name')).not.toHaveAttribute('readonly');
  });

  it('points to a demo while sign-up is closed', async () => {
    renderAccount('/sign-up', {}, { signupEnabled: false });
    expect(await screen.findByRole('link', { name: 'Book a demo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create company account' })).toBeNull();
  });

  it('turns on the account from the emailed link', async () => {
    const user = userEvent.setup();
    const { sent } = renderAccount('/sign-up/confirm?token=su_1', {
      'POST /website/signups/confirm': ({ body }) => (body.password === PASSWORD ? { status: 201, body: { email: 'priya@example.test', tradingName: 'Wattle Ridge Solar' } } : { status: 400, body: { code: 'VALIDATION_FAILED', message: 'Check the form.', fieldErrors: { password: ['That password isn’t right.'] } } }),
      'POST /auth/login': HANDOFF,
    });
    await user.type(await screen.findByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Turn on account' }));
    expect(await screen.findByText('That password isn’t right.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Turn on account' }));
    await waitFor(() => expect(goTo).toHaveBeenCalled());
    expect(sent('/website/signups/confirm').at(-1)).toEqual({ token: 'su_1', password: PASSWORD });
  });
});
