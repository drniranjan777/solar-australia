import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { computeTotals } from '../../../modules/jobs/job-totals';
import type { Tx } from '../../db.types';
import { rowsOf } from '../../rows';
import { jobEquipment, jobs } from '../../schema';

/**
 * Clears stored capacity totals that leave out an unrated equipment line. Totals saved before the shared
 * rule (modules/jobs/job-totals.ts) counted such a line as 0. Only jobs that still store a total next to an
 * unrated line are touched, so a second run finds nothing; rated totals and counts never change.
 */
export async function repairJobCapacities(tx: Tx): Promise<void> {
  const unrated = (category: string, key: string) =>
    sql`exists (select 1 from job_equipment e where e.job_id = j.id and e.removed_at is null and e.category = ${category}
      and coalesce(nullif(e.snapshot->>${key}, '')::numeric, 0) <= 0)`;
  const ids = rowsOf<{ id: string }>(
    await tx.execute(sql`select j.id from jobs j where
      (j.dc_kw is not null and ${unrated('panel', 'panelW')})
      or (j.ac_kw is not null and ${unrated('inverter', 'nominalAcKw')})
      or (j.battery_nominal_kwh is not null and ${unrated('battery', 'nominalKwh')})
      or (j.battery_usable_kwh is not null and ${unrated('battery', 'usableKwh')})`),
  ).map((r) => r.id);
  if (!ids.length) return;
  const lines = await tx.select().from(jobEquipment).where(and(inArray(jobEquipment.jobId, ids), isNull(jobEquipment.removedAt)));
  for (const id of ids) {
    const { dcKw, acKw, batteryNominalKwh, batteryUsableKwh } = computeTotals(lines.filter((l) => l.jobId === id));
    await tx.update(jobs).set({ dcKw, acKw, batteryNominalKwh, batteryUsableKwh }).where(eq(jobs.id, id));
  }
}
