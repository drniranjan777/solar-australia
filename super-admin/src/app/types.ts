import type { LucideIcon } from 'lucide-react';
import type { RouteObject } from 'react-router';
import type { PermissionCode } from '@solara/api-client';

/** Sidebar groups of the Super Admin portal, in display order (super-admin-1 §0.3). */
export const NAV_GROUPS = ['Overview', 'Configuration', 'Operations'] as const;
export type NavGroupName = (typeof NAV_GROUPS)[number];

/** One sidebar entry contributed by a feature (docs/contracts/web-client.md §3). */
export interface NavEntry {
  group: NavGroupName;
  /** Position from the super-admin-1 §0.3 table (lower first, across all groups). */
  order: number;
  label: string;
  icon: LucideIcon;
  to: string;
  /** Any-of: the entry is hidden when the user holds none of these codes. */
  permission?: PermissionCode | PermissionCode[];
  /** Extra path prefixes that highlight this entry (detail pages highlight their parent). */
  activePaths?: string[];
}

/** A feature folder `src/features/<id>/index.ts` default-exports one of these. */
export interface FeatureModule {
  id: string;
  nav?: NavEntry[];
  /** Children of the protected layout (lazy where large). */
  routes: RouteObject[];
  /** Routes outside RequireAuth. */
  publicRoutes?: RouteObject[];
}

/**
 * `handle` of a route. `title` drives the breadcrumb and document.title; `permission` (any-of)
 * renders the 403 state in the shell when the user holds none of the codes.
 */
export interface RouteHandle {
  title?: string | ((data: unknown) => string | undefined);
  permission?: PermissionCode | PermissionCode[];
}
