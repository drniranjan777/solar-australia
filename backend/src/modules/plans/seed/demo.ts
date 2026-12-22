/**
 * Demo feature flags for the S06 "Feature flags" multi-select. ILLUSTRATIVE: the real flag list needs
 * Finance/Product sign-off (super-admin-1 open question 5); the reference seed carries no flags. Rows
 * are inserted once and never overwritten.
 */
import { featureFlags } from '../../../database/schema';
import type { DemoSeeder } from '../../../database/seed/demo';

const DEMO_FEATURE_FLAGS = [
  { code: 'prepaid_credits', label: 'Prepaid STC credits', description: 'Illustrative: companies can buy prepaid service units (C46).', sortOrder: 10 },
  { code: 'remote_signing', label: 'Remote customer signing', description: 'Illustrative: send signature links to customers (C16).', sortOrder: 20 },
  { code: 'operations_reports', label: 'Operations reports', description: 'Illustrative: company operations and installation reports (C27).', sortOrder: 30 },
];

export const demoSeeders: DemoSeeder[] = [
  {
    name: 'plans.feature_flags',
    order: 1010,
    run: async (ctx) => {
      await ctx.tx.insert(featureFlags).values(DEMO_FEATURE_FLAGS).onConflictDoNothing({ target: featureFlags.code });
      ctx.log(`  feature flags: ${DEMO_FEATURE_FLAGS.length} (illustrative)`);
    },
  },
];
