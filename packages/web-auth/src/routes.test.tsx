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
});
