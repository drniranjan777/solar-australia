import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConflictResponse, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentActor, RequirePermissions } from '../../../common/auth/decorators';
import { RequireStepUp } from '../../../common/auth/step-up';
import type { Actor } from '../../../common/context/request-context';
import { ApiCsvResponse, exportCsv, writeCsv } from '../../../common/http/csv';
import { AuditService } from '../../../core/audit/audit.service';
import { Idempotent } from '../../../core/idempotency/idempotent.decorator';
import { EXPORT_COLUMNS } from '../catalogue.constants';
import { CancelImportQueryDto, ImportIssueQueryDto, ImportListQueryDto, ImportMappingDto, ImportUploadDto, ImportVersionDto } from '../dto/import.dto';
import { ImportChangePage, ImportCommitResult, ImportDetail, ImportIssueItem, ImportIssuePage, ImportPage } from '../dto/import.response';
import { ImportsService, type UploadedCsv } from '../imports.service';

const READ = 'platform.catalogue.read';
/** The spec's platform.catalogue.import maps to the manage permission (no separate import permission exists). */
const MANAGE = 'platform.catalogue.manage';

/** S10 Import equipment and S24 Confirm import. */
@ApiTags('Platform catalogue')
@Controller('platform/catalogue/imports')
export class PlatformImportsController {
  constructor(
    private readonly imports: ImportsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'Import history, newest first.' })
  @ApiOkResponse({ type: ImportPage })
  list(@Query() query: ImportListQueryDto): Promise<ImportPage> {
    return this.imports.list(query);
  }

  @Get('template')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S10 "CSV template": header row of the import columns (UTF-8 CSV).' })
  @ApiCsvResponse()
  async template(@Res() res: Response): Promise<void> {
    await writeCsv<Record<string, never>>(res, {
      filename: 'equipment-template',
      columns: EXPORT_COLUMNS.map((column) => ({ header: column, value: () => '' })),
      rows: [],
    });
  }

  @Post()
  @RequirePermissions(MANAGE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 32 * 1024 * 1024, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: ImportUploadDto })
  @ApiOperation({
    summary: 'S10 upload a CSV (validated immediately). With supersedesImportId the earlier batch becomes superseded. Unreadable files are kept as a failed batch.',
  })
  @ApiCreatedResponse({ type: ImportDetail })
  @ApiConflictResponse({ description: 'DUPLICATE_SOURCE: the same file was already published (details.importId, reference, committedAt).' })
  @ApiUnprocessableEntityResponse({ description: 'FILE_TOO_LARGE, IMPORT_NOT_REPLACEABLE.' })
  upload(@CurrentActor() actor: Actor, @Body() dto: ImportUploadDto, @UploadedFile() file: UploadedCsv | undefined): Promise<ImportDetail> {
    return this.imports.upload(actor, file, dto.supersedesImportId);
  }

  @Get(':importId')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S10/S24 batch: status, counts, column mapping, staleness, replay and licence state.' })
  @ApiOkResponse({ type: ImportDetail })
  get(@Param('importId', ParseUUIDPipe) importId: string): Promise<ImportDetail> {
    return this.imports.get(importId);
  }

  @Get(':importId/issues')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S10 "Rows needing attention": blocking errors first, then warnings.' })
  @ApiOkResponse({ type: ImportIssuePage })
  issues(@Param('importId', ParseUUIDPipe) importId: string, @Query() query: ImportIssueQueryDto): Promise<ImportIssuePage> {
    return this.imports.issues(importId, query);
  }

  @Get(':importId/errors/export')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S10 "Export errors" (row, model, column, problem, correction, original value). Audited.' })
  @ApiCsvResponse()
  async exportErrors(@Param('importId', ParseUUIDPipe) importId: string, @Res() res: Response): Promise<void> {
    const { reference, items } = await this.imports.allIssues(importId);
    await exportCsv<ImportIssueItem>(res, this.audit, {
      entity: 'catalogue.import.errors',
      entityType: 'catalogue_import',
      filename: `${reference}-errors`,
      filters: { importId },
      companyId: null,
      summary: `Exported the row errors of ${reference}`,
      columns: [
        { header: 'Row', value: (r) => r.rowNo, format: 'integer' },
        { header: 'Model', value: (r) => r.model },
        { header: 'Column', value: (r) => r.column ?? '' },
        { header: 'Severity', value: (r) => (r.severity === 'error' ? 'Blocked' : 'Warning') },
        { header: 'Problem', value: (r) => r.problem },
        { header: 'Correction', value: (r) => r.correction },
        { header: 'Original value', value: (r) => r.originalValue ?? '' },
      ],
      rows: items,
    });
  }

  @Get(':importId/changes')
  @RequirePermissions(READ)
  @ApiOperation({ summary: 'S24 change log: new products first, then by product and column.' })
  @ApiOkResponse({ type: ImportChangePage })
  changes(@Param('importId', ParseUUIDPipe) importId: string, @Query() query: ImportListQueryDto): Promise<ImportChangePage> {
    return this.imports.changes(importId, query);
  }

  @Put(':importId/mapping')
  @RequirePermissions(MANAGE)
  @ApiOperation({ summary: 'S10 "Apply mapping": map every file column, then revalidate.' })
  @ApiOkResponse({ type: ImportDetail })
  mapping(@CurrentActor() actor: Actor, @Param('importId', ParseUUIDPipe) importId: string, @Body() dto: ImportMappingDto): Promise<ImportDetail> {
    return this.imports.applyMapping(actor, importId, dto);
  }

  @Post(':importId/revalidate')
  @RequirePermissions(MANAGE)
  @HttpCode(200)
  @ApiOperation({ summary: 'S24 "Validate again" against the current catalogue (after 409 IMPORT_STALE).' })
  @ApiOkResponse({ type: ImportDetail })
  revalidate(@CurrentActor() actor: Actor, @Param('importId', ParseUUIDPipe) importId: string, @Body() dto: ImportVersionDto): Promise<ImportDetail> {
    return this.imports.revalidate(actor, importId, dto.rowVersion);
  }

  @Post(':importId/commit')
  @RequirePermissions(MANAGE)
  @RequireStepUp()
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({
    summary:
      'S24 "Publish batch": once per batch and per source file. 409 IMPORT_STALE; 422 IMPORT_BLOCKED, IMPORT_ALREADY_PUBLISHED, PRODUCT_DATA_LICENCE_REQUIRED. Step-up required.',
  })
  @ApiOkResponse({ type: ImportCommitResult })
  commit(
    @CurrentActor() actor: Actor,
    @Param('importId', ParseUUIDPipe) importId: string,
    @Body() dto: ImportVersionDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<ImportCommitResult> {
    return this.imports.commit(actor, importId, dto.rowVersion, idempotencyKey?.trim().toLowerCase() || undefined);
  }

  @Delete(':importId')
  @RequirePermissions(MANAGE)
  @ApiOperation({ summary: 'S10 "Cancel": the batch is closed; the file is kept for audit.' })
  @ApiOkResponse({ type: ImportDetail })
  cancel(@CurrentActor() actor: Actor, @Param('importId', ParseUUIDPipe) importId: string, @Query() query: CancelImportQueryDto): Promise<ImportDetail> {
    return this.imports.cancel(actor, importId, query.reason);
  }
}
