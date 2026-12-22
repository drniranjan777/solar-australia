import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ApiCsvResponse, exportCsv } from '../../common/http/csv';
import { AuditService } from '../../core/audit/audit.service';
import { CompanyReportsService, type InstallationExportRow, operationsCsvRows, type OperationsExportRow, statusLabel } from './company-reports.service';
import { InstallationsQueryDto, OperationsJobsQueryDto, OperationsQueryDto } from './dto/company-reports.dto';
import { InstallationPage, OperationsJobPage, OperationsReport } from './dto/company-reports.response';

/** C27 Operations reports and the UI-12 installation list (company-admin-3). Read-only; exports are audited. */
@ApiTags('Company reports')
@Controller('reports')
export class CompanyReportsController {
  constructor(
    private readonly reports: CompanyReportsService,
    private readonly audit: AuditService,
  ) {}

  @Get('operations')
  @RequirePermissions('operations.read')
  @ApiOperation({ summary: 'C27 KPIs, jobs created, reasons for return, crew breakdown and pilot measures for an installation-date range' })
  @ApiOkResponse({ type: OperationsReport })
  operations(@CurrentActor() actor: Actor, @Query() query: OperationsQueryDto): Promise<OperationsReport> {
    return this.reports.operations(actor, query);
  }

  @Get('operations/jobs')
  @RequirePermissions('operations.read')
  @ApiOperation({ summary: 'C27 drill-down: the jobs behind one figure, counted with the same definition' })
  @ApiOkResponse({ type: OperationsJobPage })
  operationsJobs(@CurrentActor() actor: Actor, @Query() query: OperationsJobsQueryDto): Promise<OperationsJobPage> {
    return this.reports.operationsJobs(actor, query);
  }

  @Get('operations/export')
  @RequirePermissions('operations.export')
  @ApiOperation({ summary: 'C27 "Export CSV": KPIs, daily series, reasons and crew rows (audited as report.operations.exported)' })
  @ApiCsvResponse()
  async exportOperations(@CurrentActor() actor: Actor, @Query() query: OperationsQueryDto, @Res() res: Response): Promise<void> {
    const report = await this.reports.operations(actor, query);
    await exportCsv<OperationsExportRow>(res, this.audit, {
      entity: 'report.operations',
      entityType: 'report',
      filename: `operations_${report.range.from}_${report.range.to}`,
      filters: { from: report.range.from, to: report.range.to },
      summary: `Exported the operations report for ${report.range.from} to ${report.range.to}`,
      columns: [
        { header: 'Section', value: (r) => r.section },
        { header: 'Item', value: (r) => r.item },
        { header: 'Date', value: (r) => r.date, format: 'date' },
        { header: 'Value', value: (r) => r.value },
        { header: 'Submitted', value: (r) => r.submitted, format: 'integer' },
        { header: 'First pass', value: (r) => r.firstPass, format: 'integer' },
        { header: 'Returned', value: (r) => r.returned, format: 'integer' },
        { header: 'Median days', value: (r) => r.medianDays, format: 'number' },
      ],
      rows: operationsCsvRows(report),
      timeZone: report.range.timeZone,
      maxRows: await this.reports.csvMaxRows(),
    });
  }

  @Get('installations')
  @RequireAnyPermission('operations.read', 'reports.download')
  @ApiOperation({ summary: 'UI-12 installation reports: jobs installed in the range, newest first (company-wide with operations.read, else the jobs.read scope)' })
  @ApiOkResponse({ type: InstallationPage })
  installations(@CurrentActor() actor: Actor, @Query() query: InstallationsQueryDto): Promise<InstallationPage> {
    return this.reports.installations(actor, query);
  }

  @Get('installations/export')
  @RequirePermissions('operations.export')
  @ApiOperation({ summary: 'UI-12 "Export CSV" of the installation list (audited as report.installations.exported)' })
  @ApiCsvResponse()
  async exportInstallations(@CurrentActor() actor: Actor, @Query() query: OperationsQueryDto, @Res() res: Response): Promise<void> {
    const range = await this.reports.resolve(actor, query);
    await exportCsv<InstallationExportRow>(res, this.audit, {
      entity: 'report.installations',
      entityType: 'report',
      filename: `installations_${range.from}_${range.to}`,
      filters: { from: range.from, to: range.to },
      columns: [
        { header: 'Job number', value: (r) => r.jobNumber },
        { header: 'Installation date', value: (r) => r.installationDate, format: 'date' },
        { header: 'Customer', value: (r) => r.customerName },
        { header: 'Suburb', value: (r) => r.suburb },
        { header: 'State', value: (r) => r.state },
        { header: 'Type', value: (r) => r.jobType },
        { header: 'PV capacity (kW)', value: (r) => r.dcKw, format: 'number' },
        { header: 'Usable storage (kWh)', value: (r) => r.batteryUsableKwh, format: 'number' },
        { header: 'Est. STCs (indicative)', value: (r) => r.indicativeStcs, format: 'integer' },
        { header: 'Estimate', value: (r) => (r.estimateStatus === 'current' ? 'Current' : 'Unavailable') },
        { header: 'Status', value: (r) => statusLabel(r.status) },
        { header: 'Lead installer', value: (r) => r.leadInstaller },
      ],
      rows: (limit) => this.reports.installationExportRows(actor, { from: range.from, to: range.to }, limit),
      timeZone: range.timeZone,
      maxRows: await this.reports.csvMaxRows(),
    });
  }
}
