import { describe, expect, it } from 'vitest';
import { authRoutes } from './routes';

describe('authRoutes', () => {
  it('declares the public auth routes of the contract', () => {
    const routes = authRoutes({ app: 'company-admin' });
    expect(routes.map((route) => route.path)).toEqual(['/sign-in', '/recover-access', '/reset-password', '/invitations/:token', '/verify-email', '/auth/handoff']);
    for (const route of routes) {
      expect(route.element).toBeTruthy();
      expect((route.handle as { title: string }).title).toBeTruthy();
    }
  });

  it('leaves sign-in and password reset to a portal that has its own pages', () => {
    const own = <p>own</p>;
    const replaced = authRoutes({ app: 'company-admin', accountPage: own }).filter((route) => route.element === own);
    expect(replaced.map((route) => route.path)).toEqual(['/sign-in', '/recover-access', '/reset-password']);
  });
});
