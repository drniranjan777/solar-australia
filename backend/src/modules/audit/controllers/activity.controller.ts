import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentActor, RequirePermissions } from '../../../common/auth/decorators';
import type { Actor } from '../../../common/context/request-context';
import { ApiCsvResponse, exportCsv } from '../../../common/http/csv';
import { DEFAULT_TIMEZONE } from '../../../common/utils/dates';
import { AuditService } from '../../../core/audit/audit.service';
import { MODULE_LABELS } from '../audit-classification';
import { AuditEventsService, type AuditExportRow } from '../audit-events.service';
import { ActivityQueryDto, LocationAccessQueryDto } from '../dto/audit-query.dto';
import { ActivityPage, LocationAccessItem, LocationAccessPage } from '../dto/audit.response';
import { locationColumns } from './platform-audit.controller';

/**
 * Company activity log (C30): the tenant's own immutable history, company-wide or for one job
 * (?jobId=), and its location data access log (BRD p14). The tenant comes from the session only.
 */
@ApiTags('Activity')
@Controller('activity')
export class ActivityController {
  constructor(
    private readonly events: AuditEventsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions('activity.read')
  @ApiOperation({ summary: 'C30 activity: company-wide or one job (?jobId=)' })
  @ApiOkResponse({ type: ActivityPage })
  list(@CurrentActor() actor: Actor, @Query() query: ActivityQueryDto): Promise<ActivityPage> {
    return this.events.listCompany(actor.companyId!, actor.companyTimezone, query);
  }

  @Get('export')
  @RequirePermissions('activity.export')
  @ApiOperation({ summary: 'C30 "Export CSV" with the same filters (audited as activity.exported)' })
  @ApiCsvResponse()
  async export(@CurrentActor() actor: Actor, @Query() query: ActivityQueryDto, @Res() res: Response): Promise<void> {
    const reader = { kind: 'company' as const, companyId: actor.companyId!, timezone: actor.companyTimezone };
    const timeZone = await this.events.readerTimezone(reader);
    await exportCsv<AuditExportRow>(res, this.audit, {
      entity: 'activity',
      entityType: 'audit_log',
      filename: query.jobId ? 'job-activity' : 'activity',
      filters: { ...query },
      columns: [
        { header: 'Occurred (local)', value: (r) => r.occurredAt, format: 'datetime' },
        { header: 'Time zone', value: () => timeZone ?? DEFAULT_TIMEZONE },
        { header: 'Occurred (UTC)', value: (r) => r.occurredAt },
        { header: 'Job', value: (r) => r.jobNumber },
        { header: 'Actor', value: (r) => r.actorDisplay },
        { header: 'Event type', value: (r) => (r.module ? (MODULE_LABELS as Record<string, string>)[r.module] : '') },
        { header: 'Event', value: (r) => r.actionLabel },
        { header: 'Subject', value: (r) => r.reference },
        { header: 'Result', value: (r) => r.result },
        { header: 'Reason', value: (r) => r.reason },
        { header: 'Correlation ID', value: (r) => r.correlationId },
      ],
      rows: async (limit) => (await this.events.exportRows(reader, query, limit)).rows,
      timeZone,
    });
  }

  @Get('location-access')
  @RequirePermissions('activity.read')
  @ApiOperation({ summary: 'Who read this company’s location data (coordinates, maps, distances; BRD p14)' })
  @ApiOkResponse({ type: LocationAccessPage })
  locationAccess(@CurrentActor() actor: Actor, @Query() query: LocationAccessQueryDto): Promise<LocationAccessPage> {
    return this.events.locationAccess({ kind: 'company', companyId: actor.companyId!, timezone: actor.companyTimezone }, query);
  }

  @Get('location-access/export')
  @RequirePermissions('activity.export')
  @ApiOperation({ summary: 'CSV of this company’s location data access log' })
  @ApiCsvResponse()
  async exportLocationAccess(@CurrentActor() actor: Actor, @Query() query: LocationAccessQueryDto, @Res() res: Response): Promise<void> {
    const reader = { kind: 'company' as const, companyId: actor.companyId!, timezone: actor.companyTimezone };
    const timeZone = await this.events.readerTimezone(reader);
    await exportCsv<LocationAccessItem>(res, this.audit, {
      entity: 'location_access',
      entityType: 'location_access_log',
      filename: 'location-access-log',
      filters: { ...query },
      columns: locationColumns(false),
      rows: async (limit) => (await this.events.locationAccess(reader, query, limit)).items,
      timeZone,
    });
  }
}
