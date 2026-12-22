import { Controller, Get, HttpCode, Param, Put, Req, Res, StreamableFile } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../../common/auth/decorators';
import { NotFoundError } from '../../common/errors/app-errors';
import { StorageService } from './storage.service';

/**
 * Serves the local storage driver's signed URLs (development and single-server deployments): downloads
 * (GET /files/:token) and direct uploads (PUT /files/direct-uploads/:token, a whole object or one
 * multipart part, answered with an ETag header like S3). With STORAGE_DRIVER=s3 the URLs point at S3 and
 * these routes answer 404. Access is checked and logged when a URL is issued, not here; the token itself
 * limits key, size, type, SHA-256 and lifetime.
 */
@ApiExcludeController()
@Controller('files')
export class FilesController {
  constructor(private readonly storage: StorageService) {}

  @Public()
  @Get(':token')
  async download(@Param('token') token: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    if (this.storage.driver.name !== 'local') throw new NotFoundError('Link', 'This download link is not valid.');
    const link = this.storage.verifyLocalLink(token);
    const info = await this.storage.head(link.k);
    if (!info) throw new NotFoundError('File', 'The file could not be found.');
    const filename = link.f?.replace(/["\\\r\n]/g, '_');
    res.setHeader('Content-Type', link.t ?? info.contentType ?? 'application/octet-stream');
    res.setHeader('Content-Length', String(info.size));
    res.setHeader('Content-Disposition', filename ? `${link.d}; filename="${filename}"` : link.d);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(await this.storage.getStream(link.k));
  }

  @Public()
  @Put('direct-uploads/:token')
  @HttpCode(200)
  async upload(@Param('token') token: string, @Req() req: Request & { rawBody?: Buffer }, @Res({ passthrough: true }) res: Response): Promise<{ etag: string; size: number }> {
    if (this.storage.driver.name !== 'local') throw new NotFoundError('Link', 'This upload link is not valid.');
    // JSON and form bodies were already consumed by the body parsers (rawBody keeps the bytes); anything else is still a stream.
    const body = req.rawBody ?? (req.readableEnded ? Buffer.alloc(0) : req);
    const result = await this.storage.receiveLocalUpload(token, body, req.headers['content-type']);
    res.setHeader('ETag', result.etag);
    res.setHeader('Cache-Control', 'no-store');
    return result;
  }
}
