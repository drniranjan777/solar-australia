import { type RawBodyRequest, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { pendingSlice } from '../../common/errors/pending-slice';

/** Moves a sent message to delivered, bounced or failed from the provider's signed receipt. */
@Injectable()
export class MessageReceiptsService {
  async twilio(_req: RawBodyRequest<Request>, _signature: string | undefined): Promise<void> {
    return pendingSlice('integrations');
  }
}
