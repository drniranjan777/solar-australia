import type { PermissionCode } from '@solara/api-client';

/**
 * Tabs of the job workspace (company-admin-2 §1.2): id, route segment under `/jobs/:jobId` and the
 * any-of permission to see the tab. A tab is shown only when its route is registered in the app
 * router and the user holds one of its permissions, so features add their tab simply by registering
 * `workspaceRoute('<id>', lazy)` (./routes.ts).
 */
export interface WorkspaceTab {
  id: WorkspaceTabId;
  label: string;
  /** Route segment ('' = the overview at /jobs/:jobId). */
  path: string;
  permission: PermissionCode[];
  /**
   * Other route segments under `/jobs/:jobId` that keep this tab highlighted (sub-pages such as C20
   * `estimate`, which the design places under Equipment). A tab's own sub-paths always match.
   */
  alsoActiveOn?: string[];
}

export type WorkspaceTabId = 'overview' | 'team' | 'equipment' | 'requirements' | 'photos' | 'signatures' | 'documents' | 'audit' | 'report' | 'activity';

export const WORKSPACE_TABS: readonly WorkspaceTab[] = [
  { id: 'overview', label: 'Overview', path: '', permission: ['jobs.read'] },
  { id: 'team', label: 'Team', path: 'team', permission: ['jobs.read'] },
  { id: 'equipment', label: 'Equipment', path: 'equipment', permission: ['jobs.read'], alsoActiveOn: ['estimate'] },
  { id: 'requirements', label: 'Requirements', path: 'requirements', permission: ['jobs.read'] },
  { id: 'photos', label: 'Photos & serials', path: 'photos', permission: ['evidence.review', 'evidence.return', 'evidence.capture'] },
  { id: 'signatures', label: 'Signatures', path: 'signatures', permission: ['signatures.read'] },
  { id: 'documents', label: 'Documents', path: 'documents', permission: ['documents.read'] },
  { id: 'audit', label: 'Audit', path: 'audit', permission: ['evidence.review', 'evidence.return', 'jobs.approve', 'compliance.assess'] },
  { id: 'report', label: 'Report', path: 'report', permission: ['estimates.read', 'reports.generate', 'reports.download'] },
  { id: 'activity', label: 'Activity', path: 'activity', permission: ['activity.read'] },
];

export function workspaceTab(id: WorkspaceTabId): WorkspaceTab {
  return WORKSPACE_TABS.find((t) => t.id === id)!;
}

/** Route of a tab for a job. */
export function tabPath(jobId: string, tab: WorkspaceTab): string {
  return tab.path ? `/jobs/${jobId}/${tab.path}` : `/jobs/${jobId}`;
}

/**
 * True when the location belongs to a tab: the overview matches `/jobs/:jobId` exactly; every other
 * tab also matches its sub-pages (`/jobs/:jobId/photos/:assetId`, `/jobs/:jobId/audit/:issueId`,
 * `/jobs/:jobId/documents/new`, `/jobs/:jobId/signatures/customer/send`) and its `alsoActiveOn` segments.
 */
export function tabActive(jobId: string, tab: WorkspaceTab, pathname: string): boolean {
  const current = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const base = tabPath(jobId, tab);
  if (!tab.path) return current === base;
  return [tab.path, ...(tab.alsoActiveOn ?? [])].some((segment) => {
    const target = `/jobs/${jobId}/${segment}`;
    return current === target || current.startsWith(`${target}/`);
  });
}
