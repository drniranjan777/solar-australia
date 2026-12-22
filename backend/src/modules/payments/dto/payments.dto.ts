import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { PAYMENT_MODES, RECONCILIATION_RESOLUTIONS, REFUND_REASON_CODES } from '../../../database/schema';
import { TRANSACTION_STATUSES, TRANSACTION_TYPES } from '../payment-labels';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** :environment path parameter of the S15 gateway routes. */
export class EnvironmentParamDto {
  @ApiProperty({ enum: PAYMENT_MODES })
  @IsIn(PAYMENT_MODES, { message: 'Choose Sandbox or Live.' })
  environment!: (typeof PAYMENT_MODES)[number];
}

/** PUT /platform/payments/gateway/:environment (S15 "Save settings"). Secrets are write-only. */
export class SaveGatewayDto {
  @ApiProperty({ example: 'sandbox', description: 'Adapter key from GET /platform/payments/providers.' })
  @IsString()
  @MaxLength(40)
  providerKey!: string;

  @ApiProperty({ example: 'demo_au_018', minLength: 3, maxLength: 64 })
  @Transform(trim)
  @IsString()
  @Matches(/^[A-Za-z0-9_.-]{3,64}$/, { message: 'Use 3 to 64 letters, numbers, dots, dashes or underscores.' })
  merchantId!: string;

  @ApiProperty({ enum: ['AUD'] })
  @IsIn(['AUD'], { message: 'Payments are taken in AUD only.' })
  currency!: 'AUD';

  /** Blank keeps the stored key. Never returned by the API. */
  @ApiPropertyOptional({ writeOnly: true, maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  apiKey?: string;

  /** Blank keeps the stored key. Never returned by the API. */
  @ApiPropertyOptional({ writeOnly: true, maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  webhookSigningKey?: string;

  /** rowVersion of the configuration being edited (0 when none exists yet). */
  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  rowVersion!: number;
}

/** POST /platform/payments/live-mode (S15 "Enable live payments"). */
export class LiveModeDto {
  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ minLength: 5, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Enter a reason of at least 5 characters.' })
  @MaxLength(500)
  reason!: string;

  /** "The release gate is approved: checklist, calculation tests, terms of use and evidence pack" (required to enable). */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  releaseGateConfirmed?: boolean;
}

/** Filters shared by the UI-05 list, KPIs and CSV export. */
export class TransactionFiltersDto extends PageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ enum: TRANSACTION_TYPES })
  @IsOptional()
  @IsIn(TRANSACTION_TYPES)
  type?: string;

  @ApiPropertyOptional({ enum: TRANSACTION_STATUSES })
  @IsOptional()
  @IsIn(TRANSACTION_STATUSES)
  status?: string;

  @ApiPropertyOptional({ enum: PAYMENT_MODES, description: 'Provider environment (S15 shows the active one).' })
  @IsOptional()
  @IsIn(PAYMENT_MODES)
  environment?: string;

  @ApiPropertyOptional({ type: String, format: 'date', description: 'First day (inclusive, platform time zone). Default: start of this month.' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  from?: string;

  @ApiPropertyOptional({ type: String, format: 'date', description: 'Last day (inclusive, platform time zone). Default: end of this month.' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  to?: string;
}

/** GET /platform/transactions/attention */
export class AttentionQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  from?: string;

  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  to?: string;
}

/** POST /platform/transactions/:transactionId/refund-requests (S16 "Submit request"). */
export class RefundRequestDto {
  @ApiProperty({ example: 800, description: 'Amount to reverse in cents (> 0, at most the maximum refundable).' })
  @Type(() => Number)
  @IsInt({ message: 'Enter an amount in whole cents.' })
  @Min(1, { message: 'Enter an amount above A$0.00.' })
  @Max(100_000_000)
  amountCents!: number;

  @ApiPropertyOptional({ example: 20, description: 'Units concerned (0 allowed for export payments).' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Enter a whole number of units.' })
  @Min(0)
  @Max(10_000_000)
  unitsConcerned?: number;

  @ApiProperty({ enum: REFUND_REASON_CODES })
  @IsIn(REFUND_REASON_CODES, { message: 'Choose a reason.' })
  reasonCode!: (typeof REFUND_REASON_CODES)[number];

  @ApiPropertyOptional({ maxLength: 500, description: 'Required when the reason is Other.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiProperty({ format: 'uuid', description: 'Named second person who approves the refund.' })
  @IsUUID('all', { message: 'Choose an approver.' })
  approverId!: string;

  /** External case reference typed by staff, unique among refund requests (e.g. CS-1942). */
  @ApiProperty({ example: 'CS-1942' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z]{2,5}-\d{1,8}$/, { message: 'Use a case reference like CS-1942.' })
  reference!: string;
}

/** Approve / reject / withdraw a refund request. */
export class DecideRefundDto {
  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion?: number;

  /** Decision note (required to reject). */
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** POST /platform/reconciliation-items/:itemId/resolve (UI-05 "Resolve payment event"). */
export class ResolveItemDto {
  @ApiProperty({ enum: RECONCILIATION_RESOLUTIONS })
  @IsIn(RECONCILIATION_RESOLUTIONS, { message: 'Choose a resolution.' })
  resolution!: (typeof RECONCILIATION_RESOLUTIONS)[number];

  /** Required for "Match to billing event"; the server re-verifies company, currency and amount. */
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  billingEventId?: string;

  @ApiProperty({ minLength: 5, maxLength: 500 })
  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Enter a reason of at least 5 characters.' })
  @MaxLength(500)
  reason!: string;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** GET /platform/reconciliation-items/:itemId/billing-events (candidates for "Match to billing event"). */
export class CandidateQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ maxLength: 60, description: 'Job number or quote number.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 60)
  q?: string;
}

/** POST /webhooks/payment/sandbox/checkout/:sessionId (sandbox simulator page buttons). */
export class SandboxOutcomeDto {
  @ApiProperty({ enum: ['pay', 'decline', 'cancel'] })
  @IsIn(['pay', 'decline', 'cancel'])
  outcome!: 'pay' | 'decline' | 'cancel';
}
