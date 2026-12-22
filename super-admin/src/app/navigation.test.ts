import { Activity, Building2, LayoutDashboard, Receipt } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { activeNavTarget, buildVisibleNav, firstVisiblePath, holdsAny, permissionSet } from './navigation';
import type { NavEntry } from './types';

const entries: NavEntry[] = [
  { group: 'Operations', order: 140, label: 'Activity', icon: Activity, to: '/activity', permission: 'platform.audit.read' },
  { group: 'Overview', order: 20, label: 'Companies', icon: Building2, to: '/companies', permission: 'platform.companies.read' },
  { group: 'Configuration', order: 90, label: 'Transactions', icon: Receipt, to: '/transactions', permission: ['platform.payments.read', 'platform.payments.manage'] },
  { group: 'Overview', order: 10, label: 'Dashboard', icon: LayoutDashboard, to: '/dashboard', permission: 'platform.dashboard.read' },
];

describe('navigation', () => {
  it('orders groups Overview → Configuration → Operations and entries by order', () => {
    const groups = buildVisibleNav(entries, permissionSet([
      { code: 'platform.audit.read' },
      { code: 'platform.companies.read' },
      { code: 'platform.payments.read' },
      { code: 'platform.dashboard.read' },
    ]));
    expect(groups.map((group) => group.label)).toEqual(['Overview', 'Configuration', 'Operations']);
    expect(groups[0]!.entries.map((entry) => entry.label)).toEqual(['Dashboard', 'Companies']);
  });

  it('hides entries without a held permission and drops empty groups', () => {
    const groups = buildVisibleNav(entries, permissionSet([{ code: 'platform.companies.read' }, { code: 'platform.payments.manage' }]));
    expect(groups.map((group) => group.label)).toEqual(['Overview', 'Configuration']);
    expect(groups.flatMap((group) => group.entries.map((entry) => entry.to))).toEqual(['/companies', '/transactions']);
    expect(firstVisiblePath(groups)).toBe('/companies');
  });

  it('returns no redirect target when nothing is visible', () => {
    expect(firstVisiblePath(buildVisibleNav(entries, permissionSet([])))).toBeNull();
  });

  it('treats a missing or empty requirement as visible (any-of otherwise)', () => {
    const granted = permissionSet([{ code: 'a' }]);
    expect(holdsAny(granted, undefined)).toBe(true);
    expect(holdsAny(granted, [])).toBe(true);
    expect(holdsAny(granted, ['b', 'a'])).toBe(true);
    expect(holdsAny(granted, 'b')).toBe(false);
  });
});

describe('activeNavTarget', () => {
  const nav = [
    { group: 'Overview', order: 20, label: 'Companies', icon: Building2, to: '/companies', activePaths: ['/companies/'] },
    { group: 'Configuration', order: 80, label: 'Usage ledger', icon: Receipt, to: '/ledger', activePaths: ['/companies/:companyId/credits/adjust'] },
  ] satisfies NavEntry[];
  const groups = buildVisibleNav(nav, permissionSet([]));

  it('highlights the most specific entry, matching :param segments', () => {
    expect(activeNavTarget('/companies/abc/credits/adjust', groups)).toBe('/ledger');
    expect(activeNavTarget('/companies/abc', groups)).toBe('/companies');
    expect(activeNavTarget('/ledger/adjustments/1', groups)).toBe('/ledger');
    expect(activeNavTarget('/elsewhere', groups)).toBeNull();
  });
});
