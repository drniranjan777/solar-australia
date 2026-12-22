import { navPathMatchScore } from '@solara/ui';
import type { FeatureModule, NavEntry, NavGroupName } from './types';
import { NAV_GROUPS } from './types';

export interface VisibleNavGroup {
  label: NavGroupName;
  entries: NavEntry[];
}

/** Set of the permission codes held by the signed-in user. */
export function permissionSet(permissions: readonly { code: string }[] | null | undefined): ReadonlySet<string> {
  return new Set((permissions ?? []).map((permission) => permission.code));
}

/** Any-of check used by nav entries and route handles; no requirement means visible. */
export function holdsAny(granted: ReadonlySet<string>, required: string | readonly string[] | undefined): boolean {
  if (required === undefined) return true;
  const codes = typeof required === 'string' ? [required] : required;
  if (codes.length === 0) return true;
  return codes.some((code) => granted.has(code));
}

/** Every nav entry declared by the registered features. */
export function collectNav(features: readonly FeatureModule[]): NavEntry[] {
  return features.flatMap((feature) => feature.nav ?? []);
}

/**
 * Sidebar groups for the user: entries without a held permission are removed, entries are sorted by
 * their §0.3 order, groups follow Overview → Configuration → Operations and empty groups disappear.
 */
export function buildVisibleNav(entries: readonly NavEntry[], granted: ReadonlySet<string>): VisibleNavGroup[] {
  const visible = entries.filter((entry) => holdsAny(granted, entry.permission));
  return NAV_GROUPS.map((label) => ({
    label,
    entries: visible
      .filter((entry) => entry.group === label)
      .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'en-AU')),
  })).filter((group) => group.entries.length > 0);
}

/** Target of the `/` redirect: the first visible nav entry, or null when the user sees none. */
export function firstVisiblePath(groups: readonly VisibleNavGroup[]): string | null {
  return groups[0]?.entries[0]?.to ?? null;
}

/**
 * The one nav entry to highlight for `pathname`: the entry whose `to` or `activePaths` pattern matches the
 * most segments (so S25 `/companies/:companyId/credits/adjust` highlights Usage ledger, not Companies).
 * Returns the entry's `to`, or null when nothing matches.
 */
export function activeNavTarget(pathname: string, groups: readonly VisibleNavGroup[]): string | null {
  let best: { to: string; score: number } | null = null;
  for (const entry of groups.flatMap((group) => group.entries)) {
    const target = entry.to.split('?')[0] ?? entry.to;
    const score = Math.max(...[target, ...(entry.activePaths ?? [])].map((pattern) => navPathMatchScore(pathname, pattern)));
    if (score >= 0 && (best === null || score > best.score)) best = { to: entry.to, score };
  }
  return best?.to ?? null;
}
