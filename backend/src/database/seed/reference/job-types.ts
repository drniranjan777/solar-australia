/**
 * Job types (S21 "Job types"; BRD p2). PV and PV + battery are the pilot scope and are enabled. Battery-only,
 * solar hot water and peak reduction are listed so the platform can show them, but they stay disabled and
 * restricted (job_types_restricted_ck) until a later phase.
 *
 * Idempotent: inserts missing codes and never overwrites labels or enablement an operator has changed.
 */
import { jobTypes, type JobTypeCode } from '../../schema/platform';
import type { Tx } from '../../db.types';

export interface JobTypeSeed {
  code: JobTypeCode;
  label: string;
  description: string;
  /** lucide icon name rendered by the portals. */
  icon: string;
  enabled: boolean;
  restricted: boolean;
  sortOrder: number;
}

export const JOB_TYPE_SEEDS: readonly JobTypeSeed[] = [
  { code: 'PV', label: 'Solar PV', description: 'Panels and inverter', icon: 'sun', enabled: true, restricted: false, sortOrder: 10 },
  { code: 'PVB', label: 'PV + battery', description: 'Linked storage', icon: 'battery', enabled: true, restricted: false, sortOrder: 20 },
  { code: 'BAT', label: 'Battery only', description: 'Storage added to an existing system (not in the pilot)', icon: 'battery-charging', enabled: false, restricted: true, sortOrder: 30 },
  { code: 'SWH', label: 'Solar hot water', description: 'Solar and heat pump water heaters (not in the pilot)', icon: 'droplets', enabled: false, restricted: true, sortOrder: 40 },
  { code: 'PRC', label: 'Peak reduction', description: 'Peak demand reduction activities (not in the pilot)', icon: 'gauge', enabled: false, restricted: true, sortOrder: 50 },
];

export async function seedJobTypes(tx: Tx): Promise<void> {
  await tx
    .insert(jobTypes)
    .values(JOB_TYPE_SEEDS.map((j) => ({ ...j })))
    .onConflictDoNothing({ target: jobTypes.code });
}
