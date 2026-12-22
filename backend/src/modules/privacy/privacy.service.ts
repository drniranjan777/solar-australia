import { Injectable } from '@nestjs/common';
import type { Actor } from '../../common/context/request-context';
import { pendingSlice } from '../../common/errors/pending-slice';
import type { PageQueryDto } from '../../common/http/pagination';
import type {
  CreatePrivacyRequestDto,
  DecidePrivacyRequestDto,
  LegalHoldQueryDto,
  PlaceLegalHoldDto,
  PrivacyRequestQueryDto,
  PrivacyVersionDto,
  RecordDisclosureDto,
  ReleaseLegalHoldDto,
  VerifyIdentityDto,
} from './dto/privacy.dto';
import type {
  DisclosureItem,
  DisclosurePage,
  LegalHoldItem,
  LegalHoldPage,
  PrivacyApproverList,
  PrivacyDownload,
  PrivacyRequestDetail,
  PrivacyRequestPage,
  RetentionSchedule,
} from './dto/privacy.response';

const SLICE = 'privacyRecords';

/** Personal-data requests, legal holds, disclosures and the retention schedule (BRD p14). */
@Injectable()
export class PrivacyService {
  async list(_actor: Actor, _query: PrivacyRequestQueryDto): Promise<PrivacyRequestPage> {
    return pendingSlice(SLICE);
  }

  async get(_actor: Actor, _id: string): Promise<PrivacyRequestDetail> {
    return pendingSlice(SLICE);
  }

  async create(_actor: Actor, _dto: CreatePrivacyRequestDto): Promise<PrivacyRequestDetail> {
    return pendingSlice(SLICE);
  }

  async verifyIdentity(_actor: Actor, _id: string, _dto: VerifyIdentityDto): Promise<PrivacyRequestDetail> {
    return pendingSlice(SLICE);
  }

  async submit(_actor: Actor, _id: string, _dto: PrivacyVersionDto): Promise<PrivacyRequestDetail> {
    return pendingSlice(SLICE);
  }

  async approve(_actor: Actor, _id: string, _dto: DecidePrivacyRequestDto): Promise<PrivacyRequestDetail> {
    return pendingSlice(SLICE);
  }

  async reject(_actor: Actor, _id: string, _dto: DecidePrivacyRequestDto): Promise<PrivacyRequestDetail> {
    return pendingSlice(SLICE);
  }

  async withdraw(_actor: Actor, _id: string, _dto: DecidePrivacyRequestDto): Promise<PrivacyRequestDetail> {
    return pendingSlice(SLICE);
  }

  async complete(_actor: Actor, _id: string, _dto: PrivacyVersionDto): Promise<PrivacyRequestDetail> {
    return pendingSlice(SLICE);
  }

  async packageUrl(_actor: Actor, _id: string): Promise<PrivacyDownload> {
    return pendingSlice(SLICE);
  }

  async approvers(_actor: Actor): Promise<PrivacyApproverList> {
    return pendingSlice(SLICE);
  }

  async holds(_actor: Actor, _query: LegalHoldQueryDto): Promise<LegalHoldPage> {
    return pendingSlice(SLICE);
  }

  async placeHold(_actor: Actor, _dto: PlaceLegalHoldDto): Promise<LegalHoldItem> {
    return pendingSlice(SLICE);
  }

  async releaseHold(_actor: Actor, _id: string, _dto: ReleaseLegalHoldDto): Promise<LegalHoldItem> {
    return pendingSlice(SLICE);
  }

  async disclosures(_actor: Actor, _query: PageQueryDto): Promise<DisclosurePage> {
    return pendingSlice(SLICE);
  }

  async recordDisclosure(_actor: Actor, _dto: RecordDisclosureDto): Promise<DisclosureItem> {
    return pendingSlice(SLICE);
  }

  async retention(_actor: Actor): Promise<RetentionSchedule> {
    return pendingSlice(SLICE);
  }
}
