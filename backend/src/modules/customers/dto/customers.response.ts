import { ApiProperty } from '@nestjs/swagger';
import { PagedResponse } from '../../../common/http/pagination';
import {
  CUSTOMER_CONTACT_CHANNELS,
  CUSTOMER_MISSING_CHANNEL_REASONS,
  CUSTOMER_TYPES,
  JOB_STATUSES,
  SITE_GEOCODE_STATUSES,
  SITE_PIN_SOURCES,
  SITE_PIN_STATUSES,
  WIZARD_STEPS,
} from '../../../database/schema/work';
import { JOB_TYPES } from '../../../database/schema/_common';

export class MissingChannelReasonView {
  @ApiProperty({ enum: CUSTOMER_MISSING_CHANNEL_REASONS })
  code!: string;
  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
}

export class MissingChannelReasonsView {
  @ApiProperty({ type: MissingChannelReasonView, nullable: true })
  phone!: MissingChannelReasonView | null;
  @ApiProperty({ type: MissingChannelReasonView, nullable: true })
  mobile!: MissingChannelReasonView | null;
  @ApiProperty({ type: MissingChannelReasonView, nullable: true })
  email!: MissingChannelReasonView | null;
}

export class JobRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ example: 'SL-1048' })
  jobNumber!: string;
  @ApiProperty({ enum: JOB_STATUSES })
  status!: string;
  @ApiProperty({ enum: WIZARD_STEPS })
  wizardStep!: string;
}

export class SiteSummaryView {
  @ApiProperty({ type: String, nullable: true, example: 'Brighton' })
  suburb!: string | null;
  @ApiProperty({ example: 1 })
  count!: number;
}

export class CustomerListItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Amelia Park' })
  displayName!: string | null;
  @ApiProperty({ enum: CUSTOMER_TYPES })
  type!: string;
  @ApiProperty({ type: SiteSummaryView, nullable: true })
  siteSummary!: SiteSummaryView | null;
  @ApiProperty({ type: String, nullable: true, description: 'Null when hidden (no customers.contact_details) or not recorded.' })
  email!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'E.164.' })
  mobile!: string | null;
  @ApiProperty({ type: String, nullable: true, enum: CUSTOMER_MISSING_CHANNEL_REASONS })
  mobileMissingReason!: string | null;
  @ApiProperty({ type: JobRef, nullable: true })
  latestJob!: JobRef | null;
  @ApiProperty({ example: 1 })
  jobCount!: number;
  @ApiProperty()
  archived!: boolean;
}

export class CustomerPage extends PagedResponse<CustomerListItem> {
  @ApiProperty({ type: [CustomerListItem] })
  items!: CustomerListItem[];
  @ApiProperty({ description: 'False when the reader lacks customers.contact_details (email and mobile are withheld).' })
  contactDetailsVisible!: boolean;
}

export class SuburbList {
  @ApiProperty({ type: [String] })
  items!: string[];
}

export class CustomerView {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ enum: CUSTOMER_TYPES })
  type!: string;
  @ApiProperty({ type: String, nullable: true })
  displayName!: string | null;
  @ApiProperty({ type: String, nullable: true })
  firstName!: string | null;
  @ApiProperty({ type: String, nullable: true })
  lastName!: string | null;
  @ApiProperty({ type: String, nullable: true })
  organisationName!: string | null;
  @ApiProperty({ type: String, nullable: true, description: '11 digits.' })
  abn!: string | null;
  @ApiProperty({ type: String, nullable: true })
  contactName!: string | null;
  @ApiProperty({ type: String, nullable: true })
  email!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'E.164 or 13/1300/1800 number.' })
  phone!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'E.164.' })
  mobile!: string | null;
  @ApiProperty({ type: MissingChannelReasonsView })
  missingChannelReasons!: MissingChannelReasonsView;
  @ApiProperty({ type: String, nullable: true, enum: CUSTOMER_CONTACT_CHANNELS })
  preferredChannel!: string | null;
  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;
  @ApiProperty()
  contactDetailsVisible!: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  archivedAt!: string | null;
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ example: 1 })
  jobCount!: number;
  @ApiProperty({ example: 0, description: 'Jobs past draft (editing them needs customers.manage).' })
  nonDraftJobCount!: number;
  @ApiProperty({ example: 1 })
  rowVersion!: number;
}

export class CustomerSiteView {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ type: String, nullable: true, example: '18 Linden Road, Brighton VIC 3186' })
  formattedAddress!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '18 Linden Rd, Brighton' })
  shortAddress!: string | null;
  @ApiProperty({ type: String, nullable: true })
  suburb!: string | null;
  @ApiProperty({ type: String, nullable: true })
  state!: string | null;
  @ApiProperty({ type: String, nullable: true })
  postcode!: string | null;
  @ApiProperty({ enum: SITE_PIN_STATUSES })
  pinStatus!: string;
  @ApiProperty({ example: 1 })
  pinVersion!: number;
  @ApiProperty({ example: 1 })
  jobCount!: number;
  @ApiProperty({ type: JobRef, nullable: true })
  latestJob!: JobRef | null;
}

