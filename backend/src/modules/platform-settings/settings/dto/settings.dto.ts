import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { Allow, ArrayMaxSize, ArrayMinSize, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { SETTING_CATEGORIES } from '../../../../database/schema';

/** GET /platform/settings?category= */
export class SettingsQueryDto {
  @ApiPropertyOptional({ enum: SETTING_CATEGORIES })
  @IsOptional()
  @IsIn(SETTING_CATEGORIES)
  category?: string;
}

export class SettingChangeDto {
  @IsString()
  @Matches(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/)
  @MaxLength(120)
  key!: string;

  /** New JSON value (string, number, boolean, list or object; null clears a nullable setting). */
  @ApiProperty({ nullable: true, oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'array', items: {} }, { type: 'object' }] })
  @Allow()
  value!: unknown;

  /** rowVersion of the setting as loaded (409 STALE_VERSION when someone else saved first). */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}

/** PUT /platform/settings: one or more settings saved atomically. */
export class UpdateSettingsDto {
  @ApiProperty({ type: [SettingChangeDto] })
  @ValidateNested({ each: true })
  @Type(() => SettingChangeDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  changes!: SettingChangeDto[];

  /** Optional note kept with the audit entries (≤ 500). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

const toBoolean = ({ value }: { value: unknown }) => (value === 'true' || value === true ? true : value === 'false' || value === false ? false : value);

/** GET /platform/job-types?enabled= */
export class JobTypeQueryDto {
  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  enabled?: boolean;
}

/** PATCH /platform/job-types/:code */
export class UpdateJobTypeDto {
  /** 2–60 characters. */
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  label?: string;

  /** 2–120 characters. */
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  description?: string;

  /** Restricted types (battery-only, hot water, PRC) can never be enabled in the pilot (BRD p2). */
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  /** Required when a type is disabled (5–500). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  rowVersion!: number;
}
