/*
 * The dashboard counts must match the C02 job list for the same filters, so they reuse the jobs
 * module's §0.7 filter builder (`JobListService.filterSql`) instead of a copy. The e2e suite compares
 * the dashboard KPIs with GET /jobs/counts.
 */
import type { SQL } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import type { JobFiltersDto } from '../jobs/dto/jobs.dto';
import type { JobListService } from '../jobs/job-list.service';

/**
 * Conditions of the C02 list for `filters` (scope first, then each filter), on alias `j` for jobs.
 * The free-text `q` (which needs the `c`/`s` joins) is never passed by the dashboard.
 */
export function jobListFilterSql(list: JobListService, actor: Actor, filters: JobFiltersDto): SQL[] {
  return list.filterSql(actor, { ...filters, q: undefined });
}