export class CustomerJobView {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  jobNumber!: string;
  @ApiProperty({ type: String, nullable: true })
  reference!: string | null;
  @ApiProperty({ type: String, nullable: true })
  name!: string | null;
  @ApiProperty({ enum: JOB_TYPES })
  jobType!: string;
  @ApiProperty({ enum: JOB_STATUSES })
  status!: string;
  @ApiProperty({ enum: WIZARD_STEPS })
  wizardStep!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date' })
  installationDate!: string | null;
  @ApiProperty({ type: String, nullable: true })
  siteShortAddress!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '11.000' })
  dcKw!: string | null;
}

export class CustomerDetail {
  @ApiProperty({ type: CustomerView })
  customer!: CustomerView;
  @ApiProperty({ type: [CustomerSiteView] })
  sites!: CustomerSiteView[];
  @ApiProperty({ type: [CustomerJobView] })
  jobs!: CustomerJobView[];
}

export class CustomerUpdated {
  @ApiProperty({ type: CustomerView })
  customer!: CustomerView;
}

export class CustomerMatch {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  displayName!: string | null;
  @ApiProperty({ type: String, nullable: true, example: '0491 ••• 006' })
  mobileMasked!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'a•••@example.test' })
  emailMasked!: string | null;
  @ApiProperty({ enum: ['mobile', 'email'], isArray: true })
  matchedOn!: Array<'mobile' | 'email'>;
  @ApiProperty({ example: 1 })
  jobCount!: number;
}

export class CustomerMatchList {
  @ApiProperty({ type: [CustomerMatch] })
  matches!: CustomerMatch[];
}

// ------------------------------------------------------------------ sites and pins
export class PersonRef {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ example: 'Nina Patel' })
  name!: string;
}

export class PinConfirmed {
  @ApiProperty({ format: 'uuid' })
  siteId!: string;
  @ApiProperty({ example: 2 })
  pinVersion!: number;
  @ApiProperty({ enum: SITE_PIN_STATUSES })
  pinStatus!: string;
  @ApiProperty({ enum: SITE_PIN_SOURCES })
  pinSource!: string;
  @ApiProperty()
  latitude!: number;
  @ApiProperty()
  longitude!: number;
  @ApiProperty({ format: 'date-time' })
  pinConfirmedAt!: string;
  @ApiProperty({ type: PersonRef, nullable: true })
  pinConfirmedBy!: PersonRef | null;
  @ApiProperty({ type: Number, nullable: true, description: 'Metres from the geocoded address point.' })
  distanceFromAddressM!: number | null;
  @ApiProperty({ type: String, nullable: true, description: 'Pin distance warning (C04), or null.' })
  warning!: string | null;
  @ApiProperty({ description: 'The site belongs to an assigned job: the team was notified and the job package refreshed.' })
  afterAssignment!: boolean;
}

export class PinHistoryItem {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ example: 1 })
  versionNo!: number;
  @ApiProperty()
  latitude!: number;
  @ApiProperty()
  longitude!: number;
  @ApiProperty({ enum: SITE_PIN_SOURCES })
  source!: string;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
  @ApiProperty({ type: Number, nullable: true })
  distanceFromAddressM!: number | null;
  @ApiProperty()
  afterAssignment!: boolean;
  @ApiProperty({ type: PersonRef, nullable: true })
  changedBy!: PersonRef | null;
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class PinHistory {
  @ApiProperty({ format: 'uuid' })
  siteId!: string;
  @ApiProperty({ enum: SITE_PIN_STATUSES })
  pinStatus!: string;
  @ApiProperty({ type: [PinHistoryItem] })
  items!: PinHistoryItem[];
}

// ------------------------------------------------------------------ geocoding
export class AddressSuggestion {
  @ApiProperty({ example: 'ds:18-linden-road-brighton-vic-3186' })
  placeId!: string;
  @ApiProperty({ example: '18 Linden Road, Brighton VIC 3186' })
  label!: string;
}

export const GEO_UNAVAILABLE_REASONS = ['not_configured'] as const;

export class AddressSuggestionList {
  @ApiProperty({ description: 'False when no address lookup provider is configured: enter the address manually and confirm the pin.' })
  available!: boolean;
  @ApiProperty({ type: String, nullable: true, example: 'nominatim' })
  provider!: string | null;
  @ApiProperty({ type: String, nullable: true, enum: GEO_UNAVAILABLE_REASONS })
  reason!: string | null;
  @ApiProperty({ type: String, nullable: true })
  message!: string | null;
  @ApiProperty({ type: [AddressSuggestion] })
  suggestions!: AddressSuggestion[];
}

export class AddressDetails {
  @ApiProperty({ type: String, nullable: true })
  unitType!: string | null;
  @ApiProperty({ type: String, nullable: true })
  unitNumber!: string | null;
  @ApiProperty({ type: String, nullable: true })
  streetNumber!: string | null;
  @ApiProperty({ type: String, nullable: true })
  streetName!: string | null;
  @ApiProperty({ type: String, nullable: true })
  streetType!: string | null;
  @ApiProperty({ type: String, nullable: true })
  suburb!: string | null;
  @ApiProperty({ type: String, nullable: true })
  state!: string | null;
  @ApiProperty({ type: String, nullable: true })
  postcode!: string | null;
  @ApiProperty()
  formattedAddress!: string;
  @ApiProperty()
  latitude!: number;
  @ApiProperty()
  longitude!: number;
  @ApiProperty({ example: 'nominatim' })
  provider!: string;
  @ApiProperty({ example: 'N12345' })
  reference!: string;
  @ApiProperty({ enum: SITE_GEOCODE_STATUSES })
  geocodeStatus!: string;
}
