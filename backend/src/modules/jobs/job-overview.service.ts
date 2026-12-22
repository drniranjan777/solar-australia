/*
 * C09 job overview panels (company-admin-2): customer and site summary, field requirement progress,
 * blockers (open review issues and missing field work), system totals, estimate state and the
 * external registry status. Coordinate reads are recorded in the location access log (BRD p14).
 */
import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { AccessLogService } from '../audit/access-log.service';
import { DbService } from '../../database/db.service';
import { firstRow, rowsOf } from '../../database/rows';
import { customers, sites } from '../../database/schema';
import { CustomersService } from '../customers/customers.service';
import { readJobSettings } from '../customers/settings';
import type { JobOverview, OverviewBlocker } from './dto/jobs.response';
import { JobsService } from './jobs.service';

const ISSUE_TITLES: Record<string, string> = {
  correction: 'Correction requested',
  hold: 'Compliance hold',
  missing_unit: 'Serial missing',
  duplicate_serial: 'Duplicate serial',
  site_review: 'Site review requested',
  declaration_issue: 'Declaration issue',
  design_mismatch: 'Design mismatch',
  customer_change: 'Customer change requested',
};

@Injectable()
export class JobOverviewService {
  constructor(
    private readonly db: DbService,
    private readonly jobsService: JobsService,
    private readonly customersService: CustomersService,
    private readonly accessLog: AccessLogService,
  ) {}

  async overview(actor: Actor, jobId: string): Promise<JobOverview> {
    return this.db.tx(async (tx) => {
      const job = await this.jobsService.loadForRead(tx, actor, jobId);
      const [customer] = job.customerId ? await tx.select().from(customers).where(eq(customers.id, job.customerId)) : [];
      const [site] = job.siteId ? await tx.select().from(sites).where(eq(sites.id, job.siteId)) : [];
      const contactVisible = customer ? await this.customersService.canSeeContact(tx, actor, customer.id) : false;
      const settings = await readJobSettings(tx);

      const groups = rowsOf<{ group_code: string; complete: boolean }>(
        await tx.execute(sql`
          select coalesce(assignment_group_code, stage) as group_code,
            bool_and(applicability = 'not_required' or status in ('accepted', 'not_required')) as complete
          from job_tasks where job_id = ${job.id} group by 1`),
      );
      const issues = rowsOf<{ id: string; kind: string; reference: string; reason_text: string | null; severity: string }>(
        await tx.execute(sql`select id, kind, reference, reason_text, severity from review_issues
          where job_id = ${job.id} and status in ('open', 'resubmitted', 'under_assessment') order by raised_at asc limit 20`),
      );
      const blockers: OverviewBlocker[] = issues.map((i) => ({
        type: i.kind,
        severity: i.severity === 'blocker' ? 'critical' : 'warning',
        title: ISSUE_TITLES[i.kind] ?? 'Issue open',
        message: i.reason_text ?? `${i.reference} is waiting for a response.`,
        targetRoute: `/jobs/${job.id}/audit/${i.id}`,
      }));
      const missing = firstRow<{ n: number; title: string | null }>(
        await tx.execute(sql`select count(*)::int as n, min(label) as title from job_tasks
          where job_id = ${job.id} and applicability = 'required' and status not in ('accepted', 'not_required') and due_at is not null and due_at < now()`),
      );
      if (missing && missing.n > 0) {
        blockers.push({
          type: 'overdue_tasks',
          severity: 'critical',
          title: missing.n === 1 ? 'Field task overdue' : `${missing.n} field tasks overdue`,
          message: missing.n === 1 && missing.title ? `${missing.title} is past its due time.` : 'Some required field tasks are past their due time.',
          targetRoute: `/jobs/${job.id}/requirements`,
        });
      }
      if (site && (site.latitude !== null || site.addressLatitude !== null)) {
        await this.accessLog.record({ subjectType: 'job', subjectId: job.id, dataKinds: ['coordinates', 'map'], purpose: 'job_overview', jobId: job.id, endpoint: 'GET /jobs/:jobId/overview' }, tx);
      }
      const dc = job.dcKw ? Number(job.dcKw) : 0;
      const ac = job.acKw ? Number(job.acKw) : 0;
      const reasons = customer?.missingChannelReasons ?? {};
      const external = job.externalStatus ? settings.externalStatusOptions.find((o) => o.code === job.externalStatus) : undefined;
      return {
        customer: customer
          ? {
              displayName: customer.displayName ?? null,
              mobile: contactVisible ? customer.mobile : null,
              mobileMissingReason: contactVisible && !customer.mobile ? (reasons.mobile?.code ?? null) : null,
              email: contactVisible ? customer.email : null,
              emailMissingReason: contactVisible && !customer.email ? (reasons.email?.code ?? null) : null,
              contactDetailsVisible: contactVisible,
            }
          : null,
        site: site
          ? { formattedAddress: site.formattedAddress, suburb: site.suburb, state: site.state, latitude: site.latitude, longitude: site.longitude, pinVersion: site.pinVersion, pinStatus: site.pinStatus }
          : null,
        requirements: { completedGroups: groups.filter((g) => g.complete).length, totalGroups: groups.length },
        blockers,
        system: {
          solarKwDc: job.dcKw,
          inverterKwAc: job.acKw,
          dcAcRatio: dc > 0 && ac > 0 ? (dc / ac).toFixed(2) : null,
          storageNominalKwh: job.jobType === 'PVB' ? job.batteryNominalKwh : null,
          storageUsableKwh: job.jobType === 'PVB' ? job.batteryUsableKwh : null,
          panelCount: job.panelCount,
          inverterCount: job.inverterCount,
          batteryModuleCount: job.jobType === 'PVB' ? job.batteryModuleCount : 0,
        },
        estimate: {
          status: job.estimateStatus,
          totalQuantity: job.estimatedStcs,
          componentsLabel: job.jobType === 'PVB' ? 'PV and battery' : 'PV',
          reason: job.estimateStatus === 'invalidated' ? 'Estimate out of date' : job.estimateStatus === 'unavailable' ? 'Estimate unavailable' : null,
        },
        externalStatus: job.externalStatus
          ? { code: job.externalStatus, label: external?.label ?? job.externalStatus, reference: job.externalReference, updatedAt: job.externalStatusUpdatedAt?.toISOString() ?? null }
          : null,
        externalStatusOptions: settings.externalStatusOptions,
        reference: job.reference,
        gridConnection: job.gridConnection,
        // §0.2: read-only views always show the NMI masked (last four); the full value is only in the C06 editor.
        nmi: job.nmi ? `${'•'.repeat(Math.max(0, job.nmi.length - 4))}${job.nmi.slice(-4)}` : null,
      };
    });
  }
}
