import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConflictResponse, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { NotFoundError } from '../../common/errors/app-errors';
import { CreateUploadDto, UploadContentDto } from './dto/team.dto';
import { UploadSessionResponse, UploadStateResponse } from './dto/team.response';
import { CREDENTIAL_DOCUMENT_MAX_BYTES } from './file-scan';
import { UploadsService } from './uploads.service';

const filePipe = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundError('Upload') });

/**
 * Upload sessions for credential documents (C25 drop zone). The browser declares the file (name, type,
 * size, SHA-256), PUTs the bytes to the returned path, then completes the upload to run the scan.
 */
@ApiTags('Files')
@Controller('files/uploads')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post()
  @RequireAnyPermission('team.invite', 'team.manage')
  @ApiOperation({ summary: 'Open an upload for a credential document (PDF, JPG or PNG, max 10 MB).' })
  @ApiCreatedResponse({ type: UploadSessionResponse })
  @ApiUnprocessableEntityResponse({ description: 'CONTENT_TYPE_REJECTED, FILE_TOO_LARGE.' })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateUploadDto): Promise<UploadSessionResponse> {
    return this.uploads.create(actor, dto);
  }

  @Put(':fileId/content')
  @RequireAnyPermission('team.invite', 'team.manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: CREDENTIAL_DOCUMENT_MAX_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadContentDto })
  @ApiOperation({ summary: 'Send the file bytes (multipart field "file"); size and SHA-256 must match the declaration.' })
  @ApiOkResponse({ type: UploadStateResponse })
  @ApiConflictResponse({ description: 'UPLOAD_CLOSED, UPLOAD_EXPIRED.' })
  content(@CurrentActor() actor: Actor, @Param('fileId', filePipe) fileId: string, @UploadedFile() file: { buffer: Buffer; size: number } | undefined): Promise<UploadStateResponse> {
    return this.uploads.content(actor, fileId, file);
  }

  @Post(':fileId/complete')
  @RequireAnyPermission('team.invite', 'team.manage')
  @HttpCode(200)
  @ApiOperation({ summary: 'Scan the uploaded file. scanStatus clean = ready to attach; rejected = upload another file.' })
  @ApiOkResponse({ type: UploadStateResponse })
  @ApiConflictResponse({ description: 'UPLOAD_INCOMPLETE.' })
  complete(@CurrentActor() actor: Actor, @Param('fileId', filePipe) fileId: string): Promise<UploadStateResponse> {
    return this.uploads.complete(actor, fileId);
  }
}
