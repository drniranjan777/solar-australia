import { type RawBodyRequest, Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiNoContentResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../../common/auth/decorators';
import { MessageReceiptsService } from './message-receipts.service';

/** Delivery receipts of the SMS provider. The caller is trusted only through its request signature. */
@ApiTags('Webhooks')
@Controller('webhooks/messages')
export class MessageWebhooksController {
  constructor(private readonly receipts: MessageReceiptsService) {}

  @Post('twilio')
  @Public()
  @SkipThrottle()
  @HttpCode(204)
  @ApiOperation({ summary: 'Twilio status callback (form encoded; X-Twilio-Signature verified; repeats are harmless)' })
  @ApiHeader({ name: 'X-Twilio-Signature', required: true })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ description: 'WEBHOOK_SIGNATURE_INVALID.' })
  async twilio(@Req() req: RawBodyRequest<Request>, @Headers('x-twilio-signature') signature?: string): Promise<void> {
    await this.receipts.twilio(req, signature);
  }
}
