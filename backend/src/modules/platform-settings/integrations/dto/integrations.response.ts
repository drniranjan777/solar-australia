import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { INTEGRATION_HEALTH_STATUSES, INTEGRATION_STATUSES, PAYMENT_MODES, PRODUCT_DATA_LICENCE_STATUSES } from '../../../../database/schema';
import { INTEGRATION_KEYS } from '../integration-catalogue';

/** UI-12 pill: Not connected · Sandbox · Connected · Not tested · Degraded · Outage. */
export const INTEGRATION_DISPLAY_STATUSES = ['not_connected', 'sandbox', 'untested', 'connected', 'degraded', 'outage'] as const;

export class IntegrationOption {
  @ApiProperty({ example: 'ap-southeast-2' })
  value!: string;

  @ApiProperty({ example: 'Sydney (ap-southeast-2)' })
  label!: string;
}

/** One UI-12 row. */
export class IntegrationSummary {
  @ApiProperty({ enum: INTEGRATION_KEYS })
  key!: string;

  @ApiProperty({ example: 'Private file storage' })
  name!: string;

  @ApiProperty({ example: 'Original evidence, previews and documents' })
  description!: string;

  @ApiProperty({ example: 'hard-drive' })
  icon!: string;

  /** Page that edits the service (/integrations/:key, /communications or /payments/settings). */
  @ApiProperty({ example: '/integrations/file-storage' })
  target!: string;

  @ApiProperty({ enum: INTEGRATION_DISPLAY_STATUSES })
  status!: string;

  /** Active environment; null when nothing is configured. */
  @ApiPropertyOptional({ enum: PAYMENT_MODES, nullable: true })
  environment!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  lastCheckAt!: string | null;

  /** Redacted provider error of the last failed check or test. */
  @ApiPropertyOptional({ type: String, nullable: true })
  lastError!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  outageSince!: string | null;

  /** What users notice while the service is not connected. */
  @ApiProperty()
  consequence!: string;
}

export class IntegrationList {
  @ApiProperty({ type: [IntegrationSummary] })
  items!: IntegrationSummary[];

  @ApiProperty({ example: 2 })
  connectedCount!: number;
}

export class IntegrationSecretState {
  @ApiProperty({ example: 'apiKey' })
  name!: string;

  @ApiProperty({ example: 'API key' })
  label!: string;

  /** A value is stored for this secret. */
  @ApiProperty()
  configured!: boolean;

  /** Last four characters, for "•••••••• 4281". */
  @ApiPropertyOptional({ type: String, nullable: true, example: '4281' })
  last4!: string | null;

  /** Needed in the current configuration. */
  @ApiProperty()
  required!: boolean;
}

export class IntegrationTestResultView {
  @ApiProperty()
  ok!: boolean;

  @ApiProperty({ example: 'Wrote, read and deleted a probe object.' })
  message!: string;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 182 })
  latencyMs!: number | null;
}

/** One environment row (sandbox or live). */
export class IntegrationEnvironmentView {
  @ApiProperty({ enum: PAYMENT_MODES })
  environment!: string;

  @ApiProperty({ example: 's3' })
  provider!: string;

  @ApiProperty()
  enabled!: boolean;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({ enum: INTEGRATION_STATUSES })
  configStatus!: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  settings!: Record<string, unknown>;

  @ApiProperty({ type: [IntegrationSecretState] })
  secrets!: IntegrationSecretState[];

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  lastTestedAt!: string | null;

  @ApiPropertyOptional({ type: IntegrationTestResultView, nullable: true })
  lastTestResult!: IntegrationTestResultView | null;

  @ApiProperty({ enum: INTEGRATION_HEALTH_STATUSES })
  healthStatus!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;

  @ApiProperty()
  rowVersion!: number;
}

/** UI-12-A. */
export class IntegrationDetail extends IntegrationSummary {
  @ApiProperty({ type: [IntegrationOption] })
  providers!: IntegrationOption[];

  /** Secret fields of the service (labels for the form). */
  @ApiProperty({ type: [IntegrationOption] })
  secretFields!: IntegrationOption[];

  /** Storage regions (Australian only, BRD p13); empty for other services. */
  @ApiProperty({ type: [IntegrationOption] })
  regions!: IntegrationOption[];

  @ApiProperty({ type: [IntegrationEnvironmentView] })
  environments!: IntegrationEnvironmentView[];

  @ApiProperty({ example: 0 })
  consecutiveFailures!: number;

  @ApiProperty()
  canManage!: boolean;
}

export class IntegrationEvent {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty({ example: 'Private file storage' })
  service!: string;

  @ApiProperty({ example: 'integrations.tested' })
  action!: string;

  @ApiProperty({ example: 'Connection test' })
  event!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Ava Cooper' })
  actorName!: string | null;

  @ApiProperty({ example: 'processed' })
  result!: string;
}

export class IntegrationEventList {
  @ApiProperty({ type: [IntegrationEvent] })
  items!: IntegrationEvent[];
}

export class IntegrationTestResponse extends IntegrationTestResultView {
  @ApiProperty({ format: 'date-time' })
  testedAt!: string;

  @ApiProperty({ enum: INTEGRATION_DISPLAY_STATUSES })
  status!: string;
}

export class ProductDataLicenceView {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  sourceName!: string;

  @ApiProperty()
  licensor!: string;

  @ApiProperty()
  holder!: string;

  @ApiProperty()
  licenceReference!: string;

  @ApiProperty()
  scope!: string;

  @ApiProperty()
  usageRights!: boolean;

  @ApiProperty()
  updateRights!: boolean;

  @ApiProperty({ format: 'date' })
  startsOn!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date' })
  expiresOn!: string | null;

  @ApiProperty()
  evidenceReference!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  notes!: string | null;

  @ApiProperty({ enum: PRODUCT_DATA_LICENCE_STATUSES })
  status!: string;

  /** Active and covering today in the platform time zone. */
  @ApiProperty()
  inForce!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  recordedByName!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  activatedByName!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  activatedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  revokedAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  revokedReason!: string | null;

  @ApiProperty()
  rowVersion!: number;
}

export class ProductDataLicenceList {
  @ApiProperty({ type: [ProductDataLicenceView] })
  items!: ProductDataLicenceView[];
}
