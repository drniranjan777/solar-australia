import { describe, expect, it } from 'vitest';
import { isAccountPath } from 'website/account/paths';
import { OpenAccountPage } from './layout/OpenAccountPage';
import { createAppRoutes } from './routes';

describe('company account pages', () => {
  it('open for sign-in, sign-up and password reset, not for the portal', () => {
    for (const path of ['/sign-in', '/sign-up', '/sign-up/confirm', '/reset-password/', '/login/link']) expect(isAccountPath(path), path).toBe(true);
    for (const path of ['/', '/jobs', '/sign/abc', '/auth/handoff', '/invitations/abc']) expect(isAccountPath(path), path).toBe(false);
  });

  // Reloading a path that main.tsx would open in the portal again would never end.
  it('are reloaded only on paths that main.tsx opens as account pages', () => {
    const reloading = createAppRoutes([])[0]!.children!.filter((route) => (route.element as { type?: unknown } | undefined)?.type === OpenAccountPage);
    expect(reloading.length).toBe(3);
    for (const route of reloading) expect(isAccountPath(route.path!), route.path).toBe(true);
  });
});
