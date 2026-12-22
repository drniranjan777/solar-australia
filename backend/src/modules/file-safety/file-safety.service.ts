import { Injectable } from '@nestjs/common';
import type { Actor } from '../../common/context/request-context';
import { pendingSlice } from '../../common/errors/pending-slice';
import type { DeleteQuarantinedFileDto, QuarantineQueryDto } from './dto/file-safety.dto';
import type { QuarantinedFileItem, QuarantinePage, RescanResult } from './dto/file-safety.response';

/** Scan records, quarantine and rescans of uploaded documents (BRD p13). */
@Injectable()
export class FileSafetyService {
  async list(_actor: Actor, _query: QuarantineQueryDto): Promise<QuarantinePage> {
    return pendingSlice('integrations');
  }

  async rescanDocument(_actor: Actor, _documentId: string): Promise<RescanResult> {
    return pendingSlice('integrations');
  }

  async rescanQuarantined(_actor: Actor, _id: string): Promise<RescanResult> {
    return pendingSlice('integrations');
  }

  async deleteQuarantined(_actor: Actor, _id: string, _dto: DeleteQuarantinedFileDto): Promise<QuarantinedFileItem> {
    return pendingSlice('integrations');
  }
}
