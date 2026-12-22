import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { DataExportsService } from './data-exports.service';
import { DataExportsQueryDto } from './dto/data-exports.dto';
import { DataExportDownload, DataExportItem, DataExportPage } from './dto/data-exports.response';

const exportPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('data_export', 'Export not found.') });

/** Permissions of the company exports that can run in the background; the service re-checks the export's own. */
export const COMPANY_EXPORT_PERMISSIONS = ['reports.download', 'activity.export', 'operations.export', 'billing.invoices', 'billing.read'] as const;
export const PLATFORM_EXPORT_PERMISSIONS = ['platform.audit.read', 'platform.reports.read', 'platform.ledger.read', 'platform.communications.manage'] as const;

@ApiTags('Data exports')
@Controller('data-exports')
export class DataExportsController {
  constructor(private readonly exports: DataExportsService) {}

  @Get()
  @RequireAnyPermission(...COMPANY_EXPORT_PERMISSIONS)
  @ApiOperation({ summary: 'My background exports, newest first' })
  @ApiOkResponse({ type: DataExportPage })
  list(@CurrentActor() actor: Actor, @Query() query: DataExportsQueryDto): Promise<DataExportPage> {
    return this.exports.list(actor, query);
  }

  @Get(':exportId')
  @RequireAnyPermission(...COMPANY_EXPORT_PERMISSIONS)
  @ApiOkResponse({ type: DataExportItem })
  @ApiNotFoundResponse()
  get(@CurrentActor() actor: Actor, @Param('exportId', exportPipe) id: string): Promise<DataExportItem> {
    return this.exports.get(actor, id);
  }

  @Get(':exportId/download-url')
  @RequireAnyPermission(...COMPANY_EXPORT_PERMISSIONS)
  @ApiOperation({ summary: 'Short-lived link to the file (audited; the export permission is checked again)' })
  @ApiOkResponse({ type: DataExportDownload })
  @ApiNotFoundResponse()
  @ApiUnprocessableEntityResponse({ description: 'EXPORT_NOT_READY, EXPORT_EXPIRED.' })
  download(@CurrentActor() actor: Actor, @Param('exportId', exportPipe) id: string): Promise<DataExportDownload> {
    return this.exports.downloadUrl(actor, id);
  }
}

@ApiTags('Data exports (platform)')
@Controller('platform/data-exports')
export class PlatformDataExportsController {
  constructor(private readonly exports: DataExportsService) {}

  @Get()
  @RequireAnyPermission(...PLATFORM_EXPORT_PERMISSIONS)
  @ApiOkResponse({ type: DataExportPage })
  list(@CurrentActor() actor: Actor, @Query() query: DataExportsQueryDto): Promise<DataExportPage> {
    return this.exports.list(actor, query);
  }

  @Get(':exportId')
  @RequireAnyPermission(...PLATFORM_EXPORT_PERMISSIONS)
  @ApiOkResponse({ type: DataExportItem })
  @ApiNotFoundResponse()
  get(@CurrentActor() actor: Actor, @Param('exportId', exportPipe) id: string): Promise<DataExportItem> {
    return this.exports.get(actor, id);
  }

  @Get(':exportId/download-url')
  @RequireAnyPermission(...PLATFORM_EXPORT_PERMISSIONS)
  @ApiOkResponse({ type: DataExportDownload })
  @ApiNotFoundResponse()
  @ApiUnprocessableEntityResponse({ description: 'EXPORT_NOT_READY, EXPORT_EXPIRED.' })
  download(@CurrentActor() actor: Actor, @Param('exportId', exportPipe) id: string): Promise<DataExportDownload> {
    return this.exports.downloadUrl(actor, id);
  }
}
