import { describe, expect, it } from 'vitest';
import { NAV_ITEMS } from './navItems';
import { activeNavEntry, buildVisibleNav, firstVisiblePath, holdsAny, permissionSet, prefixMatchScore } from './navigation';
import type { NavEntry } from './types';

const ALL_ENTRIES: NavEntry[] = Object.values(NAV_ITEMS);

const EVERY_CODE = new Set(
  ALL_ENTRIES.flatMap((entry) => (entry.permission === undefined ? [] : typeof entry.permission === 'string' ? [entry.permission] : entry.permission)),
);

describe('buildVisibleNav', () => {
  it('lists Workspace then Management in the company-admin-1 §0.1 order', () => {
    const groups = buildVisibleNav([...ALL_ENTRIES].reverse(), EVERY_CODE);
    expect(groups.map((group) => group.label)).toEqual(['Workspace', 'Management']);
    expect(groups[0]!.entries.map((entry) => entry.label)).toEqual([
      'Dashboard',
      'STC jobs',
      'Schedule',
      'Customers',
      'Review queue',
      'Evidence review',
      'Signatures',
      'Documents',
      'Audit issues',
      'Notifications',
    ]);
    expect(groups[1]!.entries.map((entry) => entry.label)).toEqual([
      'Team members',
      'Roles & access',
      'Equipment catalogue',
      'STC calculator',
      'Billing',
      'Reports',
      'Activity',
      'Settings',
    ]);
  });

  it('hides entries without a held permission and drops empty groups', () => {
    const groups = buildVisibleNav(ALL_ENTRIES, permissionSet([{ code: 'jobs.read' }, { code: 'evidence.return' }]));
    expect(groups.map((group) => group.label)).toEqual(['Workspace']);
    expect(groups[0]!.entries.map((entry) => entry.label)).toEqual([
      'STC jobs',
      'Review queue',
      'Evidence review',
      'Audit issues',
      'Notifications',
    ]);
  });

  it('keeps entries without a permission (Notifications) for every member', () => {
    const groups = buildVisibleNav(ALL_ENTRIES, new Set());
    expect(groups.flatMap((group) => group.entries.map((entry) => entry.label))).toEqual(['Notifications']);
  });

  it('sends / to the first visible entry', () => {
    expect(firstVisiblePath(buildVisibleNav(ALL_ENTRIES, EVERY_CODE))).toBe('/dashboard');
    expect(firstVisiblePath(buildVisibleNav(ALL_ENTRIES, new Set(['billing.read', 'schedule.read'])))).toBe('/schedule');
    expect(firstVisiblePath([])).toBeNull();
  });
});

describe('holdsAny', () => {
  it('treats arrays as any-of and a missing requirement as visible', () => {
    const granted = new Set(['reports.download']);
    expect(holdsAny(granted, ['operations.read', 'reports.download'])).toBe(true);
    expect(holdsAny(granted, 'operations.read')).toBe(false);
    expect(holdsAny(granted, undefined)).toBe(true);
    expect(holdsAny(granted, [])).toBe(true);
  });
});

describe('active-path rules', () => {
  const active = (pathname: string) => activeNavEntry(pathname, ALL_ENTRIES)?.label ?? null;

  it('highlights STC jobs on the list, filters, wizard and job workspace routes', () => {
    for (const path of ['/jobs', '/jobs/filters', '/jobs/new', '/jobs/0f8a/edit/site', '/jobs/0f8a', '/jobs/0f8a/photos/123']) {
      expect(active(path)).toBe('STC jobs');
    }
  });

  it('highlights Activity on the job-scoped activity log (C30)', () => {
    expect(active('/jobs/0f8a/activity')).toBe('Activity');
    expect(active('/activity')).toBe('Activity');
  });

  it('highlights Settings on the account security page and Notifications on support requests', () => {
    expect(active('/settings/security')).toBe('Settings');
    expect(active('/support/7d1c')).toBe('Notifications');
  });

  it('matches whole segments only', () => {
    expect(active('/customers/1')).toBe('Customers');
    expect(active('/catalogue/abc')).toBe('Equipment catalogue');
    expect(active('/jobsearch')).toBeNull();
    expect(active('/')).toBeNull();
  });

  it('scores prefixes by matched segments', () => {
    expect(prefixMatchScore('/jobs/1/activity', '/jobs')).toBe(1);
    expect(prefixMatchScore('/jobs/1/activity', '/jobs/:jobId/activity')).toBe(3);
    expect(prefixMatchScore('/jobs', '/jobs/:jobId/activity')).toBe(-1);
    expect(prefixMatchScore('/jobs/1/team', '/jobs/:jobId/activity')).toBe(-1);
  });
});
