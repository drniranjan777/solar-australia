import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { CREDIT_ADJUSTMENT_STATUSES } from '../../../database/schema';
import { PageQueryDto } from '../../../common/http/pagination';
import { LEDGER_EVENT_TYPES } from '../ledger-labels';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Reporting period in the platform time zone (inclusive local dates; default: this month). */
export class LedgerPeriodQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only this company.' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ type: String, format: 'date', example: '2026-12-01', description: 'First day (inclusive, platform time zone).' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  from?: string;

  @ApiPropertyOptional({ type: String, format: 'date', example: '2026-12-31', description: 'Last day (inclusive, platform time zone).' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  to?: string;
}

/** GET /platform/ledger/entries (and the export): search, event type, company, period, paging. */
export class LedgerEntriesQueryDto extends PageQueryDto {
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

  @ApiPropertyOptional({ enum: LEDGER_EVENT_TYPES })
  @IsOptional()
  @IsIn(LEDGER_EVENT_TYPES)
  eventType?: string;
}

/** GET /platform/ledger/companies?q= (company picker: all statuses, archived included). */
export class LedgerCompanyQueryDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  /** Leave out archived companies (S25 picker). */
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  activeOnly?: string;
}

/** GET /platform/credit-adjustments */
export class CreditAdjustmentListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ enum: CREDIT_ADJUSTMENT_STATUSES })
  @IsOptional()
  @IsIn(CREDIT_ADJUSTMENT_STATUSES)
  status?: string;
}

/** POST /platform/companies/:companyId/credit-adjustments (S25 "Request approval"). */
export class RequestCreditAdjustmentDto {
  @ApiProperty({ enum: ['add', 'remove'], example: 'add' })
  @IsIn(['add', 'remove'], { message: 'Choose Add credit or Remove credit.' })
  direction!: 'add' | 'remove';

  @ApiProperty({ minimum: 1, maximum: 100000, example: 20 })
  @IsInt({ message: 'Enter a whole number of STC units.' })
  @Min(1, { message: 'Enter between 1 and 100,000 units.' })
  @Max(100000, { message: 'Enter between 1 and 100,000 units.' })
  units!: number;

  /** External case reference, e.g. CS-1834 (unique among adjustments). */
  @ApiProperty({ example: 'CS-1834', pattern: '^[A-Z]{2,5}-\\d{1,8}$' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString({ message: 'Enter a case reference such as CS-1834.' })
  @Matches(/^[A-Z]{2,5}-\d{1,8}$/, { message: 'Enter a case reference such as CS-1834.' })
  reference!: string;

  @ApiProperty({ minLength: 10, maxLength: 500, example: 'Duplicate reservation released after reconciliation' })
  @Transform(trim)
  @IsString({ message: 'Enter a reason.' })
  @Length(10, 500, { message: 'Enter a reason of 10 to 500 characters.' })
  reason!: string;

  @ApiProperty({ format: 'uuid', description: 'Active platform user holding platform.ledger.approve, not the requester.' })
  @IsUUID('all', { message: 'Choose a second reviewer.' })
  secondReviewerId!: string;
}

/** POST …/approve */
export class ApproveCreditAdjustmentDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  rowVersion!: number;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500, { message: 'Keep the decision note to 500 characters.' })
  note?: string;
}

/** POST …/reject (note required). */
export class RejectCreditAdjustmentDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  rowVersion!: number;

  @ApiProperty({ maxLength: 500 })
  @Transform(trim)
  @IsString({ message: 'Enter a decision note to reject.' })
  @Length(1, 500, { message: 'Enter a decision note of up to 500 characters to reject.' })
  note!: string;
}

/** POST …/withdraw */
export class WithdrawCreditAdjustmentDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** GET /billing/credits/ledger (company credit statement). */
export class CreditStatementQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 25;

  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  from?: string;

  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'Enter a date as DD/MM/YYYY.' })
  to?: string;
}
