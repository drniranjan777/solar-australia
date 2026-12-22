import type { FeatureModule } from './types';
import account from '../features/account';
import jobs from '../features/jobs';
import customers from '../features/customers';
import jobTeam from '../features/job-team';
import schedule from '../features/schedule';
import team from '../features/team';
import roles from '../features/roles';
import catalogue from '../features/catalogue';
import settings from '../features/settings';
import notifications from '../features/notifications';
import support from '../features/support';
import activity from '../features/activity';
import evidence from '../features/evidence';
import review from '../features/review';
import signatures from '../features/signatures';
import documents from '../features/documents';
import estimates from '../features/estimates';
import billing from '../features/billing';
import jobReport from '../features/job-report';
import reports from '../features/reports';
import dashboard from '../features/dashboard';

/**
 * Feature registry of the Company Admin portal. Each feature lives in `src/features/<id>/` and its
 * `index.ts` default-exports a FeatureModule; add it here to mount its routes, public routes and nav
 * entries. Nav entries come from `NAV_ITEMS` (./navItems.ts), which holds the company-admin-1 §0.1
 * order, icons, permission codes and active-path rules:
 *
 * | order | group      | label               | to             | permission (any-of)                              |
 * |-------|------------|---------------------|----------------|--------------------------------------------------|
 * | 10    | Workspace  | Dashboard           | /dashboard     | dashboard.read                                   |
 * | 20    | Workspace  | STC jobs            | /jobs          | jobs.read                                        |
 * | 30    | Workspace  | Schedule            | /schedule      | schedule.read                                    |
 * | 40    | Workspace  | Customers           | /customers     | customers.read                                   |
 * | 50    | Workspace  | Review queue        | /review-queue  | evidence.review, evidence.return, jobs.approve   |
 * | 60    | Workspace  | Evidence review     | /evidence      | evidence.review, evidence.return                 |
 * | 70    | Workspace  | Signatures          | /signatures    | signatures.read                                  |
 * | 80    | Workspace  | Documents           | /documents     | documents.read                                   |
 * | 90    | Workspace  | Audit issues        | /audit-issues  | evidence.review, evidence.return                 |
 * | 100   | Workspace  | Notifications       | /notifications | (any member; also active on /support/*)          |
 * | 110   | Management | Team members        | /team          | team.read                                        |
 * | 120   | Management | Roles & access      | /roles         | roles.read, roles.manage                         |
 * | 130   | Management | Equipment catalogue | /catalogue     | catalogue.read                                   |
 * | 140   | Management | STC calculator      | /calculator    | estimates.calculate                              |
 * | 150   | Management | Billing             | /billing       | billing.read                                     |
 * | 160   | Management | Reports             | /reports       | operations.read, reports.download                |
 * | 170   | Management | Activity            | /activity      | activity.read (also active on /jobs/:jobId/activity) |
 * | 180   | Management | Settings            | /settings      | settings.read                                    |
 *
 * The customer signing page `/sign/:token` arrives with the signatures feature as a `publicRoutes` entry.
 */
export const features: FeatureModule[] = [
  account,
  jobs,
  customers,
  jobTeam,
  schedule,
  team,
  roles,
  catalogue,
  settings,
  notifications,
  support,
  activity,
  evidence,
  review,
  signatures,
  documents,
  estimates,
  billing,
  jobReport,
  reports,
  dashboard,
];
