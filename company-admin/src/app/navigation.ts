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
 * Sidebar groups for the user: entries without a held permission are hidden (not disabled), entries
 * follow the §0.1 order, groups follow Workspace → Management and empty groups disappear.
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

/** Target of the `/` redirect: the first visible nav entry (the dashboard), or null when none is visible. */
export function firstVisiblePath(groups: readonly VisibleNavGroup[]): string | null {
  return groups[0]?.entries[0]?.to ?? null;
}

function segmentsOf(path: string): string[] {
  return (path.split(/[?#]/)[0] ?? '').split('/').filter(Boolean);
}

/**
 * How specifically `pattern` matches `pathname` as a prefix: the number of matched segments, or -1.
 * Literal segments must be equal; `:param` segments match any single segment; `*` matches the rest.
 */
export function prefixMatchScore(pathname: string, pattern: string): number {
  const path = segmentsOf(pathname);
  const parts = segmentsOf(pattern);
  if (parts.length === 0) return path.length === 0 ? 0 : -1;
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]!;
    if (part === '*') return index;
    const segment = path[index];
    if (segment === undefined) return -1;
    if (part.startsWith(':')) continue;
    if (part !== decodeURIComponentSafe(segment)) return -1;
  }
  return parts.length;
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * The single highlighted entry for `pathname`: every entry matches its own `to` and its `activePaths`
 * as prefixes; the most specific match wins (so `/jobs/:jobId/activity` highlights Activity while
 * `/jobs/:jobId/team` highlights STC jobs). Ties go to the earlier entry.
 */
export function activeNavEntry(pathname: string, entries: readonly NavEntry[]): NavEntry | null {
  let best: NavEntry | null = null;
  let bestScore = 0;
  for (const entry of entries) {
    for (const pattern of [entry.to, ...(entry.activePaths ?? [])]) {
      const score = prefixMatchScore(pathname, pattern);
      if (score > bestScore) {
        best = entry;
        bestScore = score;
      }
    }
  }
  return best;
}
