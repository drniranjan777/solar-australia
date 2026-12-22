import {
  Bell,
  Boxes,
  BriefcaseBusiness,
  Calculator,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardCheck,
  ContactRound,
  Files,
  Flag,
  History,
  Images,
  LayoutDashboard,
  Settings2,
  ShieldCheck,
  Signature,
  Users,
  WalletCards,
} from 'lucide-react';
import type { NavEntry } from './types';

/**
 * Canonical sidebar entries of the Company Admin portal (company-admin-1 §0.1, company-admin-2 §1.1,
 * company-admin-3 §0.1). Feature modules register the entry of the page they own, e.g.
 * `nav: [NAV_ITEMS.jobs]`, so labels, icons, order, permissions and active-path rules stay in one place.
 * An entry only appears once its feature is registered in `features.ts` and the user holds one of its
 * permission codes (backend/src/common/auth/permissions.ts; spec names mapped per CONVENTIONS §2.2).
 */
export const NAV_ITEMS = {
  // ---- Workspace -------------------------------------------------------------------------------
  dashboard: { group: 'Workspace', order: 10, label: 'Dashboard', icon: LayoutDashboard, to: '/dashboard', permission: 'dashboard.read' },
  jobs: {
    group: 'Workspace',
    order: 20,
    label: 'STC jobs',
    icon: BriefcaseBusiness,
    to: '/jobs',
    permission: 'jobs.read',
    // /jobs, /jobs/filters, /jobs/new, /jobs/:jobId/edit/* and /jobs/:jobId/* (prefix match on `to`).
  },
  schedule: { group: 'Workspace', order: 30, label: 'Schedule', icon: CalendarDays, to: '/schedule', permission: 'schedule.read' },
  customers: { group: 'Workspace', order: 40, label: 'Customers', icon: ContactRound, to: '/customers', permission: 'customers.read' },
  reviewQueue: {
    group: 'Workspace',
    order: 50,
    label: 'Review queue',
    icon: ClipboardCheck,
    to: '/review-queue',
    permission: ['evidence.review', 'evidence.return', 'jobs.approve'],
  },
  evidence: { group: 'Workspace', order: 60, label: 'Evidence review', icon: Images, to: '/evidence', permission: ['evidence.review', 'evidence.return'] },
  signatures: { group: 'Workspace', order: 70, label: 'Signatures', icon: Signature, to: '/signatures', permission: 'signatures.read' },
  documents: { group: 'Workspace', order: 80, label: 'Documents', icon: Files, to: '/documents', permission: 'documents.read' },
  auditIssues: { group: 'Workspace', order: 90, label: 'Audit issues', icon: Flag, to: '/audit-issues', permission: ['evidence.review', 'evidence.return', 'jobs.approve', 'compliance.assess'] },
  notifications: {
    group: 'Workspace',
    order: 100,
    label: 'Notifications',
    icon: Bell,
    to: '/notifications',
    // Any signed-in member (own feed). C51 support requests highlight Notifications.
    activePaths: ['/support'],
  },
  // ---- Management ------------------------------------------------------------------------------
  team: { group: 'Management', order: 110, label: 'Team members', icon: Users, to: '/team', permission: 'team.read' },
  roles: { group: 'Management', order: 120, label: 'Roles & access', icon: ShieldCheck, to: '/roles', permission: ['roles.read', 'roles.manage'] },
  catalogue: { group: 'Management', order: 130, label: 'Equipment catalogue', icon: Boxes, to: '/catalogue', permission: 'catalogue.read' },
  calculator: { group: 'Management', order: 140, label: 'STC calculator', icon: Calculator, to: '/calculator', permission: 'estimates.calculate' },
  billing: { group: 'Management', order: 150, label: 'Billing', icon: WalletCards, to: '/billing', permission: 'billing.read' },
  reports: { group: 'Management', order: 160, label: 'Reports', icon: ChartNoAxesCombined, to: '/reports', permission: ['operations.read', 'reports.download'] },
  activity: {
    group: 'Management',
    order: 170,
    label: 'Activity',
    icon: History,
    to: '/activity',
    permission: 'activity.read',
    // The job-scoped activity log (C30) highlights Activity, as in v3, not STC jobs.
    activePaths: ['/jobs/:jobId/activity'],
  },
  settings: {
    group: 'Management',
    order: 180,
    label: 'Settings',
    icon: Settings2,
    to: '/settings',
    permission: 'settings.read',
    // /settings/security (C37, any member) also highlights Settings through the prefix match.
  },
} satisfies Record<string, NavEntry>;

export type NavItemId = keyof typeof NAV_ITEMS;
