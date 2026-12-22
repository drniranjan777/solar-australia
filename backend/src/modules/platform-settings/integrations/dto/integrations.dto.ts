import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { PAYMENT_MODES } from '../../../../database/schema';

/**
 * PUT /platform/integrations/:key. Settings are validated per service; secrets are write-only (blank or
 * missing keeps the stored value) and saving one needs step-up.
 */
export class UpdateIntegrationDto {
  /** Environment being configured; it becomes the active one for the service. */
  @IsIn(PAYMENT_MODES)
  environment!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(40)
  provider!: string;

  /** Turn the service on (false keeps the settings but stops traffic). */
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiProperty({ type: 'object', additionalProperties: true, example: { region: 'ap-southeast-2', bucket: 'solara-evidence' } })
  @IsObject()
  settings!: Record<string, unknown>;

  /** Name → new secret value. Never returned; only the last four characters are kept in clear. */
  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } })
  @IsOptional()
  @IsObject()
  secrets?: Record<string, string>;

  /** rowVersion of the environment row as loaded; 0 when it has never been saved. */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  rowVersion!: number;
}

/** GET /platform/integrations/:key/events?limit= */
export class IntegrationEventsQueryDto {
  @ApiPropertyOptional({ default: 10, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}

/** POST /platform/integrations/equipment-data/licences (BRD p17-12). */
export class ProductDataLicenceDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  sourceName!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  licensor!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  holder!: string;

  /** Contract or licence number (unique, case-insensitive). */
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  licenceReference!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  scope!: string;

  /** Use of the data for product selection on jobs. */
  @IsBoolean()
  usageRights!: boolean;

  /** Loading updates from the source (imports and feeds). */
  @IsBoolean()
  updateRights!: boolean;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startsOn!: string;

  /** Last day covered (inclusive); omit for no end date. */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  expiresOn?: string | null;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  evidenceReference!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

export class UpdateProductDataLicenceDto extends ProductDataLicenceDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export class LicenceVersionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

export class RevokeLicenceDto extends LicenceVersionDto {
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;
}
