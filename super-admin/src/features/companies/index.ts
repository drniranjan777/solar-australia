import { Building2 } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

/** S03 Companies, S04 Company detail, S22 Add a company, S23 Suspend company. */
const companies: FeatureModule = {
  id: 'companies',
  nav: [{ group: 'Overview', order: 20, label: 'Companies', icon: Building2, to: '/companies', permission: 'platform.companies.read', activePaths: ['/companies/'] }],
  routes: [
    {
      path: '/companies',
      handle: { title: 'Companies', permission: 'platform.companies.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./CompaniesPage')).default }),
    },
    {
      path: '/companies/new',
      handle: { title: 'Add a company', permission: 'platform.companies.manage' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./CreateCompanyPage')).default }),
    },
    {
      path: '/companies/:companyId',
      handle: { title: 'Company details', permission: 'platform.companies.read' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./CompanyDetailPage')).default }),
    },
    {
      path: '/companies/:companyId/suspend',
      handle: { title: 'Suspend company', permission: 'platform.companies.manage' } satisfies RouteHandle,
      lazy: async () => ({ Component: (await import('./SuspendCompanyPage')).default }),
    },
  ],
};

export default companies;
