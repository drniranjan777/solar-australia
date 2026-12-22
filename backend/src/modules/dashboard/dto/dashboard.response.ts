import { ApiProperty } from '@nestjs/swagger';
import { JOB_STATUSES, WIZARD_STEPS } from '../../../database/schema/work';

// ------------------------------------------------------------------ shared

export class DashboardRange {
  @ApiProperty({ format: 'date', example: '2026-12-01' })
  from!: string;
  @ApiProperty({ format: 'date', example: '2026-12-17' })
  to!: string;
  @ApiProperty({ example: 'Australia/Melbourne', description: 'Company time zone the range and "today" are in.' })
  timeZone!: string;
  @ApiProperty({ format: 'date', example: '2026-12-17' })
  today!: string;
  @ApiProperty({ description: 'True when no range was requested (month to date).' })
  defaulted!: boolean;
  @ApiProperty({ example: 366, description: 'Longest allowed span in days (setting dashboard.maxRangeDays or reports.operationsMaxRangeDays).' })
  maxDays!: number;
}

// ------------------------------------------------------------------ C01 summary

export class DashboardPlace {
  @ApiProperty({ example: 'Melbourne', description: 'City part of the company time zone.' })
  city!: string;
  @ApiProperty({ type: String, nullable: true, example: 'VIC' })
  state!: string | null;
}

export class InProgressKpi {
  @ApiProperty({ example: 26 })
  count!: number;
  @ApiProperty({ example: 7, description: 'Distinct lead installers on those jobs ("Across 7 field teams").' })
  fieldTeams!: number;
}

export class ReadyForReviewKpi {
  @ApiProperty({ example: 12, description: 'Jobs field_submitted or in_review (C02 "In review" tab).' })
  count!: number;
  @ApiProperty({ example: 4, description: 'Of those, jobs with a signature request still pending for the current revision.' })
  awaitingSignatures!: number;
}

export const ACTION_CATEGORIES = ['missing_serials', 'location_flags', 'document_requests', 'signature_issues'] as const;
export type ActionCategory = (typeof ACTION_CATEGORIES)[number];

export class ActionCategoryCount {
  @ApiProperty({ enum: ACTION_CATEGORIES })
  kind!: ActionCategory;
  @ApiProperty({ example: 2, description: 'Jobs with at least one open blocker of this category.' })
  count!: number;
}

export class ActionNeededKpi {
  @ApiProperty({ example: 4, description: 'Jobs in correction or on hold, or with an open blocker issue.' })
  count!: number;
  @ApiProperty({ type: ActionCategoryCount, nullable: true, description: 'Largest blocker category; null when no blocker is open.' })
  topCategory!: ActionCategoryCount | null;
}

export class EstimatedStcsKpi {
  @ApiProperty({ example: 4862, description: 'Sum of current indicative estimates. Not a certificate entitlement.' })
  total!: number;
  @ApiProperty({ example: 3100 })
  pv!: number;
  @ApiProperty({ example: 1762 })
  battery!: number;
  @ApiProperty({ example: 3, description: 'Jobs without a current estimate: excluded, never counted as zero (BRD p11).' })
  unavailableJobs!: number;
  @ApiProperty({ example: 80, description: 'Jobs whose current estimate is included in the total.' })
  estimatedJobs!: number;
}

export class CompanyDashboardSummary {
  @ApiProperty({ type: DashboardRange })
  range!: DashboardRange;
  @ApiProperty({ type: DashboardPlace })
  place!: DashboardPlace;
  @ApiProperty({ example: 84, description: 'Jobs the reader can see at all (any date, drafts included, cancelled excluded): 0 shows "No jobs yet".' })
  visibleJobs!: number;
  @ApiProperty({ type: InProgressKpi })
  inProgress!: InProgressKpi;
  @ApiProperty({ type: ReadyForReviewKpi })
  readyForReview!: ReadyForReviewKpi;
  @ApiProperty({ type: ActionNeededKpi })
  actionNeeded!: ActionNeededKpi;
  @ApiProperty({ type: EstimatedStcsKpi })
  estimatedStcs!: EstimatedStcsKpi;
}

// ------------------------------------------------------------------ C01 chart

export class DailyCount {
  @ApiProperty({ format: 'date', example: '2026-12-09' })
  date!: string;
  @ApiProperty({ example: 48 })
  count!: number;
}

export class JobsCreatedSeries {
  @ApiProperty({ type: DashboardRange })
  range!: DashboardRange;
  @ApiProperty({ type: [DailyCount], description: 'One point per day of the range (zeros included), by creation date in the company time zone.' })
  points!: DailyCount[];
  @ApiProperty({ example: 640 })
  total!: number;
  @ApiProperty({ type: DailyCount, nullable: true, description: 'Highest day (earliest on ties); null when no job was created.' })
  peak!: DailyCount | null;
}

// ------------------------------------------------------------------ C01 needs attention

export const ATTENTION_TYPES = ['missing_unit', 'location', 'document', 'signature_expired', 'overdue_task'] as const;
export type AttentionType = (typeof ATTENTION_TYPES)[number];

export class AttentionPill {
  @ApiProperty({ example: 'Missing' })
  label!: string;
  @ApiProperty({ enum: ['r', 'y'] })
  tone!: 'r' | 'y';
}

export class CompanyAttentionItem {
  @ApiProperty({ example: 'missing_unit:8b0c…', description: 'Stable key: type and source record.' })
  key!: string;
  @ApiProperty({ enum: ATTENTION_TYPES })
  type!: AttentionType;
  @ApiProperty({ format: 'uuid' })
  jobId!: string;
  @ApiProperty({ example: 'SL-1048' })
  jobNumber!: string;
  @ApiProperty({ example: 'SL-1048 • Battery serial' })
  title!: string;
  @ApiProperty({ example: '5 of 6 recorded' })
  detail!: string;
  @ApiProperty({ enum: ['r', 'y'], description: 'r items sort before y items.' })
  severity!: 'r' | 'y';
  @ApiProperty({ type: AttentionPill })
  pill!: AttentionPill;
  @ApiProperty({ example: '/jobs/2f0c…/requirements' })
  targetRoute!: string;
  @ApiProperty({ format: 'date-time', description: 'When the item started waiting (oldest first within a severity).' })
  since!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Due time of an overdue task.' })
  dueAt!: string | null;
}

export class CompanyAttentionList {
  @ApiProperty({ type: [CompanyAttentionItem] })
  items!: CompanyAttentionItem[];
  @ApiProperty({ example: 9, description: 'All items waiting across the visible jobs.' })
  total!: number;
}

// ------------------------------------------------------------------ header search

export class SearchJobHit {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ example: 'SL-1048' })
  jobNumber!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Linden Road solar' })
  name!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Brighton' })
  suburb!: string | null;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  installationDate!: string | null;
  @ApiProperty({ enum: JOB_STATUSES })
  status!: string;
  @ApiProperty({ enum: WIZARD_STEPS, nullable: true, description: 'Drafts open the wizard at this step.' })
  wizardStep!: string | null;
}

export class SearchCustomerHit {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Amelia Park' })
  displayName!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'Brighton' })
  suburb!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'SL-1048', description: 'Latest job the reader can see.' })
  latestJobNumber!: string | null;
}

export class SearchResults {
  @ApiProperty({ type: [SearchJobHit], description: 'Empty without jobs.read; assigned-scope readers see only their jobs.' })
  jobs!: SearchJobHit[];
  @ApiProperty({ type: [SearchCustomerHit], description: 'Empty without customers.read.' })
  customers!: SearchCustomerHit[];
}
