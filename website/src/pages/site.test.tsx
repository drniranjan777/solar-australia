import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderSite } from '../test/server';

describe('home page', () => {
  it('sends a demo request after checking the form', async () => {
    const user = userEvent.setup();
    const { sent } = renderSite('/', { 'POST /website/enquiries': { status: 202 } });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Fix claim problems before the installer leaves site');
    const form = within(screen.getByRole('form', { name: 'See it on one of your own jobs' }));
    await user.click(form.getByRole('button', { name: 'Book a demo' }));
    expect(await form.findByText('Enter your name.')).toBeInTheDocument();
    expect(sent('/website/enquiries')).toEqual([]);
    await user.type(form.getByLabelText('Full name'), 'Sam Tester');
    await user.type(form.getByLabelText('Work email'), 'sam@example.test');
    await user.type(form.getByLabelText('Mobile'), '0491 570 006');
    await user.click(form.getByRole('button', { name: 'Book a demo' }));
    expect(await screen.findByRole('link', { name: 'demo@solarabridge.com' })).toHaveAttribute('href', 'mailto:demo@solarabridge.com');
    expect(screen.getByRole('status')).toHaveTextContent('We’ll call you or email from demo@solarabridge.com to pick a time.');
    expect(sent('/website/enquiries')).toEqual([{ kind: 'demo', fullName: 'Sam Tester', email: 'sam@example.test', phone: '0491 570 006' }]);
  });

  it('keeps the form when the request fails', async () => {
    const user = userEvent.setup();
    renderSite('/', { 'POST /website/enquiries': { status: 429, body: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please wait and try again.' } } });
    const form = within(screen.getByRole('form', { name: 'See it on one of your own jobs' }));
    await user.type(form.getByLabelText('Full name'), 'Sam Tester');
    await user.type(form.getByLabelText('Work email'), 'sam@example.test');
    await user.type(form.getByLabelText('Mobile'), '0491570006');
    await user.click(form.getByRole('button', { name: 'Book a demo' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Too many attempts');
    expect(form.getByLabelText('Full name')).toHaveValue('Sam Tester');
  });
});

describe('pricing', () => {
  it('invites to a demo while prices are not published', async () => {
    renderSite('/pricing');
    expect(await screen.findByText('Pricing that suits the jobs you do')).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).toBeNull();
  });
  it('shows the published plans', async () => {
    renderSite('/pricing', {}, { plans: [{ name: 'Growth', billingCycle: 'monthly', priceCents: 24900, userLimit: 10, includedUnits: 40, pvRateCents: 650, batteryRateCents: null }] });
    const plan = within((await screen.findByRole('heading', { name: 'Growth' })).closest('li')!);
    expect(plan.getByText('$249')).toBeInTheDocument();
    expect(plan.getByText('$6.50 for each extra solar job')).toBeInTheDocument();
    expect(plan.queryByText(/battery/)).toBeNull();
  });
});

describe('legal pages', () => {
  it('shows the published document', async () => {
    renderSite('/terms', { 'GET /website/legal/terms_of_use': { body: { kind: 'terms_of_use', title: 'Terms of use', body: '## Your account\n\nKeep it safe.', versionNo: 2, effectiveFrom: '2026-12-01T00:00:00Z' } } });
    expect(await screen.findByRole('heading', { name: 'Your account' })).toBeInTheDocument();
    expect(screen.getByText('In effect from 1 December 2026')).toBeInTheDocument();
  });
  it('says so when nothing is published', async () => {
    renderSite('/privacy', { 'GET /website/legal/privacy_notice': { status: 404, body: { code: 'NOT_FOUND', message: 'x' } } });
    expect(await screen.findByText(/haven’t published this document yet/)).toBeInTheDocument();
  });
});

it('answers unknown addresses', async () => {
  renderSite('/nope');
  expect(await screen.findByRole('heading', { name: 'We can’t find that page' })).toBeInTheDocument();
  await waitFor(() => expect(document.title).toBe('Page not found | SolaraBridge'));
});
