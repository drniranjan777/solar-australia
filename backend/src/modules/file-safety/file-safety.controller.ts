import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../../common/auth/decorators';
import { RequireStepUp } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { Idempotent } from '../../core/idempotency/idempotent.decorator';
import { DeleteQuarantinedFileDto, QuarantineQueryDto } from './dto/file-safety.dto';
import { QuarantinedFileItem, QuarantinePage, RescanResult } from './dto/file-safety.response';
import { FileSafetyService } from './file-safety.service';

const filePipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('quarantined_file', 'File not found.') });
const documentPipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('document', 'Document not found.') });

/** Quarantined uploads of the company. No route returns or signs a quarantined file. */
@ApiTags('File safety')
@Controller('file-safety')
export class FileSafetyController {
  constructor(private readonly safety: FileSafetyService) {}

  @Get('quarantine')
  @RequirePermissions('documents.review')
  @ApiOkResponse({ type: QuarantinePage })
  list(@CurrentActor() actor: Actor, @Query() query: QuarantineQueryDto): Promise<QuarantinePage> {
    return this.safety.list(actor, query);
  }

  @Post('documents/:documentId/rescan')
  @RequirePermissions('documents.review')
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'Scan a blocked document again (its first check failed, or its signature was a false alarm)' })
  @ApiOkResponse({ type: RescanResult })
  @ApiNotFoundResponse()
  @ApiUnprocessableEntityResponse({ description: 'RESCAN_NOT_NEEDED: the document is clean or still being checked.' })
  rescanDocument(@CurrentActor() actor: Actor, @Param('documentId', documentPipe) id: string): Promise<RescanResult> {
    return this.safety.rescanDocument(actor, id);
  }

  @Post('quarantine/:fileId/rescan')
  @RequirePermissions('documents.review')
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'Scan a quarantined file again; a clean answer releases it' })
  @ApiOkResponse({ type: RescanResult })
  @ApiNotFoundResponse()
  rescan(@CurrentActor() actor: Actor, @Param('fileId', filePipe) id: string): Promise<RescanResult> {
    return this.safety.rescanQuarantined(actor, id);
  }

  @Post('quarantine/:fileId/delete')
  @RequirePermissions('documents.review')
  @RequireStepUp()
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete the quarantined object for good; the record and its reason stay' })
  @ApiOkResponse({ type: QuarantinedFileItem })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'STALE_VERSION.' })
  remove(@CurrentActor() actor: Actor, @Param('fileId', filePipe) id: string, @Body() dto: DeleteQuarantinedFileDto): Promise<QuarantinedFileItem> {
    return this.safety.deleteQuarantined(actor, id, dto);
  }
}
