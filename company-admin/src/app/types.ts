import type { LucideIcon } from 'lucide-react';
import type { RouteObject } from 'react-router';
import type { PermissionCode } from '@solara/api-client';

/** Sidebar groups of the Company Admin portal, in display order (company-admin-1 §0.1). */
export const NAV_GROUPS = ['Workspace', 'Management'] as const;
export type NavGroupName = (typeof NAV_GROUPS)[number];

/** One sidebar entry contributed by a feature (docs/contracts/web-client.md §3). */
export interface NavEntry {
  group: NavGroupName;
  /** Position from the company-admin-1 §0.1 list (lower first, across both groups). */
  order: number;
  label: string;
  icon: LucideIcon;
  to: string;
  /** Any-of: the entry is hidden when the user holds none of these codes. */
  permission?: PermissionCode | PermissionCode[];
  /**
   * Extra paths that highlight this entry. Each is a prefix (`/support`) or a route pattern with
   * `:param` segments (`/jobs/:jobId/activity`); the most specific match across all entries wins.
   */
  activePaths?: string[];
}

/** A feature folder `src/features/<id>/index.ts` default-exports one of these. */
export interface FeatureModule {
  id: string;
  nav?: NavEntry[];
  /** Children of the protected layout (lazy where large). */
  routes: RouteObject[];
  /** Routes outside RequireAuth (the customer signing page `/sign/:token`). */
  publicRoutes?: RouteObject[];
}

/**
 * `handle` of a route. `title` drives the breadcrumb and document.title; `permission` (any-of)
 * renders the 403 state in the shell when the user holds none of the codes.
 */
export interface RouteHandle {
  title?: string | ((data: unknown) => string | undefined);
  permission?: PermissionCode | PermissionCode[];
  /**
   * The page sets document.title itself (for example per step of the public signing page); the root then
   * sets the route title only as the initial value and never overwrites the page's own title.
   */
  pageManagesTitle?: boolean;
}
