import { Calculator } from 'lucide-react';
import type { FeatureModule, RouteHandle } from '../../app/types';

const handle = { title: 'STC calculation rules', permission: 'platform.rules.read' } satisfies RouteHandle;
const lazy = async () => ({ Component: (await import('./StcRulesPage')).default });

/** S07 STC calculation rules: versioned PV and battery rule parameters, fixtures, review and publication. */
const stcRules: FeatureModule = {
  id: 'stc-rules',
  nav: [{ group: 'Overview', order: 50, label: 'STC rules', icon: Calculator, to: '/stc-rules', permission: 'platform.rules.read' }],
  routes: [
    { path: '/stc-rules', handle, lazy },
    { path: '/stc-rules/:ruleVersionId', handle, lazy },
  ],
};

export default stcRules;
