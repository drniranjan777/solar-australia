import { Injectable } from '@nestjs/common';
import type { Actor } from '../../common/context/request-context';
import { pendingSlice } from '../../common/errors/pending-slice';
import type { DataExportsQueryDto } from './dto/data-exports.dto';
import type { DataExportDownload, DataExportItem, DataExportPage } from './dto/data-exports.response';

/** Background CSV exports (BRD p13; C02, C30, C27, S18, UI-11). A person sees and downloads only their own. */
@Injectable()
export class DataExportsService {
  async list(_actor: Actor, _query: DataExportsQueryDto): Promise<DataExportPage> {
    return pendingSlice('billingReports');
  }

  async get(_actor: Actor, _id: string): Promise<DataExportItem> {
    return pendingSlice('billingReports');
  }

  async downloadUrl(_actor: Actor, _id: string): Promise<DataExportDownload> {
    return pendingSlice('billingReports');
  }
}
