import { Body, Controller, Get, Headers, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiAcceptedResponse, ApiConflictResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency';
import { GeneratePackDto } from './dto/reports.dto';
import { JobReportView, PackDetailView, PackGenerationAccepted, PackPreviewUrl, PackSignedUrl, PackSummary, ReportExportGate } from './dto/reports.response';
import { ReportsService } from './reports.service';

const jobPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('job', 'Job not found.') });
const versionPipe = new ParseIntPipe({ exceptionFactory: () => new NotFoundError('report_export', 'Pack not found.') });

/**
 * Report and export (MODULES row 30; company-admin-2 C19 / UI-JW-10, company-admin-3 C48). Job access
 * follows jobs.read (company or assigned scope); another company's job or pack is 404. The spec's
 * reports.view / reports.export map onto the catalogue's reports.generate / reports.download.
 */
@ApiTags('Reports')
@Controller('jobs/:jobId')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('report')
  @RequireAnyPermission('reports.generate', 'reports.download', 'jobs.approve', 'estimates.read', 'billing.read')
  @ApiOperation({ summary: 'C19: draft or approved pack cover, pack contents, approval readiness, fee quote / export state and every pack version' })
  @ApiOkResponse({ type: JobReportView })
  @ApiNotFoundResponse()
  report(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<JobReportView> {
    return this.reports.report(actor, jobId);
  }

  @Get('report/preview')
  @RequireAnyPermission('reports.generate', 'reports.download', 'jobs.approve')
  @ApiOperation({ summary: 'C19 sheet / UI-JW-10: signed URL of a DRAFT-watermarked PDF preview of the current revision (logged; never billed)' })
  @ApiOkResponse({ type: PackPreviewUrl })
  @ApiNotFoundResponse()
  preview(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<PackPreviewUrl> {
    return this.reports.preview(actor, jobId);
  }

  @Post('billing-events')
  @HttpCode(200)
  @Idempotent()
  @RequirePermissions('billing.checkout')
  @ApiOperation({ summary: 'C19 "Review payment": create or reuse the export (or delta) billing event of the approved revision; returns the export gate with checkoutPath' })
  @ApiOkResponse({ type: ReportExportGate })
  @ApiConflictResponse({ description: 'PAYMENT_PENDING' })
  @ApiUnprocessableEntityResponse({ description: 'ESTIMATE_UNAVAILABLE' })
  billingEvent(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<ReportExportGate> {
    return this.reports.ensureBillingEvent(actor, jobId);
  }

  @Get('reports')
  @RequireAnyPermission('reports.generate', 'reports.download')
  @ApiOperation({ summary: 'Evidence packs of a job, newest first' })
  @ApiOkResponse({ type: [PackSummary] })
  list(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string): Promise<PackSummary[]> {
    return this.reports.list(actor, jobId);
  }

  @Post('reports')
  @HttpCode(202)
  @Idempotent()
  @RequirePermissions('reports.generate')
  @ApiOperation({ summary: 'Generate the final pack of a paid or covered export (retry-safe; reuses the same billing event; never charges)' })
  @ApiAcceptedResponse({ type: PackGenerationAccepted })
  @ApiConflictResponse({ description: 'EXPORT_LOCKED (payment required)' })
  generate(
    @CurrentActor() actor: Actor,
    @Param('jobId', jobPipe) jobId: string,
    @Body() dto: GeneratePackDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<PackGenerationAccepted> {
    return this.reports.generate(actor, jobId, dto.billingEventId, idempotencyKey);
  }

  @Get('reports/:version')
  @RequirePermissions('reports.download')
  @ApiOperation({ summary: 'C48: pack metadata, frozen cover, report index, latest version and billing state' })
  @ApiOkResponse({ type: PackDetailView })
  @ApiNotFoundResponse()
  detail(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('version', versionPipe) version: number): Promise<PackDetailView> {
    return this.reports.detail(actor, jobId, version);
  }

  @Post('reports/:version/download-url')
  @HttpCode(200)
  @RequirePermissions('reports.download')
  @ApiOperation({ summary: 'C48 / C19 "Download pack": signed URL (about 5 min), logged and audited; repeat downloads are free' })
  @ApiOkResponse({ type: PackSignedUrl })
  @ApiConflictResponse({ description: 'EXPORT_LOCKED, PACK_NOT_READY' })
  downloadUrl(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('version', versionPipe) version: number): Promise<PackSignedUrl> {
    return this.reports.downloadUrl(actor, jobId, version);
  }

  @Post('reports/:version/generate')
  @HttpCode(202)
  @RequireAnyPermission('reports.generate', 'reports.download')
  @ApiOperation({ summary: 'C23 / C19 "Retry generation" of a failed pack: same pack, same billing event, no charge' })
  @ApiAcceptedResponse({ type: PackGenerationAccepted })
  @ApiConflictResponse({ description: 'ALREADY_GENERATED, PACK_SUPERSEDED' })
  retry(@CurrentActor() actor: Actor, @Param('jobId', jobPipe) jobId: string, @Param('version', versionPipe) version: number): Promise<PackGenerationAccepted> {
    return this.reports.retry(actor, jobId, version);
  }
}
