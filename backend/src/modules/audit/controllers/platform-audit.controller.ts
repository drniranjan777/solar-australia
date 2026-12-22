import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions } from '../../../common/auth/decorators';
import { ApiCsvResponse, CSV_MAX_ROWS, exportCsv } from '../../../common/http/csv';
import { AuditService } from '../../../core/audit/audit.service';
import { ACTOR_KIND_LABELS, MODULE_LABELS, SOURCE_LABELS } from '../audit-classification';
import { AuditEventsService, type AuditExportRow } from '../audit-events.service';
import { AuditEventQueryDto, LocationAccessQueryDto } from '../dto/audit-query.dto';
import { AuditChainIntegrity, AuditEventDetail, AuditEventPage, LocationAccessItem, LocationAccessPage } from '../dto/audit.response';

/** Activity log of the Super Admin portal (S18, S18-A, UI-10) and the location access log (BRD p14). */
@ApiTags('Platform activity')
@Controller('platform')
export class PlatformAuditController {
  constructor(
    private readonly events: AuditEventsService,
    private readonly audit: AuditService,
  ) {}

  @Get('audit-events')
  @RequirePermissions('platform.audit.read')
  @ApiOperation({ summary: 'S18 activity log: administrative changes, security events and redacted provider events' })
  @ApiOkResponse({ type: AuditEventPage })
  list(@Query() query: AuditEventQueryDto): Promise<AuditEventPage> {
    return this.events.listPlatform(query);
  }

  @Get('audit-events/export')
  @RequirePermissions('platform.audit.read')
  @ApiOperation({ summary: 'S18 "Export CSV" with the same filters (audited as audit.exported)' })
  @ApiCsvResponse()
  async export(@Query() query: AuditEventQueryDto, @Res() res: Response): Promise<void> {
    const timeZone = await this.events.readerTimezone({ kind: 'platform' });
    await exportCsv<AuditExportRow>(res, this.audit, {
      entity: 'audit',
      entityType: 'audit_log',
      filename: 'activity-log',
      filters: { ...query },
      companyId: null,
      columns: [
        { header: 'Occurred (local)', value: (r) => r.occurredAt, format: 'datetime' },
        { header: 'Occurred (UTC)', value: (r) => r.occurredAt },
        { header: 'Actor', value: (r) => r.actorDisplay },
        { header: 'Actor type', value: (r) => ACTOR_KIND_LABELS[r.actorKind] ?? r.actorKind },
        { header: 'Module', value: (r) => (r.module ? (MODULE_LABELS as Record<string, string>)[r.module] : '') },
        { header: 'Action', value: (r) => r.actionLabel },
        { header: 'Action key', value: (r) => r.action },
        { header: 'Reference', value: (r) => r.reference },
        { header: 'Company code', value: (r) => r.companyCode },
        { header: 'Result', value: (r) => r.result },
        { header: 'Reason', value: (r) => r.reason },
        { header: 'Source', value: (r) => (r.source ? (SOURCE_LABELS as Record<string, string>)[r.source] : '') },
        { header: 'Correlation ID', value: (r) => r.correlationId },
        { header: 'Changes', value: (r) => r.changesJson },
      ],
      rows: async (limit) => (await this.events.exportRows({ kind: 'platform' }, query, limit)).rows,
      timeZone,
      maxRows: CSV_MAX_ROWS,
    });
  }

  @Get('audit-events/integrity')
  @RequirePermissions('platform.audit.read')
  @ApiOperation({ summary: 'Verifies the whole tamper-evident chain and reports the first broken entry' })
  @ApiOkResponse({ type: AuditChainIntegrity })
  integrity(): Promise<AuditChainIntegrity> {
    return this.events.verifyChain();
  }

  @Get('audit-events/:eventId')
  @RequirePermissions('platform.audit.read')
  @ApiOperation({ summary: 'S18-A activity event: changes, details, hash-chain status, provider event or message' })
  @ApiOkResponse({ type: AuditEventDetail })
  @ApiNotFoundResponse({ description: 'This event does not exist or is outside your access.' })
  detail(@Param('eventId') eventId: string): Promise<AuditEventDetail> {
    return this.events.detailPlatform(eventId);
  }

  @Get('location-access')
  @RequirePermissions('platform.audit.read')
  @ApiOperation({ summary: 'Location data access log across companies (BRD p14)' })
  @ApiOkResponse({ type: LocationAccessPage })
  locationAccess(@Query() query: LocationAccessQueryDto): Promise<LocationAccessPage> {
    return this.events.locationAccess({ kind: 'platform' }, query);
  }

  @Get('location-access/export')
  @RequirePermissions('platform.audit.read')
  @ApiOperation({ summary: 'CSV of the location data access log (audited as location_access.exported)' })
  @ApiCsvResponse()
  async exportLocationAccess(@Query() query: LocationAccessQueryDto, @Res() res: Response): Promise<void> {
    const timeZone = await this.events.readerTimezone({ kind: 'platform' });
    await exportCsv<LocationAccessItem>(res, this.audit, {
      entity: 'location_access',
      entityType: 'location_access_log',
      filename: 'location-access-log',
      filters: { ...query },
      companyId: null,
      columns: locationColumns(true),
      rows: async (limit) => (await this.events.locationAccess({ kind: 'platform' }, query, limit)).items,
      timeZone,
    });
  }
}

/** CSV columns of the location access log (company code only in the platform export). */
export function locationColumns(withCompany: boolean) {
  const columns: Array<{ header: string; value: (r: LocationAccessItem) => unknown; format?: 'datetime' | 'integer' }> = [
    { header: 'Occurred (local)', value: (r) => r.occurredAt, format: 'datetime' },
    { header: 'Occurred (UTC)', value: (r) => r.occurredAt },
  ];
  if (withCompany) columns.push({ header: 'Company code', value: (r) => r.companyCode });
  columns.push(
    { header: 'Actor', value: (r) => r.actorDisplay },
    { header: 'Actor type', value: (r) => r.actorType },
    { header: 'Job', value: (r) => r.jobNumber },
    { header: 'Record type', value: (r) => r.subjectType },
    { header: 'Records', value: (r) => r.itemCount, format: 'integer' },
    { header: 'Data', value: (r) => r.dataKinds.join('; ') },
    { header: 'Purpose', value: (r) => r.purpose },
    { header: 'Endpoint', value: (r) => r.endpoint },
    { header: 'Support grant', value: (r) => r.supportGrantId },
    { header: 'Correlation ID', value: (r) => r.correlationId },
  );
  return columns;
}
