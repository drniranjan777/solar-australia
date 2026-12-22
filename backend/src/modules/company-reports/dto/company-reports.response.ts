import { ApiProperty } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import { JOB_TYPES } from '../../../database/schema/_common';
import { ISSUE_REASON_GROUP_CODES, PILOT_MEASURES } from '../../../database/schema';
import { JOB_ESTIMATE_STATUSES, JOB_STATUSES } from '../../../database/schema/work';
import { DailyCount, DashboardRange } from '../../dashboard/dto/dashboard.response';

// ------------------------------------------------------------------ C27 KPIs

export class FirstPassKpi {
  @ApiProperty({ type: Number, nullable: true, example: 0.88, description: 'approved ÷ submissions (0–1); null when no job was submitted.' })
  rate!: number | null;
  @ApiProperty({ example: 44, description: 'Submitted jobs approved without any return.' })
  approved!: number;
  @ApiProperty({ example: 50, description: 'Jobs with a field submission.' })
  submissions!: number;
}

export class ReturnedJobsKpi {
  @ApiProperty({ example: 6, description: 'Jobs with at least one return decision.' })
  count!: number;
  @ApiProperty({ enum: ISSUE_REASON_GROUP_CODES, nullable: true, description: 'Most frequent return reason group.' })
  topReason!: string | null;
  @ApiProperty({ example: 3, description: 'Returns in the top reason group.' })
  topReasonCount!: number;
}

export class OperationsKpis {
  @ApiProperty({ type: FirstPassKpi })
  firstPass!: FirstPassKpi;
  @ApiProperty({ type: ReturnedJobsKpi })
  returnedJobs!: ReturnedJobsKpi;
  @ApiProperty({ type: Number, nullable: true, example: 2.4, description: 'Median days from first assignment to first export (1 dp); null without exported jobs.' })
  medianExportDays!: number | null;
  @ApiProperty({ example: 40, description: 'Exported jobs behind the median.' })
  exportedJobs!: number;
  @ApiProperty({ example: 4862, description: 'Sum of current indicative estimates (not a certificate entitlement).' })
  totalStcs!: number;
  @ApiProperty({ example: 2, description: 'Jobs without a current estimate: excluded from the total, never counted as zero.' })
  unavailableEstimates!: number;
  @ApiProperty({ example: 84, description: 'Jobs installed in the range (drafts and cancelled jobs excluded).' })
  jobs!: number;
}

export class ReturnReasonCount {
  @ApiProperty({ enum: ISSUE_REASON_GROUP_CODES })
  reason!: string;
  @ApiProperty({ example: 3 })
  count!: number;
}

export class CrewRow {
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Lead installer membership; null for jobs without a lead installer.' })
  leadInstallerId!: string | null;
  @ApiProperty({ example: 'Leo Chen' })
  name!: string;
  @ApiProperty({ example: 20 })
  submitted!: number;
  @ApiProperty({ example: 18 })
  firstPass!: number;
  @ApiProperty({ example: 2 })
  returned!: number;
  @ApiProperty({ type: Number, nullable: true, example: 2.2 })
  medianDays!: number | null;
}

// ------------------------------------------------------------------ BRD p2 pilot measures

export class IncompleteSerialSets {
  @ApiProperty({ example: 3, description: 'Submitted jobs where a required serial task has fewer accepted serials than required.' })
  jobs!: number;
  @ApiProperty({ example: 50 })
  submittedJobs!: number;
  @ApiProperty({ type: Number, nullable: true, example: 0.06, description: 'jobs ÷ submittedJobs.' })
  perJob!: number | null;
}

export class UploadRetries {
  @ApiProperty({ example: 12, description: 'Repeated upload attempts (device-reported attempts beyond the first, or server-side repeats).' })
  retries!: number;
  @ApiProperty({ example: 9 })
  uploadsWithRetries!: number;
  @ApiProperty({ example: 640 })
  uploads!: number;
}

export class PilotBaselineView {
  @ApiProperty({ enum: PILOT_MEASURES })
  measure!: string;
  @ApiProperty({ example: 'First-pass approval rate' })
  label!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Return reason for returns_by_reason baselines.' })
  dimension!: string | null;
  @ApiProperty({ example: '82.5', description: 'Decimal as recorded.' })
  value!: string;
  @ApiProperty({ example: 'percent' })
  unit!: string;
  @ApiProperty({ format: 'date' })
  periodStart!: string;
  @ApiProperty({ format: 'date' })
  periodEnd!: string;
}

export class PilotMeasures {
  @ApiProperty({ type: IncompleteSerialSets })
  incompleteSerialSets!: IncompleteSerialSets;
  @ApiProperty({ type: UploadRetries })
  uploadRetries!: UploadRetries;
  @ApiProperty({ type: Number, nullable: true, example: 57.6 })
  medianAssignmentToExportHours!: number | null;
  @ApiProperty({ type: [PilotBaselineView], description: "The company's approved baselines (recorded and approved by platform staff)." })
  baselines!: PilotBaselineView[];
}

export class OperationsReport {
  @ApiProperty({ type: DashboardRange })
  range!: DashboardRange;
  @ApiProperty({ type: OperationsKpis })
  kpis!: OperationsKpis;
  @ApiProperty({ type: [DailyCount], description: 'Jobs created per day (creation date, company time zone), zeros included.' })
  jobsCreated!: DailyCount[];
  @ApiProperty({ type: [ReturnReasonCount], description: 'Every reason group, zero counts included (the chart hides them).' })
  returnReasons!: ReturnReasonCount[];
  @ApiProperty({ type: [CrewRow] })
  crew!: CrewRow[];
  @ApiProperty({ type: PilotMeasures })
  pilotMeasures!: PilotMeasures;
}

// ------------------------------------------------------------------ installations (UI-12)

export class InstallationRow {
  @ApiProperty({ format: 'uuid' })
  jobId!: string;
  @ApiProperty({ example: 'SL-1048' })
  jobNumber!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Amelia Park' })
  customerName!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Brighton' })
  suburb!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'VIC' })
  state!: string | null;
  @ApiProperty({ enum: JOB_TYPES })
  jobType!: string;
  @ApiProperty({ type: String, nullable: true, example: '11.000' })
  dcKw!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '30.000' })
  batteryUsableKwh!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 219, description: 'Current indicative estimate; null when unavailable.' })
  indicativeStcs!: number | null;
  @ApiProperty({ enum: JOB_ESTIMATE_STATUSES })
  estimateStatus!: string;
  @ApiProperty({ enum: JOB_STATUSES })
  status!: string;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  installationDate!: string | null;
}

export class InstallationPage extends PagedResponse<InstallationRow> {
  @ApiProperty({ type: [InstallationRow] })
  items!: InstallationRow[];
  @ApiProperty({ type: DashboardRange })
  range!: DashboardRange;
}

// ------------------------------------------------------------------ C27 drill-down

export class OperationsJobRow {
  @ApiProperty({ format: 'uuid' })
  jobId!: string;
  @ApiProperty({ example: 'SL-1048' })
  jobNumber!: string;
  @ApiProperty({ enum: JOB_STATUSES })
  status!: string;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  installationDate!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Leo Chen' })
  leadInstaller!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'PV serials: 18 of 20', description: 'What puts the job in this figure.' })
  detail!: string | null;
  @ApiProperty({ description: 'The user may open the job.' })
  canOpen!: boolean;
}

export class OperationsJobPage extends PagedResponse<OperationsJobRow> {
  @ApiProperty({ type: [OperationsJobRow] })
  items!: OperationsJobRow[];
}
