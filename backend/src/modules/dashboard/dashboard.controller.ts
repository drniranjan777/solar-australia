import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { DashboardService } from './dashboard.service';
import { AttentionQueryDto, DashboardQueryDto, SearchQueryDto } from './dto/dashboard.dto';
import { CompanyAttentionList, CompanyDashboardSummary, JobsCreatedSeries, SearchResults } from './dto/dashboard.response';
import { SearchService } from './search.service';

/** C01 Installation dashboard (company-admin-1; UI-CA-01). Read-only; counts follow the jobs.read scope. */
@ApiTags('Dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('summary')
  @RequirePermissions('dashboard.read')
  @ApiOperation({ summary: 'C01 KPIs for the installation-date range and C33 filters (default month to date)' })
  @ApiOkResponse({ type: CompanyDashboardSummary })
  summary(@CurrentActor() actor: Actor, @Query() query: DashboardQueryDto): Promise<CompanyDashboardSummary> {
    return this.dashboard.summary(actor, query);
  }

  @Get('jobs-created')
  @RequirePermissions('dashboard.read')
  @ApiOperation({ summary: 'C01 "Jobs created" chart: jobs per day by creation date in the company time zone' })
  @ApiOkResponse({ type: JobsCreatedSeries })
  jobsCreated(@CurrentActor() actor: Actor, @Query() query: DashboardQueryDto): Promise<JobsCreatedSeries> {
    return this.dashboard.jobsCreated(actor, query);
  }

  @Get('attention')
  @RequirePermissions('dashboard.read')
  @ApiOperation({ summary: 'C01 "Needs attention": blockers ordered red before amber, oldest first' })
  @ApiOkResponse({ type: CompanyAttentionList })
  attention(@CurrentActor() actor: Actor, @Query() query: AttentionQueryDto): Promise<CompanyAttentionList> {
    return this.dashboard.attention(actor, query);
  }
}

/** Header command palette (company-admin-1 §0.1): jobs and customers, filtered by permission and scope. */
@ApiTags('Dashboard')
@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @RequireAnyPermission('jobs.read', 'customers.read')
  @ApiOperation({ summary: 'Global search: jobs (jobs.read scope) and customers (customers.read); the text is never logged' })
  @ApiOkResponse({ type: SearchResults })
  search(@CurrentActor() actor: Actor, @Query() query: SearchQueryDto): Promise<SearchResults> {
    return this.searchService.search(actor, query);
  }
}
