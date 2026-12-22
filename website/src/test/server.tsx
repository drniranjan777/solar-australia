import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { AccountApp } from '../account/AccountApp';
import { App } from '../app/App';
import type { WebsiteConfig } from '../app/api';

export interface Call {
  method: string;
  path: string;
  body: any;
}
type Reply = { status?: number; body?: unknown };
type Handler = Reply | ((call: Call) => Reply);

export const CONFIG: WebsiteConfig = {
  signupEnabled: true,
  abnLookup: true,
  supportEmail: 'help@example.test',
  companyAppUrl: 'https://app.example.test',
  websiteUrl: 'https://www.example.test',
  passwordMinLength: 12,
  passwordResetLinkMinutes: 30,
  signInLinkMinutes: 15,
  signupLinkHours: 24,
  plans: null,
};

/** Renders the company account pages the way Company Admin's host serves them. */
export const renderAccount = (path: string, handlers: Record<string, Handler> = {}, config: Partial<WebsiteConfig> = {}) => renderSite(path, handlers, config, AccountApp);

/** Renders the whole site at a path against canned API answers, keyed "METHOD /path". */
export function renderSite(path: string, handlers: Record<string, Handler> = {}, config: Partial<WebsiteConfig> = {}, Root: () => ReactNode = App) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const call: Call = { method: init.method ?? 'GET', path: url.replace(/^.*\/api\/v1/, ''), body: init.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    const handler = call.path === '/website/config' ? { body: { ...CONFIG, ...config } } : handlers[`${call.method} ${call.path}`];
    if (!handler) throw new Error(`Unexpected request ${call.method} ${call.path}`);
    const { status = 200, body } = typeof handler === 'function' ? handler(call) : handler;
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  });
  window.history.replaceState(null, '', path);
  render(
    <MemoryRouter initialEntries={[path]}>
      <Root />
    </MemoryRouter>,
  );
  return { calls, sent: (path: string) => calls.filter((c) => c.path === path).map((c) => c.body) };
}
