import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';
import { INVOICE_STATUSES } from '../../../database/schema';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** POST /billing/events/:id/checkout (C22). */
export class CheckoutDto {
  @ApiProperty({ format: 'uuid', description: 'The active quote shown on C22.' })
  @IsUUID('4', { message: 'Refresh the quote and try again.' })
  quoteId!: string;

  @ApiProperty({ enum: ['hosted', 'credits'], description: 'credits = prepaid units first, then hosted checkout for any balance.' })
  @IsIn(['hosted', 'credits'], { message: 'Choose a payment method.' })
  method!: 'hosted' | 'credits';

  @ApiProperty({ minLength: 2, maxLength: 200, example: 'Bayline Solar Pty Ltd' })
  @Transform(trim)
  @IsString()
  @Length(2, 200, { message: 'Enter the billing company (2 to 200 characters).' })
  billingName!: string;

  @ApiProperty({ maxLength: 254, example: 'accounts@example.test' })
  @Transform(trim)
  @IsString()
  @MaxLength(254, { message: 'Enter an email address of at most 254 characters.' })
  @IsEmail({}, { message: 'Enter a valid email address.' })
  receiptEmail!: string;
}

/** POST /billing/events/:id/agreement (BRD-p12-20). */
export class AgreeCreditDto {
  @ApiProperty({ example: 1, description: 'rowVersion of the billing event shown to the user.' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  rowVersion!: number;
}

/** POST /billing/fee-estimate (UI-11, /calculator). Quantities are entered, never derived. */
export class FeeEstimateDto {
  @ApiProperty({ minimum: 0, maximum: 1_000_000, example: 65 })
  @Type(() => Number)
  @IsInt({ message: 'Enter a whole number of PV certificates.' })
  @Min(0, { message: 'Enter 0 or more.' })
  @Max(1_000_000)
  pvUnits!: number;

  @ApiProperty({ minimum: 0, maximum: 1_000_000, example: 154 })
  @Type(() => Number)
  @IsInt({ message: 'Enter a whole number of battery certificates.' })
  @Min(0, { message: 'Enter 0 or more.' })
  @Max(1_000_000)
  batteryUnits!: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 100_000, example: 3700, description: 'Illustrative external value per certificate in cents; never stored or billed.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Enter the value in whole cents.' })
  @Min(0)
  @Max(100_000)
  externalValuePerUnitCents?: number;
}

/** POST /billing/credit-purchases and /preview (C46). */
export class CreditUnitsDto {
  @ApiProperty({ minimum: 1, example: 500 })
  @Type(() => Number)
  @IsInt({ message: 'Enter a whole number of units' })
  @Min(1, { message: 'Enter a whole number of units' })
  @Max(10_000_000)
  units!: number;
}

/** GET /billing/invoices (C21). */
export class InvoiceListQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;

  @ApiPropertyOptional({ enum: INVOICE_STATUSES })
  @IsOptional()
  @IsIn(INVOICE_STATUSES as unknown as string[])
  status?: (typeof INVOICE_STATUSES)[number];
}

/** POST /billing/invoices/:id/resend (C35). */
export class ResendReceiptDto {
  @ApiPropertyOptional({ maxLength: 254, description: 'Defaults to the receipt email on the invoice.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(254)
  @IsEmail({}, { message: 'Enter a valid email address.' })
  recipient?: string;
}
