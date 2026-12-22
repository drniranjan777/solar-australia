import type { FeatureModule } from './types';
import account from '../features/account';
import dashboard from '../features/dashboard';
import companies from '../features/companies';
import users from '../features/users';
import plans from '../features/plans';
import stcRules from '../features/stc-rules';
import catalogue from '../features/catalogue';
import tasks from '../features/tasks';
import ledger from '../features/ledger';
import payments from '../features/payments';
import integrations from '../features/integrations';
import communications from '../features/communications';
import reports from '../features/reports';
import activity from '../features/activity';
import notifications from '../features/notifications';
import supportAccess from '../features/support-access';
import website from '../features/website';
import settings from '../features/settings';

/**
 * Feature registry of the Super Admin portal. Each feature lives in `src/features/<id>/` and its
 * `index.ts` default-exports a FeatureModule; add it here to mount its routes and nav entries.
 *
 * Nav entries use the group and order of super-admin-1 §0.3 and the permission codes of
 * backend/src/common/auth/permissions.ts (entries are hidden when none is held):
 *
 * | order | group         | label           | to                  | permission                     |
 * |-------|---------------|-----------------|---------------------|--------------------------------|
 * | 10    | Overview      | Dashboard       | /dashboard          | platform.dashboard.read        |
 * | 20    | Overview      | Companies       | /companies          | platform.companies.read        |
 * | 30    | Overview      | Users & access  | /users              | platform.users.manage          |
 * | 40    | Overview      | Plans & pricing | /plans              | platform.plans.manage          |
 * | 50    | Overview      | STC rules       | /stc-rules          | platform.rules.read            |
 * | 60    | Configuration | Equipment       | /catalogue          | platform.catalogue.read        |
 * | 70    | Configuration | Task library    | /tasks              | platform.templates.read        |
 * | 80    | Configuration | Usage ledger    | /ledger             | platform.ledger.read           |
 * | 90    | Configuration | Transactions    | /transactions       | platform.payments.read         |
 * | 100   | Configuration | Payments        | /payments/settings  | payments.read or payments.manage |
 * | 110   | Configuration | Integrations    | /integrations       | platform.integrations.manage   |
 * | 120   | Configuration | Email & SMS     | /communications     | communications.manage or audit.read |
 * | 130   | Operations    | Reports         | /reports            | platform.reports.read          |
 * | 140   | Operations    | Activity        | /activity           | platform.audit.read            |
 * | 150   | Operations    | Notifications   | /notifications      | (any platform user)            |
 * | 155   | Operations    | Website         | /website            | platform.companies.read        |
 * | 160   | Operations    | Support access  | /support-access     | platform.support.request       |
 * | 170   | Operations    | Settings        | /settings           | settings.manage, readiness.*, declarations.* |
 */
export const features: FeatureModule[] = [
  account,
  dashboard,
  companies,
  users,
  plans,
  stcRules,
  catalogue,
  tasks,
  ledger,
  payments,
  integrations,
  communications,
  reports,
  activity,
  notifications,
  website,
  supportAccess,
  settings,
];
